"use strict";
const API = "https://script.google.com/macros/s/AKfycbzWpGqkmgtRwjnHldL8nEWDeSSaPZpa0ffAO5qgGDjwl43lfqUeWpEr-v-n2KZt125Ztg/exec";
const PAGE = 50, IDLE_MS = 15 * 60 * 1000;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const S = {
  token: sessionStorage.getItem("wms_t") || "", user: null, whs: [], currentWh: "",
  master: { cats: [], items: [], docs: [] }, data: { items: [], ops: [] },
  users: [], editLog: [], pg: {},
  sort: { movs: { col: 0, dir: -1 }, reports: { col: 0, dir: -1 }, items: { col: 0, dir: 1 }, cats: { col: 0, dir: 1 }, docs: { col: 0, dir: 1 } },
  filters: { movs: {}, reports: {} },
  selected: { cats: null, items: null, docs: null, whs: null, users: null, movs: null }
};
const TITLES = { movs: "الحركات", roll: "تدوير الرصيد", cats: "التصنيفات", items: "المواد", docs: "المستندات", whs: "المستودعات", reports: "تقرير الحركات", users: "المستخدمون", log: "سجل التعديل" };
const ADMIN_NAV = ["roll", "users", "log"];
let idleT, toastT, pend = 0;

/* ============ الاتصال ============ */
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
async function act(action, data, confirmMsg) {
  if (confirmMsg && !confirm(confirmMsg)) return { ok: false, cancelled: true };
  const j = await call(action, data);
  toast(j.message || (j.ok ? "تم." : "خطأ"), j.ok);
  return j;
}

/* ============ الدخول ============ */
function showLogin() { $("appView").hidden = true; $("loginView").hidden = false; $("lgUser").focus(); }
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
  const show = $("lgChangePw").checked;
  $("lgNewPass").style.display = show ? "block" : "none";
  $("lgNewPass2").style.display = show ? "block" : "none";
});
$("btnLogout").addEventListener("click", () => doLogout(true));

function enterApp(j) {
  S.user = j.user; S.whs = j.warehouses || [];
  $("loginView").hidden = true; $("appView").hidden = false;
  $("uName").textContent = S.user.fullName; $("uRole").textContent = S.user.role;
  document.querySelectorAll("[data-admin]").forEach(e => e.hidden = !S.user.isAdmin);
  document.querySelectorAll("[data-write]").forEach(e => e.hidden = !S.user.canWrite);
  let html = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("");
  if (S.user.isAdmin) html = `<option value="ALL">🌐 الكل</option>` + html;
  $("whSel").innerHTML = html;
  S.currentWh = S.user.isAdmin ? "ALL" : (S.whs[0] ? S.whs[0].id : "");
  $("whSel").value = S.currentWh;
  $("opDate").value = new Date().toISOString().slice(0, 10);
  if (j.first) applySnapshot(j.first); else if (S.currentWh) loadSnapshot();
  nav("movs"); resetIdle();
}
async function doLogout(callServer) {
  if (callServer && S.token) call("logout", {});
  clearTimeout(idleT);
  S.token = ""; S.user = null; S.whs = []; S.master = { cats: [], items: [], docs: [] }; S.data = { items: [], ops: [] }; S.users = []; S.editLog = []; S.pg = {};
  sessionStorage.removeItem("wms_t");
  document.querySelectorAll("tbody,.pager").forEach(e => e.innerHTML = "");
  ["lgPass", "lgNewPass", "lgNewPass2"].forEach(i => $(i).value = "");
  $("lgChangePw").checked = false; $("lgNewPass").style.display = "none"; $("lgNewPass2").style.display = "none";
  showLogin();
}

