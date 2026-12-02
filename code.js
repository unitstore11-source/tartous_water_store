var MASTER_SPREADSHEET_ID = "PUT_YOUR_MASTER_SHEET_ID_HERE";
var USERS_HIDDEN_SHEET_NAME = "Sys_Users_Store";

function trimText_(v) {
  return String(v === null || v === undefined ? "" : v).replace(/^\s+|\s+$/g, "");
}

function getMasterSpreadsheet_() {
  if (!MASTER_SPREADSHEET_ID || MASTER_SPREADSHEET_ID.indexOf("PUT_YOUR_") === 0) {
    throw new Error("يرجى وضع MASTER_SPREADSHEET_ID الصحيح في Code.gs.");
  }
  return SpreadsheetApp.openById(MASTER_SPREADSHEET_ID);
}

function generateNextNumericId_(sh, colIndex) {
  var lastRow = sh.getLastRow();
  var maxNum = 0;
  if (lastRow >= 2) {
    var vals = sh.getRange(2, colIndex, lastRow - 1, 1).getValues();
    for (var i = 0; i < vals.length; i++) {
      var raw = trimText_(vals[i][0]);
      if (/^\d+$/.test(raw)) {
        var n = parseInt(raw, 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    }
  }
  return String(maxNum + 1);
}

function getUsersHiddenSheet_(masterSs) {
  var sh = masterSs.getSheetByName(USERS_HIDDEN_SHEET_NAME);
  if (!sh) {
    sh = masterSs.insertSheet(USERS_HIDDEN_SHEET_NAME);
    sh.appendRow(["المعرف", "اسم المستخدم", "الاسم الكامل", "نوع الحساب", "المستودعات المسموحة", "كلمة السر"]);
    sh.hideSheet();
  } else {
    if (trimText_(sh.getRange(1, 6).getValue()) === "") {
      sh.getRange(1, 6).setValue("كلمة السر");
    }
    if (!sh.isSheetHidden()) {
      sh.hideSheet();
    }
  }
  return sh;
}

function ensureWarehousesSheet_(masterSs) {
  var sh = masterSs.getSheetByName("المستودعات");
  if (!sh) {
    sh = masterSs.insertSheet("المستودعات");
    sh.appendRow(["ID", "اسم المستودع", "SheetID", "الحالة", "تاريخ الإنشاء"]);
  }
  return sh;
}

function getWarehousesList_(masterSs) {
  var sh = ensureWarehousesSheet_(masterSs);
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];

  var rows = sh.getRange(2, 1, lastRow - 1, 5).getValues();
  var list = [];
  for (var i = 0; i < rows.length; i++) {
    var idVal = trimText_(rows[i][0]);
    var nameVal = trimText_(rows[i][1]);
    var sheetIdVal = trimText_(rows[i][2]);
    var statusVal = trimText_(rows[i][3]) || "نشط";
    var createdAtVal = trimText_(rows[i][4]);

    if (!idVal && !nameVal) continue;
    if (statusVal === "متوقف") continue;

    list.push({
      id: idVal || String(i + 1),
      name: nameVal || idVal,
      sheetId: sheetIdVal,
      status: statusVal,
      createdAt: createdAtVal
    });
  }
  return list;
}

function getWarehouseById_(masterSs, whId) {
  var target = trimText_(whId);
  var list = getWarehousesList_(masterSs);
  for (var i = 0; i < list.length; i++) {
    if (trimText_(list[i].id) === target || trimText_(list[i].name) === target) {
      return list[i];
    }
  }
  return null;
}

function resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword) {
  var sh = getUsersHiddenSheet_(masterSs);
  var lastRow = sh.getLastRow();
  var allWh = getWarehousesList_(masterSs);
  var reqUser = trimText_(requestedUsername);
  var reqPass = trimText_(requestedPassword);
  var matchedRow = null;
  var authFailed = false;

  if (lastRow >= 2 && reqUser) {
    var rows = sh.getRange(2, 1, lastRow - 1, 6).getValues();
    for (var i = 0; i < rows.length; i++) {
      var uName = trimText_(rows[i][1]);
      var fName = trimText_(rows[i][2]);
      var storedPass = trimText_(rows[i][5]);

      if (uName === reqUser || fName === reqUser) {
        if (storedPass !== "" && reqPass !== storedPass) {
          authFailed = true;
          matchedRow = null;
        } else {
          matchedRow = rows[i];
        }
        break;
      }
    }
  }

  var accountType = "مستخدم عادي";
  var displayName = reqUser || "مستخدم";
  var allowedIds = [];
  var hasExplicitWhitelist = false;

  if (matchedRow) {
    displayName = trimText_(matchedRow[2]) || trimText_(matchedRow[1]) || displayName;
    accountType = (trimText_(matchedRow[3]) === "مدير") ? "مدير" : "مستخدم عادي";
    var whRaw = trimText_(matchedRow[4]);
    if (accountType === "مستخدم عادي" && whRaw && whRaw !== "الكل") {
      hasExplicitWhitelist = true;
      var parts = whRaw.split(",");
      for (var p = 0; p < parts.length; p++) {
        var code = trimText_(parts[p]);
        if (code && allowedIds.indexOf(code) === -1) allowedIds.push(code);
      }
    }
  } else if (reqUser) {
    displayName = authFailed ? "بيانات دخول غير مطابقة" : reqUser;
    accountType = "مستخدم عادي";
  }

  var permittedWarehouses = [];
  if (accountType === "مدير") {
    for (var w = 0; w < allWh.length; w++) {
      permittedWarehouses.push({ id: allWh[w].id, name: allWh[w].name });
    }
  } else if (hasExplicitWhitelist) {
    for (var k = 0; k < allWh.length; k++) {
      if (allowedIds.indexOf(trimText_(allWh[k].id)) !== -1 ||
          allowedIds.indexOf(trimText_(allWh[k].name)) !== -1) {
        permittedWarehouses.push({ id: allWh[k].id, name: allWh[k].name });
      }
    }
  } else {
    for (var m = 0; m < allWh.length; m++) {
      permittedWarehouses.push({ id: allWh[m].id, name: allWh[m].name });
    }
  }

  return {
    username: displayName,
    accountType: accountType,
    isAdmin: (accountType === "مدير"),
    authFailed: authFailed,
    warehouses: permittedWarehouses
  };
}

