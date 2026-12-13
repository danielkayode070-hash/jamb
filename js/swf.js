/*
  Study With Friends. Expected API (Laravel, Bearer token):
  GET  /subjects, GET /subjects/{id}/topics         (as in Practice)
  POST /challenges            body { subject_id, topic_id|null, count, difficulty, duration_minutes }
                              -> { data: { code } }
  POST /challenges/join       body { code }         -> { data: { code } }   (404 invalid code, 410/422 already started)
  GET  /challenges/{code}     -> { data: <challenge> }
  <challenge> = { code, status: "waiting"|"active"|"finished", host_id,
                  me: { id, finished }, subject, topic, count, difficulty, duration_minutes,
                  ends_at, server_now,
                  participants: [{ id, name, ready, finished }] }
  POST /challenges/{code}/ready   body { ready }
  POST /challenges/{code}/start   (host only)
  POST /challenges/{code}/leave
  GET  /challenges/{code}/questions -> { data: { questions: [{ id, text, options: [{key,text}] }], answers: {} } }
       only while status is "active". Order and options are shuffled per challenge by the server.
  POST /challenges/{code}/answer  body { question_id, choice }
  POST /challenges/{code}/submit
  GET  /challenges/{code}/results -> { data: { winner_id|null, tie, ranking: [{ user_id, name, score, total,
                                      percent, correct, wrong, time_used_seconds }] } }
  POST /challenges/{code}/rematch -> { data: { code } }
  Realtime: Reverb private channel "challenge.{code}" (auth at POST {API_BASE}/broadcasting/auth).
  Any event on it (participant.joined/left/ready, challenge.started, participant.finished,
  challenge.finished) just makes this page re-fetch GET /challenges/{code}, so the server stays the single source of truth.
  If WebSockets are unavailable the page polls the same endpoint every 4 seconds.
*/
import { api, token, API_BASE, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

// A shared link may arrive before login: remember the code through the login redirect.
const urlCode = new URLSearchParams(location.search).get("code");
if (urlCode && /^[A-Za-z0-9-]{3,12}$/.test(urlCode)) sessionStorage.setItem("swf_pending_code", urlCode.toUpperCase());
if (!mountAppNav()) throw new Error("redirecting to login");

const $ = (id) => document.getElementById(id);
const COUNTS = [5, 10, 20, 30];
const DIFFS = [["mixed", "Mixed"], ["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]];
const TIMES = [5, 10, 15, 20, 30];
const KEY = "swf_code";

let code = null;
let ch = null;                 // latest challenge from the server
let view = "home";
let questions = [], answers = {}, idx = 0;
let endsAt = 0, offset = 0, timerId = null;
let pusher = null, pollId = null;
let submitted = false, loadingQs = false, busy = false;

// ---------- helpers ----------
function show(v) {
    view = v;
    ["home", "create", "lobby", "play", "results"].forEach((s) => ($(s).hidden = s !== v));
    window.scrollTo({ top: 0 });
}
function showAlert(text, type = "error") { $("alert").innerHTML = text ? `<div class="alert alert-${type}">${esc(text)}</div>` : ""; }
function handle(err) {
    if (err.status === 401) return location.replace("login.html?next=study-with-friends.html");
    showAlert(err.status === 429 ? "You're going too fast. Wait a few seconds and try again." : err.message);
}
function pills(el, name, items, checked) {
    el.innerHTML = items.map(([v, l], i) =>
        `<label class="pill"><input type="radio" name="${name}" value="${esc(v)}" ${String(v) === String(checked) || (checked == null && i === 0) ? "checked" : ""}><span>${esc(l)}</span></label>`).join("");
}
const val = (n) => document.querySelector(`input[name="${n}"]:checked`)?.value;
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const link = () => `${location.origin}${location.pathname}?code=${encodeURIComponent(code)}`;

// ---------- realtime ----------
function connect() {
    disconnect();
    const cfg = window.REVERB || {};
    if (!window.Pusher || !cfg.key) { startPolling(); return; }
    try {
        pusher = new window.Pusher(cfg.key, {
            cluster: "mt1", wsHost: cfg.host, wsPort: cfg.port, wssPort: cfg.port,
            forceTLS: cfg.scheme === "https", enabledTransports: ["ws", "wss"], disableStats: true,
            channelAuthorization: {
                endpoint: `${API_BASE}/broadcasting/auth`,
                headers: { Authorization: `Bearer ${token.get()}`, Accept: "application/json" },
            },
        });
        pusher.connection.bind("state_change", ({ current }) => {
            if (current === "connected") { stopPolling(); $("conn").hidden = true; refresh(); }
            else if (["unavailable", "failed", "disconnected"].includes(current)) startPolling();
        });
        const channel = pusher.subscribe(`private-challenge.${code}`);
        ["participant.joined", "participant.left", "participant.ready", "challenge.started", "participant.finished", "challenge.finished"]
            .forEach((ev) => channel.bind(ev, refresh));
        channel.bind("pusher:subscription_error", startPolling);
    } catch { startPolling(); }
}
function disconnect() { try { pusher?.disconnect(); } catch { /* ignore */ } pusher = null; stopPolling(); }
function startPolling() { $("conn").hidden = false; if (!pollId) pollId = setInterval(refresh, 4000); }
function stopPolling() { clearInterval(pollId); pollId = null; }

// ---------- state sync ----------
async function refresh() {
    if (!code) return;
    try {
        ch = (await api.get(`/challenges/${encodeURIComponent(code)}`)).data;
        render();
    } catch (err) {
        if (err.status === 404) { leaveLocal(); showAlert("That challenge no longer exists."); return; }
        if (err.status === 401) handle(err);
    }
}

function render() {
    if (ch.status === "waiting") return renderLobby();
    if (ch.status === "finished") return loadResults();
    // active
    if (ch.me?.finished) { renderResultsWaiting(); return; }
    if (view !== "play" && !loadingQs) startPlay();
}

function enter(newCode) {
    code = newCode;
    sessionStorage.setItem(KEY, code);
    sessionStorage.removeItem("swf_pending_code");
    history.replaceState(null, "", location.pathname);
    submitted = false; answers = {}; idx = 0; questions = [];
    connect();
    return refresh();
}
function leaveLocal() {
    disconnect(); clearInterval(timerId);
    code = null; ch = null;
    sessionStorage.removeItem(KEY);
    show("home");
}

// ---------- home / join / create ----------
$("joinForm").addEventListener("submit", async (e) => {
    e.preventDefault(); showAlert("");
    const c = $("code").value.trim().toUpperCase();
    if (!c) return showAlert("Enter the challenge code your friend sent you.");
    try { await joinCode(c); } catch (err) { handle(err); }
});
async function joinCode(c) {
    const res = await api.post("/challenges/join", { code: c });
    api.track("challenge_joined");
    await enter(res.data.code);
}

$("showCreate").addEventListener("click", () => { show("create"); loadSubjects(); });
$("cancelCreate").addEventListener("click", () => show("home"));
pills($("countGroup"), "count", COUNTS.map((n) => [n, n]), 10);
pills($("diffGroup"), "difficulty", DIFFS);
pills($("timeGroup"), "time", TIMES.map((n) => [n, `${n} min`]), 10);

let subjectsLoaded = false;
async function loadSubjects() {
    if (subjectsLoaded) return;
    try {
        const list = (await api.get("/subjects")).data ?? [];
        $("subject").innerHTML = `<option value="">Choose a subject</option>` + list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
        subjectsLoaded = list.length > 0;
    } catch (err) { $("subject").innerHTML = `<option value="">Could not load subjects</option>`; handle(err); }
}
$("subject").addEventListener("change", async () => {
    const id = $("subject").value, t = $("topic");
    $("createBtn").disabled = !id;
    t.disabled = true; t.innerHTML = `<option value="">${id ? "Loading topics…" : "Choose a subject first"}</option>`;
    if (!id) return;
    try {
        const list = (await api.get(`/subjects/${encodeURIComponent(id)}/topics`)).data ?? [];
        t.innerHTML = `<option value="">All topics</option>` + list.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
        t.disabled = false;
    } catch (err) { t.innerHTML = `<option value="">Could not load topics</option>`; handle(err); }
});
$("createForm").addEventListener("submit", async (e) => {
    e.preventDefault(); showAlert("");
    const btn = $("createBtn"); btn.disabled = true; btn.textContent = "Creating…";
    try {
        const res = await api.post("/challenges", {
            subject_id: $("subject").value, topic_id: $("topic").value || null,
            count: Number(val("count")), difficulty: val("difficulty"), duration_minutes: Number(val("time")),
        });
        api.track("challenge_created");
        await enter(res.data.code);
    } catch (err) { handle(err); }
    finally { btn.disabled = !$("subject").value; btn.textContent = "Create challenge"; }
});

// ---------- waiting room ----------
function renderLobby() {
    if (view !== "lobby") show("lobby");
    const isHost = ch.me.id === ch.host_id;
    const ps = ch.participants || [];
    $("lobbyCode").textContent = ch.code;
    $("lobbyInfo").textContent = `${ch.subject}${ch.topic ? " · " + ch.topic : ""} · ${ch.count} questions · ${ch.difficulty} · ${ch.duration_minutes} min`;
    $("pCount").textContent = ps.length;
    $("players").innerHTML = ps.map((p) => `
    <li><span class="name">${esc(p.name)}${p.id === ch.host_id ? ` <span class="tag">Host</span>` : ""}${p.id === ch.me.id ? " (you)" : ""}</span>
    <span class="${p.ready || p.id === ch.host_id ? "ok" : "muted"}">${p.id === ch.host_id ? "Host" : p.ready ? "Ready" : "Not ready"}</span></li>`).join("");

    const me = ps.find((p) => p.id === ch.me.id);
    $("readyBtn").hidden = isHost;
    $("readyBtn").textContent = me?.ready ? "Not ready" : "I'm ready";
    $("startBtn").hidden = !isHost;
    $("startBtn").disabled = ps.length < 2;
    $("lobbyHint").textContent = isHost
        ? (ps.length < 2 ? "Waiting for at least one friend to join." : "Start when everyone is ready.")
        : "Waiting for the host to start the challenge.";

    const msg = `Join my JAMB challenge! Use code ${ch.code} or tap: ${link()}`;
    $("waShare").href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
}
$("copyLink").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link()); $("copyLink").textContent = "Copied"; }
    catch { prompt("Copy this link:", link()); }
    setTimeout(() => ($("copyLink").textContent = "Copy link"), 2000);
});
$("readyBtn").addEventListener("click", async () => {
    const me = (ch.participants || []).find((p) => p.id === ch.me.id);
    try { await api.post(`/challenges/${encodeURIComponent(code)}/ready`, { ready: !me?.ready }); refresh(); } catch (err) { handle(err); }
});
$("startBtn").addEventListener("click", async () => {
    $("startBtn").disabled = true;
    try { await api.post(`/challenges/${encodeURIComponent(code)}/start`); refresh(); }
    catch (err) { handle(err); $("startBtn").disabled = false; }
});
$("leaveBtn").addEventListener("click", async () => {
    try { await api.post(`/challenges/${encodeURIComponent(code)}/leave`); } catch { /* leave locally anyway */ }
    leaveLocal();
});