/* ============ Nav ============ */
function nav(id) {
  if (ADMIN_NAV.includes(id) && !(S.user && S.user.isAdmin)) id = "movs";
  document.querySelectorAll(".sec").forEach(s => s.hidden = s.id !== "sec-" + id);
  document.querySelectorAll("[data-nav]").forEach(b => b.classList.toggle("active", b.dataset.nav === id));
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
document.addEventListener("click", e => {
  if (!e.target.closest("#opDD,#opItem")) $("opDD").hidden = true;
  const b = e.target.closest("[data-nav],[data-pg],[data-pick]");
  if (!b) return;
  if (b.dataset.pick) return pickDD(b.dataset.pick);
  if (b.dataset.nav) nav(b.dataset.nav);
  else if (b.dataset.pg) { S.pg[b.dataset.pg].page += +b.dataset.d; draw(b.dataset.pg); }
});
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
  $("niCat").innerHTML = '<option value="">اختر التصنيف</option>' + S.master.cats.map(c => `<option value="${esc(c[1])}">${esc(c[1])}</option>`).join("");
  $("mfItem").innerHTML = '<option value="">كل المواد</option>' + S.data.items.map(i => `<option value="${esc(i[0])}">${esc(i[0])} - ${esc(i[1])}</option>`).join("");
  $("mfDoc").innerHTML = '<option value="">كل المستندات</option>' + S.master.docs.map(d => `<option value="${esc(d[1])}">${esc(d[1])}</option>`).join("");
  const users = new Set(S.data.ops.map(o => o[8]));
  $("mfUser").innerHTML = '<option value="">كل المستخدمين</option>' + [...users].map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
  const navId = [...document.querySelectorAll("[data-nav].active")].map(b => b.dataset.nav)[0] || "movs";
  if (navId === "movs") paintMovs();
  else if (navId === "items") paintItems();
  else if (navId === "reports") paintReports();
  else if (navId === "cats") paintCats();
  else if (navId === "docs") paintDocs();
}