function getAppInitialData(requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  return { ok: true, user: resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword) };
}

function listUsersForAdmin(requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  var profile = resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword);
  if (!profile.isAdmin) return { ok: false, message: "هذا القسم مخصص للمدير فقط." };

  var sh = getUsersHiddenSheet_(masterSs);
  var lastRow = sh.getLastRow();
  var users = [];
  if (lastRow >= 2) {
    var rows = sh.getRange(2, 1, lastRow - 1, 6).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (!trimText_(rows[i][0]) && !trimText_(rows[i][1]) && !trimText_(rows[i][2])) continue;
      var uType = (trimText_(rows[i][3]) === "مدير") ? "مدير" : "مستخدم عادي";
      var whStr = trimText_(rows[i][4]);
      var whArr = [];
      if (uType !== "مدير" && whStr && whStr !== "الكل") {
        var sp = whStr.split(",");
        for (var s = 0; s < sp.length; s++) {
          var t = trimText_(sp[s]);
          if (t) whArr.push(t);
        }
      }
      users.push({
        id: trimText_(rows[i][0]),
        username: trimText_(rows[i][1]),
        fullName: trimText_(rows[i][2]),
        accountType: uType,
        warehouses: whArr,
        password: trimText_(rows[i][5])
      });
    }
  }
  return { ok: true, users: users };
}

