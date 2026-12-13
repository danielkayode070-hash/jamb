/*
  Admin area (settings + subjects). Uses the API built in backend Step 8:
  GET/PUT /admin/settings          (super admin only)
  GET/POST /admin/subjects, PUT/DELETE /admin/subjects/{id}   (super admin and content admin)
  The server enforces every permission. The checks here only decide what to show.
*/
import { api, esc } from "./api.js";
import { mountAppNav } from "./shell.js";

if (!mountAppNav()) throw new Error("redirecting to login");

const $ = (id) => document.getElementById(id);
let subjects = [];

function showAlert(text, type = "error") { $("alert").innerHTML = text ? `<div class="alert alert-${type}">${esc(text)}</div>` : ""; }
function handle(err) {
    if (err.status === 401) return location.replace("login.html?next=admin.html");
    showAlert(err.status === 403 ? "You do not have permission to do that." : err.message);
}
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
    return true;
}

// ---------- tabs ----------
function showTab(name) {
    $("settingsPane").hidden = name !== "settings";
    $("subjectsPane").hidden = name !== "subjects";
    $("syllabusPane").hidden = name !== "syllabuses";
    $("importPane").hidden = name !== "import";
    $("updatesPane").hidden = name !== "updates";
    $("usersPane").hidden = name !== "users";
    $("reportsPane").hidden = name !== "reports";
    document.querySelectorAll("#adminTabs .tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === name)));
    showAlert("");
}
$("adminTabs").addEventListener("click", (e) => {
    const t = e.target.closest(".tab");
    if (t) showTab(t.dataset.tab);
});

// ---------- settings ----------
const SETTING_FIELDS = ["site_name", "tagline", "description", "whatsapp_link", "contact_email", "logo_url", "favicon_url"];
async function loadSettings() {
    try {
        const s = (await api.get("/admin/settings")).data;
        const f = $("settingsForm");
        SETTING_FIELDS.forEach((k) => (f.elements[k].value = s[k] ?? ""));
        ["facebook", "instagram", "tiktok", "x", "youtube"].forEach((k) => (f.elements[`social_links.${k}`].value = s.social_links?.[k] ?? ""));
    } catch (err) { handle(err); }
}
$("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    const body = {};
    SETTING_FIELDS.forEach((k) => (body[k] = f.elements[k].value.trim()));
    body.social_links = {};
    ["facebook", "instagram", "tiktok", "x", "youtube"].forEach((k) => (body.social_links[k] = f.elements[`social_links.${k}`].value.trim()));
    const btn = $("saveSettings"); btn.disabled = true; btn.textContent = "Saving…";
    try {
        await api.put("/admin/settings", body);
        showAlert("Settings saved. The site will use them straight away.", "ok");
    } catch (err) { if (!fieldErrors(f, err)) handle(err); else showAlert("Please fix the highlighted fields."); }
    finally { btn.disabled = false; btn.textContent = "Save settings"; }
});

// ---------- subjects ----------
async function loadSubjects() {
    try {
        subjects = (await api.get("/admin/subjects")).data ?? [];
        renderSubjects(); fillSubjectSelect();
    } catch (err) { $("subjectList").innerHTML = ""; handle(err); }
}
function renderSubjects() {
    $("subjectList").innerHTML = subjects.length ? subjects.map((s) => {
        if (s.deleted_at) {
            return `
    <li>
      <span class="name">${esc(s.name)} <span class="tag" style="background:var(--red-t);color:var(--red)">Deleted</span><br>
        <small class="muted">${esc(s.topics_count ?? 0)} topics are kept and come back with it</small></span>
      <span class="row-actions"><button class="linkbtn" data-act="restore" data-id="${esc(s.id)}">Restore</button></span>
    </li>`;
        }
        return `
    <li>
      <span class="name">${esc(s.name)}${s.is_active ? "" : ` <span class="tag" style="background:var(--red-t);color:var(--red)">Hidden</span>`}<br>
        <small class="muted">${esc(s.topics_count ?? 0)} topics · ${esc(s.flashcards_count ?? 0)} flashcards · ${esc(s.questions_count ?? 0)} questions</small></span>
      <span class="row-actions">
        <button class="linkbtn" data-act="edit" data-id="${esc(s.id)}">Edit</button>
        ${s.topics_count ? `<button class="linkbtn" data-act="generate" data-id="${esc(s.id)}">Generate content</button>` : ""}
        <button class="linkbtn" data-act="toggle" data-id="${esc(s.id)}">${s.is_active ? "Hide" : "Show"}</button>
        <button class="linkbtn" data-act="delete" data-id="${esc(s.id)}">Delete</button>
      </span>
    </li>`;
    }).join("") : `<li class="muted">No subjects yet. Add one above.</li>`;
}
function resetSubjectForm() {
    const f = $("subjectForm"); f.reset(); clearErrors(f);
    $("subjectId").value = ""; $("s_order").value = 0;
    $("subjectFormTitle").textContent = "Add a subject";
    $("saveSubject").textContent = "Add subject";
    $("cancelEdit").hidden = true;
}
$("cancelEdit").addEventListener("click", resetSubjectForm);

