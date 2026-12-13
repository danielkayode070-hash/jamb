/*
  Flashcards (revision study cards). Expected API:
  GET  /subjects                         -> { data: [{ id, name }] }
  GET  /subjects/{id}/topics             -> { data: [{ id, name }] }
  GET  /flashcards?subject_id=&topic_id=&q=&page=
       -> { data: [<card>], meta: { current_page, last_page } }
  <card> = { id, topic, subject, summary,
             key_points: [string], definitions: [{ term, meaning }], formulas: [string],
             examples: [string], remember: [string], studied: boolean }
  GET  /flashcards/progress?subject_id=  -> { data: { total, studied } }
  POST /flashcards/{id}/studied          -> body { studied: true|false }
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");

const $ = (id) => document.getElementById(id);
let cards = [];       // loaded so far
let page = 1, lastPage = 1;
let current = -1;     // index in cards when studying
let loading = false;
let searchTimer = null;

function showAlert(text) { $("alert").innerHTML = text ? `<div class="alert alert-error">${esc(text)}</div>` : ""; }
function handle(err) {
    if (err.status === 401) return location.replace("login.html?next=flashcards.html");
    showAlert(err.message);
}
const params = (p) => {
    const u = new URLSearchParams();
    if ($("subject").value) u.set("subject_id", $("subject").value);
    if ($("topic").value) u.set("topic_id", $("topic").value);
    if ($("q").value.trim()) u.set("q", $("q").value.trim());
    u.set("page", p);
    return u.toString();
};

// ---------- filters ----------
async function loadSubjects() {
    try {
        const list = (await api.get("/subjects")).data ?? [];
        $("subject").innerHTML = `<option value="">All subjects</option>` + list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    } catch (err) { handle(err); }
}
$("subject").addEventListener("change", async () => {
    const id = $("subject").value;
    $("topic").innerHTML = `<option value="">All topics</option>`;
    $("topic").disabled = true;
    if (id) {
        try {
            const list = (await api.get(`/subjects/${encodeURIComponent(id)}/topics`)).data ?? [];
            $("topic").innerHTML = `<option value="">All topics</option>` + list.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
            $("topic").disabled = false;
        } catch (err) { handle(err); }
    }
    reload();
});
$("topic").addEventListener("change", reload);
$("q").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(reload, 350); });
$("filters").addEventListener("submit", (e) => { e.preventDefault(); reload(); });

// ---------- list ----------
async function reload() {
    cards = []; page = 1; lastPage = 1;
    $("list").innerHTML = `<p class="muted">Loading flashcards…</p>`;
    loadProgress();
    await loadPage(1);
}

async function loadPage(p) {
    if (loading) return;
    loading = true;
    showAlert("");
    try {
        const res = await api.get(`/flashcards?${params(p)}`);
        cards = p === 1 ? (res.data ?? []) : cards.concat(res.data ?? []);
        page = res.meta?.current_page ?? p;
        lastPage = res.meta?.last_page ?? p;
        renderList();
    } catch (err) {
        $("list").innerHTML = "";
        handle(err);
    } finally { loading = false; }
}

function renderList() {
    if (!cards.length) {
        $("list").innerHTML = `<div class="card"><p style="margin:0">No flashcards found. Try another subject, topic or search word.</p></div>`;
    } else {
        $("list").innerHTML = cards.map((c, i) => `
      <button class="fc-item${c.studied ? " is-done" : ""}" data-i="${i}">
        <span class="fc-topic">${esc(c.topic)}</span>
        <span class="muted">${esc(c.subject)}</span>
        <span class="fc-sum">${esc(c.summary)}</span>
        ${c.studied ? `<span class="tag" style="background:var(--green-t);color:var(--green)">Studied</span>` : ""}
      </button>`).join("");
    }
    $("moreBtn").hidden = page >= lastPage;
}
$("moreBtn").addEventListener("click", () => loadPage(page + 1));
$("list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (b) openCard(Number(b.dataset.i));
});

async function loadProgress() {
    try {
        const u = $("subject").value ? `?subject_id=${encodeURIComponent($("subject").value)}` : "";
        const { total, studied } = (await api.get(`/flashcards/progress${u}`)).data;
        $("progressBox").hidden = false;
        $("progLabel").textContent = $("subject").value ? "Progress in this subject" : "Overall progress";
        $("progNums").textContent = `${studied} of ${total} studied`;
        $("progBar").style.width = total ? `${(studied / total) * 100}%` : "0";
    } catch { $("progressBox").hidden = true; }
}

// ---------- study view ----------
const section = (title, body) => body ? `<h3 class="fc-h">${title}</h3>${body}` : "";
const bullets = (arr) => arr?.length ? `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";

function openCard(i) {
    current = i;
    const c = cards[i];
    $("browse").hidden = true; $("study").hidden = false;
    window.scrollTo({ top: 0 });
    $("studyPos").textContent = `${i + 1} of ${cards.length}${page < lastPage ? "+" : ""}`;
    $("fcCard").innerHTML = `
    <p class="muted" style="margin:0">${esc(c.subject)}</p>
    <h2 style="margin-bottom:.8rem">${esc(c.topic)}</h2>
    ${section("Summary", `<p>${esc(c.summary)}</p>`)}
    ${section("Key points", bullets(c.key_points))}
    ${section("Definitions", c.definitions?.length ? `<dl>${c.definitions.map((d) => `<dt>${esc(d.term)}</dt><dd>${esc(d.meaning)}</dd>`).join("")}</dl>` : "")}
    ${section("Formulas", c.formulas?.length ? c.formulas.map((f) => `<p class="fc-formula">${esc(f)}</p>`).join("") : "")}
    ${section("Examples", c.examples?.length ? c.examples.map((x) => `<pre class="fc-example">${esc(x)}</pre>`).join("") : "")}
    ${c.remember?.length ? `<div class="cbt-explain"><strong>Remember</strong>${bullets(c.remember)}</div>` : ""}`;
    $("prevBtn").disabled = i === 0;
    $("nextBtn").disabled = i >= cards.length - 1 && page >= lastPage;
    paintStudied();
    api.track("flashcard_viewed", { id: c.id });
}
function paintStudied() {
    const c = cards[current];
    $("studiedBtn").textContent = c.studied ? "Studied. Tap to undo" : "Mark as studied";
    $("studiedBtn").classList.toggle("btn-sun", !c.studied);
    $("studiedBtn").classList.toggle("btn-ghost", c.studied);
}

$("studiedBtn").addEventListener("click", async () => {
    const c = cards[current];
    const next = !c.studied;
    c.studied = next; paintStudied();
    try {
        await api.post(`/flashcards/${encodeURIComponent(c.id)}/studied`, { studied: next });
    } catch (err) {
        c.studied = !next; paintStudied(); handle(err);
    }
});
$("prevBtn").addEventListener("click", () => { if (current > 0) openCard(current - 1); });
$("nextBtn").addEventListener("click", async () => {
    if (current < cards.length - 1) return openCard(current + 1);
    if (page < lastPage) { await loadPage(page + 1); if (current < cards.length - 1) openCard(current + 1); }
});
$("backBtn").addEventListener("click", () => {
    $("study").hidden = true; $("browse").hidden = false;
    renderList(); loadProgress();
});

loadSubjects();
reload();