function saveUserAccount(payload, requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  var profile = resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword);
  if (!profile.isAdmin) return { ok: false, message: "غير مصرح لك بإدارة المستخدمين." };
  if (!payload) return { ok: false, message: "البيانات فارغة." };

  var rawId = trimText_(payload.id);
  var userId = /^\d+$/.test(rawId) ? String(parseInt(rawId, 10)) : "";
  var username = trimText_(payload.username);
  var fullName = trimText_(payload.fullName);
  var uType = (trimText_(payload.accountType) === "مدير") ? "مدير" : "مستخدم عادي";
  var whInput = payload.warehouses || [];
  var passVal = trimText_(payload.password);

  if (!username) return { ok: false, message: "يرجى إدخال اسم المستخدم." };

  var cleanWh = [];
  if (uType === "مستخدم عادي") {
    for (var i = 0; i < whInput.length; i++) {
      var wCode = trimText_(whInput[i]);
      if (wCode && cleanWh.indexOf(wCode) === -1) cleanWh.push(wCode);
    }
    if (cleanWh.length === 0) return { ok: false, message: "اختر مستودعاً واحداً على الأقل للمستخدم العادي." };
  }

  var sh = getUsersHiddenSheet_(masterSs);
  var lastRow = sh.getLastRow();
  var whStored = (uType === "مدير") ? "الكل" : cleanWh.join(",");
  var foundRow = -1;
  var existingPass = "";

  if (lastRow >= 2) {
    var existing = sh.getRange(2, 1, lastRow - 1, 6).getValues();
    for (var r = 0; r < existing.length; r++) {
      var exId = trimText_(existing[r][0]);
      var exUser = trimText_(existing[r][1]);
      if ((userId && exId === userId) || (!userId && exUser === username)) {
        foundRow = r + 2;
        userId = (/^\d+$/.test(exId)) ? String(parseInt(exId, 10)) : generateNextNumericId_(sh, 1);
        existingPass = trimText_(existing[r][5]);
        break;
      }
    }
  }

  var finalPass = passVal !== "" ? passVal : existingPass;

  if (foundRow === -1) {
    userId = generateNextNumericId_(sh, 1);
    sh.appendRow([userId, username, fullName, uType, whStored, finalPass]);
  } else {
    sh.getRange(foundRow, 1, 1, 6).setValues([[userId, username, fullName, uType, whStored, finalPass]]);
  }

  SpreadsheetApp.flush();
  return { ok: true, userId: userId, message: "تم حفظ المستخدم برقم #" + userId + " بنجاح." };
}

function listWarehousesForAdmin(requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  var profile = resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword);
  if (!profile.isAdmin) return { ok: false, message: "متاح للمدير فقط." };

  var sh = ensureWarehousesSheet_(masterSs);
  var lastRow = sh.getLastRow();
  var list = [];
  if (lastRow >= 2) {
    var rows = sh.getRange(2, 1, lastRow - 1, 5).getDisplayValues();
    for (var i = 0; i < rows.length; i++) {
      if (!trimText_(rows[i][0]) && !trimText_(rows[i][1])) continue;
      list.push({
        id: trimText_(rows[i][0]),
        name: trimText_(rows[i][1]),
        sheetId: trimText_(rows[i][2]),
        status: trimText_(rows[i][3]) || "نشط",
        createdAt: trimText_(rows[i][4])
      });
    }
  }
  return { ok: true, warehouses: list };
}

function createAndLinkWarehouse(payload, requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  var profile = resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword);
  if (!profile.isAdmin) return { ok: false, message: "غير مصرح لك بإنشاء المستودعات." };

  var whName = trimText_(payload && payload.name);
  if (!whName) return { ok: false, message: "يرجى إدخال اسم المستودع." };

  var whSh = ensureWarehousesSheet_(masterSs);
  var whId = generateNextNumericId_(whSh, 1);

  var newSs = SpreadsheetApp.create("مستودع - " + whName);
  var newSheetId = newSs.getId();

  var itemsSh = newSs.getSheets()[0];
  itemsSh.setName("المواد");
  itemsSh.appendRow(["رقم المادة", "اسم المادة", "الوحدة", "الصنف", "رصيد أول المدة", "الرصيد الحالي"]);

  var opsSh = newSs.insertSheet("العمليات");
  opsSh.appendRow(["رقم العملية", "التاريخ", "النوع", "رقم المادة", "اسم المادة", "الكمية", "المستند", "ملاحظات", "الحالة"]);

  var rollSh = newSs.insertSheet("سجل_التدوير");
  rollSh.appendRow(["رقم التدوير", "التاريخ والوقت", "المنفّذ", "التفاصيل"]);

  var createdAt = Utilities.formatDate(new Date(), "Asia/Damascus", "yyyy-MM-dd HH:mm");
  whSh.appendRow([whId, whName, newSheetId, "نشط", createdAt]);

  applyWarehouseDataValidation_(newSs);
  applyMasterWarehousesValidation_(masterSs);
  applyAutoColumnsProtectionToWarehouse_(newSs, []);
  applyAutoColumnsProtectionToMaster_(masterSs, []);

  SpreadsheetApp.flush();
  return {
    ok: true,
    warehouse: { id: whId, name: whName, sheetId: newSheetId, status: "نشط", createdAt: createdAt },
    message: "تم إنشاء ملف المستودع وربطه تلقائياً برقم #" + whId + "."
  };
}

