/*
  Student dashboard. Expected API (Bearer token):
  GET /me         -> { data: { name, target_year, ... } }                      (already built)
  GET /dashboard  -> { data: {
        streak, attempted, correct, average_score (0-100), rank (number|null),
        subject_progress: [{ subject_id, subject, percent, attempted }],
        recommended:      [{ subject_id, topic_id, topic, subject, accuracy }],
        recent:           [{ type: "practice"|"cbt"|"challenge", title, percent, at }],
        updates:          [{ id, title, category, published_at }] } }
  If /dashboard is not available yet (404) the page still shows the greeting and quick actions.
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");
api.track("page_view", { page: "dashboard" });

const $ = (id) => document.getElementById(id);
const TYPE = { practice: "Practice", cbt: "CBT", challenge: "Challenge" };
const date = (d) => (d ? new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "");

function showAlert(text) { $("alert").innerHTML = text ? `<div class="alert alert-error">${esc(text)}</div>` : ""; }

function renderStats(d) {
    $("sStreak").textContent = d.streak ?? 0;
    $("sAttempted").textContent = d.attempted ?? 0;
    $("sAverage").textContent = `${Math.round(d.average_score ?? 0)}%`;
    $("sRank").textContent = d.rank ? `#${d.rank}` : "-";
    $("stats").hidden = false;
}

function renderProgress(list, attempted) {
    $("progress").hidden = false;
    $("progressList").innerHTML = list?.length
        ? list.map((s) => `
        <div style="margin-bottom:1rem">
          <div class="qmeta"><span>${esc(s.subject)}</span><span>${Math.round(s.percent)}%</span></div>
          <div class="progress"><i style="width:${Math.min(100, Math.round(s.percent))}%"></i></div>
        </div>`).join("")
        : `<p style="margin:0">${attempted ? "No subject data yet." : "Answer some practice questions and your progress by subject will show here."}</p>`;
}

function renderRecommended(list) {
    if (!list?.length) return;
    $("recommended").hidden = false;
    $("recList").innerHTML = list.map((t) => `
    <a class="fc-item" href="practice.html?subject_id=${encodeURIComponent(t.subject_id)}&topic_id=${encodeURIComponent(t.topic_id)}">
      <span class="fc-topic">${esc(t.topic)}</span>
      <span class="muted">${esc(t.subject)}</span>
      <span class="fc-sum">You scored ${Math.round(t.accuracy)}% here. Practise it again.</span>
    </a>`).join("");
}

function renderRecent(list) {
    if (!list?.length) return;
    $("recent").hidden = false;
    $("recentList").innerHTML = list.map((r) => `
    <li>
      <span class="name">${esc(r.title)}<br><small class="muted">${esc(TYPE[r.type] || "Result")} · ${esc(date(r.at))}</small></span>
      <span class="score">${Math.round(r.percent)}%</span>
    </li>`).join("");
}

function renderUpdates(list) {
    if (!list?.length) return;
    $("updatesBox").hidden = false;
    $("updatesList").innerHTML = list.slice(0, 3).map((u) => `
    <a class="card update" href="updates.html?id=${encodeURIComponent(u.id)}">
      <span class="tag">${esc(u.category || "Update")}</span>
      <h3 style="margin-top:.6rem">${esc(u.title)}</h3>
      <small>${esc(date(u.published_at))}</small>
    </a>`).join("");
}

(async function init() {
    const [me, dash] = await Promise.allSettled([api.get("/me"), api.get("/dashboard")]);

    if (me.status === "fulfilled") {
        const u = me.value.data;
        $("dHello").textContent = `Welcome, ${String(u.name).split(" ")[0]}`;
        if (u.target_year) { $("dYear").textContent = `Preparing for UTME ${u.target_year}`; $("dYear").hidden = false; }
    } else if (me.reason?.status === 401) {
        return location.replace("login.html?next=dashboard.html");
    }

    if (dash.status === "fulfilled") {
        const d = dash.value.data || {};
        renderStats(d);
        renderProgress(d.subject_progress, d.attempted);
        renderRecommended(d.recommended);
        renderRecent(d.recent);
        renderUpdates(d.updates);
    } else if (dash.reason?.status !== 404) {
        // 404 means the stats endpoint is not built yet, so stay quiet. Anything else is worth telling the student.
        showAlert(dash.reason?.message || "We could not load your stats. Try again shortly.");
    }
})();