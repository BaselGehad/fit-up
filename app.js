/* Fit-Up — weld production log
   Single-page app. No build step, no dependencies, works offline.

   Entry starts from the weld number: the fitter types a weld number and the
   app resolves its ISO, test pack, spool pair and inch from the loaded dump.
   Everything the app resolves stays editable on the same screen. */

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
    welds: [],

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

      /* Flat weld list, the entry screen's only index. */
      const flat = [];
      for (const item of this.isos) {
        for (const w of item.welds) flat.push(Object.assign({}, w, { iso: item.iso, tp: w.tp || item.tp }));
      }
      this.welds = flat;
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
      out.sort((a, b) => a.at - b.at || a.item.iso.length - b.item.iso.length);
      return out.slice(0, 8).map((r) => r.item);
    },

    /* Weld number search across the whole dump. A typed number matches both
       as text (so 00 finds 001) and by value (so 7 finds 007 and 187); exact
       matches come first, then prefixes, then anything containing it. */
    search(q) {
      const raw = String(q || "").trim().replace(/\s+/g, "");
      if (!raw) return [];
      const rawUp = raw.toUpperCase();
      const num = /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : null;
      const scored = [];
      for (const w of this.welds) {
        const n = String(w.weld || "").replace(/C1$/i, "").trim();
        if (!n) continue;
        const nUp = n.toUpperCase();
        const nnum = /^\d+$/.test(n) ? String(parseInt(n, 10)) : null;
        let rank = -1;
        const take = (r) => { if (r >= 0 && (rank === -1 || r < rank)) rank = r; };
        if (nUp === rawUp) take(0);
        else if (nUp.startsWith(rawUp)) take(1);
        else if (nUp.includes(rawUp)) take(2);
        if (num && nnum) {
          if (nnum === num) take(0);
          else if (nnum.startsWith(num)) take(1);
          else if (nnum.includes(num)) take(2);
        }
        if (rank >= 0) scored.push({ w, rank });
      }
      scored.sort((a, b) =>
        a.rank - b.rank ||
        String(a.w.iso).localeCompare(String(b.w.iso), "en") ||
        (Number(a.w.weld) || 0) - (Number(b.w.weld) || 0)
      );
      return scored.slice(0, 12).map((x) => x.w);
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
    join: ["spoolto", "jointo", "spooltono", "joinspool", "to spool", "spool2"],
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
    iso: "",
    weld: null,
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
  const inchText = (v) => INCH_LABEL[String(v)] || (String(v) === "" ? "" : String(v) + '"');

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

  function spoolToMap() {
    try { return JSON.parse(localStorage.getItem("fitup.spoolTo") || "{}") || {}; } catch (e) { return {}; }
  }
  function rememberSpoolTo(iso, spool) {
    if (!iso || !spool) return;
    const m = spoolToMap();
    m[iso] = spool;
    localStorage.setItem("fitup.spoolTo", JSON.stringify(m));
  }
  function lastSpoolTo(iso) { return spoolToMap()[String(iso || "")] || ""; }

  function lastInch() { return localStorage.getItem("fitup.lastInch") || ""; }
  function rememberInch(v) { if (v) localStorage.setItem("fitup.lastInch", String(v)); }

  /* "3/4" and "0.75" are the same inch; a dump size that is not one of the
     three chips is kept as it is. */
  function sizeToInch(size) {
    const s = String(size || "").trim().replace(/["'\s]/g, "");
    if (!s) return "";
    if (s === "3/4" || s === "0.75" || s === "¾") return "0.75";
    if (/^\d+(\.\d+)?$/.test(s)) return String(Number(s));
    return "";
  }

  function nextSpool(iso, spool) {
    const list = Data.spoolsOf(iso).map((s) => s.spool);
    if (list.length < 2) return "";
    const i = list.indexOf(spool);
    if (i === -1) return "";
    return list[(i + 1) % list.length];
  }

  /* The spool a weld closes on: a join column if the dump has one, else the
     next spool in the ISO's list (wrapping), else his last pick for that ISO. */
  function toSpoolOf(w) {
    const from = String(w.spool || "");
    return String(w.join || "") || nextSpool(w.iso, from) || lastSpoolTo(w.iso) || "";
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

  const rowKey = (iso, w) => String(iso || "").trim().toUpperCase() + "|" + String(w || "").trim().replace(/C1$/i, "").toUpperCase();
  function alreadyAdded(iso, w) {
    const k = rowKey(iso, w);
    return state.today.some((r) => rowKey(r.iso, r.weld) === k);
  }

  function weldLabel(w) {
    const base = String((w && w.weld) || "");
    if (!base) return "";
    if (/C1$/i.test(base)) return base;
    return w && w.type === "field" ? base : base + "C1";
  }

  /* Weld numbers inside one ISO. A typed number matches as text (so 00 finds
     001) and by value (so 7 finds 007 and 187); exact hits first. */
  function searchWelds(iso, q) {
    const raw = String(q || "").trim().replace(/\s+/g, "");
    if (!raw) return [];
    const rawUp = raw.toUpperCase();
    const num = /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : null;
    const scored = [];
    for (const w of Data.welds) {
      if (String(w.iso) !== String(iso)) continue;
      const n = String(w.weld || "").replace(/C1$/i, "").trim();
      if (!n) continue;
      const nUp = n.toUpperCase();
      const nnum = /^\d+$/.test(n) ? String(parseInt(n, 10)) : null;
      let rank = -1;
      const take = (r) => { if (r >= 0 && (rank === -1 || r < rank)) rank = r; };
      if (nUp === rawUp) take(0);
      else if (nUp.startsWith(rawUp)) take(1);
      else if (nUp.includes(rawUp)) take(2);
      if (num && nnum) {
        if (nnum === num) take(0);
        else if (nnum.startsWith(num)) take(1);
        else if (nnum.includes(num)) take(2);
      }
      if (rank >= 0) scored.push({ w, rank });
    }
    scored.sort((a, b) => a.rank - b.rank || (Number(a.w.weld) || 0) - (Number(b.w.weld) || 0));
    return scored.slice(0, 12).map((x) => x.w);
  }

  /* =====================================================================
     RENDER
     ===================================================================== */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function fmtInch(n) { return (Math.round(n * 100) / 100).toFixed(2); }

  function renderMode() {
    $("demoNote").hidden = Data.mode !== "sample";
  }

  function renderChip() {
    $("welderVal").textContent = welder() || "—";
  }

  function renderStrip() {
    const n = state.today.length;
    const total = state.today.reduce((s, r) => s + Number(r.inch || 0), 0);
    $("stripCount").textContent = n;
    $("stripInch").textContent = fmtInch(total);
    $("stripDate").textContent = fmtDate(new Date());
  }

  function renderIsoResults(fragment) {
    const box = $("isoResults");
    const q = String(fragment || "").trim();
    if (!q) { box.hidden = true; box.innerHTML = ""; $("isoHint").textContent = "اكتب جزء من الرقم"; return; }
    const found = Data.find(q);
    box.hidden = false;
    $("isoHint").textContent = found.length ? found.length + " أيزو" : "مفيش";
    if (!found.length) {
      box.innerHTML = '<div class="results-empty">مفيش أيزو فيه <b class="ltr">' + esc(q) + "</b></div>";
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

  function renderWeldResults(fragment) {
    const box = $("weldResults");
    const q = String(fragment || "").trim();
    if (!q || !state.iso) {
      box.hidden = true;
      box.innerHTML = "";
      $("weldUnit").textContent = state.iso ? "اكتب الرقم" : "اختار الأيزو الأول";
      return;
    }
    const found = searchWelds(state.iso, q);
    box.hidden = false;
    $("weldUnit").textContent = found.length ? found.length + " نتايج" : "مفيش";
    if (!found.length) {
      box.innerHTML =
        '<div class="results-empty">مفيش لحام بالرقم <b class="ltr">' + esc(q) + "</b>" +
        '<button class="mini-btn" id="manualBtn" type="button">ضيفه يدوي</button></div>';
      return;
    }
    box.innerHTML = found
      .map((w) => {
        const added = alreadyAdded(w.iso, w.weld);
        const size = sizeToInch(w.size);
        const meta = added ? "مضاف" : [w.spool, size ? inchText(size) : ""].filter(Boolean).join(" · ");
        return (
          '<button class="result' + (added ? " added" : "") + '" type="button" data-weld="' + esc(w.weld) + '">' +
            '<span class="r-main">' +
              '<span class="r-weld ltr">' + esc(String(w.weld).replace(/C1$/i, "")) + "</span>" +
              '<span class="r-iso ltr">' + esc(w.spool || "") + "</span>" +
            "</span>" +
            '<span class="r-meta ltr">' + esc(meta) + "</span>" +
          "</button>"
        );
      })
      .join("");
  }

  function renderInches() {
    const base = ["1", "2", "0.75"];
    const extra = state.inch && base.indexOf(String(state.inch)) === -1 ? [String(state.inch)] : [];
    const list = base.concat(extra);
    $("inches").innerHTML = list
      .map((v) => '<button class="inch' + (String(v) === String(state.inch) ? " on" : "") + '" type="button" data-inch="' + esc(v) + '">' + esc(inchText(v)) + "</button>")
      .join("");
  }

  function renderFields() {
    const item = state.iso ? Data.iso(state.iso) : null;
    const w = state.weld;

    $("resTp").textContent = item && item.tp ? tpLabel(item.tp, state.iso) : "—";
    $("spoolFrom").textContent = w && state.spoolFrom ? state.spoolFrom : "—";
    $("spoolTo").textContent = w && state.spoolTo ? state.spoolTo : "—";
    $("resSpoolBtn").classList.toggle("need", !!(w && !state.spoolTo));
    $("resSpoolBtn").disabled = !w;

    if (w) {
      $("resType").hidden = false;
      $("resType").textContent = w.type === "field" ? "فيلد" : "شوب · C1";
      $("resType").className = "tag " + (w.type === "field" ? "tag-field" : "tag-c1");
    } else {
      $("resType").hidden = true;
    }

    const fromSize = w ? sizeToInch(w.size) : "";
    $("inchHint").textContent = !w ? "—" : (fromSize && String(fromSize) === String(state.inch) ? "من مقاس اللحام" : "من آخر اختيار");
    renderInches();

    const dup = !!(w && alreadyAdded(state.iso, w.weld));
    $("addBtn").disabled = !(w && state.spoolTo && state.inch) || dup;
    $("addBtn").textContent = dup ? "متسجل النهاردة" : "إضافة لحام";
  }

  function renderToday() {
    const list = $("todayList");
    const n = state.today.length;
    if (!n) {
      list.innerHTML = '<li class="empty">أضف أول لحام</li>';
    } else {
      list.innerHTML = state.today
        .map(
          (r, i) =>
            '<li class="row">' +
              '<span class="row-weld ltr">' + esc(r.weldLabel) + "</span>" +
              '<span class="row-inch ltr">' + esc(inchText(r.inch)) + "</span>" +
              '<span class="row-mid">' +
                '<span class="row-spool ltr">' + esc(r.from) + " + " + esc(r.to) + "</span>" +
                '<span class="row-iso ltr">' + esc(r.iso) + "</span>" +
              "</span>" +
              '<button class="row-del" type="button" data-del="' + i + '" aria-label="حذف">×</button>' +
            "</li>"
        )
        .join("");
    }
    const total = state.today.reduce((s, r) => s + Number(r.inch || 0), 0);
    $("todayMeta").textContent = n
      ? n + " " + (n === 1 ? "لحام" : "لحامات") + " · " + fmtInch(total) + " ديا-إنش"
      : "لا يوجد لحامات";
    $("copyBtn").disabled = !n;
    $("exportBtn").disabled = !n;
    renderStrip();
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
            '<span class="row-inch ltr">' + esc(inchText(sizeToInch(s.size))) + "</span>" +
          "</button>"
        );
      })
      .join("");
    openSheet("Spool إلى", rows);
  }

  function openManualSheet() {
    const no = ($("weldInput").value || "").trim();
    const spools = Data.spoolsOf(state.iso);
    const from = spools[0] ? spools[0].spool : "";
    openSheet(
      "لحام جديد · " + no,
      '<div class="sheet-note">اللحام مش في الملف، فهيتحفظ على الموبايل في الأيزو <span class="ltr">' + esc(state.iso) + "</span>.</div>" +
        '<button class="btn btn-primary" id="manualSave" type="button" style="margin-top:12px">حفظ اللحام</button>'
    );
    $("manualSave").addEventListener("click", () => {
      const to = nextSpool(state.iso, from) || from;
      const size = spools[0] ? sizeToInch(spools[0].size) : "";
      const weld = { iso: state.iso, weld: no || "جديد", type: "shop", spool: from, join: to, size: size || lastInch() || "1" };
      addExtraWeld(weld);
      Data.build();
      closeSheet();
      $("weldInput").value = "";
      renderWeldResults("");
      resolveWeld(weld);
      toast("تم");
    });
  }

  function openWelderSheet() {
    openSheet(
      "بيانات البراد",
      '<div class="sheet-form">' +
        '<label class="lbl" for="welderInput">رقم الآي دي</label>' +
        '<input class="input ltr" id="welderInput" inputmode="numeric" placeholder="23672" value="' + esc(welder()) + '" autocomplete="off">' +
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
      ? "بيانات محفوظة على الموبايل · " + Data.isos.length + " أيزو · " + Data.welds.length + " لحام"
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
      $("filesMode").textContent = "بيانات محفوظة على الموبايل · " + Data.isos.length + " أيزو · " + Data.welds.length + " لحام";
      $("tpState").textContent = Object.keys(Data.tpMap || {}).length
        ? Object.keys(Data.tpMap).length + " أيزو معاهم TP"
        : "مفيش TP";
      renderMode();
      toast("تم تحميل " + parsed.rows.length + " صف");
      clearIso();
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
      const keep = state.iso;
      clearIso();
      renderToday();
      if (keep) chooseIso(keep);
    }));

    const clear = $("clearData");
    if (clear) clear.addEventListener("click", () => {
      Data.clearFiles();
      localStorage.removeItem("fitup.tp");
      localStorage.removeItem("fitup.extraWelds");
      Data.load();
      closeSheet();
      clearIso();
      renderMode();
      renderToday();
      toast("رجعنا للبيانات التجريبية");
    });
  }

  /* =====================================================================
     FLOW
     ===================================================================== */

  function chooseIso(iso) {
    state.iso = String(iso || "").trim();
    state.weld = null;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("isoInput").value = state.iso;
    renderIsoResults("");
    $("weldInput").value = "";
    renderWeldResults("");
    renderFields();
  }

  function clearIso() {
    state.iso = "";
    state.weld = null;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("isoInput").value = "";
    $("weldInput").value = "";
    renderIsoResults("");
    renderWeldResults("");
    renderFields();
  }

  function resolveWeld(w) {
    state.weld = w;
    state.spoolFrom = String(w.spool || "");
    state.spoolTo = toSpoolOf(w);
    state.inch = sizeToInch(w.size) || lastInch() || "1";
    $("weldInput").value = String(w.weld).replace(/C1$/i, "");
    $("weldResults").hidden = true;
    $("weldResults").innerHTML = "";
    $("weldUnit").textContent = "تم";
    renderFields();
  }

  function clearWeld() {
    state.weld = null;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("weldInput").value = "";
    renderWeldResults("");
    renderFields();
  }

  function pushRow(w, from, to, inch) {
    state.today.push({
      weld: String(w.weld),
      weldLabel: weldLabel(w),
      iso: w.iso,
      from: from,
      to: to,
      inch: String(inch),
      type: w.type,
      tp: (Data.iso(w.iso) || {}).tp || "",
      at: Date.now()
    });
  }

  function addWeld() {
    if (!state.weld || !state.spoolTo || !state.inch) return;
    if (alreadyAdded(state.iso, state.weld.weld)) {
      toast("اللحام ده متسجل النهاردة");
      return;
    }
    pushRow(state.weld, state.spoolFrom, state.spoolTo, state.inch);
    rememberSpoolTo(state.iso, state.spoolTo);
    rememberInch(state.inch);
    saveToday();
    renderToday();
    clearWeld();
    $("weldInput").focus();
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

    const isoInput = $("isoInput");
    const weldInput = $("weldInput");
    let isoDebounce = null;
    let weldDebounce = null;

    isoInput.addEventListener("input", (e) => {
      const v = e.target.value;
      clearTimeout(isoDebounce);
      isoDebounce = setTimeout(() => {
        const t = v.trim();
        if (state.iso && t.toUpperCase() !== state.iso.toUpperCase()) {
          state.iso = "";
          state.weld = null;
          state.spoolFrom = "";
          state.spoolTo = "";
          state.inch = "";
          weldInput.value = "";
          renderWeldResults("");
          renderFields();
        }
        if (t) {
          const exact = Data.isos.find((x) => x.iso.toUpperCase() === t.toUpperCase());
          if (exact) { chooseIso(exact.iso); return; }
        }
        renderIsoResults(t);
      }, 90);
    });

    isoInput.addEventListener("focus", (e) => { if (e.target.value.trim() && !state.iso) renderIsoResults(e.target.value); });

    $("isoResults").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-iso]");
      if (!btn) return;
      chooseIso(btn.dataset.iso);
      weldInput.focus();
    });

    weldInput.addEventListener("input", (e) => {
      const v = e.target.value;
      clearTimeout(weldDebounce);
      weldDebounce = setTimeout(() => {
        if (!state.iso) { renderWeldResults(""); return; }
        if (state.weld) {
          state.weld = null;
          state.spoolFrom = "";
          state.spoolTo = "";
          state.inch = "";
          renderFields();
        }
        const t = v.trim();
        const found = searchWelds(state.iso, t);
        const hit = found.find((x) => String(x.weld).replace(/C1$/i, "").toUpperCase() === t.replace(/C1$/i, "").toUpperCase());
        if (hit) { resolveWeld(hit); return; }
        renderWeldResults(t);
      }, 90);
    });

    weldInput.addEventListener("focus", (e) => { if (e.target.value.trim() && !state.weld) renderWeldResults(e.target.value); });

    weldInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || !state.iso) return;
      const found = searchWelds(state.iso, weldInput.value);
      if (found.length === 1) { e.preventDefault(); resolveWeld(found[0]); }
    });

    $("weldResults").addEventListener("click", (e) => {
      if (e.target.closest("#manualBtn")) { openManualSheet(); return; }
      const btn = e.target.closest("[data-weld]");
      if (!btn) return;
      const weld = Data.welds.find(
        (x) => String(x.iso) === String(state.iso) && String(x.weld) === String(btn.dataset.weld)
      );
      if (weld) resolveWeld(weld);
    });

    $("resSpoolBtn").addEventListener("click", () => { if (state.weld) openSpoolSheet(); });

    $("inches").addEventListener("click", (e) => {
      const btn = e.target.closest(".inch");
      if (!btn) return;
      state.inch = btn.dataset.inch;
      renderFields();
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

    $("sheetBody").addEventListener("click", (e) => {
      const s = e.target.closest("[data-spool]");
      if (!s) return;
      state.spoolTo = s.dataset.spool;
      renderFields();
      closeSheet();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!$("exportModal").hidden) { $("exportModal").hidden = true; return; }
      closeSheet();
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
    renderMode();
    renderFields();
    renderToday();
    if (!welder()) setTimeout(openWelderSheet, 350);
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