function openAuthorizedWarehouse_(whId, requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  var profile = resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword);
  var whMeta = getWarehouseById_(masterSs, whId);

  if (!whMeta || !whMeta.sheetId) {
    throw new Error("المستودع غير موجود أو غير مرتبط بملف.");
  }

  if (!profile.isAdmin) {
    var allowed = false;
    for (var i = 0; i < profile.warehouses.length; i++) {
      if (trimText_(profile.warehouses[i].id) === trimText_(whMeta.id)) {
        allowed = true;
        break;
      }
    }
    if (!allowed) throw new Error("ليس لديك صلاحية للوصول إلى هذا المستودع.");
  }

  return { meta: whMeta, profile: profile, ss: SpreadsheetApp.openById(whMeta.sheetId) };
}

function getWarehouseSnapshot(whId, requestedUsername, requestedPassword) {
  var ctx = openAuthorizedWarehouse_(whId, requestedUsername, requestedPassword);
  var itemsSh = ctx.ss.getSheetByName("المواد");
  var opsSh = ctx.ss.getSheetByName("العمليات");
  var rollSh = ctx.ss.getSheetByName("سجل_التدوير");

  var items = [];
  if (itemsSh && itemsSh.getLastRow() >= 2) {
    var rawItems = itemsSh.getRange(2, 1, itemsSh.getLastRow() - 1, 6).getDisplayValues();
    for (var i = 0; i < rawItems.length; i++) {
      if (trimText_(rawItems[i][0]) || trimText_(rawItems[i][1])) items.push(rawItems[i]);
    }
  }

  var operations = [];
  if (opsSh && opsSh.getLastRow() >= 2) {
    var rawOps = opsSh.getRange(2, 1, opsSh.getLastRow() - 1, 9).getDisplayValues();
    for (var j = 0; j < rawOps.length; j++) {
      if (trimText_(rawOps[j][0]) || trimText_(rawOps[j][3])) operations.push(rawOps[j]);
    }
  }

  var rollovers = [];
  if (rollSh && rollSh.getLastRow() >= 2) {
    var rawRoll = rollSh.getRange(2, 1, rollSh.getLastRow() - 1, 4).getDisplayValues();
    for (var k = 0; k < rawRoll.length; k++) {
      if (trimText_(rawRoll[k][0]) || trimText_(rawRoll[k][1])) rollovers.push(rawRoll[k]);
    }
  }

  return {
    ok: true,
    warehouse: { id: ctx.meta.id, name: ctx.meta.name },
    items: items,
    operations: operations,
    rollovers: rollovers
  };
}

