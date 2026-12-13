import { api, auth, applySiteSettings, safeNext } from "./api.js";

applySiteSettings();

const form = document.getElementById("form");
const msg = document.getElementById("msg");
const submit = document.getElementById("submit");
const isRegister = !!document.getElementById("target_year");
const next = safeNext("dashboard.html");

// If a saved login exists, check it is still valid before skipping the form.
// An old or revoked login is cleared by api.js and the form simply stays.
if (auth.isLoggedIn()) {
    api.get("/me").then((r) => location.replace(destination(r.data?.role))).catch(() => { });
}

// Keep ?next= when moving between login and register
const nextParam = new URLSearchParams(location.search).get("next");
if (nextParam) {
    const other = document.getElementById("toRegister") || document.getElementById("toLogin");
    if (other) other.href += "?next=" + encodeURIComponent(nextParam);
}

// Admins land on the admin page, unless they were sent here from a specific page.
function destination(role) {
    return role && role !== "student" && !nextParam ? "admin.html" : next;
}

// Target year options: current year and the next two
if (isRegister) {
    const sel = document.getElementById("target_year");
    const y = new Date().getFullYear();
    [y, y + 1, y + 2].forEach((yr) => sel.add(new Option(yr, yr)));
}

function clearErrors() {
    msg.innerHTML = "";
    form.querySelectorAll("[data-err]").forEach((e) => (e.textContent = ""));
    form.querySelectorAll(".invalid").forEach((e) => e.classList.remove("invalid"));
}

function showError(text) {
    msg.innerHTML = "";
    const d = document.createElement("div");
    d.className = "alert alert-error";
    d.textContent = text; // textContent: safe against injected markup
    msg.appendChild(d);
}

form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors();

    const data = Object.fromEntries(new FormData(form));
    if (!isRegister) data.remember = form.remember.checked;

    if (isRegister && data.password !== data.password_confirmation) {
        form.querySelector('[data-err="password"]').textContent = "Passwords do not match.";
        return;
    }

    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = "Please wait…";
    try {
        const res = isRegister ? await auth.register(data) : await auth.login(data);
        location.href = destination(res.data?.role);
    } catch (err) {
        if (err.status === 422) {
            Object.entries(err.errors).forEach(([field, msgs]) => {
                const slot = form.querySelector(`[data-err="${field}"]`);
                const input = form.elements[field];
                if (slot) slot.textContent = msgs[0];
                if (input) input.classList.add("invalid");
            });
            if (!Object.keys(err.errors).length) showError(err.message);
        } else if (err.status === 429) {
            showError("Too many attempts. Please wait a minute and try again.");
        } else {
            showError(err.message);
        }
    } finally {
        submit.disabled = false;
        submit.textContent = label;
    }
});

// ---- Show / hide password toggle (wraps every password input) ----
const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19C5.6 19 2 12 2 12a18.5 18.5 0 0 1 5.1-5.9M9.9 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M1 1l22 22"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/></svg>';

form.querySelectorAll('input[type="password"]').forEach((input) => {
    const wrap = document.createElement("div");
    wrap.className = "pw-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pw-toggle";
    btn.setAttribute("aria-label", "Show password");
    btn.setAttribute("aria-pressed", "false");
    btn.innerHTML = EYE;
    wrap.appendChild(btn);

    btn.addEventListener("click", () => {
        const showing = input.type === "text";
        input.type = showing ? "password" : "text";
        btn.innerHTML = showing ? EYE : EYE_OFF;
        btn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
        btn.setAttribute("aria-pressed", String(!showing));
        input.focus();
    });
});