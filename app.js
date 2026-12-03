"use strict";
const API = "https://script.google.com/macros/s/AKfycbzufAXNY3SfZQO4wnv0sRFVRLLjqnGcdMNTlDpsWTIWolZat15Vq--nMPWLJJpCLoxyng/exec";
const PAGE = 50, IDLE_MS = 15 * 60 * 1000;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = {
  token: sessionStorage.getItem("wms_t") || "", user: null,
  whs: [], currentWh: "",
  master: { cats: [], items: [], docs: [] }, data: { items: [], ops: [] },
  users: [], editLog: [],
  pg: {},
  sort: { movs: { col: 0, dir: -1 }, items: { col: 0, dir: 1 }, cats: { col: 0, dir: 1 }, docs: { col: 0, dir: 1 } },
  filters: { type: "", status: "", item: "", doc: "", user: "", dateFrom: "", dateTo: "", q: "" },
  currentNav: "movs"
};

const TITLES = { movs: "جدول الحركات", roll: "تدوير الرصيد", cats: "التصنيفات", items: "المواد", docs: "المستندات", whs: "المستودعات", reports: "تقرير الحركات", users: "المستخدمون", log: "سجل التعديل" };
const SUBS = {
  ops: [{ id: "movs", label: "جدول الحركات" }, { id: "roll", label: "تدوير الرصيد", admin: true }],
  master: [{ id: "cats", label: "التصنيفات" }, { id: "items", label: "المواد" }, { id: "docs", label: "المستندات" }, { id: "whs", label: "المستودعات" }],
  reports: [{ id: "reports", label: "تقرير الحركات" }],
  settings: [{ id: "users", label: "المستخدمون", admin: true }, { id: "log", label: "سجل التعديل", admin: true }]
};

let idleT, toastT, pend = 0;

/* ========== اتصال ========== */
function busy(on) { pend += on ? 1 : -1; $("bar").hidden = pend <= 0; }
async function call(action, data) {
  busy(true);
  try {
    const r = await fetch(API, { method: "POST", credentials: "omit", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({}, data, { action, token: S.token })) });
    const j = await r.json();
    if (j.code === "AUTH" && S.user) { doLogout(false); $("loginErr").textContent = j.message; }
    return j;
  } catch (e) { return { ok: false, message: "تعذّر الاتصال بالخادم." }; }
  finally { busy(false); }
}
function toast(m, ok) { const t = $("toast"); t.textContent = m; t.className = "show " + (ok ? "ok" : "err"); clearTimeout(toastT); toastT = setTimeout(() => t.className = "", 4000); }
function confirm_(msg, title) {
  return new Promise(res => {
    $("cfTitle").textContent = title || "تأكيد";
    $("cfMsg").textContent = msg;
    $("confirmOverlay").hidden = false;
    const ok = () => { $("confirmOverlay").hidden = true; cleanup(); res(true); };
    const cancel = () => { $("confirmOverlay").hidden = true; cleanup(); res(false); };
    const cleanup = () => { $("cfOk").removeEventListener("click", ok); $("cfCancel").removeEventListener("click", cancel); };
    $("cfOk").addEventListener("click", ok);
    $("cfCancel").addEventListener("click", cancel);
  });
}

/* ========== modal ========== */
function openModal(title, bodyHtml, onSave) {
  $("mdTitle").textContent = title;
  $("mdBody").innerHTML = bodyHtml;
  $("modalOverlay").hidden = false;
  const close = () => { $("modalOverlay").hidden = true; cleanup(); };
  const save = async () => { const r = await onSave(); if (r !== false) close(); };
  const cleanup = () => {
    $("mdClose").removeEventListener("click", close);
    $("mdCancel").removeEventListener("click", close);
    $("mdSave").removeEventListener("click", save);
  };
  $("mdClose").addEventListener("click", close);
  $("mdCancel").addEventListener("click", close);
  $("mdSave").addEventListener("click", save);
  const first = $("mdBody").querySelector("input:not([readonly]),select");
  if (first) setTimeout(() => first.focus(), 100);
}

/* ========== الدخول ========== */
function showLogin() { $("appView").hidden = true; $("loginView").hidden = false; setTimeout(() => $("lgUser").focus(), 100); }
function resetIdle() { clearTimeout(idleT); if (S.user) idleT = setTimeout(() => { doLogout(true); $("loginErr").textContent = "خروج تلقائي لعدم النشاط."; }, IDLE_MS); }
let lastAct = 0;
["click", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, () => { const n = Date.now(); if (n - lastAct > 5000) { lastAct = n; resetIdle(); } }, { passive: true }));

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("lgBtn"); b.disabled = true; $("loginErr").textContent = "";
  const data = { username: $("lgUser").value, password: $("lgPass").value };
  if ($("lgChangePw").checked) {
    const np = $("lgNewPass").value, np2 = $("lgNewPass2").value;
    if (!np || np.length < 8) { $("loginErr").textContent = "كلمة المرور الجديدة 8 أحرف على الأقل."; b.disabled = false; return; }
    if (np !== np2) { $("loginErr").textContent = "كلمتا المرور غير متطابقتين."; b.disabled = false; return; }
    data.newPassword = np;
  }
  const j = await call("login", data);
  b.disabled = false;
  if (!j.ok) { $("loginErr").textContent = j.message || "فشل الدخول."; return; }
  S.token = j.token; sessionStorage.setItem("wms_t", j.token);
  enterApp(j);
});
$("lgChangePw").addEventListener("change", () => {
  const box = $("pwExtraBox");
  if ($("lgChangePw").checked) { box.classList.add("show"); setTimeout(() => $("lgNewPass").focus(), 300); }
  else box.classList.remove("show");
});
$("btnLogout").addEventListener("click", () => doLogout(true));