// ---------- playing ----------
async function startPlay() {
    loadingQs = true;
    try {
        const res = (await api.get(`/challenges/${encodeURIComponent(code)}/questions`)).data;
        questions = res.questions || []; answers = { ...(res.answers || {}) };
        idx = Math.max(0, questions.findIndex((q) => !answers[q.id]));
        offset = new Date(ch.server_now).getTime() - Date.now();
        endsAt = new Date(ch.ends_at).getTime();
        show("play"); renderQuestion();
        clearInterval(timerId); timerId = setInterval(tick, 1000); tick();
    } catch (err) { handle(err); }
    finally { loadingQs = false; }
}
function tick() {
    const left = Math.max(0, Math.ceil((endsAt - (Date.now() + offset)) / 1000));
    $("timer").textContent = fmt(left);
    $("timer").classList.toggle("low", left <= 60);
    if (left <= 0 && !submitted) { showAlert("Time is up. Submitting your answers…", "ok"); submit(); }
}
function renderQuestion() {
    const q = questions[idx], chosen = answers[q.id], last = idx === questions.length - 1;
    const n = Object.keys(answers).length;
    $("qCount").textContent = `Question ${idx + 1} of ${questions.length}`;
    $("bar").style.width = `${(n / questions.length) * 100}%`;
    $("qText").textContent = q.text;
    $("qOpts").innerHTML = q.options.map((o) =>
        `<button class="opt${o.key === chosen ? " sel" : ""}" data-key="${esc(o.key)}"><b>${esc(o.key)}</b> ${esc(o.text)}</button>`).join("");
    $("prevBtn").disabled = idx === 0;
    $("nextBtn").hidden = last; $("submitBtn").hidden = !last;
}
$("qOpts").addEventListener("click", async (e) => {
    const b = e.target.closest(".opt");
    if (!b || busy || submitted) return;
    const q = questions[idx], before = answers[q.id];
    answers[q.id] = b.dataset.key; busy = true; renderQuestion();
    try { await api.post(`/challenges/${encodeURIComponent(code)}/answer`, { question_id: q.id, choice: b.dataset.key }); }
    catch (err) { if (before) answers[q.id] = before; else delete answers[q.id]; handle(err); if (err.status === 409 || err.status === 410) submit(); }
    finally { busy = false; renderQuestion(); }
});
$("prevBtn").addEventListener("click", () => { if (idx > 0) { idx--; renderQuestion(); } });
$("nextBtn").addEventListener("click", () => { if (idx < questions.length - 1) { idx++; renderQuestion(); } });
$("submitBtn").addEventListener("click", () => {
    const left = questions.length - Object.keys(answers).length;
    if (left && !confirm(`You have ${left} unanswered question${left > 1 ? "s" : ""}. Finish anyway?`)) return;
    submit();
});
async function submit() {
    if (submitted) return;
    submitted = true; clearInterval(timerId);
    $("submitBtn").disabled = true;
    try { await api.post(`/challenges/${encodeURIComponent(code)}/submit`); await refresh(); }
    catch (err) {
        if (err.status === 409 || err.status === 410) { await refresh(); return; }  // already submitted or ended
        submitted = false; $("submitBtn").disabled = false; handle(err);
        setTimeout(() => { if (!submitted) submit(); }, 5000);                        // keep trying; the server also closes at the deadline
    }
}

