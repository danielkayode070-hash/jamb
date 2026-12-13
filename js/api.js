// Shared API client. Laravel (Sanctum) is a JSON API only.
// Change API_BASE if Laravel runs elsewhere (e.g. "http://127.0.0.1:8000/api").
export const API_BASE = window.API_BASE || "/api";
const TOKEN_KEY = "jamb_token";

export const token = {
    get: () => localStorage.getItem(TOKEN_KEY),
    set: (t) => localStorage.setItem(TOKEN_KEY, t),
    clear: () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem("jamb_role"); },
};

export class ApiError extends Error {
    constructor(message, status, errors = {}) {
        super(message);
        this.status = status;
        this.errors = errors; // Laravel 422 field errors: { field: [msgs] }
    }
}

const timeoutSignal = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

async function request(method, path, body) {
    const headers = { Accept: "application/json" };
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    if (token.get()) headers.Authorization = `Bearer ${token.get()}`;

    let res;
    try {
        res = await fetch(API_BASE + path, {
            method,
            headers,
            body: body !== undefined ? (isForm ? body : JSON.stringify(body)) : undefined,
            signal: timeoutSignal(isForm ? 120000 : 30000),   // never wait forever
        });
    } catch {
        throw new ApiError("Cannot reach the server. Check your internet and try again.", 0);
    }

    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }

    if (res.status === 401 && token.get()) token.clear(); // expired token
    if (!res.ok) {
        const missing = !data && (res.status === 404 || res.status === 405);
        throw new ApiError(
            data?.message ||
            (missing
                ? `The server has no "${path}" endpoint yet (error ${res.status}).`
                : "Something went wrong. Please try again."),
            res.status,
            data?.errors || {}
        );
    }
    return data;
}

export const api = {
    get: (p) => request("GET", p),
    post: (p, b = {}) => request("POST", p, b),
    put: (p, b = {}) => request("PUT", p, b),
    del: (p) => request("DELETE", p),
    // Fire-and-forget analytics; never blocks or breaks the page.
    track(event, meta = {}) {
        try {
            fetch(API_BASE + "/analytics", {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ event, meta, referrer: document.referrer || null }),
                keepalive: true,
            }).catch(() => { });
        } catch { /* ignore */ }
    },
};

export const auth = {
    isLoggedIn: () => !!token.get(),
    async login(payload) {
        const data = await api.post("/login", payload);
        token.set(data.token);
        localStorage.setItem("jamb_role", data.data?.role || "student");
        return data;
    },
    async register(payload) {
        const data = await api.post("/register", payload);
        token.set(data.token);
        localStorage.setItem("jamb_role", data.data?.role || "student");
        return data;
    },
    logout() {
        const t = token.get();
        token.clear();            // sign out on this device straight away
        sessionStorage.clear();   // forget any unfinished practice, exam or challenge on this device
        if (!t) return;
        // Ask the server to revoke the token. Fire and forget: signing out must never wait on the network.
        try {
            fetch(API_BASE + "/logout", {
                method: "POST",
                headers: { Accept: "application/json", Authorization: `Bearer ${t}` },
                keepalive: true,
            }).catch(() => { });
        } catch { /* ignore */ }
    },
};

// Only allow redirects to local .html pages (prevents open-redirect abuse).
export function safeNext(fallback = "dashboard.html") {
    const n = new URLSearchParams(location.search).get("next");
    return n && /^[a-z0-9\-_/]+\.html$/i.test(n) ? n : fallback;
}

// Loads admin-configurable website_settings and applies them to the page.
export async function applySiteSettings() {
    let s = {};
    try { s = (await api.get("/settings/public")).data ?? {}; } catch { /* keep defaults */ }
    const name = s.site_name || "JAMB Prep";

    document.querySelectorAll("[data-site-name]").forEach((el) => (el.textContent = name));
    document.querySelectorAll("[data-tagline]").forEach((el) => s.tagline && (el.textContent = s.tagline));
    document.querySelectorAll("[data-description]").forEach((el) => s.description && (el.textContent = s.description));
    document.querySelectorAll("[data-contact]").forEach((el) => s.contact_email && (el.textContent = s.contact_email));

    if (document.title.includes("{site}")) document.title = document.title.replace("{site}", name);
    if (s.favicon_url) {
        let link = document.querySelector("link[rel~='icon']");
        if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
        link.href = s.favicon_url;
    }
    if (s.logo_url) {
        document.querySelectorAll("[data-logo]").forEach((el) => {
            el.innerHTML = `<img src="${encodeURI(s.logo_url)}" alt="">`;
        });
    }

    // WhatsApp CTAs: the link comes only from settings. Hide them if it isn't set.
    document.querySelectorAll("[data-whatsapp]").forEach((el) => {
        if (s.whatsapp_link) {
            el.href = s.whatsapp_link;
            el.addEventListener("click", () => api.track("whatsapp_cta_click", { place: el.dataset.whatsapp }));
        } else {
            (el.closest("[data-whatsapp-block]") || el).hidden = true;
        }
    });

    // Social links: s.social_links = { facebook: url, tiktok: url, ... }
    const social = document.querySelector("[data-social]");
    if (social && s.social_links) {
        Object.entries(s.social_links).forEach(([label, url]) => {
            if (!url) return;
            const li = document.createElement("li");
            const a = document.createElement("a");
            a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
            a.textContent = label.charAt(0).toUpperCase() + label.slice(1);
            li.appendChild(a); social.appendChild(li);
        });
    }
    return s;
}

// Escapes text before inserting into HTML (XSS protection for API data).
export const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));