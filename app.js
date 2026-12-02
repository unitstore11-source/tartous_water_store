
"use strict";
const API = "https://script.google.com/macros/s/AKfycbwnwiQVMGX4WKegBS1zEAlMX2UEbRFXeYktfHqH7rKzrTycXxFlLNSv7Er5-kMV--7Vuw/exec";
const PAGE = 50, IDLE_MS = 15 * 60 * 1000;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const S = { token: sessionStorage.getItem("wms_t") || "", user: null, whs: [], items: [], ops: [], users: [], pg: {} };
const TITLES = { secOps: "العمليات", secItems: "المواد والأرصدة", secReports: "التقارير", secWh: "المستودعات", secRoll: "تدوير الرصيد", secUsers: "المستخدمون" };
let idleT, toastT;

/* ---------- الاتصال بالخادم (POST + توكن جلسة، بدون كلمة سر بالرابط) ---------- */
async function call(action, data) {
  try {
    const r = await fetch(API, { method: "POST", credentials: "omit", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({}, data, { action, token: S.token })) });
    const j = await r.json();
    if (j.code === "AUTH" && S.user) { logout(false); $("loginErr").textContent = j.message; }
    return j;
  } catch (e) { return { ok: false, message: "تعذّر الاتصال بالخادم، تحقق من الشبكة." }; }
}
function toast(m, ok) { const t = $("toast"); t.textContent = m; t.className = "show " + (ok ? "ok" : "err"); clearTimeout(toastT); toastT = setTimeout(() => t.className = "", 4000); }
async function act(btn, action, data, onOk) {
  btn.disabled = true;
  const j = await call(action, data);
  btn.disabled = false;
  toast(j.message || (j.ok ? "تم." : "خطأ"), j.ok);
  if (j.ok && onOk) onOk(j);
}

/* ---------- الدخول والخروج ---------- */
function showLogin() { $("appView").hidden = true; $("loginView").hidden = false; $("lgUser").focus(); }
function enterApp(j) {
  S.user = j.user; S.whs = j.warehouses || [];
  $("loginView").hidden = true; $("appView").hidden = false;
  $("uName").textContent = S.user.fullName; $("uRole").textContent = S.user.role;
  document.querySelectorAll("[data-admin]").forEach(e => e.hidden = !S.user.isAdmin);
  document.querySelectorAll("[data-write]").forEach(e => e.hidden = !S.user.canWrite);
  $("whSel").innerHTML = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("");
  $("opDate").value = new Date().toISOString().slice(0, 10);
  nav("secOps"); loadWh(); resetIdle();
}
async function logout(callServer) {
  if (callServer && S.token) call("logout", {});
  clearTimeout(idleT);
  S.token = ""; S.user = null; S.items = []; S.ops = []; S.users = []; S.pg = {};
  sessionStorage.removeItem("wms_t");
  document.querySelectorAll("tbody,.pager").forEach(e => e.innerHTML = "");
  $("lgPass").value = ""; showLogin();
}
function resetIdle() { clearTimeout(idleT); if (S.user) idleT = setTimeout(() => { logout(true); $("loginErr").textContent = "تم تسجيل الخروج لعدم النشاط."; }, IDLE_MS); }
["click", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, resetIdle, { passive: true }));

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