function enterApp(j) {
  S.user = j.user; S.whs = j.warehouses || [];
  $("loginView").hidden = true; $("appView").hidden = false;
  $("uName").textContent = S.user.fullName; $("uRole").textContent = S.user.role;
  document.querySelectorAll("[data-admin]").forEach(e => e.hidden = !S.user.isAdmin);
  document.querySelectorAll("[data-write]").forEach(e => e.hidden = !S.user.canWrite);
  let html = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("");
  if (S.user.isAdmin) html = `<option value="ALL">🌐 الكل (جميع المستودعات)</option>` + html;
  $("whSel").innerHTML = html;
  S.currentWh = S.user.isAdmin ? "ALL" : (S.whs[0] ? S.whs[0].id : "");
  $("whSel").value = S.currentWh;
  $("opDate").value = new Date().toISOString().slice(0, 10);
  if (j.first) applySnapshot(j.first); else if (S.currentWh) loadSnapshot();
  showMainTab("ops"); nav("movs"); resetIdle();
}
async function doLogout(callServer) {
  if (callServer && S.token) call("logout", {});
  clearTimeout(idleT);
  S.token = ""; S.user = null; S.whs = []; S.currentWh = "";
  S.master = { cats: [], items: [], docs: [] }; S.data = { items: [], ops: [] };
  S.users = []; S.editLog = []; S.pg = {};
  sessionStorage.removeItem("wms_t");
  document.querySelectorAll("tbody,.pager").forEach(e => e.innerHTML = "");
  ["lgPass", "lgNewPass", "lgNewPass2"].forEach(i => $(i).value = "");
  $("lgChangePw").checked = false; $("pwExtraBox").classList.remove("show");
  showLogin();
}

/* ========== Navigation ========== */
function showMainTab(tab) {
  document.querySelectorAll(".nav-group").forEach(g => g.classList.toggle("active", g.dataset.main === tab));
  const subs = (SUBS[tab] || []).filter(s => !s.admin || (S.user && S.user.isAdmin));
  $("subnav").innerHTML = subs.map(s => `<button class="subnav-btn" data-nav="${s.id}">${s.label}</button>`).join("");
  document.querySelectorAll(".nav-submenu").forEach(m => m.classList.remove("open"));
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("open"));
  document.querySelectorAll(".nav-group").forEach(g => {
    if (g.dataset.main === tab) {
      const m = g.querySelector(".nav-submenu");
      const b = g.querySelector(".nav-btn");
      if (m) m.classList.add("open");
      if (b) b.classList.add("open");
    }
  });
}
function nav(id) {
  if (ADMIN_NAV.includes(id) && !(S.user && S.user.isAdmin)) return;
  S.currentNav = id;
  document.querySelectorAll(".sec").forEach(s => s.hidden = s.id !== "sec-" + id);
  document.querySelectorAll(".subnav-btn").forEach(b => b.classList.toggle("active", b.dataset.nav === id));
  $("secTitle").textContent = TITLES[id] || "";
  if (id === "movs") paintMovs();
  else if (id === "cats") paintCats();
  else if (id === "items") paintItems();
  else if (id === "docs") paintDocs();
  else if (id === "whs") loadWhs();
  else if (id === "reports") paintReports();
  else if (id === "users") loadUsers();
  else if (id === "log") loadLog();
  else if (id === "roll") paintRoll();
}
const ADMIN_NAV = ["roll", "users", "log"];

document.addEventListener("click", e => {
  if (!e.target.closest("#opDD,#opItem")) $("opDD").hidden = true;
  const nav = e.target.closest("[data-nav]");
  if (nav) { e.preventDefault(); nav_go(nav.dataset.nav); return; }
  const sub = e.target.closest("[data-navsub]");
  if (sub) { e.preventDefault(); showMainTab(sub.dataset.navsub); return; }
  const pg = e.target.closest("[data-pg]");
  if (pg) { S.pg[pg.dataset.pg].page += +pg.dataset.d; draw(pg.dataset.pg); return; }
  const pick = e.target.closest("[data-pick]");
  if (pick) { pickDD(pick.dataset.pick); return; }
  const sortTh = e.target.closest("th[data-sort]");
  if (sortTh) {
    const s = sortTh.dataset.sort, col = +sortTh.dataset.col, st = S.sort[s];
    if (st.col === col) st.dir = -st.dir; else { st.col = col; st.dir = 1; }
    if (s === "items") paintItems(); else if (s === "cats") paintCats(); else if (s === "docs") paintDocs(); else if (s === "movs") paintMovs(); else if (s === "reports") paintReports();
    return;
  }
  const rowAct = e.target.closest("[data-rowact]");
  if (rowAct) { handleRowAct(rowAct.dataset.rowact, rowAct.dataset.id, rowAct.dataset.sub); return; }
  // close submenus when clicking outside
  if (!e.target.closest(".nav-group")) { document.querySelectorAll(".nav-submenu").forEach(m => m.classList.remove("open")); document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("open")); }
});
function nav_go(id) { nav(id); document.querySelectorAll(".nav-submenu").forEach(m => m.classList.remove("open")); document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("open")); }

$("whSel").addEventListener("change", () => { S.currentWh = $("whSel").value; loadSnapshot(); });

