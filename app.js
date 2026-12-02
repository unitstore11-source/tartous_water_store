"use strict";
const API = "https://script.google.com/macros/s/AKfycbwMugkK8D3tFrhu2agVnsDsgYnl9no_2Ozu0Q8Eb5-mmShaGa8SIcvFXRoX8Vc8aqTB1A/exec";
const PAGE = 50, IDLE_MS = 15 * 60 * 1000;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = {
  token: sessionStorage.getItem("wms_t") || "", user: null,
  whs: [], items: [], ops: [], cats: [], docs: [], users: [],
  pg: {}, cache: {}, map: {}, catMap: {}, docMap: {}, trunc: false
};
const TITLES = { secOps: "العمليات", secItems: "المواد", secCats: "التصنيفات", secDocs: "المستندات", secReports: "التقارير", secWh: "المستودعات", secRoll: "تدوير الرصيد", secUsers: "المستخدمون" };
let idleT, toastT, pend = 0;

/* ---------- الاتصال ---------- */
function busy(on) { pend += on ? 1 : -1; $("bar").hidden = pend <= 0; }
async function call(action, data) {
  busy(true);
  try {
    const r = await fetch(API, {
      method: "POST", credentials: "omit",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({}, data, { action, token: S.token }))
    });
    const j = await r.json();
    if (j.code === "AUTH" && S.user) { logout(false); $("loginErr").textContent = j.message; }
    return j;
  } catch (e) { return { ok: false, message: "تعذّر الاتصال بالخادم، تحقق من الشبكة." }; }
  finally { busy(false); }
}
function toast(m, ok) { const t = $("toast"); t.textContent = m; t.className = "show " + (ok ? "ok" : "err"); clearTimeout(toastT); toastT = setTimeout(() => t.className = "", 4000); }
async function act(btn, action, data, onOk) {
  btn.disabled = true;
  const j = await call(action, data);
  btn.disabled = false;
  toast(j.message || (j.ok ? "تم." : "خطأ"), j.ok);
  if (j.ok && onOk) onOk(j);
}

/* ---------- الدخول / الخروج ---------- */
function showLogin() { $("appView").hidden = true; $("loginView").hidden = false; $("lgUser").focus(); }
function enterApp(j) {
  S.user = j.user; S.whs = j.warehouses || [];
  $("loginView").hidden = true; $("appView").hidden = false;
  $("uName").textContent = S.user.fullName; $("uRole").textContent = S.user.role;
  document.querySelectorAll("[data-admin]").forEach(e => e.hidden = !S.user.isAdmin);
  document.querySelectorAll("[data-write]").forEach(e => e.hidden = !S.user.canWrite);
  $("whSel").innerHTML = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("");
  $("opDate").value = new Date().toISOString().slice(0, 10);
  nav("secOps");
  if (j.first && S.whs.length) setWh(S.whs[0].id, j.first); else loadWh();
  resetIdle();
}
async function logout(callServer) {
  if (callServer && S.token) call("logout", {});
  clearTimeout(idleT);
  S.token = ""; S.user = null; S.items = []; S.ops = []; S.users = []; S.cats = []; S.docs = [];
  S.pg = {}; S.cache = {};
  sessionStorage.removeItem("wms_t");
  document.querySelectorAll("tbody,.pager").forEach(e => e.innerHTML = "");
  $("lgPass").value = ""; showLogin();
}
function resetIdle() { clearTimeout(idleT); if (S.user) idleT = setTimeout(() => { logout(true); $("loginErr").textContent = "تم تسجيل الخروج لعدم النشاط."; }, IDLE_MS); }
let lastAct = 0;
["click", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, () => { const n = Date.now(); if (n - lastAct > 5000) { lastAct = n; resetIdle(); } }, { passive: true }));

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const b = $("lgBtn"); b.disabled = true; $("loginErr").textContent = "";
  const j = await call("login", { username: $("lgUser").value, password: $("lgPass").value });
  b.disabled = false;
  if (!j.ok) { $("loginErr").textContent = j.message || "فشل الدخول."; return; }
  S.token = j.token; sessionStorage.setItem("wms_t", j.token); $("lgPass").value = "";
  enterApp(j);
});
$("btnLogout").addEventListener("click", () => logout(true));