$("subjectForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    const id = $("subjectId").value;
    const existing = subjects.find((s) => String(s.id) === id);
    const body = {
        name: f.elements.name.value.trim(),
        description: f.elements.description.value.trim(),
        sort_order: Number(f.elements.sort_order.value) || 0,
        is_active: existing ? existing.is_active : true,
    };
    const btn = $("saveSubject"); btn.disabled = true;
    try {
        id ? await api.put(`/admin/subjects/${encodeURIComponent(id)}`, body) : await api.post("/admin/subjects", body);
        showAlert(id ? "Subject updated." : "Subject added.", "ok");
        resetSubjectForm(); await loadSubjects();
    } catch (err) { if (!fieldErrors(f, err)) handle(err); }
    finally { btn.disabled = false; }
});

$("subjectList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const s = subjects.find((x) => String(x.id) === b.dataset.id);
    if (!s) return;
    showAlert("");
    try {
        if (b.dataset.act === "edit") {
            const f = $("subjectForm");
            $("subjectId").value = s.id; f.elements.name.value = s.name;
            f.elements.description.value = s.description ?? ""; f.elements.sort_order.value = s.sort_order;
            $("subjectFormTitle").textContent = `Edit ${s.name}`; $("saveSubject").textContent = "Save changes"; $("cancelEdit").hidden = false;
            window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (b.dataset.act === "toggle") {
            await api.put(`/admin/subjects/${encodeURIComponent(s.id)}`, { name: s.name, description: s.description ?? "", sort_order: s.sort_order, is_active: !s.is_active });
            await loadSubjects();
        } else if (b.dataset.act === "generate") {
            if (!confirm(`Write summaries, flashcards and questions for every topic in "${s.name}"? This runs in the background and can take a while.`)) return;
            const r = await api.post(`/admin/subjects/${encodeURIComponent(s.id)}/generate`);
            showAlert(`Started: ${r.queued} topics are being written in the background. The counts below grow as they finish.`, "ok");
        } else if (b.dataset.act === "restore") {
            await api.post(`/admin/subjects/${encodeURIComponent(s.id)}/restore`);
            showAlert(`"${s.name}" is back.`, "ok");
            await loadSubjects();
        } else if (b.dataset.act === "delete") {
            if (!confirm(`Delete "${s.name}"? Students will no longer see it.`)) return;
            await api.del(`/admin/subjects/${encodeURIComponent(s.id)}`);
            await loadSubjects();
        }
    } catch (err) { handle(err); }
});

// ---------- syllabuses ----------
const STATUS = { uploaded: "Uploaded", processing: "Processing", completed: "Completed", failed: "Failed" };
const MAX_PDF = 20 * 1024 * 1024;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "");