/* ---------- التنقل والجداول ---------- */
function nav(id) {
  if (["secWh", "secRoll", "secUsers"].includes(id) && !(S.user && S.user.isAdmin)) id = "secOps";
  document.querySelectorAll(".sec").forEach(s => s.hidden = s.id !== id);
  document.querySelectorAll("[data-nav]").forEach(b => b.classList.toggle("active", b.dataset.nav === id));
  $("secTitle").textContent = TITLES[id];
  if (id === "secWh") loadWhAdmin();
  if (id === "secUsers") loadUsers();
}
function paint(key, rows, rowFn, cols) { S.pg[key] = { rows, rowFn, cols, page: (S.pg[key] || {}).page || 1 }; draw(key); }
function draw(key) {
  const p = S.pg[key], n = Math.max(1, Math.ceil(p.rows.length / PAGE));
  p.page = Math.min(Math.max(1, p.page), n);
  const sl = p.rows.slice((p.page - 1) * PAGE, p.page * PAGE);
  $(key + "Body").innerHTML = sl.length ? sl.map(p.rowFn).join("") : `<tr><td class="empty" colspan="${p.cols}">لا توجد بيانات</td></tr>`;
  const pg = $(key + "Pager");
  if (pg) pg.innerHTML = `<button class="sub" data-pg="${key}" data-d="-1" ${p.page <= 1 ? "disabled" : ""}>السابقة</button><span>صفحة ${p.page} من ${n} — ${p.rows.length} سجل</span><button class="sub" data-pg="${key}" data-d="1" ${p.page >= n ? "disabled" : ""}>التالية</button>`;
}
const opRow = r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td><span class="tag ${r[2] === "إدخال" ? "in" : "out"}">${esc(r[2])}</span></td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td>${esc(r[5])}</td><td>${esc(r[6])}</td><td>${esc(r[7])}</td><td>${esc(r[8])}</td></tr>`;
const itemRow = r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td><b>${esc(r[5])}</b></td></tr>`;

document.addEventListener("click", e => {
  const b = e.target.closest("[data-nav],[data-pg],[data-edit]"); if (!b) return;
  if (b.dataset.nav) nav(b.dataset.nav);
  else if (b.dataset.pg) { S.pg[b.dataset.pg].page += +b.dataset.d; draw(b.dataset.pg); }
  else if (b.dataset.edit) editUser(+b.dataset.edit);
});

/* ---------- بيانات المستودع ---------- */
async function loadWh() {
  const id = $("whSel").value;
  if (!id) { S.items = []; S.ops = []; renderAll(); if (S.user) toast("لا يوجد مستودع مخصص لحسابك.", false); return; }
  const j = await call("snapshot", { whId: id });
  if (!j.ok) return toast(j.message, false);
  S.items = j.items || []; S.ops = j.operations || []; renderAll();
}
function renderAll() {
  $("itemsList").innerHTML = S.items.map(i => `<option value="${esc(i[0] + " - " + i[1])}"></option>`).join("");
  paint("items", S.items, itemRow, 6); paint("ops", S.ops.slice().reverse(), opRow, 9); applyReport(); checkOp();
}
$("whSel").addEventListener("change", loadWh);

/* ---------- العمليات ---------- */
function pickItem() { const m = /^\s*(\d+)/.exec($("opItem").value); return (m && S.items.find(i => String(i[0]) === m[1])) || null; }
function checkOp() {
  const it = pickItem(), q = Number($("opQty").value), t = $("opType").value;
  $("opBal").textContent = it ? `الرصيد الحالي: ${it[5]} ${it[2]}` : "";
  $("btnOp").disabled = !(it && (t === "إدخال" || t === "إخراج") && q > 0);
}
["opItem", "opType", "opQty"].forEach(i => $(i).addEventListener("input", checkOp));
$("btnOp").addEventListener("click", () => {
  const it = pickItem(); if (!it) return;
  act($("btnOp"), "addOp", { whId: $("whSel").value, itemId: it[0], moveType: $("opType").value, qty: Number($("opQty").value), date: $("opDate").value, doc: $("opDoc").value, notes: $("opNotes").value },
    () => { ["opItem", "opQty", "opDoc", "opNotes"].forEach(i => $(i).value = ""); $("opType").value = ""; loadWh(); });
});

/* ---------- المواد ---------- */
$("btnItem").addEventListener("click", () => {
  if (!$("niName").value.trim()) return toast("يرجى إدخال اسم المادة.", false);
  act($("btnItem"), "addItem", { whId: $("whSel").value, name: $("niName").value, unit: $("niUnit").value, category: $("niCat").value, openingBalance: Number($("niOpen").value || 0) },
    () => { ["niName", "niUnit", "niCat", "niOpen"].forEach(i => $(i).value = ""); loadWh(); });
});