function addWarehouseItem(whId, itemData, requestedUsername, requestedPassword) {
  var ctx = openAuthorizedWarehouse_(whId, requestedUsername, requestedPassword);
  var itemsSh = ctx.ss.getSheetByName("المواد");
  if (!itemsSh) return { ok: false, message: "ورقة المواد غير موجودة." };

  var itemName = trimText_(itemData && itemData.name);
  var unit = trimText_(itemData && itemData.unit);
  var category = trimText_(itemData && itemData.category);
  var openingBalance = Number(itemData && itemData.openingBalance);

  if (!itemName) return { ok: false, message: "يرجى إدخال اسم المادة." };
  if (isNaN(openingBalance) || openingBalance < 0) {
    return { ok: false, message: "رصيد أول المدة يجب أن يكون 0 أو أكثر." };
  }

  var autoItemId = generateNextNumericId_(itemsSh, 1);
  var newRow = itemsSh.getLastRow() + 1;

  itemsSh.getRange(newRow, 1, 1, 5).setValues([[autoItemId, itemName, unit, category, openingBalance]]);

  var formula =
    "=E" + newRow +
    ' + SUMIFS(العمليات!$F$2:$F, العمليات!$D$2:$D, A' + newRow + ', العمليات!$C$2:$C, "إدخال", العمليات!$I$2:$I, "فعال")' +
    ' - SUMIFS(العمليات!$F$2:$F, العمليات!$D$2:$D, A' + newRow + ', العمليات!$C$2:$C, "إخراج", العمليات!$I$2:$I, "فعال")';

  itemsSh.getRange(newRow, 6).setFormula(formula);
  SpreadsheetApp.flush();

  return { ok: true, itemId: autoItemId, message: "تمت إضافة المادة برقم #" + autoItemId + "." };
}

function addWarehouseOperation(whId, opData, requestedUsername, requestedPassword) {
  var ctx = openAuthorizedWarehouse_(whId, requestedUsername, requestedPassword);
  var itemsSh = ctx.ss.getSheetByName("المواد");
  var opsSh = ctx.ss.getSheetByName("العمليات");
  if (!itemsSh || !opsSh) return { ok: false, message: "ورقة المواد أو العمليات غير موجودة." };

  var itemId = trimText_(opData && opData.itemId);
  var moveType = trimText_(opData && opData.moveType);
  var qty = Number(opData && opData.qty);
  var dateStr = trimText_(opData && opData.date);
  var docInfo = trimText_(opData && opData.doc);
  var notes = trimText_(opData && opData.notes);

  if (moveType !== "إدخال" && moveType !== "إخراج") return { ok: false, message: "نوع الحركة غير صحيح." };
  if (isNaN(qty) || qty <= 0) return { ok: false, message: "الكمية يجب أن تكون أكبر من صفر." };

  var matchedItem = null;
  if (itemsSh.getLastRow() >= 2) {
    var itemRows = itemsSh.getRange(2, 1, itemsSh.getLastRow() - 1, 2).getValues();
    for (var i = 0; i < itemRows.length; i++) {
      if (trimText_(itemRows[i][0]) === itemId) {
        matchedItem = { id: trimText_(itemRows[i][0]), name: trimText_(itemRows[i][1]) };
        break;
      }
    }
  }
  if (!matchedItem) return { ok: false, message: "المادة غير مسجلة في جدول المواد." };

  var opId = generateNextNumericId_(opsSh, 1);
  var finalDate = dateStr || Utilities.formatDate(new Date(), "Asia/Damascus", "yyyy-MM-dd");
  opsSh.appendRow([opId, finalDate, moveType, matchedItem.id, matchedItem.name, qty, docInfo, notes, "فعال"]);
  SpreadsheetApp.flush();

  return { ok: true, opId: opId, message: "تم حفظ العملية رقم #" + opId + " بحالة (فعال)." };
}

