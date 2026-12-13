/*
  CBT exam. The server owns the clock, grading and answer key. Expected API:
  GET  /subjects                           -> { data: [{ id, name }] }
  GET  /exams/active                       -> { data: null | <attempt> }   (resume after refresh)
  POST /exams/start                        -> { data: <attempt> }
       body: { subject_ids: [..], questions_per_subject }
  <attempt> = { id, ends_at (ISO), server_now (ISO), duration_seconds,
                subjects: [{ id, name }],
                questions: [{ id, subject_id, text, options: [{ key, text }] }],
                answers: { [questionId]: "A" }, flagged: [questionId] }
  POST /exams/attempts/{id}/answer         -> body { question_id, choice }
  POST /exams/attempts/{id}/flag           -> body { question_id, flagged }
  POST /exams/attempts/{id}/submit         -> { data: { score, total, percent, time_used_seconds,
                                                per_subject: [{ name, score, total }] } }
  Errors: 409/410 when the exam has already ended or been submitted (the page then fetches the result).
  Correct answers are never sent to the browser.
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");
api.track("page_view", { page: "cbt" });

const $ = (id) => document.getElementById(id);
const COUNTS = [10, 20, 40];
const MAX_SUBJECTS = 4;

let attempt = null;       // current exam
let answers = {};         // questionId -> key
let flagged = new Set();
let clockOffset = 0;      // server time minus browser time (ms)
let endsAt = 0;           // server end time (ms)
let timerId = null;
let subjectId = null;     // current subject tab
let pos = 0;              // position inside the current subject
let submitting = false;
let busy = false;

// ---------- helpers ----------
function show(which) {
    ["setup", "instructions", "exam", "results"].forEach((s) => ($(s).hidden = s !== which));
    window.scrollTo({ top: 0 });
}
function showAlert(text, type = "error") {
    $("alert").innerHTML = text ? `<div class="alert alert-${type}">${esc(text)}</div>` : "";
}
function handle(err) {
    if (err.status === 401) return location.replace("login.html?next=cbt.html");
    showAlert(err.status === 429 ? "You're going too fast. Wait a few seconds and try again." : err.message);
}
const fmt = (s) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = String(m).padStart(2, "0"), ss = String(sec).padStart(2, "0");
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};
const subjectQuestions = () => attempt.questions.filter((q) => String(q.subject_id) === String(subjectId));

// ---------- setup ----------
$("countGroup").innerHTML = COUNTS.map((n, i) =>
    `<label class="pill"><input type="radio" name="count" value="${n}" ${i === 0 ? "checked" : ""}><span>${n}</span></label>`).join("");

async function loadSubjects() {
    try {
        const list = (await api.get("/subjects")).data ?? [];
        $("subjectGroup").innerHTML = list.length
            ? list.map((s) => `<label class="pill"><input type="checkbox" name="subject" value="${esc(s.id)}"><span>${esc(s.name)}</span></label>`).join("")
            : `<span class="muted">No subjects available yet.</span>`;
    } catch (err) {
        $("subjectGroup").innerHTML = `<span class="muted">Could not load subjects.</span>`;
        handle(err);
    }
}
$("subjectGroup").addEventListener("change", (e) => {
    const picked = [...document.querySelectorAll('input[name="subject"]:checked')];
    if (picked.length > MAX_SUBJECTS) {
        e.target.checked = false;
        $("subErr").textContent = `You can choose at most ${MAX_SUBJECTS} subjects.`;
    } else {
        $("subErr").textContent = "";
    }
    $("toInstructions").disabled = document.querySelectorAll('input[name="subject"]:checked').length === 0;
});
$("setupForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const n = Number(document.querySelector('input[name="count"]:checked').value);
    const subs = document.querySelectorAll('input[name="subject"]:checked').length;
    $("insTime").textContent = `a fixed time (set by the server for ${subs * n} questions)`;
    show("instructions");
});
$("backBtn").addEventListener("click", () => show("setup"));

$("startExam").addEventListener("click", async () => {
    showAlert("");
    const btn = $("startExam");
    btn.disabled = true; btn.textContent = "Starting…";
    try {
        const res = await api.post("/exams/start", {
            subject_ids: [...document.querySelectorAll('input[name="subject"]:checked')].map((i) => i.value),
            questions_per_subject: Number(document.querySelector('input[name="count"]:checked').value),
        });
        beginExam(res.data);
        api.track("cbt_started");
    } catch (err) {
        handle(err);
    } finally {
        btn.disabled = false; btn.textContent = "I understand, start exam";
    }
});

// ---------- exam ----------
function beginExam(data) {
    if (!data?.questions?.length) { showAlert("No questions are available for those subjects yet."); show("setup"); return; }
    attempt = data;
    answers = { ...(data.answers || {}) };
    flagged = new Set((data.flagged || []).map(String));
    clockOffset = new Date(data.server_now).getTime() - Date.now();
    endsAt = new Date(data.ends_at).getTime();
    subjectId = data.subjects[0].id;
    pos = 0;
    show("exam");
    renderTabs();
    renderQuestion();
    clearInterval(timerId);
    timerId = setInterval(tick, 1000);
    tick();
}

function remainingSeconds() {
    return Math.max(0, Math.ceil((endsAt - (Date.now() + clockOffset)) / 1000));
}
function tick() {
    const left = remainingSeconds();
    const el = $("timer");
    el.textContent = fmt(left);
    el.classList.toggle("low", left <= 300);
    if (left <= 0 && !submitting) {
        clearInterval(timerId);
        showAlert("Time is up. Submitting your exam…", "ok");
        submitExam(true);
    }
}

function renderTabs() {
    $("subjectTabs").innerHTML = attempt.subjects.map((s) =>
        `<button role="tab" class="tab" data-id="${esc(s.id)}" aria-selected="${String(s.id) === String(subjectId)}">${esc(s.name)}</button>`).join("");
}
$("subjectTabs").addEventListener("click", (e) => {
    const t = e.target.closest(".tab");
    if (!t) return;
    subjectId = t.dataset.id; pos = 0;
    renderTabs(); renderQuestion();
});

function renderQuestion() {
    const list = subjectQuestions();
    const q = list[pos];
    const chosen = answers[q.id];
    $("qCount").textContent = `Question ${pos + 1} of ${list.length}`;
    $("qText").textContent = q.text;
    $("qOpts").innerHTML = q.options.map((o) =>
        `<button class="opt${o.key === chosen ? " sel" : ""}" data-key="${esc(o.key)}"><b>${esc(o.key)}</b> ${esc(o.text)}</button>`).join("");
    $("flagBox").checked = flagged.has(String(q.id));
    $("prevBtn").disabled = pos === 0;
    $("nextBtn").disabled = pos === list.length - 1;

    $("qPal").innerHTML = list.map((item, i) => {
        let cls = "pal";
        if (flagged.has(String(item.id))) cls += " flag";
        else if (answers[item.id]) cls += " done";
        if (i === pos) cls += " now";
        return `<button class="${cls}" data-i="${i}" aria-label="Question ${i + 1}">${i + 1}</button>`;
    }).join("");
    $("ansTotal").textContent = Object.keys(answers).length;
    $("qTotal").textContent = attempt.questions.length;
}

$("qPal").addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (b) { pos = Number(b.dataset.i); renderQuestion(); }
});
$("prevBtn").addEventListener("click", () => { if (pos > 0) { pos--; renderQuestion(); } });
$("nextBtn").addEventListener("click", () => { if (pos < subjectQuestions().length - 1) { pos++; renderQuestion(); } });

$("qOpts").addEventListener("click", async (e) => {
    const btn = e.target.closest(".opt");
    if (!btn || busy || submitting) return;
    const q = subjectQuestions()[pos];
    const before = answers[q.id];
    answers[q.id] = btn.dataset.key;
    renderQuestion();
    busy = true;
    try {
        await api.post(`/exams/attempts/${encodeURIComponent(attempt.id)}/answer`, { question_id: q.id, choice: btn.dataset.key });
    } catch (err) {
        if (before) answers[q.id] = before; else delete answers[q.id];   // not saved, so undo
        handleExamError(err);
    } finally {
        busy = false; renderQuestion();
    }
});

$("flagBox").addEventListener("change", async (e) => {
    const q = subjectQuestions()[pos];
    const on = e.target.checked;
    on ? flagged.add(String(q.id)) : flagged.delete(String(q.id));
    renderQuestion();
    try {
        await api.post(`/exams/attempts/${encodeURIComponent(attempt.id)}/flag`, { question_id: q.id, flagged: on });
    } catch (err) {
        on ? flagged.delete(String(q.id)) : flagged.add(String(q.id));
        renderQuestion();
        handleExamError(err);
    }
});

function handleExamError(err) {
    if (err.status === 409 || err.status === 410) { submitExam(true); return; } // exam already ended
    handle(err);
}

$("submitBtn").addEventListener("click", () => {
    const left = attempt.questions.length - Object.keys(answers).length;
    const msg = left
        ? `You have ${left} unanswered question${left > 1 ? "s" : ""}. Submit your exam now?`
        : "Submit your exam now? You cannot change answers afterwards.";
    if (confirm(msg)) submitExam(false);
});

async function submitExam(auto) {
    if (submitting && !auto) return;
    submitting = true;
    clearInterval(timerId);
    $("submitBtn").disabled = true; $("submitBtn").textContent = "Submitting…";
    try {
        const res = await api.post(`/exams/attempts/${encodeURIComponent(attempt.id)}/submit`);
        renderResults(res.data);
        api.track("cbt_completed");
    } catch (err) {
        if (err.status === 401) return handle(err);
        showAlert("We could not confirm your submission. Check your internet. We will keep trying.");
        setTimeout(() => { submitting = false; submitExam(true); }, 5000);   // the server also auto-submits at the deadline
    }
}

// ---------- results ----------
function renderResults(r) {
    $("rScore").textContent = `${r.score}/${r.total}`;
    $("rPercent").textContent = `${Math.round(r.percent)}% correct`;
    $("rTime").textContent = r.time_used_seconds != null ? `Time used: ${fmt(r.time_used_seconds)}` : "";
    $("rSubjects").innerHTML = (r.per_subject || []).map((s) => {
        const pct = s.total ? Math.round((s.score / s.total) * 100) : 0;
        return `<div style="margin-bottom:1rem"><div class="qmeta"><span>${esc(s.name)}</span><span>${esc(s.score)}/${esc(s.total)} (${pct}%)</span></div>
      <div class="progress"><i style="width:${pct}%"></i></div></div>`;
    }).join("");
    showAlert("");
    show("results");
    loadReview(attempt.id);
}
// ---------- review after submitting (answers are only revealed once the exam is over) ----------
let reviewItems = [];
let reviewFilter = "wrong";

async function loadReview(id) {
    $("reviewBox").hidden = true;
    try {
        reviewItems = (await api.get(`/exams/attempts/${encodeURIComponent(id)}/review`)).data ?? [];
    } catch { return; }   // the score above still shows if the review is not available
    if (!reviewItems.length) return;
    reviewFilter = reviewItems.some((q) => !q.is_correct) ? "wrong" : "all";
    $("reviewBox").hidden = false;
    paintReview();
}

function paintReview() {
    const wrong = reviewItems.filter((q) => !q.is_correct).length;
    $("reviewTabs").innerHTML =
        `<button class="tab" data-f="wrong" aria-selected="${reviewFilter === "wrong"}">Wrong or skipped (${wrong})</button>` +
        `<button class="tab" data-f="all" aria-selected="${reviewFilter === "all"}">All (${reviewItems.length})</button>`;

    const list = reviewFilter === "wrong" ? reviewItems.filter((q) => !q.is_correct) : reviewItems;
    $("reviewList").innerHTML = list.length ? list.map((q) => `
    <div class="card review-item">
      <p class="muted" style="margin:0 0 .3rem">${esc(q.subject)} · Question ${esc(q.position)}</p>
      ${q.passage ? `<div class="cbt-explain" style="margin:0 0 .6rem;white-space:pre-wrap">${esc(q.passage)}</div>` : ""}
      <p class="cbt-q">${esc(q.text)}</p>
      ${q.options.map((o) => {
        const cls = o.key === q.correct_key ? " correct" : (o.key === q.choice ? " wrong" : "");
        return `<div class="opt${cls}"><b>${esc(o.key)}</b> ${esc(o.text)}</div>`;
    }).join("")}
      ${q.choice ? "" : `<p class="muted">You skipped this question.</p>`}
      ${q.explanation ? `<div class="cbt-explain"><strong>Explanation:</strong> ${esc(q.explanation)}</div>` : ""}
    </div>`).join("")
        : `<div class="card"><p style="margin:0">You got every question right. Well done!</p></div>`;
}

$("reviewTabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-f]");
    if (t) { reviewFilter = t.dataset.f; paintReview(); }
});

$("againBtn").addEventListener("click", () => { attempt = null; submitting = false; $("submitBtn").disabled = false; $("submitBtn").textContent = "Submit exam"; show("setup"); });

// ---------- start up: resume an exam in progress ----------
(async function init() {
    show("setup");
    loadSubjects();
    try {
        const res = await api.get("/exams/active");
        if (res.data) beginExam(res.data);
    } catch (err) {
        if (err.status === 401) handle(err);   // otherwise just show the setup screen
    }
})();