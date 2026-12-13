/*
  My progress. Expected API (Bearer token):
  GET /progress -> { data: {
      summary:  { attempted, correct, accuracy, average_score, streak, rank, exams_completed, practice_sessions,
                  flashcards_studied, flashcards_total },
      subjects: [{ subject_id, subject, attempted, correct, accuracy,
                   topics: [{ topic_id, topic, attempted, correct, accuracy }] }],
      weak:     [{ subject_id, subject, topic_id, topic, attempted, correct, accuracy }],
      strong:   [same shape],
      exams:    [{ id, title, correct, total, percent, at }],
      practice: [{ id, title, correct, total, percent, at }] } }
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");
api.track("page_view", { page: "progress" });

const $ = (id) => document.getElementById(id);
const date = (d) => (d ? new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "");
const bar = (pct) => `<div class="progress"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;

function showAlert(text) { $("alert").innerHTML = text ? `<div class="alert alert-error">${esc(text)}</div>` : ""; }

function topicLink(t) {
    return `practice.html?subject_id=${encodeURIComponent(t.subject_id)}&topic_id=${encodeURIComponent(t.topic_id)}`;
}

function historyRows(list) {
    return list.map((r) => `
    <li>
      <span class="name">${esc(r.title)}<br><small class="muted">${esc(r.correct)} of ${esc(r.total)} correct · ${esc(date(r.at))}</small></span>
      <span class="score">${esc(r.percent)}%</span>
    </li>`).join("");
}

function render(d) {
    const s = d.summary;
    if (!s.attempted && !s.flashcards_studied) { $("empty").hidden = false; return; }
    $("content").hidden = false;

    $("pAnswered").textContent = s.attempted;
    $("pAccuracy").textContent = `${s.accuracy}%`;
    $("pAverage").textContent = `${s.average_score}%`;
    $("pStreak").textContent = s.streak;

    $("pCards").textContent = `${s.flashcards_studied} of ${s.flashcards_total}`;
    $("pCardsBar").style.width = s.flashcards_total ? `${(s.flashcards_studied / s.flashcards_total) * 100}%` : "0";

    $("subjectList").innerHTML = d.subjects.length ? d.subjects.map((sub) => `
    <details class="card" style="margin-bottom:.7rem">
      <summary style="cursor:pointer;list-style:none">
        <div class="qmeta"><span>${esc(sub.subject)}</span><span>${esc(sub.accuracy)}%</span></div>
        ${bar(sub.accuracy)}
        <small class="muted">${esc(sub.correct)} of ${esc(sub.attempted)} correct · tap to see topics</small>
      </summary>
      <div style="margin-top:.9rem">
        ${sub.topics.map((t) => `
          <div style="margin-bottom:.8rem">
            <div class="qmeta" style="font-weight:600"><span>${esc(t.topic)}</span><span>${esc(t.accuracy)}%</span></div>
            ${bar(t.accuracy)}
            <small class="muted">${esc(t.correct)} of ${esc(t.attempted)} correct</small>
          </div>`).join("")}
      </div>
    </details>`).join("") : `<div class="card"><p style="margin:0">No subject results yet.</p></div>`;

    if (d.weak.length) {
        $("weakBox").hidden = false;
        $("weakList").innerHTML = d.weak.map((t) => `
      <a class="fc-item" href="${topicLink(t)}">
        <span class="fc-topic">${esc(t.topic)}</span>
        <span class="muted">${esc(t.subject)}</span>
        <span class="fc-sum">${esc(t.accuracy)}% correct over ${esc(t.attempted)} answers. Practise this topic.</span>
      </a>`).join("");
    }

    if (d.strong.length) {
        $("strongBox").hidden = false;
        $("strongList").innerHTML = d.strong.map((t) => `
      <li><span class="name">${esc(t.topic)}<br><small class="muted">${esc(t.subject)}</small></span><span class="score">${esc(t.accuracy)}%</span></li>`).join("");
    }

    if (d.exams.length) { $("examBox").hidden = false; $("examList").innerHTML = historyRows(d.exams); }
    if (d.practice.length) { $("practiceBox").hidden = false; $("practiceList").innerHTML = historyRows(d.practice); }
}

(async function init() {
    try {
        render((await api.get("/progress")).data);
    } catch (err) {
        if (err.status === 401) return location.replace("login.html?next=progress.html");
        showAlert(err.status === 404
            ? "Progress is not available yet. Please check back soon."
            : err.message);
    }
})();