/* ============ أدوات ============ */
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
  const pg = $(key + "Pager"); if (pg) pg.innerHTML = `<button class="sub" data-pg="${key}" data-d="-1" ${p.page <= 1 ? "disabled" : ""}>السابقة</button><span>صفحة ${p.page} من ${n} — ${p.rows.length} سجل</span><button class="sub" data-pg="${key}" data-d="1" ${p.page >= n ? "disabled" : ""}>التالية</button>`;
}
document.addEventListener("click", e => {
  const th = e.target.closest("th[data-sort]"); if (!th) return;
  const s = th.dataset.sort, col = +th.dataset.col, st = S.sort[s];
  if (st.col === col) st.dir = -st.dir; else { st.col = col; st.dir = 1; }
  nav(s === "reports" ? "reports" : s);
});
function sortHeaders(arr, key) {
  return arr.map((c, i) => `<th data-sort="${key}" data-col="${i}" style="cursor:pointer">${c}${S.sort[key].col === i ? (S.sort[key].dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("");
}

/* ============ الحركات ============ */
const MOV_COLS = ["الرقم التسلسلي", "التاريخ", "النوع", "رقم المادة", "اسم المادة", "الكمية", "المستند", "ملاحظات", "اسم المستخدم", "تاريخ الإدخال", "الحالة"];
function filteredMovs() {
  let rows = S.data.ops.slice();
  const f = S.filters.movs;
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
  const rows = filteredMovs(), isAll = S.currentWh === "ALL";
  $("movsHead").innerHTML = sortHeaders(MOV_COLS, "movs") + (isAll ? "<th>المستودع</th>" : "");
  paint("movs", rows, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><span class="tag ${r[2] === "إدخال" ? "in" : "out"}">${esc(r[2])}</span></td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td><td>${esc(r[7])}</td><td>${esc(r[8])}</td><td>${esc(r[9])}</td><td>${esc(r[10])}</td>${isAll ? `<td>${esc(r[11] || "")}</td>` : ""}</tr>`, isAll ? 12 : 11);
  $("movsNote").textContent = isAll ? "عرض مدمج لكل المستودعات — لا يمكن الإضافة في وضع الكل. اختر مستودعاً محدداً للإضافة." : (S.data.ops.length >= 600 ? "يُعرض آخر 600 حركة فقط — التصدير شامل." : "");
}
["mfType", "mfStatus", "mfItem", "mfDoc", "mfUser", "mfDateFrom", "mfDateTo", "mfQ"].forEach(id => {
  const el = $(id); if (!el) return;
  el.addEventListener("input", () => {
    S.filters.movs = { type: $("mfType").value, status: $("mfStatus").value, item: $("mfItem").value, doc: $("mfDoc").value, user: $("mfUser").value, dateFrom: $("mfDateFrom").value, dateTo: $("mfDateTo").value, q: $("mfQ").value };
    S.pg.movs = { ...(S.pg.movs || {}), page: 1 }; paintMovs();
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
  $("opBal").textContent = it ? `الرصيد الحالي: ${it[5]} ${it[2]}` : "";
  $("btnMoveSave").disabled = !(it && (t === "إدخال" || t === "إخراج") && q > 0 && q % 1 === 0 && d && S.currentWh !== "ALL");
}
["opItem", "opType", "opQty", "opDoc"].forEach(i => $(i).addEventListener("input", checkOp));
["opType", "opDoc"].forEach(i => $(i).addEventListener("change", checkOp));
$("btnMoveSave").addEventListener("click", async () => {
  const it = pickItem(); if (!it) return;
  const j = await act("addMove", { whId: S.currentWh, itemId: it[0], moveType: $("opType").value, qty: Number($("opQty").value), date: $("opDate").value, doc: $("opDoc").value, notes: $("opNotes").value }, "تأكيد حفظ الحركة؟");
  if (j.ok) { ["opItem", "opQty", "opNotes"].forEach(i => $(i).value = ""); $("opType").value = ""; $("opDoc").value = ""; await loadSnapshot(); }
});

/* ============ التصنيفات ============ */
function paintCats() {
  const q = ($("catSearch").value || "").toLowerCase();
  let rows = q ? S.master.cats.filter(c => (c[0] + " " + c[1]).toLowerCase().includes(q)) : S.master.cats.slice();
  rows = sortRows(rows, S.sort.cats);
  $("catsHead").innerHTML = sortHeaders(["الرقم التسلسلي", "اسم التصنيف"], "cats");
  paint("cats", rows, r => `<tr data-sel="${esc(r[0])}" class="${S.selected.cats === r[0] ? "sel" : ""}"><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`, 2);
}
$("catSearch").addEventListener("input", paintCats);
$("catsBody").addEventListener("click", e => {
  const tr = e.target.closest("tr[data-sel]"); if (!tr) return;
  S.selected.cats = tr.dataset.sel; const c = S.master.cats.find(x => x[0] === tr.dataset.sel);
  if (c) { $("catId").value = c[0]; $("catName").value = c[1]; }
  paintCats();
});
$("btnCatNew").addEventListener("click", () => { S.selected.cats = null; $("catId").value = ""; $("catName").value = ""; $("catName").focus(); paintCats(); });
$("btnCatSave").addEventListener("click", async () => {
  const id = $("catId").value, name = $("catName").value;
  if (!name.trim()) return toast("أدخل اسم التصنيف.", false);
  const act_ = id ? "editCat" : "addCat";
  const j = await act(act_, { id, name }, id ? "تأكيد تعديل التصنيف؟" : "تأكيد إضافة التصنيف؟");
  if (j.ok) { $("catId").value = ""; $("catName").value = ""; await loadSnapshot(); }
});
$("btnCatDel").addEventListener("click", async () => {
  const id = $("catId").value || S.selected.cats;
  if (!id) return toast("اختر تصنيفاً للحذف.", false);
  const j = await act("delCat", { id }, "تأكيد حذف التصنيف؟");
  if (j.ok) { $("catId").value = ""; $("catName").value = ""; await loadSnapshot(); }
});
$("btnCatExp").addEventListener("click", () => exportXls("التصنيفات", ["الرقم التسلسلي", "اسم التصنيف"], S.master.cats));
$("btnCatPrint").addEventListener("click", () => window.print());

/* ============ المواد ============ */
function paintItems() {
  const q = ($("itemSearch").value || "").toLowerCase(), fc = $("itemFilterCat").value;
  let rows = S.data.items.slice();
  if (fc) rows = rows.filter(i => i[3] === fc);
  if (q) rows = rows.filter(i => (i[0] + " " + i[1] + " " + i[3]).toLowerCase().includes(q));
  rows = sortRows(rows, S.sort.items);
  $("itemsHead").innerHTML = sortHeaders(["الرقم التسلسلي", "اسم المادة", "الوحدة", "التصنيف", "رصيد أول المدة", "الرصيد الحالي"], "items");
  paint("items", rows, r => `<tr data-sel="${esc(r[0])}" class="${S.selected.items === r[0] ? "sel" : ""}"><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td><b>${esc(r[5])}</b></td></tr>`, 6);
}
$("itemSearch").addEventListener("input", paintItems);
$("itemFilterCat").addEventListener("change", paintItems);
$("itemsBody").addEventListener("click", e => {
  const tr = e.target.closest("tr[data-sel]"); if (!tr) return;
  S.selected.items = tr.dataset.sel; const it = S.data.items.find(x => x[0] === tr.dataset.sel);
  if (it) { $("itemId").value = it[0]; $("itemName").value = it[1]; $("itemUnit").value = it[2]; $("itemCat").value = it[3]; }
  paintItems();
});
$("btnItemNew").addEventListener("click", () => { S.selected.items = null; ["itemId", "itemName", "itemUnit", "itemCat"].forEach(i => $(i).value = ""); $("itemName").focus(); paintItems(); });
$("btnItemSave").addEventListener("click", async () => {
  const id = $("itemId").value, name = $("itemName").value, unit = $("itemUnit").value, cat = $("itemCat").value;
  if (!name.trim() || !cat) return toast("أدخل اسم المادة والتصنيف.", false);
  const j = await act(id ? "editItem" : "addItem", { id, name, unit, category: cat }, id ? "تأكيد تعديل المادة؟" : "تأكيد إضافة المادة؟");
  if (j.ok) { ["itemId", "itemName", "itemUnit", "itemCat"].forEach(i => $(i).value = ""); await loadSnapshot(); }
});
$("btnItemDel").addEventListener("click", async () => {
  const id = $("itemId").value || S.selected.items; if (!id) return toast("اختر مادة.", false);
  const j = await act("delItem", { id }, "تأكيد حذف المادة؟");
  if (j.ok) { ["itemId", "itemName", "itemUnit", "itemCat"].forEach(i => $(i).value = ""); await loadSnapshot(); }
});
$("btnItemExp").addEventListener("click", () => exportXls("المواد", ["الرقم التسلسلي", "اسم المادة", "الوحدة", "التصنيف", "رصيد أول المدة", "الرصيد الحالي"], S.data.items));
$("btnItemPrint").addEventListener("click", () => window.print());

/* ============ المستندات ============ */
function paintDocs() {
  const q = ($("docSearch").value || "").toLowerCase();
  let rows = q ? S.master.docs.filter(d => (d[0] + " " + d[1]).toLowerCase().includes(q)) : S.master.docs.slice();
  rows = sortRows(rows, S.sort.docs);
  $("docsHead").innerHTML = sortHeaders(["الرقم التسلسلي", "اسم المستند"], "docs");
  paint("docs", rows, r => `<tr data-sel="${esc(r[0])}" class="${S.selected.docs === r[0] ? "sel" : ""}"><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`, 2);
}
$("docSearch").addEventListener("input", paintDocs);
$("docsBody").addEventListener("click", e => {
  const tr = e.target.closest("tr[data-sel]"); if (!tr) return;
  S.selected.docs = tr.dataset.sel; const d = S.master.docs.find(x => x[0] === tr.dataset.sel);
  if (d) { $("docId").value = d[0]; $("docName").value = d[1]; } paintDocs();
});
$("btnDocNew").addEventListener("click", () => { S.selected.docs = null; $("docId").value = ""; $("docName").value = ""; $("docName").focus(); paintDocs(); });
$("btnDocSave").addEventListener("click", async () => {
  const id = $("docId").value, name = $("docName").value;
  if (!name.trim()) return toast("أدخل اسم المستند.", false);
  const j = await act(id ? "editDoc" : "addDoc", { id, name }, id ? "تأكيد التعديل؟" : "تأكيد الإضافة؟");
  if (j.ok) { $("docId").value = ""; $("docName").value = ""; await loadSnapshot(); }
});
$("btnDocDel").addEventListener("click", async () => {
  const id = $("docId").value || S.selected.docs; if (!id) return toast("اختر مستنداً.", false);
  const j = await act("delDoc", { id }, "تأكيد الحذف؟");
  if (j.ok) { $("docId").value = ""; $("docName").value = ""; await loadSnapshot(); }
});
$("btnDocExp").addEventListener("click", () => exportXls("المستندات", ["الرقم التسلسلي", "اسم المستند"], S.master.docs));
$("btnDocPrint").addEventListener("click", () => window.print());

/* ============ المستودعات ============ */
async function loadWhs() {
  const j = await call("listWh", {});
  if (!j.ok) return toast(j.message, false);
  $("whsHead").innerHTML = "<th>ID</th><th>اسم المستودع</th><th>الحالة</th><th>تاريخ الإنشاء</th>";
  paint("whs", j.warehouses, r => `<tr data-sel="${esc(r.id)}" class="${S.selected.whs === r.id ? "sel" : ""}"><td>${esc(r.id)}</td><td>${esc(r.name)}</td><td>${esc(r.status)}</td><td>${esc(r.createdAt)}</td></tr>`, 4);
  S._whList = j.warehouses;
}
$("whsBody").addEventListener("click", e => {
  const tr = e.target.closest("tr[data-sel]"); if (!tr) return;
  S.selected.whs = tr.dataset.sel;
  const w = (S._whList || []).find(x => x.id === tr.dataset.sel);
  if (w) { $("whId").value = w.id; $("whName").value = w.name; $("whStatus").value = w.status; }
  loadWhs();
});
$("btnWhNew").addEventListener("click", () => { S.selected.whs = null; $("whId").value = ""; $("whName").value = ""; $("whStatus").value = "نشط"; $("whName").focus(); });
$("btnWhSave").addEventListener("click", async () => {
  const id = $("whId").value, name = $("whName").value, status = $("whStatus").value;
  if (!name.trim()) return toast("أدخل اسم المستودع.", false);
  const j = await act(id ? "editWh" : "addWh", { id, name, status }, id ? "تأكيد التعديل؟" : "تأكيد إنشاء مستودع جديد؟");
  if (j.ok) { $("whId").value = ""; $("whName").value = ""; await loadWhs(); const init = await call("init", {}); if (init.ok) enterApp(init); }
});
$("btnWhDel").addEventListener("click", async () => {
  const id = $("whId").value || S.selected.whs; if (!id) return toast("اختر مستودعاً.", false);
  const j = await act("delWh", { id }, "حذف المستودع من القائمة (لن يُحذف الملف)؟");
  if (j.ok) { $("whId").value = ""; $("whName").value = ""; await loadWhs(); }
});
$("btnWhExp").addEventListener("click", () => exportXls("المستودعات", ["ID", "اسم المستودع", "الحالة", "تاريخ الإنشاء"], (S._whList || []).map(w => [w.id, w.name, w.status, w.createdAt])));
$("btnWhPrint").addEventListener("click", () => window.print());

/* ============ التقارير ============ */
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
    S.filters.movs = { type: $("rfType").value, status: $("rfStatus").value, item: $("rfItem").value, doc: $("rfDoc").value, user: $("rfUser").value, dateFrom: $("rfDateFrom").value, dateTo: $("rfDateTo").value, q: $("rfQ").value };
    S.pg.reports = { ...(S.pg.reports || {}), page: 1 }; paintReports();
  });
});
$("btnRepPrint").addEventListener("click", () => window.print());
$("btnRepExp").addEventListener("click", () => {
  const rows = filteredMovs(), isAll = S.currentWh === "ALL";
  const head = [...MOV_COLS]; if (isAll) head.push("المستودع");
  exportXls("تقرير_الحركات", head, rows);
});