/* ---------- التنقل ---------- */
function nav(id) {
  if (["secWh", "secRoll", "secUsers"].includes(id) && !(S.user && S.user.isAdmin)) id = "secOps";
  document.querySelectorAll(".sec").forEach(s => s.hidden = s.id !== id);
  document.querySelectorAll("[data-nav]").forEach(b => b.classList.toggle("active", b.dataset.nav === id));
  $("secTitle").textContent = TITLES[id];
  if (id === "secWh") loadWhAdmin();
  if (id === "secUsers") loadUsers();
  if (S.pg[id.replace("sec", "").toLowerCase()]) draw(id.replace("sec", "").toLowerCase());
}

/* ---------- Pagination + الرسم ---------- */
function paint(key, rows, rowFn, cols) {
  const prev = S.pg[key] || {};
  S.pg[key] = { rows, rowFn, cols, page: prev.page || 1 };
  draw(key);
}
function draw(key) {
  const p = S.pg[key]; if (!p) return;
  const n = Math.max(1, Math.ceil(p.rows.length / PAGE));
  p.page = Math.min(Math.max(1, p.page), n);
  const sl = p.rows.slice((p.page - 1) * PAGE, p.page * PAGE);
  const body = $(key + "Body"); if (!body) return;
  body.innerHTML = sl.length ? sl.map(p.rowFn).join("") : `<tr><td class="empty" colspan="${p.cols}">لا توجد بيانات</td></tr>`;
  const pg = $(key + "Pager");
  if (pg) pg.innerHTML = `<button class="sub" data-pg="${key}" data-d="-1" ${p.page <= 1 ? "disabled" : ""}>السابقة</button><span>صفحة ${p.page} من ${n} — ${p.rows.length} سجل</span><button class="sub" data-pg="${key}" data-d="1" ${p.page >= n ? "disabled" : ""}>التالية</button>`;
}
const opRow = r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><span class="tag ${r[2] === "إدخال" ? "in" : "out"}">${esc(r[2])}</span></td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td><td>${esc(r[7])}</td><td>${esc(r[8])}</td><td>${esc(r[9])}</td></tr>`;
const itemRow = r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td><b>${esc(r[5])}</b></td></tr>`;
const catRow = r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2] || 0)}</td></tr>`;
const docRow = r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2] || 0)}</td></tr>`;

document.addEventListener("click", e => {
  if (!e.target.closest("#opDD,#opItem")) $("opDD").hidden = true;
  const b = e.target.closest("[data-nav],[data-pg],[data-edit],[data-pick]"); if (!b) return;
  if (b.dataset.pick) return pickDD(b.dataset.pick);
  if (b.dataset.nav) nav(b.dataset.nav);
  else if (b.dataset.pg) { S.pg[b.dataset.pg].page += +b.dataset.d; draw(b.dataset.pg); }
  else if (b.dataset.edit) editUser(+b.dataset.edit);
});

