import { api, applySiteSettings } from "./api.js";

applySiteSettings();

const msg = document.getElementById("msg");
const submit = document.getElementById("submit");

function clearErrors(form) {
    msg.innerHTML = "";
    form.querySelectorAll("[data-err]").forEach((e) => (e.textContent = ""));
    form.querySelectorAll(".invalid").forEach((e) => e.classList.remove("invalid"));
}
function banner(text, type) {
    msg.innerHTML = "";
    const d = document.createElement("div");
    d.className = `alert alert-${type}`;
    d.textContent = text;   // textContent: safe against injected markup
    msg.appendChild(d);
}
function fieldErrors(form, err) {
    if (err.status !== 422) return false;
    Object.entries(err.errors).forEach(([field, msgs]) => {
        const slot = form.querySelector(`[data-err="${field}"]`);
        const input = form.elements[field];
        if (slot) slot.textContent = msgs[0];
        if (input) input.classList.add("invalid");
    });
    return Object.keys(err.errors).length > 0;
}

// ---------- Forgot password ----------
const forgot = document.getElementById("forgotForm");
if (forgot) {
    forgot.addEventListener("submit", async (e) => {
        e.preventDefault();
        clearErrors(forgot);
        submit.disabled = true;
        const label = submit.textContent;
        submit.textContent = "Sending…";
        try {
            const res = await api.post("/forgot-password", { email: forgot.email.value.trim() });
            banner(res.message, "ok");
            // Wait a minute before allowing another request, so the link is not requested over and over.
            let left = 60;
            const timer = setInterval(() => {
                submit.textContent = `Send again in ${left}s`;
                if (--left < 0) { clearInterval(timer); submit.disabled = false; submit.textContent = "Send reset link"; }
            }, 1000);
        } catch (err) {
            if (!fieldErrors(forgot, err)) banner(err.status === 429 ? "Too many requests. Please wait a minute and try again." : err.message, "error");
            submit.disabled = false;
            submit.textContent = label;
        }
    });
}

// ---------- Reset password ----------
const reset = document.getElementById("resetForm");
if (reset) {
    const params = new URLSearchParams(location.search);
    const token = params.get("token");
    const email = params.get("email");

    if (!token || !email) {
        reset.hidden = true;
        banner("This link is incomplete. Please request a new reset link.", "error");
    }

    // Show / hide password eye (same as the login page)
    const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19C5.6 19 2 12 2 12a18.5 18.5 0 0 1 5.1-5.9M9.9 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M1 1l22 22"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/></svg>';
    reset.querySelectorAll('input[type="password"]').forEach((input) => {
        const wrap = document.createElement("div");
        wrap.className = "pw-wrap";
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "pw-toggle"; btn.innerHTML = EYE;
        btn.setAttribute("aria-label", "Show password");
        wrap.appendChild(btn);
        btn.addEventListener("click", () => {
            const showing = input.type === "text";
            input.type = showing ? "password" : "text";
            btn.innerHTML = showing ? EYE : EYE_OFF;
            btn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
            input.focus();
        });
    });

    reset.addEventListener("submit", async (e) => {
        e.preventDefault();
        clearErrors(reset);
        if (reset.password.value !== reset.password_confirmation.value) {
            reset.querySelector('[data-err="password"]').textContent = "Passwords do not match.";
            return;
        }
        submit.disabled = true;
        const label = submit.textContent;
        submit.textContent = "Please wait…";
        try {
            const res = await api.post("/reset-password", {
                token, email,
                password: reset.password.value,
                password_confirmation: reset.password_confirmation.value,
            });
            reset.hidden = true;
            banner(res.message + " Taking you to the log in page…", "ok");
            setTimeout(() => (location.href = "login.html"), 2500);
        } catch (err) {
            if (!fieldErrors(reset, err)) banner(err.status === 429 ? "Too many attempts. Please wait a minute and try again." : err.message, "error");
            submit.disabled = false;
            submit.textContent = label;
        }
    });
}