async function loadSnapshot() {
  if (!S.currentWh) return;
  const j = await call("snapshot", { whId: S.currentWh });
  if (!j.ok) return toast(j.message, false);
  applySnapshot(j);
}
function applySnapshot(j) {
  S.master.cats = j.cats || []; S.master.docs = j.docs || [];
  S.data.items = j.items || []; S.data.ops = j.operations || [];
  $("opDoc").innerHTML = '<option value="">اختر المستند</option>' + S.master.docs.map(d => `<option value="${esc(d[1])}">${esc(d[1])}</option>`).join("");
  // rebuild item filter
  const itemFilter = $("mfItem");
  if (itemFilter) itemFilter.innerHTML = '<option value="">كل المواد</option>' + S.data.items.map(i => `<option value="${esc(i[0])}">${esc(i[0])} - ${esc(i[1])}</option>`).join("");
  const docFilter = $("mfDoc");
  if (docFilter) docFilter.innerHTML = '<option value="">كل المستندات</option>' + S.master.docs.map(d => `<option value="${esc(d[1])}">${esc(d[1])}</option>`).join("");
  const users = new Set(S.data.ops.map(o => o[8]));
  const userFilter = $("mfUser");
  if (userFilter) userFilter.innerHTML = '<option value="">كل المستخدمين</option>' + [...users].map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
  if (S.currentNav === "movs") paintMovs();
  else if (S.currentNav === "items") paintItems();
  else if (S.currentNav === "reports") paintReports();
  else if (S.currentNav === "cats") paintCats();
  else if (S.currentNav === "docs") paintDocs();
  else if (S.currentNav === "whs") loadWhs();
}

/* ========== Sort helpers ========== */
function sortRows(rows, sort) {
  if (!sort || sort.col == null) return rows;
  return rows.slice().sort((a, b) => {
    const av = a[sort.col], bv = b[sort.col];
    if (/^-?\d+(\.\d+)?$/.test(String(av)) && /^-?\d+(\.\d+)?$/.test(String(bv))) return (parseFloat(av) - parseFloat(bv)) * sort.dir;
    return String(av).localeCompare(String(bv), "ar") * sort.dir;
  });
}
function paint(key, rows, rowFn, cols) { const prev = S.pg[key] || {}; S.pg[key] = { rows, rowFn, cols, page: prev.page || 1 }; draw(key); }
function draw(key) {
  const p = S.pg[key]; if (!p) return;
  const n = Math.max(1, Math.ceil(p.rows.length / PAGE));
  p.page = Math.min(Math.max(1, p.page), n);
  const sl = p.rows.slice((p.page - 1) * PAGE, p.page * PAGE);
  const body = $(key + "Body"); if (!body) return;
  body.innerHTML = sl.length ? sl.map(p.rowFn).join("") : `<tr><td class="empty" colspan="${p.cols}">لا توجد بيانات</td></tr>`;
  const pg = $(key + "Pager");
  if (pg) pg.innerHTML = p.rows.length > PAGE ? `<button class="btn-sm" data-pg="${key}" data-d="-1" ${p.page <= 1 ? "disabled" : ""}>السابقة</button><span>صفحة ${p.page} من ${n} — ${p.rows.length} سجل</span><button class="btn-sm" data-pg="${key}" data-d="1" ${p.page >= n ? "disabled" : ""}>التالية</button>` : "";
}
function sortHeaders(arr, key) {
  return arr.map((c, i) => `<th data-sort="${key}" data-col="${i}">${c}${S.sort[key] && S.sort[key].col === i ? (S.sort[key].dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("");
}
function actionsHtml(id, opts) {
  let html = '<td class="actions">';
  if (opts.edit) html += `<button class="btn-icon" data-rowact="edit" data-id="${esc(id)}" title="تعديل">✎</button>`;
  if (opts.setOpening) html += `<button class="btn-icon" data-rowact="opening" data-id="${esc(id)}" title="تحديد رصيد أول المدة">⚖</button>`;
  if (opts.del) html += `<button class="btn-icon danger" data-rowact="del" data-id="${esc(id)}" title="حذف">🗑</button>`;
  html += "</td>";
  return html;
}

/* ========== الحركات ========== */
const MOV_COLS = ["الرقم التسلسلي", "التاريخ", "النوع", "رقم المادة", "اسم المادة", "الكمية", "المستند", "ملاحظات", "اسم المستخدم", "تاريخ الإدخال", "الحالة"];
function filteredMovs() {
  let rows = S.data.ops.slice();
  const f = S.filters;
  if (f.type) rows = rows.filter(r => r[2] === f.type);
  if (f.status) rows = rows.filter(r => r[10] === f.status);
  if (f.item) rows = rows.filter(r => r[3] === f.item);
  if (f.doc) rows = rows.filter(r => r[6] === f.doc);
  if (f.user) rows = rows.filter(r => r[8] === f.user);
  if (f.dateFrom) rows = rows.filter(r => r[1] >= f.dateFrom);
  if (f.dateTo) rows = rows.filter(r => r[1] <= f.dateTo);
  if (f.q) { const q = f.q.toLowerCase(); rows = rows.filter(r => r.join(" ").toLowerCase().includes(q)); }
  return sortRows(rows, S.sort.movs);
}
function paintMovs() {
  const rows = filteredMovs(), isAll = S.currentWh === "ALL", canDel = S.user && S.user.isAdmin;
  $("movsHead").innerHTML = sortHeaders(MOV_COLS, "movs") + (isAll ? "<th>المستودع</th>" : "") + (canDel ? "<th></th>" : "");
  const cols = (isAll ? 12 : 11) + (canDel ? 1 : 0);
  paint("movs", rows, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><span class="tag ${r[2] === "إدخال" ? "in" : "out"}">${esc(r[2])}</span></td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td><td>${esc(r[7])}</td><td>${esc(r[8])}</td><td>${esc(r[9])}</td><td>${esc(r[10])}</td>${isAll ? `<td>${esc(r[11] || "")}</td>` : ""}${canDel ? actionsHtml(r[0], { del: true }) : ""}</tr>`, cols);
  $("movsNote").textContent = isAll ? "عرض مدمج — لا يمكن الإضافة في وضع الكل." : (S.data.ops.length >= 600 ? "يُعرض آخر 600 حركة فقط — التصدير شامل." : "");
}
["mfType", "mfStatus", "mfItem", "mfDoc", "mfUser", "mfDateFrom", "mfDateTo", "mfQ"].forEach(id => {
  const el = $(id); if (!el) return;
  el.addEventListener("input", () => {
    S.filters = { type: $("mfType").value, status: $("mfStatus").value, item: $("mfItem").value, doc: $("mfDoc").value, user: $("mfUser").value, dateFrom: $("mfDateFrom").value, dateTo: $("mfDateTo").value, q: $("mfQ").value };
    if (S.pg.movs) S.pg.movs.page = 1;
    paintMovs();
  });
});