function fillSubjectSelect() {
    const keep = $("syl_subject").value;
    $("syl_subject").innerHTML = `<option value="">Choose a subject</option>` +
        subjects.filter((s) => s.is_active && !s.deleted_at).map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
    $("syl_subject").value = keep;
    const keepImport = $("imp_subject").value;
    $("imp_subject").innerHTML = $("syl_subject").innerHTML;
    $("imp_subject").value = keepImport;
}
async function loadSyllabuses() {
    try {
        const list = (await api.get("/admin/syllabuses")).data ?? [];
        $("syllabusList").innerHTML = list.length ? list.map((s) => `
      <li>
        <span class="name">${esc(s.subject || "Deleted subject")}<br>
          <small class="muted">${esc(s.original_name)} · ${esc(fmtDate(s.uploaded_at))}</small>
          ${s.status === "failed" && s.error_message ? `<br><small style="color:var(--red)">${esc(s.error_message)}</small>` : ""}</span>
        <span class="row-actions">
          <span class="tag">${esc(STATUS[s.status] || s.status)}</span>
          <button class="linkbtn" data-reprocess="${esc(s.id)}">Process again</button>
          <button class="linkbtn" data-del="${esc(s.id)}">Delete</button>
        </span>
      </li>`).join("") : `<li class="muted">No syllabus uploaded yet.</li>`;
    } catch (err) { $("syllabusList").innerHTML = ""; handle(err); }
}
$("syllabusForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    const file = $("syl_file").files[0];
    if (!$("syl_subject").value) { f.querySelector('[data-err="subject_id"]').textContent = "Choose a subject."; return; }
    if (!file) { f.querySelector('[data-err="file"]').textContent = "Choose a PDF file."; return; }
    if (file.size > MAX_PDF) { f.querySelector('[data-err="file"]').textContent = "The PDF must be 20 MB or smaller."; return; }
    const fd = new FormData();
    fd.append("subject_id", $("syl_subject").value);
    fd.append("file", file);
    const btn = $("uploadSyllabus"); btn.disabled = true; btn.textContent = "Uploading…";
    try {
        await api.post("/admin/syllabuses", fd);
        showAlert("Syllabus uploaded. It is being read in the background, and the status below updates by itself.", "ok");
        f.reset(); await loadSyllabuses();
    } catch (err) { if (!fieldErrors(f, err)) handle(err); }
    finally { btn.disabled = false; btn.textContent = "Upload PDF"; }
});
$("processAll").addEventListener("click", async () => {
    if (!confirm("Read every uploaded PDF that has not been processed yet? Topics, flashcards and questions are then written automatically in the background.")) return;
    const btn = $("processAll"); btn.disabled = true; showAlert("");
    try {
        const r = await api.post("/admin/syllabuses/process-pending");
        showAlert(r.queued ? `Started: ${r.queued} syllabus${r.queued > 1 ? "es are" : " is"} being processed in the background.` : "Nothing is waiting. Every syllabus has already been processed.", "ok");
        await loadSyllabuses();
    } catch (err) { handle(err); }
    finally { btn.disabled = false; }
});
$("syllabusList").addEventListener("click", async (e) => {
    const again = e.target.closest("[data-reprocess]");
    const del = e.target.closest("[data-del]");
    try {
        if (again) {
            showAlert("");
            await api.post(`/admin/syllabuses/${encodeURIComponent(again.dataset.reprocess)}/reprocess`);
            showAlert("Processing started in the background.", "ok");
            await loadSyllabuses();
        } else if (del && confirm("Delete this syllabus file? Topics already created from it are kept.")) {
            await api.del(`/admin/syllabuses/${encodeURIComponent(del.dataset.del)}`);
            await loadSyllabuses();
        }
    } catch (err) { handle(err); }
});

// ---------- import topics (no AI) ----------
$("imp_file").addEventListener("change", () => {
    const f = $("imp_file").files[0];
    if (!f) return;
    if (f.size > 200000) { showAlert("That file is too large for a topic list."); return; }
    const reader = new FileReader();
    reader.onload = () => { $("imp_text").value = String(reader.result); };
    reader.readAsText(f);
});
$("importForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    if (!$("imp_subject").value) { f.querySelector('[data-err="subject_id"]').textContent = "Choose a subject."; return; }
    const btn = $("importBtn"); btn.disabled = true; btn.textContent = "Importing…";
    try {
        const r = await api.post(`/admin/subjects/${encodeURIComponent($("imp_subject").value)}/import-topics`, {
            text: $("imp_text").value,
            generate: $("imp_generate").checked,
        });
        showAlert(`Imported: ${r.created} topics added, ${r.updated} updated.` + (r.queued ? ` Content is being written for ${r.queued} topics in the background.` : ""), "ok");
        $("imp_text").value = ""; $("imp_file").value = "";
        await loadSubjects();
    } catch (err) { if (!fieldErrors(f, err)) handle(err); }
    finally { btn.disabled = false; btn.textContent = "Import topics"; }
});

