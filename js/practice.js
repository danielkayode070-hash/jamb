/*
  Practice mode. Expected API (Laravel, JSON, Bearer token):
  GET  /subjects                      -> { data: [{ id, name }] }
  GET  /subjects/{id}/topics          -> { data: [{ id, name }] }
  POST /practice/start                -> { data: { id, mode, questions: [{ id, text, options: [{ key, text }] }], answers: { [questionId]: "A" } } }
       body: { subject_id, topic_id|null, count, difficulty, mode }   mode: "instant" | "end"
  GET  /practice/{id}                 -> same shape as start (resume); 404 if finished/missing
  POST /practice/{id}/answer          -> body { question_id, choice }
       instant mode returns { data: { is_correct, correct_key, explanation } }; end mode returns { data: { saved: true } }
  POST /practice/{id}/submit          -> { data: { score, total, percent, review: [{ question_id, text, options, choice, correct_key, is_correct, explanation }] } }
  POST /questions/{id}/report         -> body { reason }
  Correct answers are never sent before they are revealed.
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");
api.track("page_view", { page: "practice" });

const $ = (id) => document.getElementById(id);
const COUNTS = [5, 10, 20, 30, 50];
const DIFFS = [["mixed", "Mixed"], ["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]];
const MODES = [["instant", "After each question"], ["end", "At the end"]];
const SESSION_KEY = "practice_session_id";

let session = null;   // { id, mode, questions, answers }
let revealed = {};    // questionId -> { is_correct, correct_key, explanation } (instant mode only)
let index = 0;
let busy = false;

// ---------- helpers ----------
function show(which) {
  ["setup", "session", "results"].forEach((s) => ($(s).hidden = s !== which));
  window.scrollTo({ top: 0 });
}
function showAlert(text, type = "error") {
  $("alert").innerHTML = text ? `<div class="alert alert-${type}">${esc(text)}</div>` : "";
}
function handle(err) {
  if (err.status === 401) return location.replace("login.html?next=practice.html");
  showAlert(err.status === 429 ? "You're going too fast. Wait a few seconds and try again." : err.message);
}
function pills(el, name, items, checked) {
  el.innerHTML = items.map(([v, label], i) =>
    `<label class="pill"><input type="radio" name="${name}" value="${esc(v)}" ${v === checked || (!checked && i === 0) ? "checked" : ""}><span>${esc(label)}</span></label>`
  ).join("");
}
const val = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;

// ---------- setup ----------
pills($("countGroup"), "count", COUNTS.map((n) => [String(n), String(n)]), "10");
pills($("diffGroup"), "difficulty", DIFFS);
pills($("modeGroup"), "mode", MODES);

async function loadSubjects() {
  try {
    const list = (await api.get("/subjects")).data ?? [];
    $("subject").innerHTML = list.length
      ? `<option value="">Choose a subject</option>` + list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")
      : `<option value="">No subjects available yet</option>`;
  } catch (err) {
    $("subject").innerHTML = `<option value="">Could not load subjects</option>`;
    handle(err);
  }
}

$("subject").addEventListener("change", async () => {
  const id = $("subject").value;
  const topic = $("topic");
  $("startBtn").disabled = !id;
  if (!id) { topic.disabled = true; topic.innerHTML = `<option value="">Choose a subject first</option>`; return; }
  topic.disabled = true;
  topic.innerHTML = `<option value="">Loading topics…</option>`;
  try {
    const list = (await api.get(`/subjects/${encodeURIComponent(id)}/topics`)).data ?? [];
    topic.innerHTML = `<option value="">All topics</option>` + list.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
    topic.disabled = false;
  } catch (err) {
    topic.innerHTML = `<option value="">Could not load topics</option>`;
    handle(err);
  }
});

$("setupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAlert("");
  const btn = $("startBtn");
  btn.disabled = true; btn.textContent = "Getting questions…";
  try {
    const res = await api.post("/practice/start", {
      subject_id: $("subject").value,
      topic_id: $("topic").value || null,
      count: Number(val("count")),
      difficulty: val("difficulty"),
      mode: val("mode"),
    });
    beginSession(res.data);
    api.track("practice_started");
  } catch (err) {
    handle(err);
  } finally {
    btn.disabled = !$("subject").value; btn.textContent = "Start practice";
  }
});

// ---------- session ----------
function beginSession(data) {
  if (!data?.questions?.length) { showAlert("No questions are available for that choice yet. Try another topic or difficulty."); return; }
  session = { id: data.id, mode: data.mode, questions: data.questions, answers: data.answers || {} };
  revealed = {};
  index = Math.max(0, session.questions.findIndex((q) => !session.answers[q.id]));
  sessionStorage.setItem(SESSION_KEY, session.id);
  show("session");
  renderQuestion();
}

function renderQuestion() {
  const q = session.questions[index];
  const total = session.questions.length;
  const chosen = session.answers[q.id];
  const info = revealed[q.id];
  const answered = Object.keys(session.answers).length;

  $("qCount").textContent = `Question ${index + 1} of ${total}`;
  $("answeredCount").textContent = `${answered} answered`;
  $("bar").style.width = `${(answered / total) * 100}%`;
  $("qText").textContent = q.text;

  $("qOpts").innerHTML = q.options.map((o) => {
    let cls = "opt";
    if (info) {
      if (o.key === info.correct_key) cls += " correct";
      else if (o.key === chosen) cls += " wrong";
    } else if (o.key === chosen) cls += " sel";
    return `<button class="${cls}" data-key="${esc(o.key)}" ${info ? "disabled" : ""}><b>${esc(o.key)}</b> ${esc(o.text)}</button>`;
  }).join("");

  const ex = $("qExplain");
  ex.hidden = !(info && info.explanation);
  if (!ex.hidden) ex.textContent = info.explanation;

  const last = index === total - 1;
  $("prevBtn").disabled = index === 0;
  $("nextBtn").hidden = last;
  $("submitBtn").hidden = !last;
}

$("qOpts").addEventListener("click", async (e) => {
  const btn = e.target.closest(".opt");
  if (!btn || busy) return;
  const q = session.questions[index];
  if (revealed[q.id]) return;           // locked after reveal
  const key = btn.dataset.key;
  const before = session.answers[q.id];
  session.answers[q.id] = key;
  busy = true;
  renderQuestion();
  try {
    const res = await api.post(`/practice/${encodeURIComponent(session.id)}/answer`, { question_id: q.id, choice: key });
    if (session.mode === "instant" && res.data?.correct_key) revealed[q.id] = res.data;
  } catch (err) {
    // roll back so the student isn't marked as answered when it didn't save
    if (before) session.answers[q.id] = before; else delete session.answers[q.id];
    handle(err);
  } finally {
    busy = false;
    renderQuestion();
  }
});

$("prevBtn").addEventListener("click", () => { if (index > 0) { index--; renderQuestion(); } });
$("nextBtn").addEventListener("click", () => { if (index < session.questions.length - 1) { index++; renderQuestion(); } });

$("submitBtn").addEventListener("click", async () => {
  const unanswered = session.questions.length - Object.keys(session.answers).length;
  if (unanswered && !confirm(`You have ${unanswered} unanswered question${unanswered > 1 ? "s" : ""}. Submit anyway?`)) return;
  const btn = $("submitBtn");
  btn.disabled = true; btn.textContent = "Submitting…";
  try {
    const res = await api.post(`/practice/${encodeURIComponent(session.id)}/submit`);
    sessionStorage.removeItem(SESSION_KEY);
    renderResults(res.data);
    api.track("practice_completed");
  } catch (err) {
    handle(err);
  } finally {
    btn.disabled = false; btn.textContent = "Submit";
  }
});

// ---------- results ----------
function renderResults(r) {
  $("rScore").textContent = `${r.score}/${r.total}`;
  $("rPercent").textContent = `${Math.round(r.percent)}% correct`;
  $("reviewList").innerHTML = (r.review || []).map((item, i) => `
    <div class="card review-item">
      <p class="muted" style="margin:0 0 .3rem">Question ${i + 1}</p>
      <p class="cbt-q">${esc(item.text)}</p>
      ${item.options.map((o) => {
        const cls = o.key === item.correct_key ? " correct" : (o.key === item.choice ? " wrong" : "");
        return `<div class="opt${cls}"><b>${esc(o.key)}</b> ${esc(o.text)}</div>`;
      }).join("")}
      ${item.choice ? "" : `<p class="muted">You skipped this question.</p>`}
      ${item.explanation ? `<div class="cbt-explain">${esc(item.explanation)}</div>` : ""}
      <button class="linkbtn" data-report="${esc(item.question_id)}">Report a problem with this question</button>
    </div>`).join("");
  show("results");
}

$("reviewList").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-report]");
  if (!btn) return;
  const reason = prompt("What is wrong with this question? (wrong answer, unclear, duplicate…)");
  if (!reason || !reason.trim()) return;
  btn.disabled = true;
  try {
    await api.post(`/questions/${encodeURIComponent(btn.dataset.report)}/report`, { reason: reason.trim().slice(0, 500) });
    btn.textContent = "Thanks, we'll check it.";
  } catch (err) {
    btn.disabled = false;
    handle(err);
  }
});

$("againBtn").addEventListener("click", () => { session = null; show("setup"); });

// Dashboard "topics to study next" links open Practice with a subject and topic already chosen.
async function preselect() {
  const p = new URLSearchParams(location.search);
  const s = p.get("subject_id"), t = p.get("topic_id");
  if (!s || ![...$("subject").options].some((o) => o.value === s)) return;
  $("subject").value = s;
  $("subject").dispatchEvent(new Event("change"));
  if (!t) return;
  for (let i = 0; i < 20; i++) {              // wait for the topics to load (about 4 seconds at most)
    await new Promise((r) => setTimeout(r, 200));
    if (!$("topic").disabled) { $("topic").value = t; break; }
  }
}

// ---------- start up: resume an unfinished session if there is one ----------
(async function init() {
  show("setup");
  loadSubjects().then(preselect);
  const id = sessionStorage.getItem(SESSION_KEY);
  if (!id) return;
  try {
    const res = await api.get(`/practice/${encodeURIComponent(id)}`);
    beginSession(res.data);
  } catch {
    sessionStorage.removeItem(SESSION_KEY); // finished, expired or missing
  }
})();