/* ---------- تحميل بيانات المستودع ---------- */
async function loadWh() {
  const id = $("whSel").value;
  if (!id) { S.items = []; S.ops = []; S.cats = []; S.docs = []; renderAll(); if (S.user) toast("لا يوجد مستودع مخصص لحسابك.", false); return; }
  if (S.cache[id]) setWh(id, null);
  const j = await call("snapshot", { whId: id });
  if (!j.ok) return toast(j.message, false);
  if ($("whSel").value === id) setWh(id, j);
}
function setWh(id, j) {
  if (j) S.cache[id] = { items: j.items || [], ops: j.operations || [], cats: j.cats || [], docs: j.docs || [], trunc: !!j.truncated };
  const c = S.cache[id];
  S.items = c.items; S.ops = c.ops; S.cats = c.cats; S.docs = c.docs; S.trunc = c.trunc;
  S.catMap = {}; S.cats.forEach(x => S.catMap[x[1]] = x);
  S.docMap = {}; S.docs.forEach(x => S.docMap[x[1]] = x);
  renderAll(); renderDropdowns();
}
function renderAll() {
  S.map = {}; S.items.forEach(i => S.map[i[0]] = i);
  paintItems(); paint("ops", S.ops.slice().reverse(), opRow, 10);
  paintCats(); paintDocs();
  applyReport(); checkOp();
  $("opsNote").textContent = S.trunc ? "يُعرض آخر 600 حركة فقط؛ التصدير يشمل كل السجل." : "";
}
function paintItems() {
  const q = $("itemQ").value.trim().toLowerCase();
  paint("items", q ? S.items.filter(i => (i[0] + " " + i[1] + " " + i[3]).toLowerCase().includes(q)) : S.items, itemRow, 6);
}
function paintCats() {
  const count = {};
  S.items.forEach(i => { count[i[3]] = (count[i[3]] || 0) + 1; });
  paint("cats", S.cats.map(c => [c[0], c[1], count[c[1]] || 0]), catRow, 3);
}
function paintDocs() {
  const count = {};
  S.ops.forEach(o => { count[o[6]] = (count[o[6]] || 0) + 1; });
  paint("docs", S.docs.map(d => [d[0], d[1], count[d[1]] || 0]), docRow, 3);
}
function renderDropdowns() {
  $("niCat").innerHTML = '<option value="">اختر التصنيف</option>' + S.cats.map(c => `<option value="${esc(c[1])}">${esc(c[1])}</option>`).join("");
  $("opDoc").innerHTML = '<option value="">اختر المستند</option>' + S.docs.map(d => `<option value="${esc(d[1])}">${esc(d[1])}</option>`).join("");
}
let qT;
$("itemQ").addEventListener("input", () => { clearTimeout(qT); qT = setTimeout(() => { if (S.pg.items) S.pg.items.page = 1; paintItems(); }, 150); });
function applyOp(j) { const it = S.map[j.op[3]]; if (it) it[5] = String(j.balance); S.ops.push(j.op); renderAll(); }
$("whSel").addEventListener("change", loadWh);

/* ---------- العمليات ---------- */
function pickItem() { const m = /^\s*(\d+)/.exec($("opItem").value); return m ? (S.map[m[1]] || null) : null; }
let ddT;
function showDD() {
  const q = $("opItem").value.trim().toLowerCase(), dd = $("opDD");
  if (!q || /^\d+\s*-/.test(q)) { dd.hidden = true; return; }
  const out = [];
  for (let i = 0; i < S.items.length && out.length < 15; i++) {
    const r = S.items[i];
    if (String(r[0]).startsWith(q) || String(r[1]).toLowerCase().includes(q)) out.push(r);
  }
  dd.innerHTML = out.map(r => `<div data-pick="${esc(r[0])}">${esc(r[0])} - ${esc(r[1])}</div>`).join("");
  dd.hidden = !out.length;
}
function pickDD(id) { const r = S.map[id]; if (!r) return; $("opItem").value = r[0] + " - " + r[1]; $("opDD").hidden = true; checkOp(); $("opQty").focus(); }
$("opItem").addEventListener("input", () => { clearTimeout(ddT); ddT = setTimeout(showDD, 120); });
$("opItem").addEventListener("keydown", e => {
  if (e.key === "Enter") {
    e.preventDefault();
    const f = $("opDD").querySelector("[data-pick]");
    if (S.map[$("opItem").value.trim()]) pickDD($("opItem").value.trim());
    else if (f) pickDD(f.dataset.pick);
  }
});
function checkOp() {
  const it = pickItem(), q = Number($("opQty").value), t = $("opType").value, d = $("opDoc").value;
  $("opBal").textContent = it ? `الرصيد الحالي: ${it[5]} ${it[2]}` : "";
  $("btnOp").disabled = !(it && (t === "إدخال" || t === "إخراج") && q > 0 && q % 1 === 0 && d);
}
["opItem", "opType", "opQty", "opDoc"].forEach(i => $(i).addEventListener("input", checkOp));
["opType", "opDoc"].forEach(i => $(i).addEventListener("change", checkOp));
$("btnOp").addEventListener("click", () => {
  const it = pickItem(); if (!it) return;
  act($("btnOp"), "addOp",
    { whId: $("whSel").value, itemId: it[0], moveType: $("opType").value, qty: Number($("opQty").value), date: $("opDate").value, doc: $("opDoc").value, notes: $("opNotes").value },
    j => { ["opItem", "opQty", "opNotes"].forEach(i => $(i).value = ""); $("opType").value = ""; $("opDoc").value = ""; applyOp(j); });
});