// ---------- results ----------
function renderResultsWaiting() {
    clearInterval(timerId);
    show("results");
    $("rHead").textContent = "Answers submitted";
    $("rSub").textContent = "Waiting for the others to finish…";
    $("rematchBtn").hidden = true;
    $("ranking").innerHTML = (ch.participants || []).map((p, i) =>
        `<li><span class="rank">${i + 1}</span><span class="name">${esc(p.name)}${p.id === ch.me.id ? " (you)" : ""}</span><span class="${p.finished ? "ok" : "muted"}">${p.finished ? "Finished" : "Playing"}</span></li>`).join("");
}
async function loadResults() {
    if (view === "results" && $("rematchBtn").dataset.done === code) return;
    try {
        const r = (await api.get(`/challenges/${encodeURIComponent(code)}/results`)).data;
        clearInterval(timerId); show("results");
        const meId = ch.me.id;
        const won = !r.tie && r.winner_id === meId;
        const winner = (r.ranking || []).find((x) => x.user_id === r.winner_id);
        $("rHead").textContent = r.tie ? "It's a tie!" : won ? "🏆 YOU WON!" : `${winner ? winner.name : "Someone"} won`;
        $("rSub").textContent = r.tie ? "Tied on score and time." : won ? "Great work. Challenge them again?" : "Better luck next round.";
        $("ranking").innerHTML = (r.ranking || []).map((x, i) => `
      <li><span class="rank">${i + 1}</span>
      <span class="name">${esc(x.name)}${x.user_id === meId ? " (you)" : ""}<br><small class="muted">${esc(x.correct)} correct · ${esc(x.wrong)} wrong · ${esc(fmt(x.time_used_seconds || 0))}</small></span>
      <span class="score">${Math.round(x.percent)}%</span></li>`).join("");
        $("rematchBtn").hidden = false; $("rematchBtn").dataset.done = code;
        disconnect();
    } catch (err) { handle(err); }
}
$("rematchBtn").addEventListener("click", async () => {
    $("rematchBtn").disabled = true;
    try { const res = await api.post(`/challenges/${encodeURIComponent(code)}/rematch`); $("rematchBtn").disabled = false; $("rematchBtn").dataset.done = ""; await enter(res.data.code); }
    catch (err) { $("rematchBtn").disabled = false; handle(err); }
});

// ---------- start up ----------
(async function init() {
    show("home");
    const pending = sessionStorage.getItem("swf_pending_code");
    const saved = sessionStorage.getItem(KEY);
    try {
        if (pending) { await joinCode(pending); return; }
        if (saved) await enter(saved);
    } catch (err) {
        sessionStorage.removeItem("swf_pending_code"); sessionStorage.removeItem(KEY);
        show("home"); handle(err);
    }
})();
window.addEventListener("beforeunload", disconnect);