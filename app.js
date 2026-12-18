/* Fit-Up — weld production log
   Single-page app. No build step, no dependencies, works offline.

   Data layer seam: everything below the "DATA" line only knows about
   { welds: [...], spools: [...] } flat rows — the same shape the CSV
   columns carry. Swap sample.js for the real B03 exports from the Files
   screen and nothing else changes. */

(function () {
  "use strict";

  /* =====================================================================
     DATA
     ===================================================================== */

  /* Demo rows, only so the flow can be clicked through before real files
     are loaded. Invented — never project data. Replaced by whatever the
     fitter drops on the Files screen. */
  const DEMO = {
    welds: [
      { iso: "1B03A02-FLO-1B03618711", weld: "001", type: "shop", spool: "SP001", join: "SP002", size: "2", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618711", weld: "002", type: "shop", spool: "SP002", join: "SP003", size: "2", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618711", weld: "003", type: "shop", spool: "SP003", join: "SP004", size: "1", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618711", weld: "004", type: "field", spool: "SP004", join: "SP005", size: "1", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618711", weld: "005", type: "shop", spool: "SP005", join: "SP001", size: "0.75", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618716", weld: "001", type: "shop", spool: "SP001", join: "SP002", size: "1", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618716", weld: "002", type: "field", spool: "SP002", join: "SP003", size: "1", tp: "03198" },
      { iso: "1B03A02-FLO-1B03618716", weld: "003", type: "shop", spool: "SP003", join: "SP001", size: "0.75", tp: "03198" },
      { iso: "1B03A07-INA-1B03051320", weld: "001", type: "shop", spool: "SP001", join: "SP002", size: "2", tp: "03193" },
      { iso: "1B03A07-INA-1B03051320", weld: "002", type: "shop", spool: "SP002", join: "SP001", size: "2", tp: "03193" }
    ]
  };

  const Data = {
    rows: null,
    mode: "sample",
    isos: [],
    byIso: new Map(),
    tpMap: {},

    load() {
      let stored = null;
      try { stored = JSON.parse(localStorage.getItem("fitup.data") || "null"); } catch (e) { stored = null; }
      try { this.tpMap = JSON.parse(localStorage.getItem("fitup.tp") || "{}") || {}; } catch (e) { this.tpMap = {}; }
      if (stored && stored.welds && stored.welds.length) {
        this.rows = stored;
        this.mode = "files";
      } else {
        this.rows = DEMO;
        this.mode = "sample";
      }
      this.build();
    },

    build() {
      const map = new Map();
      const get = (iso) => {
        const key = String(iso || "").trim();
        if (!map.has(key)) map.set(key, { iso: key, welds: [], spools: [], tp: "" });
        return map.get(key);
      };

      /* Weld Dump only: every spool of an ISO is a spool one of its welds
         sits on or joins to, and carries that weld's size. */
      const addSpool = (item, no, size) => {
        const spool = String(no || "").trim();
        if (!spool) return;
        if (item.spools.some((x) => x.spool === spool)) return;
        item.spools.push({ iso: item.iso, spool: spool, size: String(size || "") });
      };

      const all = (this.rows.welds || []).concat(extraWelds());
      for (const w of all) {
        if (!w.iso) continue;
        const item = get(w.iso);
        item.welds.push(w);
        if (!item.tp && w.tp) item.tp = String(w.tp).trim();
        addSpool(item, w.spool, w.size);
        addSpool(item, w.join, w.size);
      }
      for (const item of map.values()) {
        if (!item.tp && this.tpMap[item.iso]) item.tp = String(this.tpMap[item.iso]).trim();
        item.spools.sort((a, b) => a.spool.localeCompare(b.spool, "en", { numeric: true }));
        item.welds.sort((a, b) => String(a.weld).localeCompare(String(b.weld), "en", { numeric: true }));
      }

      this.isos = [...map.values()]
        .filter((x) => x.iso && (x.welds.length || x.spools.length))
        .sort((a, b) => a.iso.localeCompare(b.iso));

      this.byIso = new Map(this.isos.map((x) => [x.iso, x]));
    },

    find(fragment) {
      const q = String(fragment || "").replace(/\s+/g, "").toUpperCase();
      if (!q) return [];
      const out = [];
      for (const item of this.isos) {
        const iso = item.iso.toUpperCase();
        const at = iso.indexOf(q);
        if (at !== -1) out.push({ item, at, len: q.length });
        if (out.length >= 40) break;
      }
      // ISO that starts with the fragment first, then shortest
      out.sort((a, b) => a.at - b.at || a.item.iso.length - b.item.iso.length);
      return out.slice(0, 8).map((r) => r.item);
    },

    iso(iso) { return this.byIso.get(String(iso || "").trim()) || null; },

    setTpMap(map) {
      localStorage.setItem("fitup.tp", JSON.stringify(map || {}));
      this.load();
    },

    setFiles(welds) {
      localStorage.setItem("fitup.data", JSON.stringify({ welds: welds, savedAt: Date.now() }));
      this.load();
    },

    clearFiles() {
      localStorage.removeItem("fitup.data");
      this.load();
    },

    spoolsOf(iso) {
      const item = this.iso(iso);
      return item ? item.spools.slice() : [];
    },

    spoolSize(iso, spool) {
      const item = this.iso(iso);
      if (!item) return "";
      const found = item.spools.find((s) => s.spool === spool);
      return found ? String(found.size || "") : "";
    }
  };

  /* CSV → rows. Headers are matched loosely so a real dump with long
     column names still loads: "ISO Number", "Spool No.", "Weld No.",
     "Weld Type", "Size" / "Dia Inch". */
  const COLMAP = {
    iso: ["isonumber", "isono", "iso", "isonumber", "iso num", "رقم الايزو"],
    spool: ["spoolno", "spoolnumber", "spool", "spoolno.", "spool #"],
    weld: ["weldno", "weldnumber", "weld", "weldno.", "weld #"],
    type: ["weldtype", "type", "shopfield", "shop or field"],
    size: ["size", "diainch", "dia", "inch", "sizeinch", "diameter"],
    tp: ["testpackno", "testpacknumber", "testpack", "tp", "tpno", "test pack no"]
  };

  function normKey(s) {
    return String(s || "").toLowerCase().replace(/[\s._\-/\\()]+/g, "").trim();
  }

  function splitCsvLine(line) {
    const out = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === "," || ch === ";" || ch === "\t") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  }

  function parseCsv(text) {
    const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
    if (!lines.length) return [];
    const header = splitCsvLine(lines[0]).map(normKey);
    const idx = {};
    for (const field of Object.keys(COLMAP)) {
      idx[field] = header.findIndex((h) => COLMAP[field].includes(h));
    }
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const row = {};
      for (const field of Object.keys(idx)) {
        row[field] = idx[field] === -1 ? "" : String(cells[idx[field]] || "").trim();
      }
      if (row.iso) rows.push(row);
    }
    return { rows, header: lines[0] };
  }

  /* =====================================================================
     STATE
     ===================================================================== */

  const state = {
    iso: null,
    weld: null,
    c1: false,
    spoolFrom: "",
    spoolTo: "",
    inch: "",
    today: []
  };

  const $ = (id) => document.getElementById(id);

  const todayKey = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };

  const fmtDate = (d) => String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();

  const INCH_LABEL = { "1": '1"', "2": '2"', "0.75": '3/4"' };
  const inchText = (v) => INCH_LABEL[String(v)] || String(v) + '"';

  function welder() { return localStorage.getItem("fitup.welder") || ""; }
  function setWelder(v) { localStorage.setItem("fitup.welder", v); }

  function extraWelds() {
    try { return JSON.parse(localStorage.getItem("fitup.extraWelds") || "[]"); } catch (e) { return []; }
  }
  function addExtraWeld(w) {
    const all = extraWelds();
    all.push(w);
    localStorage.setItem("fitup.extraWelds", JSON.stringify(all));
  }

  function loadToday() {
    try {
      const saved = JSON.parse(localStorage.getItem("fitup.today") || "null");
      if (saved && saved.date === todayKey()) state.today = saved.rows || [];
      else state.today = [];
    } catch (e) { state.today = []; }
  }
  function saveToday() {
    localStorage.setItem("fitup.today", JSON.stringify({ date: todayKey(), rows: state.today }));
  }

  /* =====================================================================
     RENDER
     ===================================================================== */

  function renderMode() {
    const note = $("demoNote");
    note.hidden = Data.mode !== "sample";
  }

  function renderChip() {
    const w = welder();
    $("welderVal").textContent = w || "—";
  }

  function renderDateline() {
    const d = new Date();
    const days = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    $("dateline").textContent = days[d.getDay()] + " · " + fmtDate(d);
  }

  function renderIsoResults(fragment) {
    const box = $("isoResults");
    const q = String(fragment || "").trim();
    if (!q) { box.hidden = true; box.innerHTML = ""; return; }
    const found = Data.find(q);
    box.hidden = false;
    if (!found.length) {
      box.innerHTML = '<div class="results-empty">مفيش أيزو فيه ' + esc(q) + "</div>";
      return;
    }
    box.innerHTML = found
      .map((item) => {
        const up = item.iso.toUpperCase();
        const at = up.indexOf(q.toUpperCase());
        const marked = at === -1 ? esc(item.iso)
          : esc(item.iso.slice(0, at)) + "<mark>" + esc(item.iso.slice(at, at + q.length)) + "</mark>" + esc(item.iso.slice(at + q.length));
        return (
          '<button class="result" type="button" data-iso="' + esc(item.iso) + '">' +
            '<span class="r-iso ltr">' + marked + "</span>" +
            '<span class="r-meta">' + item.welds.length + " لحام</span>" +
          "</button>"
        );
      })
      .join("");
  }

  function renderChosen() {
    const chosen = $("isoChosen");
    const weldBlock = $("weldBlock");
    const spoolBlock = $("spoolBlock");
    const inchBlock = $("inchBlock");

    if (!state.iso) {
      chosen.hidden = true;
      weldBlock.hidden = true;
      spoolBlock.hidden = true;
      inchBlock.hidden = true;
      $("addBtn").disabled = true;
      return;
    }

    chosen.hidden = false;
    $("chosenIso").textContent = state.iso;
    const item = Data.iso(state.iso);
    $("weldCount").textContent = item ? item.welds.length : 0;

    weldBlock.hidden = false;
    $("weldVal").textContent = state.weld ? weldLabel(state.weld) : "اختر اللحام";
    const typeTag = $("weldType");
    if (state.weld) {
      typeTag.hidden = false;
      typeTag.textContent = state.weld.type === "field" ? "فيلد" : "شوب";
      typeTag.className = "tag " + (state.weld.type === "field" ? "tag-field" : "tag-shop");
      $("c1Tag").hidden = false;
      $("c1Tag").className = "tag tag-c1" + (state.c1 ? "" : " tag-off");
    } else {
      typeTag.hidden = true;
      $("c1Tag").hidden = true;
    }

    spoolBlock.hidden = !state.weld;
    inchBlock.hidden = !state.weld;

    $("spoolFrom").textContent = state.spoolFrom || "—";
    $("spoolTo").textContent = state.spoolTo || "اختر";
    $("spoolToBtn").classList.toggle("filled", !!state.spoolTo);

    for (const btn of document.querySelectorAll(".inch")) {
      btn.classList.toggle("on", btn.dataset.inch === String(state.inch));
    }

    $("addBtn").disabled = !(state.iso && state.weld && state.spoolTo && state.inch);
  }

  function weldLabel(weld) {
    if (!weld) return "";
    const base = String(weld.weld || "");
    const hasC1 = /C1$/i.test(base);
    if (state.c1 && !hasC1) return base + "C1";
    return base;
  }

  function renderToday() {
    const list = $("todayList");
    const meta = $("todayMeta");
    const n = state.today.length;
    const total = state.today.reduce((sum, r) => sum + Number(r.inch || 0), 0);

    if (!n) {
      meta.textContent = "لا يوجد لحامات";
      list.innerHTML = '<li class="empty">أضف أول لحام</li>';
    } else {
      meta.textContent = n + " " + (n === 1 ? "لحام" : "لحامات") + " · " + fmtInch(total) + " بوصة";
      list.innerHTML = state.today
        .map(
          (r, i) =>
            '<li class="row">' +
              '<span class="row-weld ltr">' + esc(r.weldLabel) + "</span>" +
              '<span class="row-mid">' +
                '<span class="row-spool ltr">' + esc(r.from) + " → " + esc(r.to) + "</span>" +
                '<span class="row-iso ltr">' + esc(r.iso) + "</span>" +
              "</span>" +
              '<span class="row-inch ltr">' + inchText(r.inch) + "</span>" +
              '<button class="row-del" type="button" data-del="' + i + '" aria-label="حذف">×</button>' +
            "</li>"
        )
        .join("");
    }
    $("todayDate").textContent = fmtDate(new Date());
    $("copyBtn").disabled = !n;
    $("exportBtn").disabled = !n;
  }

  function fmtInch(n) {
    return (Math.round(n * 100) / 100).toString();
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* =====================================================================
     SHEETS
     ===================================================================== */

  function openSheet(title, html) {
    $("sheetTitle").textContent = title;
    $("sheetBody").innerHTML = html;
    $("sheet").hidden = false;
    $("scrim").hidden = false;
  }
  function closeSheet() {
    $("sheet").hidden = true;
    $("scrim").hidden = true;
    $("sheetBody").innerHTML = "";
  }

  function openWeldSheet() {
    const item = Data.iso(state.iso);
    if (!item) return;
    const rows = item.welds
      .map((w) => {
        const label = String(w.weld) + (/C1$/i.test(String(w.weld)) ? "" : "");
        const typeTxt = w.type === "field" ? "فيلد" : "شوب";
        return (
          '<button class="pick-row" type="button" data-weld="' + esc(w.weld) + '">' +
            '<span class="pick-main">' +
              '<span class="row-weld ltr">' + esc(label) + "</span>" +
              '<span class="pick-sub ltr">' + esc(w.spool) + (w.join ? " → " + esc(w.join) : "") + "</span>" +
            "</span>" +
            '<span class="pick-right">' +
              '<span class="tag ' + (w.type === "field" ? "tag-field" : "tag-shop") + '">' + typeTxt + "</span>" +
              '<span class="row-inch ltr">' + inchText(w.size) + "</span>" +
            "</span>" +
          "</button>"
        );
      })
      .join("");

    openSheet(
      "لحامات الأيزو · " + item.welds.length,
      rows +
        '<div class="sheet-form">' +
          '<input class="input ltr" id="newWeldNo" inputmode="numeric" placeholder="رقم لحام جديد" autocomplete="off">' +
          '<button class="btn btn-ghost" id="newWeldBtn" type="button">إضافة لحام</button>' +
        "</div>" +
        '<div class="sheet-note">لحام جديد بيتحفظ على الجهاز ويفضل موجود.</div>'
    );

    $("newWeldBtn").addEventListener("click", () => {
      const no = ($("newWeldNo").value || "").trim();
      if (!no) return;
      const spools = Data.spoolsOf(state.iso);
      const weld = { iso: state.iso, weld: no, type: "shop", spool: spools[0] ? spools[0].spool : "", join: spools[1] ? spools[1].spool : "", size: spools[0] ? spools[0].size : "1" };
      addExtraWeld(weld);
      Data.build();
      chooseWeld(weld);
      closeSheet();
      toast("تمت إضافة اللحام");
    });
  }

  function openSpoolSheet() {
    const spools = Data.spoolsOf(state.iso);
    if (!spools.length) { toast("مفيش اسبولات للأيزو ده"); return; }
    const rows = spools
      .map((s) => {
        const isFrom = s.spool === state.spoolFrom;
        return (
          '<button class="pick-row" type="button" data-spool="' + esc(s.spool) + '"' + (isFrom ? " disabled" : "") + ">" +
            '<span class="pick-main"><span class="row-spool ltr">' + esc(s.spool) + "</span>" +
              (isFrom ? '<span class="pick-sub">نفس اسبول اللحام</span>' : "") + "</span>" +
            '<span class="row-inch ltr">' + inchText(s.size) + "</span>" +
          "</button>"
        );
      })
      .join("");
    openSheet("اختر Spool", rows);
  }

  function openWelderSheet() {
    openSheet(
      "بيانات البراد",
      '<div class="sheet-form">' +
        '<label class="lbl" for="welderInput">رقم الآي دي</label>' +
        '<input class="input ltr" id="welderInput" inputmode="numeric" placeholder="4471" value="' + esc(welder()) + '" autocomplete="off">' +
        '<button class="btn btn-primary" id="welderSave" type="button">حفظ</button>' +
      "</div>" +
      '<div class="sheet-note">الرقم بيتحفظ على الموبايل ومش هيتكتب تاني.</div>'
    );
    $("welderInput").focus();
    $("welderSave").addEventListener("click", () => {
      const v = ($("welderInput").value || "").trim();
      setWelder(v);
      renderChip();
      closeSheet();
    });
  }

  function openFilesSheet() {
    const welds = Data.rows && Data.rows.welds ? Data.rows.welds.length : 0;
    const tpCount = Object.keys(Data.tpMap || {}).length;
    const modeText = Data.mode === "files"
      ? "بيانات محفوظة على الموبايل · " + Data.isos.length + " أيزو"
      : "بيانات تجريبية · " + Data.isos.length + " أيزو";

    openSheet(
      "الملفات",
      '<div class="sheet-note">ملف اللحامات لازم. ملف الاسبولات اختياري، بس هو اللي بيجيب رقم الـTP لكل أيزو.</div>' +
        '<div class="file-drop" id="dropWelds"><span>Weld Dump</span><small>CSV · اضغط أو اسحب الملف هنا</small></div>' +
        '<div class="file-state"><span id="weldsState">' + welds + " لحام</span></div>" +
        '<div class="file-drop" id="dropSpools" style="margin-top:12px"><span>Spool Dump</span><small>CSV · للـTP · اختياري</small></div>' +
        '<div class="file-state"><span id="tpState">' + (tpCount ? tpCount + " أيزو معاهم TP" : "مفيش TP") + "</span></div>" +
        '<div class="sheet-note" id="filesMode" style="margin-top:14px">' + modeText + "</div>" +
        (Data.mode === "files" ? '<button class="btn btn-ghost" id="clearData" type="button">مسح الملفات والرجوع للتجريبي</button>' : "")
    );

    function wireZone(dropId, onFile) {
      const drop = $(dropId);
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".csv,text/csv";
      input.style.display = "none";
      document.body.appendChild(input);

      drop.addEventListener("click", () => input.click());
      ["dragover", "dragenter"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
      ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
      drop.addEventListener("drop", (e) => {
        const file = e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) onFile(file);
      });
      input.addEventListener("change", () => {
        if (input.files && input.files[0]) onFile(input.files[0]);
      });
    }

    function read(file, done) {
      const reader = new FileReader();
      reader.onload = () => done(parseCsv(reader.result));
      reader.readAsText(file, "utf-8");
    }

    wireZone("dropWelds", (file) => read(file, (parsed) => {
      if (!parsed.rows || !parsed.rows.length) { toast("الملف مفيهوش صفوف"); return; }
      Data.setFiles(parsed.rows);
      $("weldsState").textContent = parsed.rows.length + " لحام";
      $("filesMode").textContent = "بيانات محفوظة على الموبايل · " + Data.isos.length + " أيزو";
      $("tpState").textContent = Object.keys(Data.tpMap || {}).length
        ? Object.keys(Data.tpMap).length + " أيزو معاهم TP"
        : "مفيش TP";
      renderMode();
      toast("تم تحميل " + parsed.rows.length + " صف");
      resetFlow();
      renderChosen();
      renderToday();
    }));

    wireZone("dropSpools", (file) => read(file, (parsed) => {
      if (!parsed.rows || !parsed.rows.length) { toast("الملف مفيهوش صفوف"); return; }
      const map = {};
      for (const row of parsed.rows) {
        const iso = String(row.iso || "").trim();
        const tp = String(row.tp || "").trim();
        if (iso && tp && !map[iso]) map[iso] = tp;
      }
      if (!Object.keys(map).length) {
        toast("مفيش عمود TP في الملف ده");
        return;
      }
      Data.setTpMap(map);
      $("tpState").textContent = Object.keys(map).length + " أيزو معاهم TP";
      renderMode();
      toast("تم تحميل TP لـ " + Object.keys(map).length + " أيزو");
      resetFlow();
      renderChosen();
      renderToday();
    }));

    const clear = $("clearData");
    if (clear) clear.addEventListener("click", () => {
      Data.clearFiles();
      localStorage.removeItem("fitup.tp");
      Data.load();
      closeSheet();
      resetFlow();
      renderChosen();
      renderMode();
      toast("رجعنا للبيانات التجريبية");
    });
  }

  /* =====================================================================
     FLOW
     ===================================================================== */

  function chooseIso(iso) {
    state.iso = iso;
    state.weld = null;
    state.c1 = false;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("isoInput").value = "";
    $("isoResults").hidden = true;
    renderChosen();
  }

  function chooseWeld(weld) {
    state.weld = weld;
    state.c1 = !/C1$/i.test(String(weld.weld)) && weld.type !== "field";
    state.spoolFrom = weld.spool || "";
    state.spoolTo = "";
    state.inch = ["1", "2", "0.75"].includes(String(weld.size)) ? String(weld.size) : "1";
    renderChosen();
  }

  function resetFlow(keepIso) {
    state.weld = null;
    state.c1 = false;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    if (!keepIso) state.iso = null;
  }

  function addWeld() {
    if (!state.iso || !state.weld || !state.spoolTo || !state.inch) return;
    state.today.push({
      weld: String(state.weld.weld),
      weldLabel: weldLabel(state.weld),
      iso: state.iso,
      from: state.spoolFrom,
      to: state.spoolTo,
      inch: String(state.inch),
      type: state.weld.type,
      tp: (Data.iso(state.iso) || {}).tp || "",
      at: Date.now()
    });
    saveToday();
    renderToday();
    resetFlow(true);
    renderChosen();
    toast("تم إضافة اللحام");
  }

  /* =====================================================================
     EXPORT
     ===================================================================== */

  function summaryLines() {
    const n = state.today.length;
    const total = state.today.reduce((s, r) => s + Number(r.inch || 0), 0);
    return { n, total };
  }

  function subArea() {
    if (!state.today.length) return "";
    const last = state.today[state.today.length - 1].iso;
    return String(last).split("-")[0] || "";
  }

  /* ISO shape: <sub area>-<service>-<drawing>, e.g. 1B03A07-INA-1B03051320.
     The service code is the second segment. */
  function serviceOf(iso) {
    const parts = String(iso || "").split("-");
    const code = parts.length >= 3 ? parts[1] : "";
    return /^[A-Za-z]{2,4}$/.test(code) ? code.toUpperCase() : "";
  }

  /* The area is the head of the sub area: 1B03A07 -> 1B03. */
  function areaOf(iso) {
    const first = String(iso || "").split("-")[0];
    const m = first.match(/^(\d[A-Z]\d{2})/);
    return m ? m[1] : "";
  }

  /* "TP Number: FUG-3198" — service code plus the test pack number, with the
     sheet's leading zero dropped (03198 -> 3198). */
  function tpLabel(tp, iso) {
    const raw = String(tp || "").trim();
    if (!raw || raw === "\u2014") return "\u2014";
    const parts = [areaOf(iso), serviceOf(iso), raw.replace(/^0+(?=\d)/, "")].filter(Boolean);
    return parts.join("-");
  }

  function buildText() {
    /* Layout Bassel set: blocks grouped by test pack, ISOs under their test
       pack, one "Fw :" line per weld (inch before the spools), the fitter's
       ID last. Full ISO and full test pack numbers, never shortened. */
    const cell = (v) => "\u200E" + v + "\u200E";

    const tpOrder = [];
    const byTp = new Map();
    for (const r of state.today) {
      const tp = String(r.tp || "").trim() || "\u2014";
      let group = byTp.get(tp);
      if (!group) {
        group = { tp: tp, isos: [], byIso: new Map() };
        byTp.set(tp, group);
        tpOrder.push(group);
      }
      let iso = group.byIso.get(r.iso);
      if (!iso) {
        iso = { iso: r.iso, rows: [] };
        group.byIso.set(r.iso, iso);
        group.isos.push(iso);
      }
      iso.rows.push(r);
    }

    const blocks = tpOrder.map((group) => {
      const parts = ["TP Number: " + cell(tpLabel(group.tp, group.isos[0] && group.isos[0].iso))];
      for (const iso of group.isos) {
        const lines = ["Iso : " + cell(iso.iso)].concat(
          iso.rows.map((r) => "Fw : " + cell(r.weldLabel) + " | " + cell(inchText(r.inch)) + " | " + cell(r.from + " + " + r.to))
        );
        parts.push(lines.join("\n"));
      }
      return parts.join("\n\n");
    });

    return blocks.concat(["ID: " + cell(welder() || "\u2014")]).join("\n\n");
  }

  function buildCard() {
    /* Table image, left to right: TP Number | Iso | Fw | inch | Spool.
       Nested: one test pack block, and inside it one ISO block per ISO -
       both the TP number and the ISO are shown once and span their welds.
       The fitter's ID stays on the card. */
    const dpr = 2;
    const pad = 24;
    const headH = 88;
    const colH = 46;
    const rowH = 48;
    const footH = 72;
    const tpGap = 12;
    const isoGap = 3;

    const cols = [
      { key: "tp", label: "TP Number", w: 214 },
      { key: "iso", label: "Iso", w: 324 },
      { key: "fw", label: "Fw", w: 112 },
      { key: "inch", label: "inch", w: 90 },
      { key: "spool", label: "Spool", w: 214 }
    ];
    const tableW = cols.reduce((sum, c) => sum + c.w, 0);
    const W = pad * 2 + tableW;
    const right = pad + tableW;

    const order = [];
    const byTp = new Map();
    for (const r of state.today) {
      const tp = String(r.tp || "").trim() || "—";
      let group = byTp.get(tp);
      if (!group) {
        group = { tp: tp, isos: [], byIso: new Map() };
        byTp.set(tp, group);
        order.push(group);
      }
      let iso = group.byIso.get(r.iso);
      if (!iso) {
        iso = { iso: r.iso, rows: [] };
        group.byIso.set(r.iso, iso);
        group.isos.push(iso);
      }
      iso.rows.push(r);
    }

    let bodyH = 0;
    order.forEach((group, gi) => {
      if (gi > 0) bodyH += tpGap;
      group.isos.forEach((iso, ii) => {
        if (ii > 0) bodyH += isoGap;
        bodyH += iso.rows.length * rowH;
      });
    });
    const H = headH + colH + bodyH + footH;

    const canvas = document.createElement("canvas");
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.textBaseline = "middle";
    ctx.direction = "ltr";
    ctx.textAlign = "left";

    ctx.fillStyle = "#FAF6EC";
    ctx.fillRect(0, 0, W, H);

    // header
    ctx.fillStyle = "#1E6B4F";
    ctx.fillRect(0, 0, W, headH);
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 30px Cairo, sans-serif";
    ctx.fillText("إنتاجية البرادة", W - pad, headH / 2 - 10);
    ctx.font = "400 19px Cairo, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.fillText(fmtDate(new Date()), W - pad, headH / 2 + 24);

    // column anchors, left to right
    let x = pad;
    const left = cols.map((c) => {
      const anchor = x;
      x += c.w;
      return anchor;
    });

    // column header row
    ctx.fillStyle = "#E7F0E9";
    ctx.fillRect(0, headH, W, colH);
    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.fillStyle = "#1E6B4F";
    ctx.font = "700 19px Cairo, sans-serif";
    cols.forEach((c, i) => ctx.fillText(c.label, left[i] + 12, headH + colH / 2));

    // body
    let y = headH + colH;
    const weldX = left[2];
    const weldW = right - weldX;

    order.forEach((group, gi) => {
      if (gi > 0) {
        ctx.fillStyle = "#FAF6EC";
        ctx.fillRect(pad, y, tableW, tpGap);
        ctx.fillStyle = "#CFE0D4";
        ctx.fillRect(pad, y + tpGap / 2 - 1, tableW, 2);
        y += tpGap;
      }
      const tpTop = y;

      group.isos.forEach((iso, ii) => {
        if (ii > 0) {
          ctx.fillStyle = "#FAF6EC";
          ctx.fillRect(left[1], y, right - left[1], isoGap);
          ctx.fillStyle = "#C7DACC";
          ctx.fillRect(left[1], y + isoGap / 2 - 1, right - left[1], 2);
          y += isoGap;
        }
        const isoTop = y;
        const tint = ii % 2 === 1 ? "#FAF8F0" : "#FFFFFF";

        iso.rows.forEach((r, ri) => {
          ctx.fillStyle = tint;
          ctx.fillRect(weldX, y, weldW, rowH);
          if (ri > 0) {
            ctx.fillStyle = "#E9E4D6";
            ctx.fillRect(weldX, y, weldW, 1);
          }
          const mid = y + rowH / 2;

          ctx.direction = "ltr";
          ctx.textAlign = "left";
          ctx.fillStyle = "#1E6B4F";
          ctx.font = "700 21px Cairo, sans-serif";
          ctx.fillText(r.weldLabel, left[2] + 12, mid);

          ctx.fillStyle = "#33413A";
          ctx.font = "400 20px Cairo, sans-serif";
          ctx.fillText(inchText(r.inch), left[3] + 12, mid);
          ctx.fillText(r.from + " + " + r.to, left[4] + 12, mid);

          y += rowH;
        });

        // the ISO cell: covers exactly its own welds, label on its first row
        ctx.fillStyle = "#F6FAF7";
        ctx.fillRect(left[1], isoTop, cols[1].w, y - isoTop);
        ctx.fillStyle = "#DDE7DF";
        ctx.fillRect(left[1] + cols[1].w - 1, isoTop, 1, y - isoTop);

        ctx.direction = "ltr";
        ctx.textAlign = "left";
        ctx.fillStyle = "#1D2A23";
        ctx.font = "600 20px Cairo, sans-serif";
        ctx.fillText(iso.iso, left[1] + 14, isoTop + rowH / 2);
      });

      // the test pack cell: spans the whole pack, label on its first row
      ctx.fillStyle = "#EEF5EF";
      ctx.fillRect(left[0], tpTop, cols[0].w, y - tpTop);
      ctx.fillStyle = "#CFE0D4";
      ctx.fillRect(left[0] + cols[0].w - 1, tpTop, 1, y - tpTop);

      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.fillStyle = "#1E6B4F";
      ctx.font = "700 21px Cairo, sans-serif";
      ctx.fillText(tpLabel(group.tp, group.isos[0] && group.isos[0].iso), left[0] + 14, tpTop + rowH / 2);
    });

    // light column rules across the weld columns, and the frame
    const bodyTop = headH + colH;
    const bodyBot = H - footH;
    ctx.fillStyle = "#EDE8DA";
    [3, 4].forEach((i) => ctx.fillRect(left[i], bodyTop, 1, bodyBot - bodyTop));
    ctx.fillStyle = "#DDE7DF";
    ctx.fillRect(pad, bodyTop, tableW, 1);
    ctx.fillRect(pad, bodyBot - 1, tableW, 1);

    // footer: the fitter's ID
    const fy = H - footH;
    ctx.fillStyle = "#F3EDDF";
    ctx.fillRect(0, fy, W, footH);
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#1D2A23";
    ctx.font = "700 24px Cairo, sans-serif";
    ctx.fillText("ID: " + (welder() || "—"), W - pad, fy + footH / 2);

    return canvas.toDataURL("image/png");
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function openExport() {
    if (!state.today.length) return;
    const img = buildCard();
    $("exportImg").src = img;
    $("downloadImg").href = img;
    $("downloadImg").download = "fit-up-" + todayKey() + ".png";
    $("exportText").innerHTML = buildText()
      .split("\n")
      .map((line) => '<div dir="rtl">' + (line.trim() ? esc(line) : "&nbsp;") + "</div>")
      .join("");
    $("exportModal").hidden = false;
  }

  async function copyText() {
    if (!state.today.length) return;
    const text = buildText();
    try {
      await navigator.clipboard.writeText(text);
      toast("تم النسخ");
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("تم النسخ");
    }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 1600);
  }

  /* =====================================================================
     WIRING
     ===================================================================== */

  function wire() {
    $("welderChip").addEventListener("click", openWelderSheet);
    $("filesBtn").addEventListener("click", openFilesSheet);
    $("demoNote").addEventListener("click", openFilesSheet);

    let isoDebounce = null;
    $("isoInput").addEventListener("input", (e) => {
      const v = e.target.value;
      clearTimeout(isoDebounce);
      isoDebounce = setTimeout(() => renderIsoResults(v), 90);
    });
    $("isoInput").addEventListener("focus", (e) => { if (e.target.value.trim()) renderIsoResults(e.target.value); });

    $("isoResults").addEventListener("click", (e) => {
      const btn = e.target.closest(".result");
      if (!btn) return;
      chooseIso(btn.dataset.iso);
    });

    $("isoClear").addEventListener("click", () => { resetFlow(); renderChosen(); });

    $("openWelds").addEventListener("click", openWeldSheet);

    $("weldPick").addEventListener("click", () => { if (state.iso) openWeldSheet(); });

    $("c1Tag").addEventListener("click", () => {
      state.c1 = !state.c1;
      renderChosen();
    });

    $("spoolToBtn").addEventListener("click", openSpoolSheet);

    $("inches").addEventListener("click", (e) => {
      const btn = e.target.closest(".inch");
      if (!btn) return;
      state.inch = btn.dataset.inch;
      renderChosen();
    });

    $("addBtn").addEventListener("click", addWeld);

    $("todayList").addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (!del) return;
      state.today.splice(Number(del.dataset.del), 1);
      saveToday();
      renderToday();
    });

    $("copyBtn").addEventListener("click", copyText);
    $("exportBtn").addEventListener("click", openExport);

    $("exportClose").addEventListener("click", () => { $("exportModal").hidden = true; });
    $("copyFromModal").addEventListener("click", copyText);

    $("sheetClose").addEventListener("click", closeSheet);
    $("scrim").addEventListener("click", closeSheet);

    // sheet delegation for weld + spool picks
    $("sheetBody").addEventListener("click", (e) => {
      const w = e.target.closest("[data-weld]");
      if (w) {
        const item = Data.iso(state.iso);
        const weld = item.welds.find((x) => String(x.weld) === String(w.dataset.weld));
        if (weld) { chooseWeld(weld); closeSheet(); }
        return;
      }
      const s = e.target.closest("[data-spool]");
      if (s) {
        state.spoolTo = s.dataset.spool;
        renderChosen();
        closeSheet();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("exportModal").hidden) { $("exportModal").hidden = true; return; }
        closeSheet();
      }
    });
  }

  /* =====================================================================
     BOOT
     ===================================================================== */

  function boot() {
    Data.load();
    loadToday();
    wire();
    renderChip();
    renderDateline();
    renderMode();
    renderChosen();
    renderToday();
    if (!welder()) setTimeout(openWelderSheet, 350);
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
