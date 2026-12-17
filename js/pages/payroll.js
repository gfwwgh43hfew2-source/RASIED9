(async function () {
  var page = await UI.init("payroll");
  if (!page) return;
  var money = UI.money;
  var esc = (window.Ledger && Ledger.esc) || function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };

  var runs = [], lines = [], employees = [], att = [], accounts = [];
  var openId = "", edit = []; // edit = نسخة قابلة للتعديل من بنود المسودة المفتوحة

  var DEF_RULES = { days_basis: 30, off_days: "5", hours_per_day: 8, ot_mult: 1.5, late_mult: 1, abs_mult: 1 };
  var COST = { direct: ["مصنعيات (أجور إنتاج مباشرة)", "a5140"], workshop: ["تشغيل الورشة", "a5200"], admin: ["رواتب إدارية", "a5310"] };

  function rules() {
    var c = DB.getCompany() || {};
    return Object.assign({}, DEF_RULES, c.payroll_rules || {});
  }
  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function n(v) { return Number(v) || 0; }
  function empOf(id) { return employees.filter(function (x) { return x.id === id; })[0]; }
  function empName(id) { var e = empOf(id); return e ? e.name : "—"; }
  function monthEnd(m) { var p = m.split("-"); return new Date(Number(p[0]), Number(p[1]), 0).getDate(); }
  function hasAcc(id) { return accounts.some(function (a) { return a.id === id; }); }
  function accFor(type) {
    var id = COST[type || "direct"][1];
    if (hasAcc(id)) return id;
    if (type === "admin" && hasAcc("a13")) return "a13";
    return hasAcc("a13") ? "a13" : id;
  }

  // ===== أيام العمل المتوقعة حتى اليوم (أو نهاية الشهر لو انتهى) =====
  function expectedDays(m, R) {
    var now = new Date(), cur = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    if (m > cur) return 0;
    var last = monthEnd(m), upto = m === cur ? now.getDate() : last;
    var off = String(R.off_days).split(",").filter(Boolean).map(Number);
    var y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)) - 1, cnt = 0;
    for (var d = 1; d <= upto; d++) { if (off.indexOf(new Date(y, mo, d).getDay()) === -1) cnt++; }
    return cnt;
  }

  // ===== حساب بند موظف من الحضور =====
  function autoLine(e, m, R) {
    var mine = att.filter(function (a) { return a.employee_id === e.id && String(a.date).slice(0, 7) === m; });
    var c = function (s) { return mine.filter(function (a) { return a.status === s; }).length; };
    var present = c("present"), late = c("late"), leave = c("leave"), recAbs = c("absent");
    var lateMin = mine.reduce(function (s, a) { return s + n(a.late_min); }, 0);
    var otMin = mine.reduce(function (s, a) { return s + n(a.ot_min); }, 0);
    var attended = present + late + leave;
    var expected = expectedDays(m, R);
    var tracked = mine.length > 0;
    var absent = Math.max(recAbs, Math.max(0, expected - attended)); // من لا يبصم = غائب
    var sal = n(e.salary), daily = e.pay_type === "daily" ? sal : sal / (n(R.days_basis) || 30);
    var hourly = daily / (n(R.hours_per_day) || 8);
    var basic = e.pay_type === "daily" ? daily * attended : sal;
    return {
      employee_id: e.id, cost_type: e.cost_type || "direct", pay_type: e.pay_type || "monthly",
      tracked: tracked, daily_rate: r2(daily),
      days_present: attended, days_absent: absent, late_min: lateMin, ot_min: otMin,
      basic: r2(basic),
      ot_pay: r2(otMin / 60 * hourly * n(R.ot_mult)),
      absence_ded: e.pay_type === "daily" ? 0 : r2(absent * daily * n(R.abs_mult)),
      late_ded: r2(lateMin / 60 * hourly * n(R.late_mult)),
      bonus: 0, advance: 0, penalty: 0, notes: "",
    };
  }
  function totals(l) {
    var allow = r2(n(l.ot_pay) + n(l.bonus));
    var ded = r2(n(l.absence_ded) + n(l.late_ded) + n(l.advance) + n(l.penalty));
    return { allowances: allow, deductions: ded, net: r2(n(l.basic) + allow - ded) };
  }
  // بنود الرواتب القديمة (قبل التفصيل) → شكل قابل للتعديل
  function normalize(l) {
    var has = l.absence_ded !== undefined || l.late_ded !== undefined || l.ot_pay !== undefined;
    var e = empOf(l.employee_id) || {};
    return Object.assign({ cost_type: e.cost_type || "direct", days_present: "", days_absent: "", late_min: 0, ot_min: 0, notes: "" }, l, has ? {} : {
      ot_pay: 0, absence_ded: 0, late_ded: 0, advance: 0, bonus: n(l.allowances), penalty: n(l.deductions),
    });
  }

  page.innerHTML =
    '<div class="stack">' +
    '<div class="page-toolbar"><div><h2 style="margin:0">المرتبات</h2>' +
    '<p class="muted" style="margin:4px 0 0;font-size:12px">مسير شهري محسوب من الحضور والانصراف · غياب وتأخير وإضافي وسلف وجزاءات · مسودة ثم ترحيل محاسبي</p></div>' +
    '<div class="row gap wrap"><button type="button" class="small" id="btn-rules">قواعد الحساب</button>' +
    '<button type="button" class="primary" id="btn-run">+ مسير رواتب</button></div></div>' +
    '<div class="card table-wrap" id="list"></div><div id="detail"></div></div>';

  function runLines(id) { return lines.filter(function (l) { return l.run_id === id; }); }

  function renderList() {
    var rows = runs.slice().sort(function (a, b) { return String(b.month).localeCompare(String(a.month)); }).map(function (r) {
      var posted = r.status === "posted";
      return '<tr class="' + (r.id === openId ? "sel" : "") + '"><td><b>' + esc(r.month) + "</b></td>" +
        "<td>" + runLines(r.id).length + "</td>" +
        '<td class="accent">' + money(r.total) + "</td>" +
        '<td><span class="badge ' + (posted ? "ok" : "amber") + '">' + (posted ? "مرحّل" : "مسودة") + "</span></td>" +
        '<td class="muted">' + esc(r.notes || "") + "</td>" +
        '<td><div class="actions-cell"><button class="small" data-act="open" data-id="' + esc(r.id) + '">' + (posted ? "عرض" : "فتح / تعديل") + "</button> " +
        (posted ? '<button class="small" data-act="unpost" data-id="' + esc(r.id) + '">فك الترحيل</button>' : '<button class="small danger" data-act="del" data-id="' + esc(r.id) + '">حذف</button>') +
        "</div></td></tr>";
    }).join("") || '<tr><td colspan="6" class="empty">لا يوجد مسيرات</td></tr>';
    document.getElementById("list").innerHTML = "<table><thead><tr><th>الشهر</th><th>الموظفين</th><th>صافي المسير</th><th>الحالة</th><th>ملاحظات</th><th></th></tr></thead><tbody>" + rows + "</tbody></table>";
  }

  // ===== تفاصيل المسير =====
  var F = [ // [field, label, editable]
    ["basic", "الأساسي"], ["ot_pay", "إضافي"], ["bonus", "مكافأة/بدل"],
    ["absence_ded", "خصم غياب"], ["late_ded", "خصم تأخير"], ["advance", "سلفة"], ["penalty", "جزاء/خصم آخر"],
  ];
  function inp(i, f, v) {
    return '<input type="number" step="any" data-i="' + i + '" data-f="' + f + '" value="' + r2(v) + '" style="width:92px">';
  }
  function showDetail(id) {
    openId = id;
    var r = runs.filter(function (x) { return x.id === id; })[0];
    if (!r) { document.getElementById("detail").innerHTML = ""; return; }
    var posted = r.status === "posted";
    edit = runLines(id).map(normalize);
    drawDetail(r, posted);
    renderList();
  }
  function drawDetail(r, posted) {
    var head = "<th>الموظف</th><th>حضور</th><th>غياب</th><th>تأخير (د)</th><th>إضافي (د)</th>" + F.map(function (f) { return "<th>" + f[1] + "</th>"; }).join("") + "<th>الصافي</th><th>ملاحظات</th>";
    var body = edit.map(function (l, i) {
      var t = totals(l), e = empOf(l.employee_id) || {};
      var tag = l.tracked === false ? ' <span class="badge amber" title="لا توجد بصمات لهذا الموظف في الشهر — حُسب غائبًا">بدون بصمات</span>' : "";
      return "<tr><td><b>" + esc(empName(l.employee_id)) + "</b>" + tag + '<div class="muted" style="font-size:11px">' + esc((COST[l.cost_type || "direct"] || COST.direct)[0]) + (e.pay_type === "daily" ? " · باليومية" : "") + "</div></td>" +
        '<td dir="ltr">' + esc(l.days_present) + '</td><td dir="ltr">' + esc(l.days_absent) + '</td><td dir="ltr">' + n(l.late_min) + '</td><td dir="ltr">' + n(l.ot_min) + "</td>" +
        F.map(function (f) { return "<td>" + (posted ? money(l[f[0]]) : inp(i, f[0], l[f[0]])) + "</td>"; }).join("") +
        '<td><b id="net-' + i + '">' + money(t.net) + "</b></td>" +
        "<td>" + (posted ? esc(l.notes || "") : '<input data-i="' + i + '" data-f="notes" value="' + esc(l.notes || "") + '" style="width:130px">') + "</td></tr>";
    }).join("");
    var sum = sumAll();
    document.getElementById("detail").innerHTML =
      '<div class="card stack"><div class="row gap wrap" style="justify-content:space-between;align-items:center">' +
      '<h3 style="margin:0">مسير ' + esc(r.month) + " — " + (posted ? "مرحّل" : "مسودة") + " — الصافي <span id=\"sum-net\">" + money(sum.net) + "</span></h3>" +
      '<div class="row gap wrap">' + (posted
        ? '<button class="small" id="d-csv">تصدير Excel</button>'
        : '<button class="small" id="d-recalc">إعادة الحساب من الحضور</button><button class="small" id="d-save">حفظ المسودة</button><button class="primary" id="d-post">ترحيل محاسبي</button>') +
      "</div></div>" +
      '<div class="table-wrap"><table><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div>" +
      '<div class="muted" style="font-size:12px" id="d-note">' + (posted ? "المسير مرحّل. لتعديله اضغط «فك الترحيل» من القائمة ثم عدّل وأعد الترحيل." : "") +
      (posted ? "" : "الحساب تلقائي من الحضور (يمكنك تعديل أي خانة قبل الترحيل). عند الترحيل يُوزَّع القيد على: " + Object.keys(COST).map(function (k) { return COST[k][0]; }).join(" / ") + ".") + "</div></div>";
    bindDetail(r, posted);
  }
  function sumAll() {
    return edit.reduce(function (s, l) { var t = totals(l); s.net += t.net; s.ded += t.deductions; s.allow += t.allowances; return s; }, { net: 0, ded: 0, allow: 0 });
  }
  function bindDetail(r, posted) {
    var el = document.getElementById("detail");
    if (posted) { var c = document.getElementById("d-csv"); if (c) c.onclick = function () { exportCsv(r); }; return; }
    el.oninput = function (e) {
      var t = e.target, i = t.getAttribute("data-i"), f = t.getAttribute("data-f");
      if (i == null || !f) return;
      edit[i][f] = f === "notes" ? t.value : n(t.value);
      document.getElementById("net-" + i).textContent = money(totals(edit[i]).net);
      document.getElementById("sum-net").textContent = money(sumAll().net);
    };
    document.getElementById("d-recalc").onclick = async function () {
      DB.refresh("attendance"); att = await DB.list("attendance");
      if (!confirm("إعادة حساب الأساسي والغياب والتأخير والإضافي من الحضور؟ (السلف والجزاءات والمكافآت اليدوية تبقى كما هي)")) return;
      var R = rules();
      edit = edit.map(function (l) {
        var e = empOf(l.employee_id); if (!e) return l;
        var a = autoLine(e, r.month, R);
        return Object.assign({}, l, a, { bonus: l.bonus, advance: l.advance, penalty: l.penalty, notes: l.notes });
      });
      drawDetail(r, false);
    };
    document.getElementById("d-save").onclick = async function () { try { await saveDraft(r); UI.toast("تم حفظ المسودة"); await load(r.id); } catch (err) { UI.toast(err.message, true); } };
    document.getElementById("d-post").onclick = async function () {
      if (!confirm("ترحيل مسير " + r.month + " بصافي " + UI.money(sumAll().net) + " وإنشاء القيد المحاسبي؟")) return;
      try { await saveDraft(r); await post(r); UI.toast("تم ترحيل مسير " + r.month); await load(r.id); } catch (err) { UI.toast(err.message, true); }
    };
  }

  async function saveDraft(r) {
    DB.assertCan("edit");
    var total = 0;
    for (var i = 0; i < edit.length; i++) {
      var l = edit[i], t = totals(l);
      total += t.net;
      var patch = {
        basic: r2(l.basic), ot_pay: r2(l.ot_pay), bonus: r2(l.bonus), absence_ded: r2(l.absence_ded), late_ded: r2(l.late_ded),
        advance: r2(l.advance), penalty: r2(l.penalty), allowances: t.allowances, deductions: t.deductions, net: t.net,
        days_present: l.days_present, days_absent: l.days_absent, late_min: n(l.late_min), ot_min: n(l.ot_min),
        cost_type: l.cost_type || "direct", notes: l.notes || "",
      };
      await DB.update("payroll_lines", l.id, patch);
    }
    await DB.update("payroll_runs", r.id, { total: r2(total) });
    r.total = r2(total);
  }

  async function post(r) {
    var ls = runLines(r.id).map(normalize);
    var cash = hasAcc("a1") ? "a1" : "a1111";
    var exp = {}, adv = 0, net = 0;
    ls.forEach(function (l) {
      var t = totals(l), earned = r2(n(l.basic) + t.allowances - n(l.absence_ded) - n(l.late_ded) - n(l.penalty));
      var acc = accFor(l.cost_type);
      exp[acc] = r2((exp[acc] || 0) + earned);
      adv += n(l.advance); net += t.net;
    });
    var jn = await DB.nextNumber("journal_entries");
    var last = r.month + "-" + String(monthEnd(r.month)).padStart(2, "0");
    var entry = await DB.insert("journal_entries", { number: jn, date: last, memo: "مسير رواتب " + r.month, source: "payroll", source_id: r.id });
    var jl = [];
    Object.keys(exp).forEach(function (acc) { if (exp[acc]) jl.push({ table: "journal_lines", row: { entry_id: entry.id, account_id: acc, debit: exp[acc], credit: 0 } }); });
    if (r2(net)) jl.push({ table: "journal_lines", row: { entry_id: entry.id, account_id: cash, debit: 0, credit: r2(net) } });
    if (r2(adv)) jl.push({ table: "journal_lines", row: { entry_id: entry.id, account_id: hasAcc("a1180") ? "a1180" : cash, debit: 0, credit: r2(adv) } });
    await DB.insertRows(jl);
    await DB.update("payroll_runs", r.id, { status: "posted", journal_id: entry.id, total: r2(net), posted_at: new Date().toISOString() });
  }

  async function unpost(r) {
    DB.assertCan("delete");
    var ents = (await DB.list("journal_entries")).filter(function (e) { return e.source === "payroll" && (e.source_id === r.id || e.id === r.journal_id); });
    var jl = await DB.list("journal_lines");
    for (var i = 0; i < ents.length; i++) {
      var ids = jl.filter(function (x) { return x.entry_id === ents[i].id; }).map(function (x) { return x.id; });
      await DB.removeMany("journal_lines", ids);
      await DB.remove("journal_entries", ents[i].id);
    }
    await DB.update("payroll_runs", r.id, { status: "draft", journal_id: "" });
  }

  async function deleteRun(r) {
    DB.assertCan("delete");
    await DB.removeMany("payroll_lines", runLines(r.id).map(function (l) { return l.id; }));
    await DB.remove("payroll_runs", r.id);
  }

  // ===== مسير جديد =====
  function createRun() {
    var active = employees.filter(function (e) { return e.status !== "inactive"; });
    if (!active.length) { UI.toast("لا يوجد موظفين نشطين", true); return; }
    var month = new Date().toISOString().slice(0, 7);
    UI.modal({
      title: "مسير رواتب جديد", ok: "إنشاء مسودة من الحضور",
      body: '<div class="form-grid"><label>الشهر<input id="m-month" type="month" value="' + month + '"></label>' +
        '<label class="full">ملاحظات<input id="m-notes"></label></div>' +
        '<p class="muted">يُنشأ المسير كمسودة محسوبة من الحضور والانصراف حسب «قواعد الحساب»، وتراجعه وتعدّله قبل الترحيل.</p>',
      onOk: async function () {
        var m = document.getElementById("m-month").value;
        if (!m) { UI.toast("اختر الشهر", true); return false; }
        if (runs.some(function (x) { return x.month === m; }) && !confirm("يوجد مسير لنفس الشهر بالفعل. إنشاء مسير آخر؟")) return false;
        DB.refresh("attendance"); att = await DB.list("attendance"); // أحدث بصمات
        var R = rules(), built = active.map(function (e) { return autoLine(e, m, R); });
        var run = await DB.insert("payroll_runs", { month: m, status: "draft", total: 0, notes: document.getElementById("m-notes").value.trim() });
        var rows = built.map(function (b) { var t = totals(b); return { table: "payroll_lines", row: Object.assign({ run_id: run.id }, b, { allowances: t.allowances, deductions: t.deductions, net: t.net }) }; });
        await DB.insertRows(rows);
        await DB.update("payroll_runs", run.id, { total: r2(built.reduce(function (s, b) { return s + totals(b).net; }, 0)) });
        UI.toast("تم إنشاء مسودة " + m);
        await load(run.id);
      },
    });
  }

  function rulesForm() {
    var R = rules();
    UI.modal({
      title: "قواعد حساب الرواتب", ok: "حفظ",
      body: '<div class="form-grid">' +
        '<label>أيام الشهر للحساب (قسمة الراتب)<input id="r-days" type="number" min="1" value="' + R.days_basis + '"></label>' +
        '<label>ساعات اليوم<input id="r-hours" type="number" min="1" step="any" value="' + R.hours_per_day + '"></label>' +
        '<label>الإجازة الأسبوعية<select id="r-off"><option value="5"' + (R.off_days === "5" ? " selected" : "") + '>الجمعة</option><option value="5,6"' + (R.off_days === "5,6" ? " selected" : "") + '>الجمعة والسبت</option><option value="0"' + (R.off_days === "0" ? " selected" : "") + '>الأحد</option></select></label>' +
        '<label>معامل الإضافي<input id="r-ot" type="number" step="any" value="' + R.ot_mult + '"></label>' +
        '<label>معامل خصم التأخير<input id="r-late" type="number" step="any" value="' + R.late_mult + '"></label>' +
        '<label>معامل خصم الغياب (يوم)<input id="r-abs" type="number" step="any" value="' + R.abs_mult + '"></label></div>' +
        '<p class="muted">الغياب = أيام العمل المتوقعة − أيام الحضور والإجازات (أو الغياب المسجّل أيهما أكبر). الموظف الذي لا يبصم نهائيًا يُحسب غائبًا كل أيام العمل المتوقعة.</p>',
      onOk: async function () {
        var g = function (id) { return document.getElementById(id).value; };
        await DB.saveCompany({ payroll_rules: { days_basis: n(g("r-days")) || 30, hours_per_day: n(g("r-hours")) || 8, off_days: g("r-off"), ot_mult: n(g("r-ot")), late_mult: n(g("r-late")), abs_mult: n(g("r-abs")) } });
        UI.toast("تم حفظ القواعد");
      },
    });
  }

  function exportCsv(r) {
    var head = ["الموظف", "حضور", "غياب", "دقائق تأخير", "دقائق إضافي"].concat(F.map(function (f) { return f[1]; })).concat(["الصافي", "ملاحظات"]);
    var rows = edit.map(function (l) { return [empName(l.employee_id), l.days_present, l.days_absent, n(l.late_min), n(l.ot_min)].concat(F.map(function (f) { return r2(l[f[0]]); })).concat([totals(l).net, l.notes || ""]); });
    var csv = "\uFEFF" + [head].concat(rows).map(function (x) { return x.map(function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }).join(","); }).join("\r\n");
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = "مسير-" + r.month + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
  }

  async function load(reopen) {
    var d = await Promise.all([DB.list("payroll_runs"), DB.list("payroll_lines"), DB.list("employees"), DB.list("attendance"), DB.list("accounts")]);
    runs = d[0]; lines = d[1]; employees = d[2]; att = d[3]; accounts = d[4];
    renderList();
    if (reopen) showDetail(reopen); else if (openId && !runs.some(function (x) { return x.id === openId; })) { openId = ""; document.getElementById("detail").innerHTML = ""; }
  }

  document.getElementById("btn-run").onclick = createRun;
  document.getElementById("btn-rules").onclick = rulesForm;
  document.getElementById("list").onclick = async function (e) {
    var b = e.target.closest("[data-act]"); if (!b) return;
    var id = b.getAttribute("data-id"), act = b.getAttribute("data-act");
    var r = runs.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    try {
      if (act === "open") showDetail(id);
      if (act === "unpost" && confirm("فك ترحيل مسير " + r.month + "؟ سيُحذف قيده المحاسبي ويعود مسودة قابلة للتعديل.")) { await unpost(r); UI.toast("تم فك الترحيل"); await load(id); }
      if (act === "del" && confirm("حذف مسودة مسير " + r.month + " نهائيًا؟")) { await deleteRun(r); UI.toast("تم الحذف"); await load(); }
    } catch (err) { UI.toast(err.message || "خطأ", true); }
  };
  await load();
})();