function rolloverWarehouse(whId, requestedUsername, requestedPassword) {
  var masterSs = getMasterSpreadsheet_();
  var profile = resolveCurrentUserProfile_(masterSs, requestedUsername, requestedPassword);
  if (!profile.isAdmin) return { ok: false, message: "التدوير متاح للمدير فقط." };

  var ctx = openAuthorizedWarehouse_(whId, requestedUsername, requestedPassword);
  var itemsSh = ctx.ss.getSheetByName("المواد");
  var opsSh = ctx.ss.getSheetByName("العمليات");
  if (!itemsSh || !opsSh) return { ok: false, message: "ورقة المواد أو العمليات غير موجودة." };

  var itemsLastRow = itemsSh.getLastRow();
  if (itemsLastRow < 2) return { ok: false, message: "لا توجد مواد لتدوير أرصدتها." };

  var numItems = itemsLastRow - 1;
  var currentBalances = itemsSh.getRange(2, 6, numItems, 1).getValues();
  var newOpening = [];
  for (var i = 0; i < numItems; i++) {
    var val = Number(currentBalances[i][0]);
    newOpening.push([isNaN(val) ? 0 : val]);
  }

  var archivedCount = 0;
  var opsLastRow = opsSh.getLastRow();
  if (opsLastRow >= 2) {
    var numOps = opsLastRow - 1;
    var statusRange = opsSh.getRange(2, 9, numOps, 1);
    var statusVals = statusRange.getValues();
    var changed = false;
    for (var j = 0; j < numOps; j++) {
      if (trimText_(statusVals[j][0]) === "فعال") {
        statusVals[j][0] = "مُدوّر";
        archivedCount++;
        changed = true;
      }
    }
    if (changed) statusRange.setValues(statusVals);
  }

  SpreadsheetApp.flush();
  itemsSh.getRange(2, 5, numItems, 1).setValues(newOpening);

  var formulas = [];
  for (var row = 2; row <= itemsLastRow; row++) {
    formulas.push([
      "=E" + row +
      ' + SUMIFS(العمليات!$F$2:$F, العمليات!$D$2:$D, A' + row + ', العمليات!$C$2:$C, "إدخال", العمليات!$I$2:$I, "فعال")' +
      ' - SUMIFS(العمليات!$F$2:$F, العمليات!$D$2:$D, A' + row + ', العمليات!$C$2:$C, "إخراج", العمليات!$I$2:$I, "فعال")'
    ]);
  }
  itemsSh.getRange(2, 6, numItems, 1).setFormulas(formulas);

  var rollSh = ctx.ss.getSheetByName("سجل_التدوير");
  if (!rollSh) {
    rollSh = ctx.ss.insertSheet("سجل_التدوير");
    rollSh.appendRow(["رقم التدوير", "التاريخ والوقت", "المنفّذ", "التفاصيل"]);
  }
  var rollId = generateNextNumericId_(rollSh, 1);
  var nowStr = Utilities.formatDate(new Date(), "Asia/Damascus", "yyyy-MM-dd HH:mm");
  rollSh.appendRow([rollId, nowStr, profile.username, "تدوير " + numItems + " مادة وأرشفة " + archivedCount + " حركة"]);

  SpreadsheetApp.flush();
  return { ok: true, message: "تم التدوير بنجاح (رقم #" + rollId + ")." };
}

function applyMasterWarehousesValidation_(masterSs) {
  var whSh = ensureWarehousesSheet_(masterSs);
  var statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["نشط", "متوقف"], true)
    .setAllowInvalid(false)
    .build();
  whSh.getRange("D2:D500").setDataValidation(statusRule);
}

function applyWarehouseDataValidation_(wSs) {
  var itemsSh = wSs.getSheetByName("المواد");
  var opsSh = wSs.getSheetByName("العمليات");
  var maxRows = 2000;

  if (itemsSh) {
    var openRule = SpreadsheetApp.newDataValidation()
      .requireNumberGreaterThanOrEqualTo(0)
      .setAllowInvalid(false)
      .build();
    itemsSh.getRange("E2:E" + maxRows).setDataValidation(openRule);
  }

  if (itemsSh && opsSh) {
    var moveRule = SpreadsheetApp.newDataValidation().requireValueInList(["إدخال", "إخراج"], true).setAllowInvalid(false).build();
    var itemIdRule = SpreadsheetApp.newDataValidation().requireValueInRange(itemsSh.getRange("A2:A" + maxRows), true).setAllowInvalid(false).build();
    var itemNameRule = SpreadsheetApp.newDataValidation().requireValueInRange(itemsSh.getRange("B2:B" + maxRows), true).setAllowInvalid(false).build();
    var qtyRule = SpreadsheetApp.newDataValidation().requireNumberGreaterThan(0).setAllowInvalid(false).build();
    var statusRule = SpreadsheetApp.newDataValidation().requireValueInList(["فعال", "مُدوّر"], true).setAllowInvalid(false).build();

    opsSh.getRange("C2:C" + maxRows).setDataValidation(moveRule);
    opsSh.getRange("D2:D" + maxRows).setDataValidation(itemIdRule);
    opsSh.getRange("E2:E" + maxRows).setDataValidation(itemNameRule);
    opsSh.getRange("F2:F" + maxRows).setDataValidation(qtyRule);
    opsSh.getRange("I2:I" + maxRows).setDataValidation(statusRule);
  }
}