/* ---------- التقارير ---------- */
function applyReport() {
  const t = $("rpType").value, s = $("rpStat").value; let a = 0, o = 0;
  const rows = S.ops.filter(r => (!t || r[2] === t) && (!s || r[8] === s));
  rows.forEach(r => { const q = Number(r[5]) || 0; if (r[2] === "إدخال") a += q; else if (r[2] === "إخراج") o += q; });
  $("rpSum").innerHTML = `عدد الحركات: <b>${rows.length}</b> | إجمالي الإدخال: <b>${a}</b> | إجمالي الإخراج: <b>${o}</b>`;
  paint("rep", rows, opRow, 9);
}
$("rpType").addEventListener("change", applyReport); $("rpStat").addEventListener("change", applyReport);
$("btnPrint").addEventListener("click", () => window.print());

/* ---------- التصدير إلى Excel (CSV بترميز UTF-8 يفتحه Excel مباشرة) وفتح الـ Sheet ---------- */
function exportCsv(name, head, rows) {
  const q = v => { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const t = "\ufeff" + [head].concat(rows).map(r => r.map(q).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([t], { type: "text/csv;charset=utf-8" }));
  a.download = name + "_" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const whName = () => ($("whSel").selectedOptions[0] || {}).text || "مستودع";
$("btnExpItems").addEventListener("click", () => exportCsv("مواد_" + whName(), ["رقم المادة", "اسم المادة", "الوحدة", "الصنف", "رصيد أول المدة", "الرصيد الحالي"], S.items));
$("btnExpOps").addEventListener("click", () => {
  const t = $("rpType").value, s = $("rpStat").value;
  exportCsv("حركات_" + whName(), ["رقم العملية", "التاريخ", "النوع", "رقم المادة", "اسم المادة", "الكمية", "المستند", "ملاحظات", "الحالة"], S.ops.filter(r => (!t || r[2] === t) && (!s || r[8] === s)));
});
$("btnSheet").addEventListener("click", async () => {
  const id = $("whSel").value; if (!id) return;
  const j = await call("sheetUrl", { whId: id });
  if (j.ok) window.open(j.url, "_blank", "noopener"); else toast(j.message, false);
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
    const j = await call("init", {}); if (j.ok) { S.whs = j.warehouses; $("whSel").innerHTML = S.whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join(""); loadWh(); }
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
  paint("users", S.users, (u, i) => `<tr><td>${esc(u.id)}</td><td>${esc(u.username)}</td><td>${esc(u.fullName)}</td><td>${esc(u.email)}</td><td>${esc(u.role)}</td><td>${esc(u.role === "مدير" ? "الكل" : u.warehouses.join("، "))}</td><td><button class="sub" data-edit="${S.users.indexOf(u)}">تعديل</button></td></tr>`, 7);
  resetUser();
}
function drawChecks(sel) {
  $("usChecks").innerHTML = S.whs.map(w => `<label><input type="checkbox" value="${esc(w.id)}" ${sel.includes(String(w.id)) ? "checked" : ""}>${esc(w.name)}</label>`).join("");
  $("usWhBox").hidden = $("usRole").value === "مدير";
}
function resetUser() { ["usId", "usName", "usFull", "usMail", "usPass"].forEach(i => $(i).value = ""); $("usRole").value = "أمين مستودع"; drawChecks([]); }
function editUser(i) {
  const u = S.users[i]; if (!u) return;
  $("usId").value = u.id; $("usName").value = u.username; $("usFull").value = u.fullName; $("usMail").value = u.email || ""; $("usPass").value = ""; $("usRole").value = u.role; drawChecks(u.warehouses);
}
$("usRole").addEventListener("change", () => drawChecks([...document.querySelectorAll("#usChecks input:checked")].map(c => c.value)));
$("btnUserNew").addEventListener("click", resetUser);
$("btnUser").addEventListener("click", () => {
  act($("btnUser"), "saveUser", { id: $("usId").value, username: $("usName").value, fullName: $("usFull").value, email: $("usMail").value, password: $("usPass").value, role: $("usRole").value,
    warehouses: [...document.querySelectorAll("#usChecks input:checked")].map(c => c.value) }, loadUsers);
});

/* ---------- تسجيل خدمة العمل دون اتصال + الإقلاع ---------- */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
(async function boot() {
  if (!S.token) return showLogin();
  const j = await call("init", {});
  if (j.ok) enterApp(j); else { S.token = ""; sessionStorage.removeItem("wms_t"); showLogin(); }
})();
