(async function () {
  var page = await UI.init("project-boq");
  if (!page) return;
  var money = UI.money;
  var esc = (window.Ledger && Ledger.esc) || function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };

  var projects = [], items = [], boq = [], issues = [], products = [];
  var curId = "", tab = "sheet";

  var TYPES = ["شباك", "باب", "واجهة ستارووال", "كلادينج", "سور / درابزين", "قاطع", "أخرى"];
  var STAGES = [
    ["new", "مقاس مسجّل"], ["cut", "تقطيع"], ["assembly", "تجميع"],
    ["glass", "تركيب زجاج"], ["ready", "جاهز للتسليم"], ["installed", "تم التركيب"],
  ];
  var BASIS = [["lw", "الطول × العرض"], ["lh", "الطول × الارتفاع"], ["wh", "العرض × الارتفاع"]];

  var qs = new URLSearchParams(location.search);
  curId = qs.get("project") || "";

  page.innerHTML =
    '<div class="stack">' +
    '<div class="page-toolbar"><div>' +
    '<h2 style="margin:0">المقايسة والمقاسات</h2>' +
    '<p class="muted" style="margin:4px 0 0;font-size:12px">جدول مقاسات التصنيع لكل مشروع (الطول × العرض × العدد = مساحة الألومنيوم) · ومقايسة الخامات التقديرية مقابل المصروف الفعلي</p>' +
    '</div><div class="row gap wrap">' +
    '<select id="prj" style="min-width:240px"></select>' +
    '<button type="button" class="small" id="btn-csv">تصدير Excel</button>' +
    '<button type="button" class="primary" id="btn-add">+ بند مقاسات</button>' +
    '</div></div>' +
    '<div class="seg" id="seg"><button type="button" class="on" data-t="sheet">جدول المقاسات والتصنيع</button>' +
    '<button type="button" data-t="boq">مقايسة الخامات (تقديري / فعلي)</button></div>' +
    '<div class="stats" id="stats"></div>' +
    '<div class="card table-wrap" id="list"></div>' +
    '</div>';

  function proj() { return projects.filter(function (p) { return p.id === curId; })[0]; }
  function unit() { var p = proj(); return (p && p.dim_unit) || "cm"; }
  function toM(v) { v = Number(v) || 0; return unit() === "cm" ? v / 100 : v; }

  // ===== الحسابات =====
  function calc(it) {
    var L = toM(it.length), W = toM(it.width), H = toM(it.height);
    var q = Number(it.qty) || 0, b = it.area_basis || "lw";
    var a = b === "lh" ? L * H : b === "wh" ? W * H : L * W;
    var dims = b === "lh" ? [L, H] : b === "wh" ? [W, H] : [L, W];
    var areaEach = a, areaTotal = a * q;
    var profile = 2 * (dims[0] + dims[1]) * q; // محيط × العدد = طول القطاع التقريبي بالمتر
    var value = areaTotal * (Number(it.price_m2) || 0);
    return { areaEach: areaEach, area: areaTotal, profile: profile, value: value, qty: q };
  }
  function f2(n) { return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US"); }
  function stageLabel(k) { var s = STAGES.filter(function (x) { return x[0] === k; })[0]; return s ? s[1] : "—"; }
  function stageBadge(k) {
    var cls = k === "installed" || k === "ready" ? "ok" : k === "new" || !k ? "" : "amber";
    return '<span class="badge ' + cls + '">' + esc(stageLabel(k || "new")) + "</span>";
  }

  function fillProjects() {
    var sel = document.getElementById("prj");
    sel.innerHTML = projects.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc((p.code ? p.code + " — " : "") + p.name) + "</option>";
    }).join("") || '<option value="">لا توجد مشاريع</option>';
    if (!proj() && projects.length) curId = projects[0].id;
    sel.value = curId;
  }

  // ===== تبويب 1: جدول المقاسات =====
  function renderSheet() {
    var mine = items.filter(function (i) { return i.project_id === curId; })
      .sort(function (a, b) { return String(a.mark || "").localeCompare(String(b.mark || ""), "ar", { numeric: true }); });
    var tot = { n: mine.length, q: 0, area: 0, prof: 0, val: 0 };
    mine.forEach(function (i) { var c = calc(i); tot.q += c.qty; tot.area += c.area; tot.prof += c.profile; tot.val += c.value; });
    var p = proj();
    var u = unit();
    document.getElementById("stats").innerHTML =
      '<div class="stat teal"><div class="label">عدد البنود</div><div class="value">' + tot.n + "</div></div>" +
      '<div class="stat"><div class="label">إجمالي القطع</div><div class="value">' + f2(tot.q) + "</div></div>" +
      '<div class="stat amber"><div class="label">إجمالي المساحة (م²)</div><div class="value">' + f2(tot.area) + "</div></div>" +
      '<div class="stat"><div class="label">أطوال القطاعات التقريبية (م)</div><div class="value">' + f2(tot.prof) + "</div></div>" +
      '<div class="stat"><div class="label">القيمة التقديرية</div><div class="value">' + money(tot.val) + "</div></div>" +
      (p ? '<div class="stat"><div class="label">وحدة المقاسات</div><div class="value" style="font-size:15px">' +
        '<select id="unit-sel" style="max-width:120px"><option value="cm"' + (u === "cm" ? " selected" : "") + '>سنتيمتر</option><option value="m"' + (u === "m" ? " selected" : "") + ">متر</option></select></div></div>" : "");

    var rows = mine.map(function (i) {
      var c = calc(i);
      return "<tr>" +
        "<td><b dir=\"ltr\">" + esc(i.mark || "") + "</b></td>" +
        "<td>" + esc(i.type || "") + '<div class="muted" style="font-size:11px">' + esc(i.description || "") + "</div></td>" +
        '<td dir="ltr">' + (Number(i.length) || 0) + "</td>" +
        '<td dir="ltr">' + (Number(i.width) || 0) + "</td>" +
        '<td dir="ltr">' + (Number(i.height) || 0) + "</td>" +
        '<td dir="ltr"><b>' + c.qty + "</b></td>" +
        '<td dir="ltr">' + f2(c.areaEach) + "</td>" +
        '<td dir="ltr"><b>' + f2(c.area) + "</b></td>" +
        '<td dir="ltr">' + f2(c.profile) + "</td>" +
        "<td>" + esc(i.finish || "") + "</td>" +
        "<td>" + stageBadge(i.stage) + "</td>" +
        '<td class="muted" style="font-size:12px;max-width:200px">' + esc(i.notes || "") + "</td>" +
        '<td><div class="actions-cell">' +
        '<button class="small" data-act="edit" data-id="' + esc(i.id) + '">تعديل</button> ' +
        '<button class="small" data-act="dup" data-id="' + esc(i.id) + '">نسخ</button> ' +
        '<button class="small danger" data-act="del" data-id="' + esc(i.id) + '">حذف</button></div></td></tr>';
    }).join("") || '<tr><td colspan="13" class="empty">لا توجد مقاسات لهذا المشروع — اضغط «+ بند مقاسات»</td></tr>';

    var foot = mine.length ? '<tfoot><tr style="font-weight:700"><td colspan="5">الإجمالي (' + u + ")</td>" +
      '<td dir="ltr">' + f2(tot.q) + "</td><td></td>" +
      '<td dir="ltr">' + f2(tot.area) + " م²</td>" +
      '<td dir="ltr">' + f2(tot.prof) + " م</td><td colspan=\"5\"></td></tr></tfoot>" : "";

    document.getElementById("list").innerHTML =
      "<table><thead><tr><th>الرقم</th><th>النوع / الوصف</th><th>الطول</th><th>العرض</th><th>الارتفاع</th><th>العدد</th>" +
      "<th>م² للقطعة</th><th>إجمالي م²</th><th>طول القطاع (م)</th><th>اللون / التشطيب</th><th>مرحلة التصنيع</th><th>ملاحظات</th><th></th></tr></thead><tbody>" +
      rows + "</tbody>" + foot + "</table>";

    var us = document.getElementById("unit-sel");
    if (us) us.onchange = async function () {
      try { await DB.update("projects", curId, { dim_unit: us.value }); proj().dim_unit = us.value; renderSheet(); UI.toast("تم تغيير وحدة المقاسات (الأرقام المسجّلة لم تتغيّر — راجعها)"); }
      catch (e) { UI.toast(e.message || "خطأ", true); }
    };
  }

  function itemForm(it) {
    var isNew = !it || !it.id;
    it = it || {};
    var d = Object.assign({ mark: "", type: "شباك", description: "", finish: "", length: "", width: "", height: "", qty: 1, area_basis: "lw", price_m2: "", stage: "new", notes: "" }, it);
    if (isNew && !d.mark) d.mark = String(items.filter(function (x) { return x.project_id === curId; }).length + 1);
    var opt = function (arr, sel, isPair) {
      return arr.map(function (a) { var v = isPair ? a[0] : a, l = isPair ? a[1] : a; return '<option value="' + esc(v) + '"' + (v === sel ? " selected" : "") + ">" + esc(l) + "</option>"; }).join("");
    };
    var body =
      '<div class="form-grid">' +
      '<label>رقم البند<input id="b-mark" dir="ltr" value="' + esc(d.mark) + '"></label>' +
      '<label>النوع<select id="b-type">' + opt(TYPES, d.type) + "</select></label>" +
      '<label class="full">الوصف / الموقع (مثال: شباك غرفة نوم 1 — دور 3)<input id="b-desc" value="' + esc(d.description) + '"></label>' +
      '<label>الطول (' + unit() + ')<input id="b-l" type="number" step="any" min="0" value="' + esc(d.length) + '"></label>' +
      '<label>العرض (' + unit() + ')<input id="b-w" type="number" step="any" min="0" value="' + esc(d.width) + '"></label>' +
      '<label>الارتفاع (' + unit() + ')<input id="b-h" type="number" step="any" min="0" value="' + esc(d.height) + '"></label>' +
      '<label>العدد<input id="b-q" type="number" step="any" min="0" value="' + esc(d.qty) + '"></label>' +
      '<label>أساس حساب المساحة<select id="b-basis">' + opt(BASIS, d.area_basis, true) + "</select></label>" +
      '<label>سعر المتر المربع (اختياري)<input id="b-price" type="number" step="any" min="0" value="' + esc(d.price_m2) + '"></label>' +
      '<label>اللون / التشطيب<input id="b-finish" value="' + esc(d.finish) + '"></label>' +
      '<label>مرحلة التصنيع<select id="b-stage">' + opt(STAGES, d.stage, true) + "</select></label>" +
      '<label class="full">ملاحظات التصنيع<textarea id="b-notes" rows="2">' + esc(d.notes) + "</textarea></label>" +
      '<div class="full card" id="b-preview" style="padding:10px;font-size:13px"></div>' +
      "</div>";
    var m = UI.modal({
      title: isNew ? "بند مقاسات جديد" : "تعديل بند",
      body: body, ok: isNew ? "إضافة" : "حفظ",
      onOk: async function () {
        var g = function (id) { return document.getElementById(id).value; };
        var data = {
          project_id: curId, mark: g("b-mark").trim(), type: g("b-type"), description: g("b-desc").trim(),
          length: Number(g("b-l")) || 0, width: Number(g("b-w")) || 0, height: Number(g("b-h")) || 0,
          qty: Number(g("b-q")) || 0, area_basis: g("b-basis"), price_m2: Number(g("b-price")) || 0,
          finish: g("b-finish").trim(), stage: g("b-stage"), notes: g("b-notes").trim(),
        };
        if (!data.qty) { UI.toast("العدد مطلوب", true); return false; }
        if (isNew) await DB.insert("project_items", data); else await DB.update("project_items", it.id, data);
        UI.toast("تم الحفظ");
        await load();
      },
    });
    var upd = function () {
      var g = function (id) { return document.getElementById(id).value; };
      var c = calc({ length: g("b-l"), width: g("b-w"), height: g("b-h"), qty: g("b-q"), area_basis: g("b-basis"), price_m2: g("b-price") });
      document.getElementById("b-preview").innerHTML =
        "مساحة القطعة: <b>" + f2(c.areaEach) + "</b> م² · الإجمالي: <b>" + f2(c.area) + "</b> م² · طول القطاعات: <b>" + f2(c.profile) + "</b> م" +
        (c.value ? " · القيمة: <b>" + money(c.value) + "</b>" : "");
    };
    ["b-l", "b-w", "b-h", "b-q", "b-basis", "b-price"].forEach(function (id) {
      var el = document.getElementById(id); el.oninput = upd; el.onchange = upd;
    });
    upd();
    return m;
  }

  // ===== تبويب 2: مقايسة الخامات =====
  function productOf(id) { return products.filter(function (p) { return p.id === id; })[0]; }
  function renderBoq() {
    var mine = boq.filter(function (b) { return b.project_id === curId; });
    var iss = issues.filter(function (i) { return i.project_id === curId; });
    var rows = {};
    mine.forEach(function (b) {
      var r = rows[b.product_id] || (rows[b.product_id] = { pid: b.product_id, estQty: 0, estCost: 0, ids: [], actQty: 0, actCost: 0 });
      r.estQty += Number(b.est_qty) || 0; r.estCost += (Number(b.est_qty) || 0) * (Number(b.est_unit_cost) || 0); r.ids.push(b.id);
    });
    iss.forEach(function (i) {
      var r = rows[i.product_id] || (rows[i.product_id] = { pid: i.product_id, estQty: 0, estCost: 0, ids: [], actQty: 0, actCost: 0 });
      r.actQty += Number(i.qty) || 0; r.actCost += (Number(i.qty) || 0) * (Number(i.unit_cost) || 0);
    });
    var list = Object.keys(rows).map(function (k) { return rows[k]; });
    var estT = list.reduce(function (s, r) { return s + r.estCost; }, 0);
    var actT = list.reduce(function (s, r) { return s + r.actCost; }, 0);
    var p = proj(), cv = p ? Number(p.contract_value) || 0 : 0;
    document.getElementById("stats").innerHTML =
      '<div class="stat amber"><div class="label">تكلفة الخامات التقديرية</div><div class="value">' + money(estT) + "</div></div>" +
      '<div class="stat"><div class="label">المصروف فعليًا</div><div class="value">' + money(actT) + "</div></div>" +
      '<div class="stat ' + (actT > estT && estT ? "err" : "teal") + '"><div class="label">المتبقي من المقايسة</div><div class="value">' + money(estT - actT) + "</div></div>" +
      '<div class="stat"><div class="label">قيمة العقد</div><div class="value">' + money(cv) + "</div></div>" +
      '<div class="stat"><div class="label">هامش الخامات المتوقع</div><div class="value">' + (cv && estT ? Math.round((cv - estT) / cv * 100) + "%" : "—") + "</div></div>";
    var body = list.map(function (r) {
      var pr = productOf(r.pid), diff = r.estQty - r.actQty;
      var over = r.estQty && r.actQty > r.estQty;
      return "<tr><td><b>" + esc(pr ? pr.name : "—") + '</b><div class="muted" style="font-size:11px">' + esc(pr ? pr.unit || "" : "") + "</div></td>" +
        '<td dir="ltr">' + f2(r.estQty) + "</td><td>" + money(r.estCost) + "</td>" +
        '<td dir="ltr">' + f2(r.actQty) + "</td><td>" + money(r.actCost) + "</td>" +
        '<td dir="ltr" class="' + (over ? "accent" : "") + '"><b>' + f2(diff) + "</b></td>" +
        "<td>" + (!r.estQty ? '<span class="badge amber">صرف بدون مقايسة</span>' : over ? '<span class="badge err">تجاوز</span>' : '<span class="badge ok">ضمن المقايسة</span>') + "</td>" +
        '<td><div class="actions-cell">' + r.ids.map(function (id) { return '<button class="small danger" data-act="bdel" data-id="' + esc(id) + '">حذف بند</button>'; }).join(" ") + "</div></td></tr>";
    }).join("") || '<tr><td colspan="8" class="empty">لا توجد مقايسة — اضغط «+ بند مقايسة»</td></tr>';
    document.getElementById("list").innerHTML =
      "<table><thead><tr><th>الصنف</th><th>كمية مقدّرة</th><th>تكلفة مقدّرة</th><th>كمية مصروفة</th><th>تكلفة مصروفة</th><th>المتبقي</th><th>الحالة</th><th></th></tr></thead><tbody>" + body + "</tbody></table>";
  }
  function boqForm() {
    var opts = products.map(function (p) { return '<option value="' + esc(p.id) + '" data-cost="' + (p.cost || 0) + '">' + esc(p.name) + " (" + esc(p.unit || "") + ")</option>"; }).join("");
    UI.modal({
      title: "بند مقايسة خامات", ok: "إضافة",
      body: '<div class="form-grid"><label class="full">الصنف<select id="q-prod"><option value="">— اختر —</option>' + opts + "</select></label>" +
        '<label>الكمية المقدّرة<input id="q-qty" type="number" step="any" min="0" value="0"></label>' +
        '<label>تكلفة الوحدة المقدّرة<input id="q-cost" type="number" step="any" min="0" value="0"></label>' +
        '<label class="full">ملاحظات<input id="q-notes"></label></div>',
      onOk: async function () {
        var pid = document.getElementById("q-prod").value, qty = Number(document.getElementById("q-qty").value) || 0;
        if (!pid || qty <= 0) { UI.toast("اختر الصنف وأدخل الكمية", true); return false; }
        await DB.insert("project_boq", { project_id: curId, product_id: pid, est_qty: qty, est_unit_cost: Number(document.getElementById("q-cost").value) || 0, notes: document.getElementById("q-notes").value.trim() });
        UI.toast("تمت الإضافة"); await load();
      },
    });
    var sel = document.getElementById("q-prod");
    sel.onchange = function () { var o = sel.options[sel.selectedIndex]; if (o && o.dataset.cost) document.getElementById("q-cost").value = o.dataset.cost; };
  }

  // ===== تصدير CSV (يفتح في Excel) =====
  function exportCsv() {
    var mine = items.filter(function (i) { return i.project_id === curId; });
    var head = ["الرقم", "النوع", "الوصف", "الطول", "العرض", "الارتفاع", "العدد", "م² للقطعة", "إجمالي م²", "طول القطاع م", "اللون", "المرحلة", "ملاحظات"];
    var lines = [head].concat(mine.map(function (i) {
      var c = calc(i);
      return [i.mark, i.type, i.description, i.length, i.width, i.height, c.qty, f2(c.areaEach), f2(c.area), f2(c.profile), i.finish, stageLabel(i.stage), i.notes];
    }));
    var csv = "\uFEFF" + lines.map(function (r) { return r.map(function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }).join(","); }).join("\r\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    var p = proj(); a.download = "مقاسات-" + (p ? p.code || p.name : "مشروع") + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
  }

  function render() { if (tab === "sheet") renderSheet(); else renderBoq(); }

  document.getElementById("prj").onchange = function (e) { curId = e.target.value; render(); };
  document.getElementById("seg").onclick = function (e) {
    var b = e.target.closest("[data-t]"); if (!b) return;
    tab = b.getAttribute("data-t");
    Array.prototype.forEach.call(this.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
    document.getElementById("btn-add").textContent = tab === "sheet" ? "+ بند مقاسات" : "+ بند مقايسة";
    document.getElementById("btn-csv").style.display = tab === "sheet" ? "" : "none";
    render();
  };
  document.getElementById("btn-add").onclick = function () {
    if (!curId) { UI.toast("أضف مشروعًا أولًا", true); return; }
    if (tab === "sheet") itemForm(null); else boqForm();
  };
  document.getElementById("btn-csv").onclick = exportCsv;
  document.getElementById("list").onclick = async function (e) {
    var btn = e.target.closest("[data-act]"); if (!btn) return;
    var id = btn.getAttribute("data-id"), act = btn.getAttribute("data-act");
    try {
      if (act === "edit") itemForm(items.filter(function (x) { return x.id === id; })[0]);
      if (act === "dup") {
        var src = items.filter(function (x) { return x.id === id; })[0];
        var copy = Object.assign({}, src); delete copy.id; delete copy.created_at; copy.mark = "";
        itemForm(copy);
      }
      if (act === "del" && confirm("حذف بند المقاسات؟")) { await DB.remove("project_items", id); UI.toast("تم الحذف"); await load(); }
      if (act === "bdel" && confirm("حذف بند المقايسة؟")) { await DB.remove("project_boq", id); UI.toast("تم الحذف"); await load(); }
    } catch (err) { UI.toast(err.message || "خطأ", true); }
  };

  async function load() {
    try {
      var r = await Promise.all([DB.list("projects"), DB.list("project_items"), DB.list("project_boq"), DB.list("project_issues"), DB.list("products")]);
      projects = r[0] || []; items = r[1] || []; boq = r[2] || []; issues = r[3] || []; products = r[4] || [];
      fillProjects(); render();
    } catch (e) { UI.toast(e.message || "تعذر التحميل", true); }
  }
  await load();
})();