// ---------- JAMB updates ----------
let adminUpdates = [];

async function loadAdminUpdates() {
    try {
        const res = await api.get("/admin/jamb-updates");
        adminUpdates = res.data ?? [];
        if (!$("upd_category").options.length) {
            $("upd_category").innerHTML = (res.meta?.categories ?? []).map((c) => `<option>${esc(c)}</option>`).join("");
        }
        renderAdminUpdates();
    } catch (err) { $("updList").innerHTML = ""; handle(err); }
}
function renderAdminUpdates() {
    $("updList").innerHTML = adminUpdates.length ? adminUpdates.map((u) => `
    <li>
      <span class="name">${esc(u.title)}${u.is_published ? "" : ` <span class="tag" style="background:var(--sun-t);color:var(--ink)">Draft</span>`}<br>
        <small class="muted">${esc(u.category)} · ${esc(fmtDate(u.published_at))}</small></span>
      <span class="row-actions">
        <button class="linkbtn" data-uedit="${esc(u.id)}">Edit</button>
        <button class="linkbtn" data-udel="${esc(u.id)}">Delete</button>
      </span>
    </li>`).join("") : `<li class="muted">No updates yet. Post the first one above.</li>`;
}
function resetUpdateForm() {
    const f = $("updForm"); f.reset(); clearErrors(f);
    $("updId").value = ""; $("upd_publish").checked = true;
    $("updFormTitle").textContent = "Post a JAMB update";
    $("updSave").textContent = "Post update";
    $("updCancel").hidden = true;
}
$("updCancel").addEventListener("click", resetUpdateForm);

$("updForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; clearErrors(f); showAlert("");
    const id = $("updId").value;
    const body = {
        title: f.elements.title.value.trim(),
        category: f.elements.category.value,
        excerpt: f.elements.excerpt.value.trim(),
        body: f.elements.body.value.trim(),
        is_published: $("upd_publish").checked,
    };
    const btn = $("updSave"); btn.disabled = true;
    try {
        id ? await api.put(`/admin/jamb-updates/${encodeURIComponent(id)}`, body) : await api.post("/admin/jamb-updates", body);
        showAlert(id ? "Update saved." : (body.is_published ? "Update posted. Students can read it now." : "Draft saved."), "ok");
        resetUpdateForm(); await loadAdminUpdates();
    } catch (err) { if (!fieldErrors(f, err)) handle(err); }
    finally { btn.disabled = false; }
});