function protectAutoOrCalculatedColumn_(sh, colIndex, descriptionText, allowedEditorEmails) {
  if (!sh || colIndex < 1) return;
  var maxRows = Math.max(sh.getMaxRows(), 2000);
  var range = sh.getRange(2, colIndex, maxRows - 1, 1);

  var protections = sh.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  var prot = null;
  for (var i = 0; i < protections.length; i++) {
    if (protections[i].getDescription() === descriptionText) {
      prot = protections[i];
      break;
    }
  }
  if (!prot) {
    prot = range.protect();
    prot.setDescription(descriptionText);
  } else {
    prot.setRange(range);
  }
  prot.setWarningOnly(false);

  var currentEditors = prot.getEditors();
  for (var e = 0; e < currentEditors.length; e++) {
    var edEmail = String(currentEditors[e].getEmail() || "").toLowerCase();
    var keep = false;
    if (allowedEditorEmails && allowedEditorEmails.length) {
      for (var a = 0; a < allowedEditorEmails.length; a++) {
        if (String(allowedEditorEmails[a] || "").toLowerCase() === edEmail) {
          keep = true;
          break;
        }
      }
    }
    if (!keep) {
      try { prot.removeEditor(currentEditors[e]); } catch (err) {}
    }
  }
  if (allowedEditorEmails && allowedEditorEmails.length) {
    for (var k = 0; k < allowedEditorEmails.length; k++) {
      var em = trimText_(allowedEditorEmails[k]);
      if (em) {
        try { prot.addEditor(em); } catch (err2) {}
      }
    }
  }
}

