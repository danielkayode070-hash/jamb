/*
  My profile. Expected API (Bearer token):
  GET    /profile            -> { data: { name, email, phone, target_year, avatar_url, joined } }
  PUT    /profile            body { name, phone, target_year }
  PUT    /profile/password   body { current_password, password, password_confirmation }
  POST   /profile/avatar     multipart field "avatar"        DELETE /profile/avatar
  GET    /progress           (optional) summary numbers for the tiles
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");

const $ = (id) => document.getElementById(id);
let profile = null;

function showAlert(text, type = "error") { $("alert").innerHTML = text ? `<div class="alert alert-${type}">${esc(text)}</div>` : ""; }
function clearErrors(form) {
    form.querySelectorAll("[data-err]").forEach((e) => (e.textContent = ""));
    form.querySelectorAll(".invalid").forEach((e) => e.classList.remove("invalid"));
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
function handle(err) {
    if (err.status === 401) return location.replace("login.html?next=profile.html");
    showAlert(err.status === 429 ? "Too many requests. Please wait a minute and try again." : err.message);
}

function paint() {
    const p = profile;
    $("pName").textContent = p.name;
    $("pMeta").textContent = `${p.email} · member since ${new Date(p.joined).toLocaleDateString("en-NG", { month: "long", year: "numeric" })}`;

    const av = $("avatar");
    const initials = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    av.textContent = initials || "?";
    if (p.avatar_url) {
        const img = new Image();
        img.alt = "";
        img.onload = () => { av.textContent = ""; av.appendChild(img); };   // only swap in the photo once it loads
        img.src = p.avatar_url;
    }
    $("removePhoto").hidden = !p.avatar_url;

    const f = $("detailsForm");
    f.elements.name.value = p.name;
    f.elements.email.value = p.email;
    f.elements.phone.value = p.phone ?? "";

    const sel = f.elements.target_year;
    const y = new Date().getFullYear();
    const years = new Set([y, y + 1, y + 2, y + 3]);
    if (p.target_year) years.add(Number(p.target_year));
    sel.innerHTML = [...years].sort().map((yr) => `<option value="${yr}">${yr}</option>`).join("");
    sel.value = p.target_year ?? y;
}

// ---------- details ----------
$("detailsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    const btn = $("saveDetails"); btn.disabled = true; btn.textContent = "Saving…";
    try {
        profile = (await api.put("/profile", {
            name: f.elements.name.value.trim(),
            phone: f.elements.phone.value.trim(),
            target_year: Number(f.elements.target_year.value),
        })).data;
        paint(); showAlert("Your details were saved.", "ok");
    } catch (err) { if (!fieldErrors(f, err)) handle(err); }
    finally { btn.disabled = false; btn.textContent = "Save changes"; }
});

// ---------- photo ----------
$("photo").addEventListener("change", async () => {
    const file = $("photo").files[0];
    $("photoErr").textContent = ""; showAlert("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { $("photoErr").textContent = "Choose a JPG, PNG or WebP photo."; $("photo").value = ""; return; }
    if (file.size > 2 * 1024 * 1024) { $("photoErr").textContent = "The photo must be 2 MB or smaller."; $("photo").value = ""; return; }

    const fd = new FormData();
    fd.append("avatar", file);
    try {
        profile = (await api.post("/profile/avatar", fd)).data;
        paint(); showAlert("Your photo was updated.", "ok");
    } catch (err) {
        if (err.status === 422 && err.errors.avatar) $("photoErr").textContent = err.errors.avatar[0]; else handle(err);
    } finally { $("photo").value = ""; }
});
$("removePhoto").addEventListener("click", async () => {
    if (!confirm("Remove your profile photo?")) return;
    try { profile = (await api.del("/profile/avatar")).data; paint(); showAlert("Your photo was removed.", "ok"); }
    catch (err) { handle(err); }
});

// ---------- password ----------
const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19C5.6 19 2 12 2 12a18.5 18.5 0 0 1 5.1-5.9M9.9 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M1 1l22 22"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/></svg>';
$("passwordForm").querySelectorAll('input[type="password"]').forEach((input) => {
    const wrap = document.createElement("div"); wrap.className = "pw-wrap";
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "pw-toggle"; btn.innerHTML = EYE;
    btn.setAttribute("aria-label", "Show password"); wrap.appendChild(btn);
    btn.addEventListener("click", () => {
        const showing = input.type === "text";
        input.type = showing ? "password" : "text"; btn.innerHTML = showing ? EYE : EYE_OFF;
        btn.setAttribute("aria-label", showing ? "Show password" : "Hide password"); input.focus();
    });
});

$("passwordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    if (f.elements.password.value !== f.elements.password_confirmation.value) {
        f.querySelector('[data-err="password"]').textContent = "Passwords do not match."; return;
    }
    const btn = $("savePassword"); btn.disabled = true; btn.textContent = "Saving…";
    try {
        const res = await api.put("/profile/password", {
            current_password: f.elements.current_password.value,
            password: f.elements.password.value,
            password_confirmation: f.elements.password_confirmation.value,
        });
        f.reset(); showAlert(res.message, "ok");
    } catch (err) { if (!fieldErrors(f, err)) handle(err); }
    finally { btn.disabled = false; btn.textContent = "Change password"; }
});

// ---------- start up ----------
(async function init() {
    try { profile = (await api.get("/profile")).data; paint(); }
    catch (err) { return handle(err); }

    // The numbers are a bonus: if /progress is not available the page still works.
    try {
        const s = (await api.get("/progress")).data.summary;
        $("sAnswered").textContent = s.attempted; $("sAccuracy").textContent = `${s.accuracy}%`;
        $("sStreak").textContent = s.streak; $("sExams").textContent = s.exams_completed;
        $("pStats").hidden = false;
    } catch { /* ignore */ }
})();