/* ---------- إضافة مادة ---------- */
$("btnItem").addEventListener("click", () => {
  if (!$("niName").value.trim()) return toast("يرجى إدخال اسم المادة.", false);
  const q = $("niCat").value;
  if (!q) return toast("اختر تصنيفاً (أضف تصنيفاً أولاً إن لم يوجد).", false);
  act($("btnItem"), "addItem",
    { whId: $("whSel").value, name: $("niName").value, unit: $("niUnit").value, category: q, openingBalance: Number($("niOpen").value || 0) },
    j => { ["niName", "niUnit", "niCat", "niOpen"].forEach(i => $(i).value = ""); S.items.push(j.item); renderAll(); });
});

/* ---------- إضافة تصنيف ---------- */
$("btnCat").addEventListener("click", () => {
  if (!$("ncName").value.trim()) return toast("يرجى إدخال اسم التصنيف.", false);
  act($("btnCat"), "addCat", { whId: $("whSel").value, name: $("ncName").value },
    j => { $("ncName").value = ""; S.cats.push(j.row); S.catMap[j.row[1]] = j.row; paintCats(); renderDropdowns(); });
});

/* ---------- إضافة مستند ---------- */
$("btnDoc").addEventListener("click", () => {
  if (!$("ndName").value.trim()) return toast("يرجى إدخال اسم المستند.", false);
  act($("btnDoc"), "addDoc", { whId: $("whSel").value, name: $("ndName").value },
    j => { $("ndName").value = ""; S.docs.push(j.row); S.docMap[j.row[1]] = j.row; paintDocs(); renderDropdowns(); });
});

/* ---------- التقارير ---------- */
function applyReport() {
  const t = $("rpType").value, s = $("rpStat").value; let a = 0, o = 0;
  const rows = S.ops.filter(r => (!t || r[2] === t) && (!s || r[8] === s));
  rows.forEach(r => { const q = Number(r[5]) || 0; if (r[2] === "إدخال") a += q; else if (r[2] === "إخراج") o += q; });
  $("rpSum").innerHTML = `عدد الحركات: <b>${rows.length}</b> | إجمالي الإدخال: <b>${a}</b> | إجمالي الإخراج: <b>${o}</b>`;
  paint("rep", rows, opRow, 10);
}
$("rpType").addEventListener("change", applyReport);
$("rpStat").addEventListener("change", applyReport);
$("btnPrint").addEventListener("click", () => window.print());