/* item picker */
function pickItem() { const m = /^\s*(\d+)/.exec($("opItem").value); return m ? S.data.items.find(i => i[0] === m[1]) : null; }
let ddT;
function showDD() {
  const q = $("opItem").value.trim().toLowerCase(), dd = $("opDD");
  if (!q || /^\d+\s*-/.test(q)) { dd.hidden = true; return; }
  const out = [];
  for (let i = 0; i < S.data.items.length && out.length < 15; i++) { const r = S.data.items[i]; if (String(r[0]).startsWith(q) || String(r[1]).toLowerCase().includes(q)) out.push(r); }
  dd.innerHTML = out.map(r => `<div data-pick="${esc(r[0])}">${esc(r[0])} - ${esc(r[1])}</div>`).join("");
  dd.hidden = !out.length;
}
function pickDD(id) { const r = S.data.items.find(i => i[0] === id); if (!r) return; $("opItem").value = r[0] + " - " + r[1]; $("opDD").hidden = true; checkOp(); $("opQty").focus(); }
$("opItem").addEventListener("input", () => { clearTimeout(ddT); ddT = setTimeout(showDD, 120); });
$("opItem").addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); const f = $("opDD").querySelector("[data-pick]"); if (f) pickDD(f.dataset.pick); }
});
function checkOp() {
  const it = pickItem(), q = Number($("opQty").value), t = $("opType").value, d = $("opDoc").value;
  const hasBal = it && it[6] === 1;
  $("opBal").innerHTML = it ? (hasBal ? `الرصيد الحالي: <b>${it[5]}</b> ${esc(it[2])}` : `<span class="warn">⚠ لم يُحدد رصيد أول المدة لهذه المادة بعد. حدده من صفحة المواد.</span>`) : "";
  $("btnMoveSave").disabled = !(it && hasBal && (t === "إدخال" || t === "إخراج") && q > 0 && q % 1 === 0 && d && S.currentWh !== "ALL");
}
["opItem", "opType", "opQty", "opDoc"].forEach(i => $(i).addEventListener("input", checkOp));
["opType", "opDoc"].forEach(i => $(i).addEventListener("change", checkOp));
$("btnMoveSave").addEventListener("click", async () => {
  const it = pickItem(); if (!it) return;
  if (!(await confirm_("هل تريد حفظ هذه الحركة؟", "تأكيد الحفظ"))) return;
  const j = await call("addMove", { whId: S.currentWh, itemId: it[0], moveType: $("opType").value, qty: Number($("opQty").value), date: $("opDate").value, doc: $("opDoc").value, notes: $("opNotes").value });
  toast(j.message, j.ok);
  if (j.ok) { ["opItem", "opQty", "opNotes"].forEach(i => $(i).value = ""); $("opType").value = ""; $("opDoc").value = ""; await loadSnapshot(); }
});

/* ========== Row actions dispatch ========== */
function handleRowAct(act, id, sub) {
  if (act === "del") {
    if (S.currentNav === "movs") return delMovRow(id, sub);
    if (S.currentNav === "cats") return delCatRow(id);
    if (S.currentNav === "items") return delItemRow(id);
    if (S.currentNav === "docs") return delDocRow(id);
    if (S.currentNav === "whs") return delWhRow(id);
    if (S.currentNav === "users") return delUserRow(id);
  }
  if (act === "edit") {
    if (S.currentNav === "cats") return editCatRow(id);
    if (S.currentNav === "items") return editItemRow(id);
    if (S.currentNav === "docs") return editDocRow(id);
    if (S.currentNav === "whs") return editWhRow(id);
    if (S.currentNav === "users") return editUserRow(id);
  }
  if (act === "opening") return setOpeningRow(id);
}