$("updList").addEventListener("click", async (e) => {
    const edit = e.target.closest("[data-uedit]");
    const del = e.target.closest("[data-udel]");
    try {
        if (edit) {
            const u = adminUpdates.find((x) => String(x.id) === edit.dataset.uedit);
            if (!u) return;
            const f = $("updForm");
            $("updId").value = u.id; f.elements.title.value = u.title; f.elements.category.value = u.category;
            f.elements.excerpt.value = u.excerpt ?? ""; f.elements.body.value = u.body; $("upd_publish").checked = !!u.is_published;
            $("updFormTitle").textContent = "Edit update"; $("updSave").textContent = "Save changes"; $("updCancel").hidden = false;
            window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (del) {
            const u = adminUpdates.find((x) => String(x.id) === del.dataset.udel);
            if (!u || !confirm(`Delete "${u.title}"? Students will no longer see it.`)) return;
            await api.del(`/admin/jamb-updates/${encodeURIComponent(u.id)}`);
            await loadAdminUpdates();
        }
    } catch (err) { handle(err); }
});

// ---------- users (super admin) ----------
const ROLE_LABEL = { student: "Student", super_admin: "Super admin", content_admin: "Content admin", moderator: "Moderator", analytics_admin: "Analytics admin" };
let userPage = 1, userLast = 1, userTimer = null, myId = null, shownUsers = [];

async function loadUsers() {
    const q = new URLSearchParams({ page: userPage });
    if ($("u_q").value.trim()) q.set("q", $("u_q").value.trim());
    if ($("u_role").value) q.set("role", $("u_role").value);
    if ($("u_status").value) q.set("status", $("u_status").value);
    try {
        const res = await api.get(`/admin/users?${q}`);
        shownUsers = res.data ?? [];
        userLast = res.meta?.last_page ?? 1;
        $("us_total").textContent = res.summary.total; $("us_students").textContent = res.summary.students;
        $("us_admins").textContent = res.summary.admins; $("us_new").textContent = res.summary.new_this_week;
        $("uPage").textContent = `Page ${userPage} of ${userLast} · ${res.meta?.total ?? shownUsers.length} users`;
        $("uPrev").disabled = userPage <= 1; $("uNext").disabled = userPage >= userLast;
        renderUsers();
    } catch (err) { $("userList").innerHTML = ""; handle(err); }
}

function renderUsers() {
    $("userList").innerHTML = shownUsers.length ? shownUsers.map((u) => {
        const me = u.id === myId;
        return `
    <li style="align-items:flex-start;flex-wrap:wrap">
      <span class="name">${esc(u.name)}${me ? " (you)" : ""}${u.is_active ? "" : ` <span class="tag" style="background:var(--red-t);color:var(--red)">Deactivated</span>`}<br>
        <small class="muted">${esc(u.email)} · ${esc(u.phone ?? "no phone")}${u.target_year ? " · UTME " + esc(u.target_year) : ""} · joined ${esc(fmtDate(u.created_at))}</small></span>
      <span class="row-actions" style="align-items:center">
        <select class="input" data-urole="${esc(u.id)}" ${me ? "disabled" : ""} aria-label="Role for ${esc(u.name)}" style="min-height:40px;width:auto;padding:.3rem .5rem">
          ${Object.entries(ROLE_LABEL).map(([k, l]) => `<option value="${k}"${u.role === k ? " selected" : ""}>${l}</option>`).join("")}
        </select>
        ${me ? "" : `<button class="linkbtn" data-utoggle="${esc(u.id)}">${u.is_active ? "Deactivate" : "Activate"}</button>`}
      </span>
    </li>`;
    }).join("") : `<li class="muted">No users match.</li>`;
}

function reloadUsersSoon() { clearTimeout(userTimer); userTimer = setTimeout(() => { userPage = 1; loadUsers(); }, 350); }
$("u_q").addEventListener("input", reloadUsersSoon);
$("u_role").addEventListener("change", reloadUsersSoon);
$("u_status").addEventListener("change", reloadUsersSoon);
$("userFilters").addEventListener("submit", (e) => { e.preventDefault(); reloadUsersSoon(); });
$("uPrev").addEventListener("click", () => { if (userPage > 1) { userPage--; loadUsers(); } });
$("uNext").addEventListener("click", () => { if (userPage < userLast) { userPage++; loadUsers(); } });

$("userList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-utoggle]");
    if (!b) return;
    const u = shownUsers.find((x) => String(x.id) === b.dataset.utoggle);
    if (!u) return;
    const turnOff = u.is_active;
    if (!confirm(turnOff ? `Deactivate ${u.name}? They will be signed out and cannot log in until you activate them again.` : `Activate ${u.name}?`)) return;
    try { await api.put(`/admin/users/${encodeURIComponent(u.id)}`, { is_active: !turnOff }); showAlert(`${u.name} is now ${turnOff ? "deactivated" : "active"}.`, "ok"); await loadUsers(); }
    catch (err) { handle(err); }
});

$("userList").addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-urole]");
    if (!sel) return;
    const u = shownUsers.find((x) => String(x.id) === sel.dataset.urole);
    if (!u) return;
    if (!confirm(`Change ${u.name}'s role to ${ROLE_LABEL[sel.value]}?`)) { sel.value = u.role; return; }
    try { await api.put(`/admin/users/${encodeURIComponent(u.id)}`, { role: sel.value }); showAlert(`${u.name} is now ${ROLE_LABEL[sel.value]}.`, "ok"); await loadUsers(); }
    catch (err) { sel.value = u.role; handle(err); }
});