/* ============ المستخدمون ============ */
async function loadUsers() {
  const j = await call("listUsers", {}); if (!j.ok) return toast(j.message, false);
  S.users = j.users;
  $("usersHead").innerHTML = "<th>المعرف</th><th>اسم المستخدم</th><th>الاسم الكامل</th><th>البريد</th><th>الصلاحية</th><th>المستودعات</th>";
  paint("users", S.users, u => `<tr data-sel="${esc(u.id)}"><td>${esc(u.id)}</td><td>${esc(u.username)}</td><td>${esc(u.fullName)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${esc(u.role === "مدير" ? "الكل" : u.warehouses.join("، "))}</td></tr>`, 6);
  drawChecks([]);
}
$("usersBody").addEventListener("click", e => {
  const tr = e.target.closest("tr[data-sel]"); if (!tr) return;
  const u = S.users.find(x => x.id === tr.dataset.sel); if (!u) return;
  $("usId").value = u.id; $("usName").value = u.username; $("usFull").value = u.fullName;
  $("usMail").value = u.email || ""; $("usPass").value = ""; $("usRole").value = u.role;
  drawChecks(u.warehouses);
});
function drawChecks(sel) {
  $("usChecks").innerHTML = S.whs.map(w => `<label><input type="checkbox" value="${esc(w.id)}" ${sel.includes(String(w.id)) ? "checked" : ""}>${esc(w.name)}</label>`).join("");
  $("usWhBox").hidden = $("usRole").value === "مدير";
}
function resetUser() { ["usId", "usName", "usFull", "usMail", "usPass"].forEach(i => $(i).value = ""); $("usRole").value = "أمين مستودع"; drawChecks([]); }
$("usRole").addEventListener("change", () => drawChecks([...document.querySelectorAll("#usChecks input:checked")].map(c => c.value)));
$("btnUserNew").addEventListener("click", resetUser);
$("btnUserSave").addEventListener("click", async () => {
  const data = { id: $("usId").value, username: $("usName").value, fullName: $("usFull").value, email: $("usMail").value, password: $("usPass").value, role: $("usRole").value, warehouses: [...document.querySelectorAll("#usChecks input:checked")].map(c => c.value) };
  const j = await act("saveUser", data, data.id ? "تأكيد تعديل المستخدم؟" : "تأكيد إضافة مستخدم؟");
  if (j.ok) { resetUser(); await loadUsers(); }
});
$("btnUserDel").addEventListener("click", async () => {
  const id = $("usId").value; if (!id) return toast("اختر مستخدماً.", false);
  const j = await act("delUser", { id }, "تأكيد حذف المستخدم؟");
  if (j.ok) { resetUser(); await loadUsers(); }
});
$("btnUserExp").addEventListener("click", () => exportXls("المستخدمون", ["المعرف", "اسم المستخدم", "الاسم الكامل", "البريد", "الصلاحية", "المستودعات"], S.users.map(u => [u.id, u.username, u.fullName, u.email, u.role, u.role === "مدير" ? "الكل" : u.warehouses.join("، ")])));
$("btnUserPrint").addEventListener("click", () => window.print());