function applyAutoColumnsProtectionToWarehouse_(wSs, allowedEditorEmails) {
  if (!wSs) return;
  var itemsSh = wSs.getSheetByName("المواد");
  var opsSh = wSs.getSheetByName("العمليات");
  var rollSh = wSs.getSheetByName("سجل_التدوير");

  if (itemsSh) {
    protectAutoOrCalculatedColumn_(itemsSh, 1, "محمي_تلقائي_المواد_A_رقم_المادة", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(itemsSh, 6, "محمي_محسوب_المواد_F_الرصيد_الحالي", allowedEditorEmails);
  }
  if (opsSh) {
    protectAutoOrCalculatedColumn_(opsSh, 1, "محمي_تلقائي_العمليات_A_رقم_العملية", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(opsSh, 9, "محمي_تلقائي_العمليات_I_الحالة", allowedEditorEmails);
  }
  if (rollSh) {
    protectAutoOrCalculatedColumn_(rollSh, 1, "محمي_تلقائي_التدوير_A_رقم_التدوير", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(rollSh, 2, "محمي_تلقائي_التدوير_B_التاريخ_والوقت", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(rollSh, 3, "محمي_تلقائي_التدوير_C_المنفذ", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(rollSh, 4, "محمي_تلقائي_التدوير_D_التفاصيل", allowedEditorEmails);
  }
}

function applyAutoColumnsProtectionToMaster_(masterSs, allowedEditorEmails) {
  if (!masterSs) return;
  var whSh = masterSs.getSheetByName("المستودعات");
  var usersSh = getUsersHiddenSheet_(masterSs);

  if (whSh) {
    protectAutoOrCalculatedColumn_(whSh, 1, "محمي_تلقائي_المستودعات_A_ID", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(whSh, 3, "محمي_تلقائي_المستودعات_C_SheetID", allowedEditorEmails);
    protectAutoOrCalculatedColumn_(whSh, 5, "محمي_تلقائي_المستودعات_E_تاريخ_الإنشاء", allowedEditorEmails);
  }
  if (usersSh) {
    usersSh.hideSheet();
    protectAutoOrCalculatedColumn_(usersSh, 1, "محمي_تلقائي_المستخدمين_A_المعرف", allowedEditorEmails);
  }
}

function setupAllAutoProtectionsAndValidations() {
  var editors = [];
  var masterSs = getMasterSpreadsheet_();
  applyMasterWarehousesValidation_(masterSs);
  applyAutoColumnsProtectionToMaster_(masterSs, editors);

  var warehouses = getWarehousesList_(masterSs);
  for (var i = 0; i < warehouses.length; i++) {
    if (!warehouses[i].sheetId) continue;
    var wSs = SpreadsheetApp.openById(warehouses[i].sheetId);
    applyWarehouseDataValidation_(wSs);
    applyAutoColumnsProtectionToWarehouse_(wSs, editors);
  }
  SpreadsheetApp.flush();
  return { ok: true, message: "تم تطبيق التحقق وحماية الأعمدة التلقائية والمحسوبة بنجاح." };
}

function installAutoSetupTriggerOnce() {
  var targetFunction = "setupAllAutoProtectionsAndValidations";
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === targetFunction &&
        triggers[i].getEventType() === ScriptApp.EventType.ON_OPEN) {
      return { ok: true, message: "المشغّل التلقائي مثبت مسبقاً." };
    }
  }
  ScriptApp.newTrigger(targetFunction).forSpreadsheet(getMasterSpreadsheet_()).onOpen().create();
  return { ok: true, message: "تم تثبيت المشغّل التلقائي عند فتح الملف المركزي." };
}

function bootstrapMasterSpreadsheetOnce() {
  var title = "نظام المستودعات - شركة مياه طرطوس";
  var ss = null;

  var files = DriveApp.getFilesByName(title);
  if (files.hasNext()) {
    var file = files.next();
    ss = SpreadsheetApp.openById(file.getId());
  } else {
    ss = SpreadsheetApp.create(title);
  }

  ensureWarehousesSheet_(ss);
  getUsersHiddenSheet_(ss);
  applyMasterWarehousesValidation_(ss);
  applyAutoColumnsProtectionToMaster_(ss, []);
  SpreadsheetApp.flush();

  var id = ss.getId();
  Logger.log("تم تجهيز الملف المركزي بنجاح.");
  Logger.log("Spreadsheet ID: " + id);
  Logger.log("الرابط: " + ss.getUrl());

  return {
    ok: true,
    spreadsheetId: id,
    url: ss.getUrl(),
    message: "تم إنشاء وتجهيز الملف المركزي بنجاح. انسخ Spreadsheet ID وضعه في MASTER_SPREADSHEET_ID."
  };
}

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var action = trimText_(params.action);
  var username = trimText_(params.username);
  var password = trimText_(params.password);
  var whId = trimText_(params.whId);
  var result = { ok: false, message: "إجراء غير معروف." };

  try {
    if (action === "init") {
      result = getAppInitialData(username, password);
    } else if (action === "snapshot") {
      result = getWarehouseSnapshot(whId, username, password);
    } else if (action === "addItem") {
      result = addWarehouseItem(whId, {
        name: params.name,
        unit: params.unit,
        category: params.category,
        openingBalance: params.openingBalance
      }, username, password);
    } else if (action === "addOp") {
      result = addWarehouseOperation(whId, {
        itemId: params.itemId,
        moveType: params.moveType,
        qty: params.qty,
        date: params.date,
        doc: params.doc,
        notes: params.notes
      }, username, password);
    } else if (action === "rollover") {
      result = rolloverWarehouse(whId, username, password);
    } else if (action === "listWarehouses") {
      result = listWarehousesForAdmin(username, password);
    } else if (action === "createWarehouse") {
      result = createAndLinkWarehouse({ name: params.name }, username, password);
    } else if (action === "listUsers") {
      result = listUsersForAdmin(username, password);
    } else if (action === "saveUser") {
      var whList = [];
      if (trimText_(params.warehouses)) whList = trimText_(params.warehouses).split(",");
      var targetUser = trimText_(params.targetUsername) || trimText_(params.username);
      result = saveUserAccount({
        id: params.id,
        username: targetUser,
        fullName: params.fullName,
        accountType: params.accountType,
        warehouses: whList,
        password: params.password
      }, username, password);
    }
  } catch (err) {
    result = { ok: false, message: err && err.message ? err.message : "حدث خطأ في الخادم." };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}