// ---------- reported questions ----------
let reportedQuestions = [];
let editingQuestion = null;

async function loadReports() {
    try { reportedQuestions = (await api.get("/admin/reported-questions")).data ?? []; renderReports(); }
    catch (err) { $("reportList").innerHTML = ""; handle(err); }
}

function passageBox(q) {
    return q.passage ? `<div class="cbt-explain" style="margin:0 0 .6rem;white-space:pre-wrap">${esc(q.passage)}</div>` : "";
}

function reportCard(q) {
    return `
    <div class="card review-item" data-q="${esc(q.id)}">
      <div class="qmeta" style="flex-wrap:wrap;gap:.4rem">
        <span class="muted">${esc(q.subject ?? "")} · ${esc(q.topic ?? "")} · ${esc(q.difficulty)}</span>
        <span><span class="tag">${esc(q.reports)} report${q.reports === 1 ? "" : "s"}</span>${q.is_active ? "" : ` <span class="tag" style="background:var(--red-t);color:var(--red)">Hidden</span>`}</span>
      </div>
      ${passageBox(q)}
      <p class="cbt-q">${esc(q.text)}</p>
      ${q.options.map((o) => `<div class="opt${o.key === q.correct_key ? " correct" : ""}"><b>${esc(o.key)}</b> ${esc(o.text)}</div>`).join("")}
      <div class="cbt-explain"><strong>Explanation:</strong> ${esc(q.explanation)}</div>
      ${q.reasons?.length ? `<p style="margin:.8rem 0 .2rem;font-weight:700">What students said</p><ul style="margin:0;padding-left:1.2rem">${q.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
      <div class="cta-row" style="margin:.9rem 0 0">
        <button class="btn btn-primary" data-qact="edit" style="min-height:40px">Edit</button>
        <button class="btn btn-ghost" data-qact="toggle" style="min-height:40px">${q.is_active ? "Hide from students" : "Show again"}</button>
        <button class="btn btn-ghost" data-qact="dismiss" style="min-height:40px">Clear reports</button>
      </div>
    </div>`;
}

function reportEditForm(q) {
    const opt = (k) => (q.options.find((o) => o.key === k) || {}).text ?? "";
    return `
    <div class="card" data-q="${esc(q.id)}">
      <h3>Edit question</h3>
      <div class="field"><label>Question</label><textarea class="input" data-f="text" rows="3">${esc(q.text)}</textarea></div>
      ${q.passage ? `<div class="field"><label>Passage</label><textarea class="input" data-f="passage" rows="5">${esc(q.passage)}</textarea></div>` : ""}
      ${["A", "B", "C", "D"].map((k) => `<div class="field"><label>Option ${k}</label><input class="input" data-f="${k}" value="${esc(opt(k))}" maxlength="300"></div>`).join("")}
      <div class="row2">
        <div class="field"><label>Correct answer</label>
          <select class="input" data-f="correct">${["A", "B", "C", "D"].map((k) => `<option${q.correct_key === k ? " selected" : ""}>${k}</option>`).join("")}</select></div>
        <div class="field"><label>Difficulty</label>
          <select class="input" data-f="difficulty">${["easy", "medium", "hard"].map((d) => `<option${q.difficulty === d ? " selected" : ""}>${d}</option>`).join("")}</select></div>
      </div>
      <div class="field"><label>Explanation</label><textarea class="input" data-f="explanation" rows="3">${esc(q.explanation)}</textarea></div>
      <div class="err" data-ferr></div>
      <div class="cta-row" style="margin:0">
        <button class="btn btn-primary" data-qact="save" style="min-height:40px">Save question</button>
        <button class="btn btn-ghost" data-qact="cancel" style="min-height:40px">Cancel</button>
      </div>
    </div>`;
}

function renderReports() {
    $("reportList").innerHTML = reportedQuestions.length
        ? reportedQuestions.map((q) => (q.id === editingQuestion ? reportEditForm(q) : reportCard(q))).join("")
        : `<div class="card"><p style="margin:0">No reported questions right now. Nice work!</p></div>`;
}

function questionBody(q, overrides = {}) {
    return {
        text: q.text, passage: q.passage ?? "",
        options: Object.fromEntries(q.options.map((o) => [o.key, o.text])),
        correct_key: q.correct_key, difficulty: q.difficulty, explanation: q.explanation, is_active: q.is_active,
        ...overrides,
    };
}

$("reportList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-qact]");
    if (!b) return;
    const box = b.closest("[data-q]");
    const q = reportedQuestions.find((x) => String(x.id) === box.dataset.q);
    if (!q) return;
    showAlert("");

    try {
        if (b.dataset.qact === "edit") { editingQuestion = q.id; renderReports(); }
        else if (b.dataset.qact === "cancel") { editingQuestion = null; renderReports(); }
        else if (b.dataset.qact === "toggle") {
            await api.put(`/admin/questions/${encodeURIComponent(q.id)}`, questionBody(q, { is_active: !q.is_active }));
            showAlert(q.is_active ? "The question is now hidden from students." : "The question is visible to students again.", "ok");
            await loadReports();
        } else if (b.dataset.qact === "dismiss") {
            if (!confirm("Clear all reports for this question?")) return;
            await api.post(`/admin/questions/${encodeURIComponent(q.id)}/dismiss-reports`);
            await loadReports();
        } else if (b.dataset.qact === "save") {
            const g = (f) => box.querySelector(`[data-f="${f}"]`);
            const body = questionBody(q, {
                text: g("text").value.trim(),
                passage: g("passage") ? g("passage").value.trim() : (q.passage ?? ""),
                options: { A: g("A").value.trim(), B: g("B").value.trim(), C: g("C").value.trim(), D: g("D").value.trim() },
                correct_key: g("correct").value, difficulty: g("difficulty").value, explanation: g("explanation").value.trim(),
            });
            try {
                await api.put(`/admin/questions/${encodeURIComponent(q.id)}`, body);
                editingQuestion = null; showAlert("Question saved.", "ok"); await loadReports();
            } catch (err) {
                if (err.status === 422) box.querySelector("[data-ferr]").textContent = Object.values(err.errors)[0][0];
                else throw err;
            }
        }
    } catch (err) { handle(err); }
});

// Refresh the visible list every 10 seconds so processing and content progress show up without reloading.
setInterval(() => {
    if (document.hidden || $("adminArea").hidden) return;
    if (!$("subjectsPane").hidden) loadSubjects();
    if (!$("syllabusPane").hidden) loadSyllabuses();
}, 10000);

// ---------- start up ----------
(async function init() {
    let me;
    try { me = (await api.get("/me")).data; }
    catch (err) { return handle(err); }
    localStorage.setItem("jamb_role", me.role);
    myId = me.id;

    if (me.role === "student") { $("denied").hidden = false; return; }

    $("adminArea").hidden = false;
    const tabs = [];
    if (["super_admin", "content_admin"].includes(me.role)) tabs.push(["subjects", "Subjects"], ["syllabuses", "Syllabuses"], ["import", "Import topics"], ["updates", "JAMB updates"]);
    if (me.role === "super_admin") tabs.push(["users", "Users"], ["settings", "Settings"]);
    if (["super_admin", "content_admin", "moderator"].includes(me.role)) tabs.push(["reports", "Reported questions"]);
    if (!tabs.length) { $("adminArea").insertAdjacentHTML("beforeend", `<div class="card"><p style="margin:0">There is nothing for your role here yet.</p></div>`); return; }

    $("adminTabs").innerHTML = tabs.map(([k, label]) => `<button class="tab" role="tab" data-tab="${k}" aria-selected="false">${label}</button>`).join("");
    if (tabs.some(([k]) => k === "settings")) loadSettings();
    if (tabs.some(([k]) => k === "users")) loadUsers();
    if (tabs.some(([k]) => k === "reports")) loadReports();
    if (tabs.some(([k]) => k === "subjects")) { loadSubjects(); loadSyllabuses(); }
    if (tabs.some(([k]) => k === "updates")) loadAdminUpdates();
    showTab(tabs[0][0]);
})();