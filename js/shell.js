import { auth, applySiteSettings } from "./api.js";

// [page, label, short label for the phone tab bar]
const LINKS = [
    ["dashboard.html", "Home", "Home"],
    ["practice.html", "Practice", "Practice"],
    ["cbt.html", "CBT", "CBT"],
    ["flashcards.html", "Flashcards", "Cards"],
    ["study-with-friends.html", "Friends", "Friends"],
];

// Call first on every logged-in page. Returns false (and redirects) if not logged in.
export function mountAppNav() {
    const here = location.pathname.split("/").pop() || "index.html";
    if (!auth.isLoggedIn()) {
        location.replace(`login.html?next=${encodeURIComponent(here)}`);
        return false;
    }
    const isAdmin = (localStorage.getItem("jamb_role") || "student") !== "student";
    const current = (href) => (href === here ? ' aria-current="page"' : "");

    const header = document.getElementById("appHeader");
    header.className = "nav";
    header.innerHTML = `
    <div class="wrap nav-in">
      <a href="dashboard.html" class="brand"><span data-logo class="brand-mark" aria-hidden="true">J</span><span data-site-name>JAMB Prep</span></a>
      <nav class="app-links" aria-label="Main">
        ${LINKS.map(([h, t]) => `<a href="${h}"${current(h)}>${t}</a>`).join("")}
      </nav>
      <span class="nav-actions"><a class="btn btn-ghost nav-profile" href="profile.html" style="min-height:40px;padding:.3rem .9rem">Profile</a>${isAdmin ? '<a class="btn btn-sun" href="admin.html" style="min-height:40px;padding:.3rem .9rem">Admin</a>' : ""}<button class="btn btn-ghost" id="logoutBtn" style="min-height:40px;padding:.3rem .9rem">Log out</button></span>
    </div>`;

    const tabs = document.createElement("nav");
    tabs.className = "tabbar";
    tabs.setAttribute("aria-label", "Main");
    tabs.innerHTML = LINKS.map(([h, , short]) => `<a href="${h}"${current(h)}>${short}</a>`).join("");
    document.body.appendChild(tabs);
    document.body.classList.add("has-tabbar");

    document.getElementById("logoutBtn").addEventListener("click", () => {
        auth.logout();                  // clears this device at once
        location.href = "login.html";
    });

    applySiteSettings();
    return true;
}