/* ========== التصنيفات ========== */
function paintCats() {
  const q = ($("catSearch").value || "").toLowerCase();
  let rows = q ? S.master.cats.filter(c => (c[0] + " " + c[1]).toLowerCase().includes(q)) : S.master.cats.slice();
  rows = sortRows(rows, S.sort.cats);
  const canEdit = S.user && S.user.isAdmin;
  $("catsHead").innerHTML = sortHeaders(["الرقم التسلسلي", "اسم التصنيف"], "cats") + (canEdit ? "<th></th>" : "");
  paint("cats", rows, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td>${canEdit ? actionsHtml(r[0], { edit: true, del: true }) : ""}</tr>`, canEdit ? 3 : 2);
}
$("catSearch").addEventListener("input", paintCats);
$("btnCatNew").addEventListener("click", () => {
  openModal("إضافة تصنيف", `<div class="form-grid"><label>اسم التصنيف<input id="mdCatName" maxlength="80"></label></div>`, async () => {
    const name = $("mdCatName").value.trim();
    if (!name) return false;
    if (!(await confirm_("إضافة تصنيف «" + name + "»؟", "تأكيد الإضافة"))) return false;
    const j = await call("addCat", { name }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
});
function editCatRow(id) {
  const c = S.master.cats.find(x => x[0] === id); if (!c) return;
  openModal("تعديل تصنيف #" + id, `<div class="form-grid"><label>اسم التصنيف<input id="mdCatName" maxlength="80" value="${esc(c[1])}"></label></div>`, async () => {
    const name = $("mdCatName").value.trim();
    if (!name) return false;
    if (!(await confirm_("تعديل التصنيف؟", "تأكيد التعديل"))) return false;
    const j = await call("editCat", { id, name }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
}
async function delCatRow(id) {
  const c = S.master.cats.find(x => x[0] === id); if (!c) return;
  if (!(await confirm_("حذف التصنيف «" + c[1] + "»؟", "تأكيد الحذف"))) return;
  const j = await call("delCat", { id }); toast(j.message, j.ok);
  if (j.ok) await loadSnapshot();
}
$("btnCatExp").addEventListener("click", () => exportXls("التصنيفات", ["الرقم التسلسلي", "اسم التصنيف"], S.master.cats));
$("btnCatPrint").addEventListener("click", () => window.print());

/* ========== المواد ========== */
function paintItems() {
  const q = ($("itemSearch").value || "").toLowerCase(), fc = $("itemFilterCat").value;
  let rows = S.data.items.slice();
  if (fc) rows = rows.filter(i => i[3] === fc);
  if (q) rows = rows.filter(i => (i[0] + " " + i[1] + " " + i[3]).toLowerCase().includes(q));
  rows = sortRows(rows, S.sort.items);
  const isAdmin = S.user && S.user.isAdmin, canWrite = S.user && S.user.canWrite;
  $("itemsHead").innerHTML = sortHeaders(["الرقم التسلسلي", "اسم المادة", "الوحدة", "التصنيف", "أول المدة", "الرصيد الحالي"], "items") + ((isAdmin || canWrite) ? "<th></th>" : "");
  const showActions = isAdmin || canWrite;
  paint("items", rows, r => {
    const opening = r[4] === "" ? '<span class="warn">غير محدد</span>' : esc(r[4]);
    const current = r[5] === "" ? "0" : esc(r[5]);
    const opts = { edit: isAdmin, del: isAdmin, setOpening: canWrite };
    return `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${opening}</td><td><b>${current}</b></td>${showActions ? actionsHtml(r[0], opts) : ""}</tr>`;
  }, showActions ? 7 : 6);
  // populate category filter
  const cf = $("itemFilterCat");
  if (cf.options.length <= 1) cf.innerHTML = '<option value="">كل التصنيفات</option>' + S.master.cats.map(c => `<option value="${esc(c[1])}">${esc(c[1])}</option>`).join("");
}
$("itemSearch").addEventListener("input", paintItems);
$("itemFilterCat").addEventListener("change", paintItems);
$("btnItemNew").addEventListener("click", () => {
  const catsOpts = S.master.cats.map(c => `<option value="${esc(c[1])}">${esc(c[1])}</option>`).join("");
  openModal("إضافة مادة جديدة", `<div class="form-grid"><label>اسم المادة<input id="mdName" maxlength="120"></label><label>الوحدة<input id="mdUnit" maxlength="30"></label><label>التصنيف<select id="mdCat">${catsOpts}</select></label></div>`, async () => {
    const name = $("mdName").value.trim(), unit = $("mdUnit").value.trim(), category = $("mdCat").value;
    if (!name || !category) return false;
    if (!(await confirm_("إضافة المادة «" + name + "»؟", "تأكيد الإضافة"))) return false;
    const j = await call("addItem", { name, unit, category }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
});
function editItemRow(id) {
  const it = S.data.items.find(x => x[0] === id); if (!it) return;
  const catsOpts = S.master.cats.map(c => `<option value="${esc(c[1])}" ${c[1] === it[3] ? "selected" : ""}>${esc(c[1])}</option>`).join("");
  openModal("تعديل مادة #" + id, `<div class="form-grid"><label>اسم المادة<input id="mdName" maxlength="120" value="${esc(it[1])}"></label><label>الوحدة<input id="mdUnit" maxlength="30" value="${esc(it[2])}"></label><label>التصنيف<select id="mdCat">${catsOpts}</select></label></div>`, async () => {
    const name = $("mdName").value.trim(), unit = $("mdUnit").value.trim(), category = $("mdCat").value;
    if (!name || !category) return false;
    if (!(await confirm_("تعديل المادة؟", "تأكيد التعديل"))) return false;
    const j = await call("editItem", { id, name, unit, category }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
}
async function delItemRow(id) {
  const it = S.data.items.find(x => x[0] === id); if (!it) return;
  if (!(await confirm_("حذف المادة «" + it[1] + "»؟ لا يمكن التراجع.", "تأكيد الحذف"))) return;
  const j = await call("delItem", { id }); toast(j.message, j.ok);
  if (j.ok) await loadSnapshot();
}
function setOpeningRow(id) {
  if (S.currentWh === "ALL") return toast("اختر مستودعاً محدداً لتحديد رصيد أول المدة.", false);
  const it = S.data.items.find(x => x[0] === id); if (!it) return;
  const cur = it[4] || "0";
  openModal("تحديد رصيد أول المدة #" + id + " — " + it[1], `<div class="form-grid"><label>رصيد أول المدة (عدد صحيح ≥ 0)<input id="mdOpening" type="number" min="0" step="1" value="${esc(cur)}"></label><p class="hint">سيتم حفظ هذا الرصيد للمستودع الحالي فقط. لن يؤثر على المستودعات الأخرى.</p></div>`, async () => {
    const opening = Number($("mdOpening").value);
    if (!isFinite(opening) || opening < 0 || opening % 1 !== 0) { toast("أدخل عدداً صحيحاً ≥ 0.", false); return false; }
    if (!(await confirm_("حفظ رصيد أول المدة = " + opening + "؟", "تأكيد الحفظ"))) return false;
    const j = await call("setOpening", { whId: S.currentWh, itemId: id, opening }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
}
$("btnItemExp").addEventListener("click", () => exportXls("المواد", ["الرقم التسلسلي", "اسم المادة", "الوحدة", "التصنيف", "رصيد أول المدة", "الرصيد الحالي"], S.data.items.map(r => [r[0], r[1], r[2], r[3], r[4] || "-", r[5] || "0"])));
$("btnItemPrint").addEventListener("click", () => window.print());

/* ========== المستندات ========== */
function paintDocs() {
  const q = ($("docSearch").value || "").toLowerCase();
  let rows = q ? S.master.docs.filter(d => (d[0] + " " + d[1]).toLowerCase().includes(q)) : S.master.docs.slice();
  rows = sortRows(rows, S.sort.docs);
  const canEdit = S.user && S.user.isAdmin;
  $("docsHead").innerHTML = sortHeaders(["الرقم التسلسلي", "اسم المستند"], "docs") + (canEdit ? "<th></th>" : "");
  paint("docs", rows, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td>${canEdit ? actionsHtml(r[0], { edit: true, del: true }) : ""}</tr>`, canEdit ? 3 : 2);
}
$("docSearch").addEventListener("input", paintDocs);
$("btnDocNew").addEventListener("click", () => {
  openModal("إضافة مستند", `<div class="form-grid"><label>اسم المستند<input id="mdDocName" maxlength="80"></label></div>`, async () => {
    const name = $("mdDocName").value.trim();
    if (!name) return false;
    if (!(await confirm_("إضافة مستند؟", "تأكيد الإضافة"))) return false;
    const j = await call("addDoc", { name }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
});
function editDocRow(id) {
  const d = S.master.docs.find(x => x[0] === id); if (!d) return;
  openModal("تعديل مستند #" + id, `<div class="form-grid"><label>اسم المستند<input id="mdDocName" maxlength="80" value="${esc(d[1])}"></label></div>`, async () => {
    const name = $("mdDocName").value.trim();
    if (!name) return false;
    if (!(await confirm_("تعديل المستند؟", "تأكيد التعديل"))) return false;
    const j = await call("editDoc", { id, name }); toast(j.message, j.ok);
    if (j.ok) await loadSnapshot();
    return j.ok;
  });
}
async function delDocRow(id) {
  const d = S.master.docs.find(x => x[0] === id); if (!d) return;
  if (!(await confirm_("حذف المستند «" + d[1] + "»؟", "تأكيد الحذف"))) return;
  const j = await call("delDoc", { id }); toast(j.message, j.ok);
  if (j.ok) await loadSnapshot();
}
$("btnDocExp").addEventListener("click", () => exportXls("المستندات", ["الرقم التسلسلي", "اسم المستند"], S.master.docs));
$("btnDocPrint").addEventListener("click", () => window.print());

/* ========== المستودعات ========== */
async function loadWhs() {
  const j = await call("listWh", {});
  if (!j.ok) return toast(j.message, false);
  S._whList = j.warehouses;
  const canEdit = S.user && S.user.isAdmin;
  $("whsHead").innerHTML = "<th>ID</th><th>اسم المستودع</th><th>الحالة</th><th>تاريخ الإنشاء</th>" + (canEdit ? "<th></th>" : "");
  paint("whs", j.warehouses, w => `<tr><td>${esc(w.id)}</td><td>${esc(w.name)}</td><td>${esc(w.status)}</td><td>${esc(w.createdAt)}</td>${canEdit ? actionsHtml(w.id, { edit: true, del: true }) : ""}</tr>`, canEdit ? 5 : 4);
}
$("btnWhNew").addEventListener("click", () => {
  openModal("إنشاء مستودع جديد", `<div class="form-grid"><label>اسم المستودع<input id="mdWhName" maxlength="80"></label></div>`, async () => {
    const name = $("mdWhName").value.trim();
    if (!name) return false;
    if (!(await confirm_("سيتم إنشاء ملف Google Sheet جديد باسم «مستودع - " + name + "». متابعة؟", "تأكيد الإنشاء"))) return false;
    const j = await call("addWh", { name }); toast(j.message, j.ok);
    if (j.ok) { const init = await call("init", {}); if (init.ok) { S.whs = init.warehouses; let h = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join(""); if (S.user.isAdmin) h = '<option value="ALL">🌐 الكل (جميع المستودعات)</option>' + h; $("whSel").innerHTML = h; $("whSel").value = S.currentWh; } await loadWhs(); }
    return j.ok;
  });
});
function editWhRow(id) {
  const w = (S._whList || []).find(x => x.id === id); if (!w) return;
  openModal("تعديل مستودع #" + id, `<div class="form-grid"><label>اسم المستودع<input id="mdWhName" maxlength="80" value="${esc(w.name)}"></label><label>الحالة<select id="mdWhStatus"><option ${w.status === "نشط" ? "selected" : ""}>نشط</option><option ${w.status === "متوقف" ? "selected" : ""}>متوقف</option></select></label></div>`, async () => {
    const name = $("mdWhName").value.trim(), status = $("mdWhStatus").value;
    if (!name) return false;
    if (!(await confirm_("تعديل المستودع؟", "تأكيد التعديل"))) return false;
    const j = await call("editWh", { id, name, status }); toast(j.message, j.ok);
    if (j.ok) await loadWhs();
    return j.ok;
  });
}
async function delWhRow(id) {
  const w = (S._whList || []).find(x => x.id === id); if (!w) return;
  if (!(await confirm_("سيتم حذف المستودع «" + w.name + "» من القائمة (لن يُحذف ملف Google Sheet). متابعة؟", "تأكيد الحذف"))) return;
  const j = await call("delWh", { id }); toast(j.message, j.ok);
  if (j.ok) await loadWhs();
}
$("btnWhExp").addEventListener("click", () => exportXls("المستودعات", ["ID", "اسم المستودع", "الحالة", "تاريخ الإنشاء"], (S._whList || []).map(w => [w.id, w.name, w.status, w.createdAt])));
$("btnWhPrint").addEventListener("click", () => window.print());

/* ========== التقارير ========== */
function paintReports() {
  const rows = filteredMovs(), isAll = S.currentWh === "ALL";
  let ai = 0, ao = 0;
  rows.forEach(r => { const q = Number(r[5]) || 0; if (r[2] === "إدخال") ai += q; else if (r[2] === "إخراج") ao += q; });
  $("rpSum").innerHTML = `عدد الحركات: <b>${rows.length}</b> | إجمالي الإدخال: <b>${ai}</b> | إجمالي الإخراج: <b>${ao}</b>`;
  $("reportsHead").innerHTML = sortHeaders(MOV_COLS, "reports") + (isAll ? "<th>المستودع</th>" : "");
  paint("reports", rows, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><span class="tag ${r[2] === "إدخال" ? "in" : "out"}">${esc(r[2])}</span></td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td><td>${esc(r[7])}</td><td>${esc(r[8])}</td><td>${esc(r[9])}</td><td>${esc(r[10])}</td>${isAll ? `<td>${esc(r[11] || "")}</td>` : ""}</tr>`, isAll ? 12 : 11);
}
["rfType", "rfStatus", "rfItem", "rfDoc", "rfUser", "rfDateFrom", "rfDateTo", "rfQ"].forEach(id => {
  const el = $(id); if (!el) return;
  el.addEventListener("input", () => {
    S.filters = { type: $("rfType").value, status: $("rfStatus").value, item: $("rfItem").value, doc: $("rfDoc").value, user: $("rfUser").value, dateFrom: $("rfDateFrom").value, dateTo: $("rfDateTo").value, q: $("rfQ").value };
    if (S.pg.reports) S.pg.reports.page = 1;
    paintReports();
  });
});
$("btnRepPrint").addEventListener("click", () => window.print());
$("btnRepExp").addEventListener("click", () => {
  const rows = filteredMovs(), isAll = S.currentWh === "ALL";
  const head = [...MOV_COLS]; if (isAll) head.push("المستودع");
  exportXls("تقرير_الحركات", head, rows);
});

/* ========== المستخدمون ========== */
async function loadUsers() {
  const j = await call("listUsers", {}); if (!j.ok) return toast(j.message, false);
  S.users = j.users;
  $("usersHead").innerHTML = "<th>المعرف</th><th>اسم المستخدم</th><th>الاسم الكامل</th><th>البريد</th><th>الصلاحية</th><th>المستودعات</th><th></th>";
  paint("users", S.users, u => `<tr><td>${esc(u.id)}</td><td>${esc(u.username)}</td><td>${esc(u.fullName)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${esc(u.role === "مدير" ? "الكل" : u.warehouses.join("، "))}</td>${actionsHtml(u.id, { edit: true, del: true })}</tr>`, 7);
}
$("btnUserNew").addEventListener("click", () => {
  const whsOpts = S.whs.map(w => `<label class="chk-inline"><input type="checkbox" value="${esc(w.id)}"> ${esc(w.name)}</label>`).join("");
  openModal("إضافة مستخدم", `<div class="form-grid"><label>اسم المستخدم<input id="mdUsName" maxlength="40"></label><label>الاسم الكامل<input id="mdUsFull" maxlength="80"></label><label>البريد الإلكتروني<input id="mdUsMail" type="email" maxlength="100"></label><label>كلمة المرور (8+)<input id="mdUsPass" type="password" maxlength="100"></label><label>الصلاحية<select id="mdUsRole"><option>أمين مستودع</option><option>مشاهد</option><option>مدير</option></select></label></div><div id="mdUsWhBox" class="form-grid"><b>المستودعات:</b><div>${whsOpts}</div></div>`, async () => {
    const data = {
      username: $("mdUsName").value.trim(), fullName: $("mdUsFull").value.trim(), email: $("mdUsMail").value.trim(),
      password: $("mdUsPass").value, role: $("mdUsRole").value,
      warehouses: [...$("mdBody").querySelectorAll("input[type=checkbox]:checked")].map(c => c.value)
    };
    if (!(await confirm_("حفظ بيانات المستخدم؟", "تأكيد الحفظ"))) return false;
    const j = await call("saveUser", data); toast(j.message, j.ok);
    if (j.ok) await loadUsers();
    return j.ok;
  });
});
function editUserRow(id) {
  const u = S.users.find(x => x.id === id); if (!u) return;
  const whsOpts = S.whs.map(w => `<label class="chk-inline"><input type="checkbox" value="${esc(w.id)}" ${u.warehouses.includes(String(w.id)) ? "checked" : ""}> ${esc(w.name)}</label>`).join("");
  openModal("تعديل مستخدم #" + id, `<div class="form-grid"><label>اسم المستخدم<input id="mdUsName" maxlength="40" value="${esc(u.username)}"></label><label>الاسم الكامل<input id="mdUsFull" maxlength="80" value="${esc(u.fullName)}"></label><label>البريد الإلكتروني<input id="mdUsMail" type="email" maxlength="100" value="${esc(u.email)}"></label><label>كلمة المرور الجديدة (اترك فارغة لعدم التغيير)<input id="mdUsPass" type="password" maxlength="100"></label><label>الصلاحية<select id="mdUsRole"><option ${u.role === "أمين مستودع" ? "selected" : ""}>أمين مستودع</option><option ${u.role === "مشاهد" ? "selected" : ""}>مشاهد</option><option ${u.role === "مدير" ? "selected" : ""}>مدير</option></select></label></div><div id="mdUsWhBox" class="form-grid"><b>المستودعات:</b><div>${whsOpts}</div></div>`, async () => {
    const data = {
      id, username: $("mdUsName").value.trim(), fullName: $("mdUsFull").value.trim(), email: $("mdUsMail").value.trim(),
      password: $("mdUsPass").value, role: $("mdUsRole").value,
      warehouses: [...$("mdBody").querySelectorAll("input[type=checkbox]:checked")].map(c => c.value)
    };
    if (!(await confirm_("تعديل بيانات المستخدم؟", "تأكيد التعديل"))) return false;
    const j = await call("saveUser", data); toast(j.message, j.ok);
    if (j.ok) await loadUsers();
    return j.ok;
  });
}
async function delUserRow(id) {
  const u = S.users.find(x => x.id === id); if (!u) return;
  if (!(await confirm_("حذف المستخدم «" + u.username + "»؟", "تأكيد الحذف"))) return;
  const j = await call("delUser", { id }); toast(j.message, j.ok);
  if (j.ok) await loadUsers();
}
$("btnUserExp").addEventListener("click", () => exportXls("المستخدمون", ["المعرف", "اسم المستخدم", "الاسم الكامل", "البريد", "الصلاحية", "المستودعات"], S.users.map(u => [u.id, u.username, u.fullName, u.email, u.role, u.role === "مدير" ? "الكل" : u.warehouses.join("، ")])));
$("btnUserPrint").addEventListener("click", () => window.print());

/* ========== سجل التعديل ========== */
async function loadLog() {
  const j = await call("getLog", { limit: 1000 }); if (!j.ok) return toast(j.message, false);
  S.editLog = j.rows;
  $("logHead").innerHTML = "<th>الوقت</th><th>المستخدم</th><th>المستودع</th><th>الجدول</th><th>العملية</th><th>رقم السجل</th><th>التفاصيل</th>";
  paint("log", S.editLog, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td></tr>`, 7);
}
$("btnLogExp").addEventListener("click", () => exportXls("سجل_التعديل", ["الوقت", "المستخدم", "المستودع", "الجدول", "العملية", "رقم السجل", "التفاصيل"], S.editLog));
$("btnLogPrint").addEventListener("click", () => window.print());

/* ========== التدوير ========== */
function paintRoll() {
  $("rollWhName").textContent = S.currentWh === "ALL" ? "— (اختر مستودعاً محدداً)" : ($("whSel").selectedOptions[0] || {}).text || "";
}
$("btnRoll").addEventListener("click", async () => {
  if (S.currentWh === "ALL") return toast("اختر مستودعاً محدداً للتدوير.", false);
  const whName = ($("whSel").selectedOptions[0] || {}).text || "";
  if (!(await confirm_("سيتم ترحيل رصيد المستودع «" + whName + "». متابعة؟", "تأكيد التدوير"))) return;
  const j = await call("rollover", { whId: S.currentWh });
  toast(j.message, j.ok);
  if (j.ok) await loadSnapshot();
});

/* ========== تصدير Excel ========== */
function exportXls(name, head, rows) {
  const cell = v => {
    let s = String(v == null ? "" : v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    const isNum = /^-?\d+(\.\d+)?$/.test(s);
    return '<Cell><Data ss:Type="' + (isNum ? "Number" : "String") + '">' + esc(s) + '</Data></Cell>';
  };
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/></Style></Styles>\n<Worksheet ss:Name="تقرير"><Table>\n<Row>' + head.map(h => '<Cell ss:StyleID="h"><Data ss:Type="String">' + esc(h) + '</Data></Cell>').join('') + '</Row>\n' + rows.map(r => '<Row>' + r.map(cell).join('') + '</Row>').join('\n') + '\n</Table></Worksheet></Workbook>';
  const blob = new Blob(["\ufeff" + xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name + "_" + new Date().toISOString().slice(0, 10) + ".xls";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ========== Enter: نقل للحقل التالي ========== */
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.shiftKey || e.ctrlKey) return;
  if (e.target.closest("#loginForm")) return;
  const el = e.target;
  if (!el || !["INPUT", "SELECT"].includes(el.tagName)) return;
  if (el.closest("#modalOverlay")) return;
  e.preventDefault();
  const container = el.closest(".form-row") || el.closest(".form-grid") || el.closest(".card");
  if (!container) return;
  const fields = [...container.querySelectorAll("input:not([readonly]):not([type=checkbox]),select")].filter(x => x.offsetParent !== null);
  const idx = fields.indexOf(el);
  if (idx >= 0 && idx < fields.length - 1) fields[idx + 1].focus();
});

/* ========== SW + boot ========== */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
(async function boot() {
  if (!S.token) return showLogin();
  const j = await call("init", {});
  if (j.ok) enterApp(j); else { S.token = ""; sessionStorage.removeItem("wms_t"); showLogin(); }
})();