/* ============ سجل التعديل ============ */
async function loadLog() {
  const j = await call("getLog", { limit: 1000 }); if (!j.ok) return toast(j.message, false);
  S.editLog = j.rows;
  $("logHead").innerHTML = "<th>الوقت</th><th>المستخدم</th><th>المستودع</th><th>الجدول</th><th>العملية</th><th>رقم السجل</th><th>التفاصيل</th>";
  paint("log", S.editLog, r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td></tr>`, 7);
}
$("btnLogExp").addEventListener("click", () => exportXls("سجل_التعديل", ["الوقت", "المستخدم", "المستودع", "الجدول", "العملية", "رقم السجل", "التفاصيل"], S.editLog));
$("btnLogPrint").addEventListener("click", () => window.print());

/* ============ التدوير ============ */
function paintRoll() {
  $("rollWhName").textContent = S.currentWh === "ALL" ? "— (اختر مستودعاً محدداً)" : ($("whSel").selectedOptions[0] || {}).text || "";
}
$("btnRoll").addEventListener("click", async () => {
  if (S.currentWh === "ALL") return toast("اختر مستودعاً محدداً للتدوير.", false);
  if (!confirm("سيتم ترحيل رصيد المستودع الحالي. هل أنت متأكد؟")) return;
  const j = await call("rollover", { whId: S.currentWh });
  toast(j.message, j.ok);
  if (j.ok) await loadSnapshot();
});

/* ============ التصدير ============ */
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
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ============ Enter ينتقل للحقل التالي ============ */
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.shiftKey || e.ctrlKey) return;
  const el = e.target;
  if (!el || !["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) return;
  if (el.tagName === "TEXTAREA") return;
  e.preventDefault();
  const form = el.closest(".form-row") || el.closest(".card");
  if (!form) return;
  const fields = [...form.querySelectorAll("input:not([readonly]):not([type=checkbox]), select")].filter(x => x.offsetParent !== null);
  const idx = fields.indexOf(el);
  if (idx >= 0 && idx < fields.length - 1) fields[idx + 1].focus();
});

/* ============ SW + boot ============ */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
(async function boot() {
  if (!S.token) return showLogin();
  const j = await call("init", {});
  if (j.ok) enterApp(j); else { S.token = ""; sessionStorage.removeItem("wms_t"); showLogin(); }
})();