/* ---------- التصدير إلى Excel ---------- */
function exportXls(name, head, rows) {
  const cell = v => {
    let s = String(v == null ? "" : v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    const isNum = /^-?\d+(\.\d+)?$/.test(s);
    return '<Cell><Data ss:Type="' + (isNum ? "Number" : "String") + '">' + esc(s) + '</Data></Cell>';
  };
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n' +
    '<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/></Style></Styles>\n' +
    '<Worksheet ss:Name="تقرير"><Table>\n' +
    '<Row>' + head.map(h => '<Cell ss:StyleID="h"><Data ss:Type="String">' + esc(h) + '</Data></Cell>').join('') + '</Row>\n' +
    rows.map(r => '<Row>' + r.map(cell).join('') + '</Row>').join('\n') +
    '\n</Table></Worksheet></Workbook>';
  const blob = new Blob(["\ufeff" + xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name + "_" + new Date().toISOString().slice(0, 10) + ".xls";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const whName = () => ($("whSel").selectedOptions[0] || {}).text || "مستودع";
$("btnExpItems").addEventListener("click", () => exportXls("مواد_" + whName(), ["رقم المادة", "اسم المادة", "الوحدة", "التصنيف", "رصيد أول المدة", "الرصيد الحالي"], S.items));
$("btnExpOps").addEventListener("click", async () => {
  let ops = S.ops;
  if (S.trunc) { const j = await call("snapshot", { whId: $("whSel").value, all: 1 }); if (!j.ok) return toast(j.message, false); ops = j.operations; }
  const t = $("rpType").value, s = $("rpStat").value;
  exportXls("حركات_" + whName(),
    ["رقم العملية", "التاريخ", "النوع", "رقم المادة", "اسم المادة", "الكمية", "المستند", "ملاحظات", "الحالة", "المنفّذ"],
    ops.filter(r => (!t || r[2] === t) && (!s || r[8] === s)));
});

/* ---------- الإدارة ---------- */
async function loadWhAdmin() {
  const j = await call("listWarehouses", {}); if (!j.ok) return toast(j.message, false);
  paint("wh", j.warehouses, w => `<tr><td>${esc(w.id)}</td><td>${esc(w.name)}</td><td>${esc(w.status)}</td><td>${esc(w.createdAt)}</td></tr>`, 4);
}
$("btnWh").addEventListener("click", () => {
  if (!$("nwName").value.trim()) return toast("يرجى إدخال اسم المستودع.", false);
  act($("btnWh"), "createWarehouse", { name: $("nwName").value }, async () => {
    $("nwName").value = ""; loadWhAdmin();
    const j = await call("init", {});
    if (j.ok) {
      S.whs = j.warehouses;
      $("whSel").innerHTML = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("");
      loadWh();
    }
  });
});
$("btnRoll").addEventListener("click", () => {
  const id = $("whSel").value; if (!id) return;
  if (!confirm(`سيتم تدوير رصيد المستودع «${$("whSel").selectedOptions[0].text}» (${S.items.length} مادة). هل تريد المتابعة؟`)) return;
  act($("btnRoll"), "rollover", { whId: id }, loadWh);
});

async function loadUsers() {
  const j = await call("listUsers", {}); if (!j.ok) return toast(j.message, false);
  S.users = j.users;
  paint("users", S.users, (u) => `<tr><td>${esc(u.id)}</td><td>${esc(u.username)}</td><td>${esc(u.fullName)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${esc(u.role === "مدير" ? "الكل" : u.warehouses.join("، "))}</td><td><button class="sub" data-edit="${S.users.indexOf(u)}">تعديل</button></td></tr>`, 7);
  resetUser();
}
function drawChecks(sel) {
  $("usChecks").innerHTML = S.whs.map(w => `<label><input type="checkbox" value="${esc(w.id)}" ${sel.includes(String(w.id)) ? "checked" : ""}>${esc(w.name)}</label>`).join("");
  $("usWhBox").hidden = $("usRole").value === "مدير";
}
function resetUser() { ["usId", "usName", "usFull", "usMail", "usPass"].forEach(i => $(i).value = ""); $("usRole").value = "أمين مستودع"; drawChecks([]); }
function editUser(i) {
  const u = S.users[i]; if (!u) return;
  $("usId").value = u.id; $("usName").value = u.username; $("usFull").value = u.fullName;
  $("usMail").value = u.email || ""; $("usPass").value = ""; $("usRole").value = u.role; drawChecks(u.warehouses);
}
$("usRole").addEventListener("change", () => drawChecks([...document.querySelectorAll("#usChecks input:checked")].map(c => c.value)));
$("btnUserNew").addEventListener("click", resetUser);
$("btnUser").addEventListener("click", () => {
  act($("btnUser"), "saveUser",
    { id: $("usId").value, username: $("usName").value, fullName: $("usFull").value, email: $("usMail").value, password: $("usPass").value, role: $("usRole").value,
      warehouses: [...document.querySelectorAll("#usChecks input:checked")].map(c => c.value) },
    loadUsers);
});

/* ---------- SW + boot ---------- */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
(async function boot() {
  if (!S.token) return showLogin();
  const j = await call("init", {});
  if (j.ok) enterApp(j); else { S.token = ""; sessionStorage.removeItem("wms_t"); showLogin(); }
})();
