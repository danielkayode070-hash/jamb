/*
  JAMB updates. Expected API (Bearer token):
  GET /jamb-updates?category=&q=&page=
      -> { data: [{ id, title, category, excerpt, published_at }],
           meta: { current_page, last_page, categories: ["Registration", "Exam dates", ...] } }
  GET /jamb-updates/{id}
      -> { data: { id, title, category, body (plain text, blank line between paragraphs), published_at } }
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");

const $ = (id) => document.getElementById(id);
const date = (d) => (d ? new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" }) : "");
let page = 1, lastPage = 1, loading = false, timer = null, catsLoaded = false;

function showAlert(t) { $("alert").innerHTML = t ? `<div class="alert alert-error">${esc(t)}</div>` : ""; }
function handle(err) {
    if (err.status === 401) return location.replace("login.html?next=updates.html");
    showAlert(err.status === 404 ? "Updates are not available yet. Please check back soon." : err.message);
}

// ---------- detail ----------
async function showDetail(id) {
    $("listView").hidden = true; $("detailView").hidden = false;
    try {
        const u = (await api.get(`/jamb-updates/${encodeURIComponent(id)}`)).data;
        $("dCat").textContent = u.category || "Update";
        $("dTitle").textContent = u.title;
        $("dDate").textContent = date(u.published_at);
        // Text only: split into paragraphs, never insert raw HTML from the server.
        $("dBody").innerHTML = String(u.body || "").split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
        api.track("jamb_update_viewed", { id: u.id });
    } catch (err) { handle(err); }
}

// ---------- list ----------
function params(p) {
    const u = new URLSearchParams();
    if ($("category").value) u.set("category", $("category").value);
    if ($("q").value.trim()) u.set("q", $("q").value.trim());
    u.set("page", p);
    return u.toString();
}
async function load(p) {
    if (loading) return;
    loading = true; showAlert("");
    if (p === 1) $("list").innerHTML = `<p class="muted">Loading updates…</p>`;
    try {
        const res = await api.get(`/jamb-updates?${params(p)}`);
        page = res.meta?.current_page ?? p; lastPage = res.meta?.last_page ?? p;
        if (!catsLoaded && res.meta?.categories?.length) {
            $("category").innerHTML = `<option value="">All categories</option>` + res.meta.categories.map((c) => `<option>${esc(c)}</option>`).join("");
            catsLoaded = true;
        }
        const html = (res.data ?? []).map((u) => `
      <a class="fc-item" href="updates.html?id=${encodeURIComponent(u.id)}">
        <span><span class="tag">${esc(u.category || "Update")}</span><small class="muted">${esc(date(u.published_at))}</small></span>
        <span class="fc-topic">${esc(u.title)}</span>
        <span class="fc-sum">${esc(u.excerpt || "")}</span>
      </a>`).join("");
        if (p === 1) $("list").innerHTML = html || `<div class="card"><p style="margin:0">No updates found.</p></div>`;
        else $("list").insertAdjacentHTML("beforeend", html);
        $("moreBtn").hidden = page >= lastPage;
    } catch (err) { if (p === 1) $("list").innerHTML = ""; handle(err); }
    finally { loading = false; }
}
$("category").addEventListener("change", () => load(1));
$("q").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => load(1), 350); });
$("filters").addEventListener("submit", (e) => { e.preventDefault(); load(1); });
$("moreBtn").addEventListener("click", () => load(page + 1));

const id = new URLSearchParams(location.search).get("id");
id ? showDetail(id) : load(1);