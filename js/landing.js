import { api, auth, applySiteSettings, esc } from "./api.js";

applySiteSettings();
api.track("page_view", { page: "home" });
document.getElementById("year").textContent = new Date().getFullYear();

// Mobile menu
const toggle = document.getElementById("navToggle");
const links = document.getElementById("navLinks");
toggle.addEventListener("click", () => {
    const open = links.classList.toggle("open");
    toggle.setAttribute("aria-expanded", open);
});
links.addEventListener("click", (e) => e.target.closest("a") && links.classList.remove("open"));

// Logged-in students go straight to the feature; guests are sent to register.
//
// The href swap below still happens (so right-click / "open in new tab" and any
// delay before the click both work correctly), but we no longer rely on it having
// finished by the time the user clicks: a click handler checks auth.isLoggedIn()
// synchronously (just localStorage, no network wait) and redirects immediately.
// This avoids a race where a fast click on a slow connection follows the original
// register.html href because the async /me check hadn't resolved yet.
document.querySelectorAll("[data-guard]").forEach((a) => {
    a.addEventListener("click", (e) => {
        if (auth.isLoggedIn()) {
            e.preventDefault();
            location.href = a.dataset.guard;
        }
        // else: not logged in, let the default href (register.html?next=...) proceed.
    });
});

// Check the saved login, so an old login never sends anyone to a page that bounces
// them back. This also rewrites the hrefs (belt-and-braces alongside the click
// handler above) and updates the rest of the nav for a logged-in visitor.
if (auth.isLoggedIn()) {
    api.get("/me").then(() => {
        document.querySelectorAll("[data-guard]").forEach((a) => (a.href = a.dataset.guard));
        const login = document.querySelector('a[href="login.html"]');
        if (login) { login.textContent = "Dashboard"; login.href = "dashboard.html"; }
        const reg = document.querySelector('.nav-links a[href="register.html"]');
        if (reg) reg.hidden = true;
    }).catch(() => {
        // Saved token is no longer valid server-side. Clear it so isLoggedIn()
        // reflects reality and the click handler above correctly falls through
        // to the normal register.html flow instead of bouncing the user later.
        auth.logout();
    });
}

// ---- Sample CBT question (decorative demo, no real exam data) ----
const palette = document.getElementById("demoPalette");
for (let i = 1; i <= 20; i++) {
    const d = document.createElement("div");
    d.className = "pal" + (i < 7 ? " done" : i === 7 ? " now" : i === 4 ? " flag" : "");
    if (i === 4) d.className = "pal flag";
    d.textContent = i;
    palette.appendChild(d);
}
const opts = document.getElementById("demoOpts");
opts.addEventListener("click", (e) => {
    const btn = e.target.closest(".opt");
    if (!btn || opts.dataset.done) return;
    opts.dataset.done = "1";
    const right = opts.querySelector('[data-k="B"]');
    right.classList.add("correct");
    if (btn !== right) btn.classList.add("wrong");
    document.getElementById("demoExplain").hidden = false;
    palette.children[6].className = "pal done now";
});
let secs = 34 * 60 + 12;
const timer = document.getElementById("demoTimer");
setInterval(() => {
    secs = secs > 0 ? secs - 1 : 0;
    timer.textContent = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
}, 1000);

// ---- Subjects from API (section stays hidden if none) ----
api.get("/subjects").then((res) => {
    const list = res.data ?? res;
    if (!Array.isArray(list) || !list.length) return;
    document.getElementById("subjectChips").innerHTML =
        list.map((s) => `<span class="chip">${esc(s.name)}</span>`).join("");
    document.getElementById("subjects").hidden = false;
}).catch(() => { });

// ---- Latest JAMB updates from API (section stays hidden if none) ----
api.get("/jamb-updates?limit=3").then((res) => {
    const list = res.data ?? res;
    if (!Array.isArray(list) || !list.length) return;
    document.getElementById("updatesList").innerHTML = list.map((u) => `
    <a class="card update" href="updates.html?id=${encodeURIComponent(u.id)}">
      <span class="tag">${esc(u.category || "Update")}</span>
      <h3 style="margin-top:.6rem">${esc(u.title)}</h3>
      <small>${esc(u.published_at ? new Date(u.published_at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "")}</small>
    </a>`).join("");
    document.getElementById("updates").hidden = false;
    document.getElementById("navUpdates").hidden = false;
}).catch(() => { });