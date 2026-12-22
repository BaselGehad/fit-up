/* Progress — weld production log
   Single-page app. No build step, no dependencies, works offline.

   Entry starts from the weld number: the fitter types a weld number and the
   app resolves its ISO, test pack, spool pair and inch from the loaded dump.
   Everything the app resolves stays editable on the same screen. */

(function () {
  "use strict";

  /* =====================================================================
     DATA
     ===================================================================== */

  /* The page loads the index only: the ISO list, the test pack map and the
     spool map. An ISO's welds live in one shard file, fetched the first time
     that ISO is opened, so opening the app no longer carries the whole dump. */
  const INDEX = (typeof window !== "undefined" && window.PROGRESS_INDEX) || null;

  /* One shard, fetched by adding its script tag: that works offline from disk
     too, where fetch() on a file:// page would be refused. */
  function loadShard(id) {
    return new Promise((resolve, reject) => {
      const have = window.PROGRESS_SHARDS && window.PROGRESS_SHARDS[id];
      if (have) { resolve(have); return; }
      const s = document.createElement("script");
      s.src = "welds.b03." + id + ".js";
      s.async = true;
      s.onload = () => {
        const shard = (window.PROGRESS_SHARDS || {})[id];
        if (shard) resolve(shard);
        else reject(new Error("shard " + id + " is empty"));
      };
      s.onerror = () => reject(new Error("shard " + id + " did not load"));
      document.head.appendChild(s);
    });
  }

  const Data = {
    rows: null,
    mode: "empty",
    isos: [],
    byIso: new Map(),
    tpMap: {},
    builtin: null,
    welds: [],
    spoolIndex: new Map(),
    shards: {},
    shardLoads: {},

    load() {
      let stored = null;
      try { stored = JSON.parse(localStorage.getItem("fitup.data") || "null"); } catch (e) { stored = null; }
      try { this.tpMap = JSON.parse(localStorage.getItem("fitup.tp") || "{}") || {}; } catch (e) { this.tpMap = {}; }
      const builtin = INDEX;
      if (builtin && builtin.isos && builtin.isos.length) {
        this.builtin = builtin;
        this.rows = null;
        this.mode = "builtin";
      } else if (stored && stored.welds && stored.welds.length) {
        this.builtin = null;
        this.rows = stored;
        this.mode = "files";
      } else {
        this.builtin = null;
        this.rows = { welds: [] };
        this.mode = "empty";
      }
      this.build();
    },

    build() {
      if (this.mode === "builtin") return this.buildBuiltin();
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
        if (this.tpMap[item.iso]) item.tp = String(this.tpMap[item.iso]).trim();
        item.spools.sort((a, b) => a.spool.localeCompare(b.spool, "en", { numeric: true }));
        item.welds.sort((a, b) => String(a.weld).localeCompare(String(b.weld), "en", { numeric: true }));
      }

      this.isos = [...map.values()]
        .filter((x) => x.iso && (x.welds.length || x.spools.length))
        .sort((a, b) => a.iso.localeCompare(b.iso));

      this.byIso = new Map(this.isos.map((x) => [x.iso, x]));

      this.spoolIndex = new Map();
      for (const item of this.isos) {
        for (const sp of item.spools) {
          const key = String(sp.spool || "").trim().toUpperCase();
          if (!key) continue;
          let list = this.spoolIndex.get(key);
          if (!list) { list = []; this.spoolIndex.set(key, list); }
          list.push(item);
        }
      }

      /* Flat weld list, the entry screen's only index. */
      const flat = [];
      for (const item of this.isos) {
        for (const w of item.welds) flat.push(Object.assign({}, w, { iso: item.iso, tp: w.tp || item.tp }));
      }
      this.welds = flat;
    },

    find(fragment, tpFilter) {
      const q = String(fragment || "").replace(/\s+/g, "").toUpperCase();
      const tp = String(tpFilter || "").trim();
      if (!q && !tp) return [];
      const out = [];
      const seen = new Set();
      const add = (item, at) => {
        if (seen.has(item.iso)) return;
        seen.add(item.iso);
        out.push({ item, at, len: q.length });
      };
      for (const item of this.isos) {
        if (!this.tpMatches(item, tp)) continue;
        const iso = item.iso.toUpperCase();
        const at = q ? iso.indexOf(q) : 0;
        if (q && at === -1) continue;
        add(item, at);
        if (out.length >= 40) break;
      }
      /* the ISO box answers a spool number too: the ISOs that carry it */
      if (q && this.spoolIndex) {
        for (const [spool, list] of this.spoolIndex) {
          if (out.length >= 40) break;
          if (spool.indexOf(q) === -1) continue;
          for (const item of list) {
            if (!this.tpMatches(item, tp)) continue;
            add(item, 0);
          }
        }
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
        const n = weldBase(w.weld).trim();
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

    /* The app ships its own copy of the B03 weld data (data/welds.b03.js).
       Rows arrive grouped per ISO and already in weld order, so nothing is
       rebuilt at start: an ISO's weld list and spool list are made the first
       time that ISO is opened. */
    buildBuiltin() {
      const B = this.builtin;
      const tps = B.tps || [];
      const names = B.isos || [];
      const tpAt = B.iso || [];
      const spoolNames = B.spool || [];
      const spools = B.sps || [];
      const perShard = B.shard || 100;
      const self = this;

      const lazy = (item) => {
        Object.defineProperty(item, "welds", {
          configurable: true,
          enumerable: true,
          get() { return this._w || (this._w = self.weldsOf(this)); }
        });
        Object.defineProperty(item, "spools", {
          configurable: true,
          enumerable: true,
          get() { return this._s || (this._s = self.spoolsFor(this)); }
        });
        return item;
      };

      const shardOf = (i) => {
        const id = String(Math.floor(i / perShard) + 1);
        return id.length >= 3 ? id : "000".slice(id.length) + id;
      };

      this.isos = [];
      this.byIso = new Map();
      this.welds = [];
      this.spoolIndex = new Map();

      for (let i = 0; i < names.length; i++) {
        const at = tpAt[i];
        const item = lazy({
          iso: names[i],
          tp: at >= 0 ? String(tps[at] || "") : "",
          _idx: i,
          _shard: shardOf(i)
        });
        if (this.tpMap[item.iso]) item.tp = String(this.tpMap[item.iso]).trim();
        this.isos.push(item);
        this.byIso.set(item.iso, item);
      }

      /* welds he added by hand, for an ISO the sheet does not have */
      for (const w of extraWelds()) {
        if (!w.iso || this.byIso.has(w.iso)) continue;
        const item = lazy({ iso: w.iso, tp: String(w.tp || ""), _idx: -1, _shard: "" });
        this.isos.push(item);
        this.byIso.set(item.iso, item);
      }

      this.isos.sort((a, b) => a.iso.localeCompare(b.iso));

      /* spool number to the ISOs that carry it: the index already says which
         spools each ISO has, so no weld rows are needed for this */
      for (let i = 0; i < names.length; i++) {
        const item = this.byIso.get(names[i]);
        if (!item) continue;
        for (const id of (spools[i] || [])) {
          const spool = String(spoolNames[id] || "").trim().toUpperCase();
          if (!spool) continue;
          let list = this.spoolIndex.get(spool);
          if (!list) { list = []; this.spoolIndex.set(spool, list); }
          if (list[list.length - 1] !== item) list.push(item);
        }
      }
    },

    /* Has this ISO's shard arrived? Everything that reads an ISO's welds
       waits on this instead of showing an empty list. */
    isLoaded(iso) {
      const item = this.iso(iso);
      if (!item) return false;
      if (this.mode !== "builtin" || !item._shard) return true;
      return !!this.shards[item._shard];
    },

    /* Fetch the shard that carries this ISO, once. The promise resolves with
       the ISO's item, welds and spools filled in. */
    ensure(iso) {
      const item = this.iso(iso);
      if (!item || this.mode !== "builtin" || !item._shard) return Promise.resolve(item);
      if (this.shards[item._shard]) return Promise.resolve(item);
      const id = item._shard;
      let p = this.shardLoads[id];
      if (!p) {
        p = loadShard(id).then((shard) => { this.addShard(id, shard); return true; });
        this.shardLoads[id] = p;
      }
      return p.then(() => this.iso(iso) || null);
    },

    addShard(id, shard) {
      const off = [];
      let at = 0;
      for (const n of (shard.n || [])) { off.push(at); at += n; }
      shard.off = off;
      this.shards[id] = shard;
    },

    /* One ISO's welds, cut from its slice of the shard that carries it. */
    weldsOf(item) {
      const out = [];
      const shard = item._shard ? this.shards[item._shard] : null;
      if (shard) {
        const names = (this.builtin && this.builtin.spool) || [];
        const k = item._idx - shard.b;
        const from = (shard.off && shard.off[k]) || 0;
        const count = (shard.n && shard.n[k]) || 0;
        for (let j = from; j < from + count; j++) {
          const r = shard.w[j];
          if (!r) continue;
          out.push({
            iso: item.iso,
            weld: String(r[0] == null ? "" : r[0]),
            spool: r[1] >= 0 ? String(names[r[1]] || "") : "",
            join: "",
            size: String(r[3] == null ? "" : r[3]),
            type: r[2] ? "field" : "shop",
            tp: item.tp
          });
        }
      }
      for (const w of extraWelds()) if (String(w.iso) === String(item.iso)) out.push(w);
      out.sort((a, b) => String(a.weld).localeCompare(String(b.weld), "en", { numeric: true }));
      return out;
    },

    /* The spools the ISO carries, from the index; a weld he added by hand can
       bring one the dump does not have. */
    spoolsFor(item) {
      const B = this.builtin || {};
      const out = [];
      const ids = (item._idx >= 0 && B.sps && B.sps[item._idx]) || [];
      const names = B.spool || [];
      for (const id of ids) {
        const spool = String(names[id] || "").trim();
        if (!spool) continue;
        out.push({ iso: item.iso, spool: spool, size: "" });
      }
      for (const w of extraWelds()) {
        if (String(w.iso) !== String(item.iso)) continue;
        const spool = String(w.spool || "").trim();
        if (!spool) continue;
        if (out.some((x) => x.spool === spool)) continue;
        out.push({ iso: item.iso, spool: spool, size: String(w.size || "") });
      }
      out.sort((a, b) => a.spool.localeCompare(b.spool, "en", { numeric: true }));
      return out;
    },

    /* The number at the end of a test pack name, so 2894 finds -PTJ-02894-A. */
    tpKey(v) {
      const str = String(v || "").trim();
      const m = str.match(/(\d+)(?=\D*$)/);
      return (m ? m[1] : str).replace(/^0+(?=\d)/, "");
    },

    tpMatches(item, tp) {
      const want = String(tp || "").trim();
      if (!want) return true;
      if (want.indexOf("-") !== -1) return String(item.tp || "").trim().startsWith(want);
      return this.tpKey(item.tp).startsWith(this.tpKey(want));
    },

    /* One entry per test pack: its label plus the ISOs that carry it. */
    tps() {
      const map = new Map();
      for (const item of this.isos) {
        const raw = String(item.tp || "").trim();
        if (!raw) continue;
        const tp = raw.indexOf("-") !== -1 ? raw : raw.replace(/^0+(?=\d)/, "");
        let g = map.get(tp);
        if (!g) { g = { tp: tp, label: tpLabel(item.tp, item.iso), isos: [] }; map.set(tp, g); }
        g.isos.push(item.iso);
      }
      return [...map.values()].sort((a, b) => a.tp.localeCompare(b.tp, "en", { numeric: true }));
    },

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
    type: ["shopfield", "shop or field", "weldtype", "type"],
    size: ["size", "diainch", "dia", "inch", "sizeinch", "diameter"],
    tp: ["testpackno", "testpacknumber", "testpack", "tp", "tpno", "test pack no"]
  };

  function normKey(s) {
    return String(s || "").toLowerCase().replace(/[\s._\-/\\()]+/g, "").trim();
  }

  /* "S"/"Shop" and "F"/"Field" mean the same thing; anything else is left
     out rather than guessed. */
  function typeOf(v) {
    const s = String(v || "").trim().toLowerCase();
    if (!s) return "";
    if (s === "f" || s === "fw" || s.indexOf("field") === 0) return "field";
    if (s === "s" || s === "shop" || s.indexOf("shop") === 0) return "shop";
    return "";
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
      idx[field] = -1;
      /* aliases are tried in their listed order, so Shop/Field wins over
         Weld Type even when Weld Type comes first in the file */
      for (const alias of COLMAP[field]) {
        const at = header.indexOf(alias);
        if (at !== -1) { idx[field] = at; break; }
      }
    }
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const row = {};
      for (const field of Object.keys(idx)) {
        row[field] = idx[field] === -1 ? "" : String(cells[idx[field]] || "").trim();
      }
      if (row.type) row.type = typeOf(row.type);
      if (row.iso) rows.push(row);
    }
    return { rows, header: lines[0] };
  }

  /* =====================================================================
     STATE
     ===================================================================== */

  const state = {
    tpQuery: "",
    iso: "",
    weld: null,
    suffix: "", /* C1, C2 or S - what gets appended to the weld number */
    sfxPicked: false, /* he chose a type himself, FW included, so a weld does not override it */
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

  /* the machine's own data - its name and the supervisor's - kept on the
     phone, never printed on the screen, and carried by the code in the
     corner of the exported card */
  function machineName() { return localStorage.getItem("fitup.machine.name") || ""; }
  function machineSup() { return localStorage.getItem("fitup.machine.sup") || ""; }
  function setMachine(name, sup) {
    localStorage.setItem("fitup.machine.name", String(name || "").trim());
    localStorage.setItem("fitup.machine.sup", String(sup || "").trim());
    localStorage.removeItem("fitup.machine.extra");
  }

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

  /* "3/4" and "0.75" are the same inch. Anything he types is read the same
     way: a plain number or a fraction, with or without the inch mark. */
  function sizeToInch(size) {
    const s = String(size || "").trim().replace(/["'\s]/g, "");
    if (!s) return "";
    if (s === "¾") return "0.75";
    const frac = s.match(/^(\d+)\/(\d+)$/);
    if (frac) {
      const v = Number(frac[1]) / Number(frac[2]);
      return isFinite(v) && v > 0 ? String(Number(v.toFixed(4))) : "";
    }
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

  const rowKey = (iso, base, sfx) =>
    String(iso || "").trim().toUpperCase() + "|" +
    String(base || "").trim().toUpperCase() + "|" +
    String(sfx || "").trim().toUpperCase();
  function alreadyAdded(iso, base, sfx) {
    const k = rowKey(iso, base, sfx);
    /* the row keeps the number and its type apart, so compare the same way:
       a logged 002C1 is base 002 with type C1, not base 002C1 */
    return state.today.some((r) => rowKey(r.iso, weldBase(r.weldLabel), r.sfx) === k);
  }

  /* One weld, one line: the same number with the same type cannot go into the
     log twice on one ISO. The type is part of the weld, so 002 and 002C1 are
     two different welds, and so are 007C1, 007C2 and 007S. */
  function weldIso() { return (state.weld && state.weld.iso) || state.iso; }
  function isDup() {
    const w = state.weld;
    return !!(w && alreadyAdded(weldIso(), weldBase(w.weld), state.suffix));
  }
  function renderDupNote(dup) {
    const note = $("dupHint");
    if (!note) return;
    if (!dup) { note.hidden = true; return; }
    $("dupHintLabel").textContent = weldLabel(state.weld, state.suffix);
    note.hidden = false;
  }

  /* The weld number stays the number the dump gives (001, 007). Its type is a
     separate label on it, shown in the chip: FW until he picks C1, C2 or S,
     and a shop weld starts on C1. */
  const SFX = ["C1", "C2", "S"];
  const weldBase = (n) => String(n || "").trim().replace(/\s*(C1|C2|S)$/i, "");
  const defaultSfx = (w) => (w && w.type === "field" ? "" : "C1");
  const sfxText = (sfx) => (SFX.indexOf(String(sfx || "").toUpperCase()) === -1 ? "FW" : String(sfx).toUpperCase());

  function weldLabel(w, sfx) {
    const base = weldBase(w && w.weld);
    if (!base) return "";
    const want = String(sfx || "").toUpperCase();
    return base + (SFX.indexOf(want) === -1 ? "" : want);
  }

  /* Weld numbers inside one ISO. A typed number matches as text (so 00 finds
     001) and by value (so 7 finds 007 and 187); exact hits first. */
  function searchWelds(iso, q) {
    const raw = String(q || "").trim().replace(/\s+/g, "");
    if (!raw) return [];
    const rawUp = raw.toUpperCase();
    const num = /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : null;
    const scored = [];
    const item = Data.iso(iso);
    for (const w of (item ? item.welds : [])) {
      const n = weldBase(w.weld);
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
  /* the summary line wants the plain number: 23", not 23.00" */
  function fmtInchShort(n) {
    const v = Math.round(n * 100) / 100;
    return Number.isInteger(v) ? String(v) : String(v).replace(/0+$/, "").replace(/\.$/, "");
  }

  function renderChip() {
    $("welderVal").textContent = welder() || "—";
  }

  function tpDigitsOf(v) {
    const s = String(v || "").trim();
    const m = s.match(/(\d+)(?=\D*$)/);
    return (m ? m[1] : "").replace(/^0+(?=\d)/, "");
  }

  function hideTpResults() {
    const box = $("tpResults");
    box.hidden = true;
    box.innerHTML = "";
  }

  /* The test pack box lists the packs that match what he is typing. */
  function renderTpResults(fragment) {
    const box = $("tpResults");
    const q = tpDigitsOf(fragment);
    if (!q) { hideTpResults(); return; }
    const found = Data.tps()
      .filter((t) => t.tp.startsWith(q) || t.tp.includes(q))
      .slice(0, 8);
    box.hidden = false;
    if (!found.length) {
      box.innerHTML = '<div class="results-empty">مفيش تست باك بالرقم <b class="ltr">' + esc(q) + "</b></div>";
      return;
    }
    box.innerHTML = found
      .map(
        (t) =>
          '<button class="result" type="button" data-tp="' + esc(t.tp) + '">' +
            '<span class="r-tp ltr">' + esc(t.label) + "</span>" +
            '<span class="r-meta">' + (t.isos.length === 1 ? "أيزو واحد" : t.isos.length + " أيزو") + "</span>" +
          "</button>"
      )
      .join("");
  }

  function hideIsoResults() {
    const box = $("isoResults");
    box.hidden = true;
    box.innerHTML = "";
  }

  function renderIsoResults(fragment) {
    const box = $("isoResults");
    const q = String(fragment || "").trim();
    if (!q) { box.hidden = true; box.innerHTML = ""; return; }
    let found = Data.find(q, state.tpQuery);
    /* a typed ISO that lives in another test pack still has to turn up */
    if (!found.length && state.tpQuery) found = Data.find(q, "");
    box.hidden = false;
    if (!found.length) {
      box.innerHTML = '<div class="results-empty">' +
        (q ? "مفيش أيزو فيه <b class=\"ltr\">" + esc(q) + "</b>" : "مفيش أيزو في التست باك <b class=\"ltr\">" + esc(state.tpQuery) + "</b>") +
        "</div>";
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
            '<span class="r-meta ltr">' + esc(tpLabel(item.tp, item.iso)) + "</span>" +
          "</button>"
        );
      })
      .join("");
  }

  /* The type menu under the weld box, opened from the chip: a short vertical
     list, FW first (the plain number, nothing added), then C1 / C2 / S. */
  const SFX_OPTS = [
    { v: "FW", note: "بدون إضافة" },
    { v: "C1", note: "" },
    { v: "C2", note: "" },
    { v: "S", note: "" }
  ];
  function renderSfxResults() {
    const box = $("sfxResults");
    const cur = state.suffix ? String(state.suffix).toUpperCase() : "FW";
    box.innerHTML = SFX_OPTS.map((o) => {
      const picked = cur === o.v;
      return (
        '<button class="result' + (picked ? " picked" : "") + '" type="button" data-sfx="' + o.v + '">' +
          '<span class="r-main">' +
            '<span class="r-tp ltr">' + o.v + "</span>" +
            (o.note ? '<span class="r-note">' + o.note + "</span>" : "") +
          "</span>" +
          (picked ? '<span class="r-tick">✓</span>' : "") +
        "</button>"
      );
    }).join("");
    box.hidden = false;
  }

  function hideSfxResults() {
    const box = $("sfxResults");
    if (!box) return;
    box.hidden = true;
    box.innerHTML = "";
  }

  function renderWeldResults(fragment) {
    const box = $("weldResults");
    const q = String(fragment || "").trim();
    if (!q || !state.iso) { box.hidden = true; box.innerHTML = ""; syncChipState(); syncKbMode(); return; }
    /* the ISO's welds may still be downloading: keep the box quiet rather than
       say there is no such weld, and draw the list once they arrive */
    if (!Data.isLoaded(state.iso)) {
      box.hidden = true;
      box.innerHTML = "";
      syncChipState();
      syncKbMode();
      loadIsoWelds(state.iso);
      return;
    }
    const found = searchWelds(state.iso, q);
    box.hidden = false;
    syncChipState();
    syncKbMode();
    setTimeout(revealList, 30);
    if (!found.length) {
      box.innerHTML =
        '<div class="results-empty">مفيش لحام بالرقم <b class="ltr">' + esc(q) + "</b>" +
        '<button class="mini-btn" id="manualBtn" type="button">ضيفه يدوي</button></div>';
      syncKbMode();
      return;
    }
    /* the list hangs under the weld-number box, so it stays on screen with the
       keyboard up. Each row is the weld as it would be logged: number with the
       type the chip is on, then its spool and size. A weld already in the log
       with that type shows مضاف and cannot be picked again. */
    box.innerHTML = found
      .map((w) => {
        /* the row shows the weld as tapping it will log it: with the type the
           chip is on, or the type it starts on (a shop weld starts C1) */
        const sfx = state.sfxPicked ? state.suffix : (state.suffix || defaultSfx(w));
        const added = alreadyAdded(w.iso, weldBase(w.weld), sfx);
        const size = sizeToInch(w.size);
        const meta = [w.spool, size ? inchText(size) : ""].filter(Boolean).join(" · ");
        return (
          '<button class="result' + (added ? " added" : "") + '" type="button" data-weld="' + esc(w.weld) + '"' +
            (added ? " disabled" : "") + ">" +
            '<span class="r-main">' +
              '<span class="r-weld ltr">' + esc(weldLabel(w, sfx)) + "</span>" +
              '<span class="r-iso">' + (w.type === "field" ? "فيلد" : "شوب") + "</span>" +
            "</span>" +
            (added
              ? '<span class="r-added">مضاف</span>'
              : '<span class="r-meta ltr">' + esc(meta) + "</span>") +
          "</button>"
        );
      })
      .join("");
  }

  /* the chip is live as soon as there is an ISO and a number in the box, so
     the type can be changed straight from the list under it */
  function syncChipState() {
    const chip = $("sfxChip");
    if (!chip) return;
    chip.textContent = sfxText(state.suffix);
    chip.classList.toggle("set", !!state.suffix);
    chip.disabled = !state.iso || (!state.weld && !$("weldInput").value.trim());
  }

  function renderFields() {
    const item = state.iso ? Data.iso(state.iso) : null;
    const w = state.weld;

    const tpEl = $("tpInput");
    if (tpEl && document.activeElement !== tpEl) {
      if (item && item.tp) tpEl.value = tpLabel(item.tp, state.iso);
      else if (!state.tpQuery) tpEl.value = "";
    }

    /* the spool pair and the diameter are typed in by him; what the dump gives
       is only the starting value, so nothing is overwritten under his finger */
    const sfEl = $("spoolFrom");
    if (sfEl && document.activeElement !== sfEl) sfEl.value = w ? state.spoolFrom || "" : "";
    const stEl = $("spoolTo");
    if (stEl && document.activeElement !== stEl) stEl.value = w ? state.spoolTo || "" : "";

    /* the type chip inside the weld number box: FW until he picks one */
    syncChipState();

    const inchEl = $("inchInput");
    if (inchEl && document.activeElement !== inchEl) inchEl.value = state.inch ? inchText(state.inch) : "";

    const dup = isDup();
    renderDupNote(dup);
    $("addBtn").disabled = !(w && state.spoolTo && state.inch) || dup;
  }

  /* the add button alone, for while he is typing in a field */
  function updateAddState() {
    const w = state.weld;
    const dup = isDup();
    renderDupNote(dup);
    $("addBtn").disabled = !(w && state.spoolTo && state.inch) || dup;
  }

  function renderToday() {
    const list = $("todayList");
    const n = state.today.length;
    if (!n) {
      list.innerHTML = '<li class="empty">أضف أول لحام</li>';
    } else {
      /* the table the export draws, folded to the phone: the test pack is a
         box around its ISOs, each ISO a box around its own welds, and the
         welds sit under FW | DI/IN | Spool, read left to right */
      const packs = [];
      state.today.forEach((r, i) => {
        const tp = String(r.tp || "").trim();
        let pack = packs[packs.length - 1];
        if (!pack || pack.tp !== tp) {
          pack = { tp: tp, label: tp ? tpLabel(tp, r.iso) : "", isos: [] };
          packs.push(pack);
        }
        let iso = pack.isos[pack.isos.length - 1];
        if (!iso || iso.iso !== r.iso) {
          iso = { iso: r.iso, rows: [] };
          pack.isos.push(iso);
        }
        iso.rows.push({ r: r, i: i });
      });

      const rowHtml = (row) =>
        '<div class="row">' +
          '<span class="row-weld ltr">' + esc(row.r.weldLabel) + "</span>" +
          '<span class="row-inch ltr">' + esc(inchText(row.r.inch)) + "</span>" +
          '<span class="row-spool ltr">' + esc(row.r.from) + " + " + esc(row.r.to) + "</span>" +
          '<button class="row-del" type="button" data-del="' + row.i + '" aria-label="حذف">×</button>' +
        "</div>";

      list.innerHTML = packs
        .map((pack) =>
          '<li class="tpblock">' +
            (pack.label
              ? '<div class="tphead"><span class="tphead-tag">TP</span>' +
                '<span class="ltr tphead-val">' + esc(pack.label) + "</span></div>"
              : "") +
            pack.isos
              .map((iso) =>
                '<div class="isoblock">' +
                  '<div class="isohead"><span class="isohead-tag">ISO</span>' +
                  '<span class="ltr isohead-val">' + esc(iso.iso) + "</span></div>" +
                  '<div class="isocols" aria-hidden="true">' +
                    '<span class="th-fw">FW</span>' +
                    '<span class="th-in">DI/IN</span>' +
                    '<span class="th-spool">Spool</span>' +
                    '<span class="th-del"></span>' +
                  "</div>" +
                  iso.rows.map(rowHtml).join("") +
                "</div>"
              )
              .join("") +
          "</li>"
        )
        .join("");
    }
    const total = state.today.reduce((s, r) => s + Number(r.inch || 0), 0);
    $("todayMeta").innerHTML = n
      ? '<bdi class="meta-n">' + n + "</bdi> " + (n >= 2 && n <= 10 ? "لحامات" : "لحام") +
        '<span class="meta-sep">|</span>' +
        '<bdi class="meta-inch ltr">' + fmtInchShort(total) + '"</bdi>'
      : "لا يوجد لحامات";
    $("copyBtn").disabled = !n;
    $("exportBtn").disabled = !n;
    $("shareBtn").disabled = !n;
    const clr = $("clearAllBtn");
    if (clr) clr.hidden = !n;
  }

  /* wipe the whole day in one go: asked first, because there is no undo */
  function askClearAll() {
    if (!state.today.length) return;
    openSheet(
      "مسح الكل",
      '<div class="sheet-note" style="margin-top:0">هيتمسح كل لحامات اليوم. مش هينفع ترجع.</div>' +
      '<div class="sheet-form">' +
        '<button class="btn btn-danger" id="clearYes" type="button">مسح الكل</button>' +
        '<button class="btn" id="clearNo" type="button">إلغاء</button>' +
      "</div>"
    );
    $("clearNo").addEventListener("click", closeSheet);
    $("clearYes").addEventListener("click", () => {
      state.today = [];
      saveToday();
      closeSheet();
      renderToday();
      toast("اتمسح الكل");
    });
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

  function openWelderSheet() {
    openSheet(
      "بيانات البراد",
      '<div class="sheet-form">' +
        '<label class="lbl" for="machineNameInput">الاسم</label>' +
        '<input class="input" id="machineNameInput" type="text" placeholder="اسم البراد" value="' + esc(machineName()) + '" autocomplete="off">' +
        '<label class="lbl" for="welderInput">رقم الآي دي</label>' +
        '<input class="input ltr" id="welderInput" inputmode="numeric" placeholder="23672" value="' + esc(welder()) + '" autocomplete="off">' +
        '<label class="lbl" for="machineSupInput">اسم المشرف</label>' +
        '<input class="input" id="machineSupInput" type="text" placeholder="اسم المشرف" value="' + esc(machineSup()) + '" autocomplete="off">' +
        '<button class="btn btn-primary" id="welderSave" type="button">حفظ</button>' +
      "</div>" +
      '<div class="sheet-note">التلاتة بيتحفظوا على الموبايل. مش بيظهروا على الشاشة، بيروحوا في الكود اللي في ركن الصورة.</div>'
    );
    $("machineNameInput").focus();
    $("welderSave").addEventListener("click", () => {
      setWelder(($("welderInput").value || "").trim());
      setMachine($("machineNameInput").value, $("machineSupInput").value);
      renderChip();
      closeSheet();
      toast("اتحفظ");
    });
  }

  /* =====================================================================
     FLOW
     ===================================================================== */

  /* A weld the dump does not carry: he types the number and it joins that
     ISO's welds as a field weld, then everything works the same way. */
  function addManualWeld(number) {
    const base = weldBase(String(number || "").trim());
    if (!state.iso) { toast("اختار الأيزو الأول"); return; }
    if (!/^\d+$/.test(base)) { toast("اكتب رقم اللحام"); return; }
    const isoItem = Data.isLoaded(state.iso) ? Data.iso(state.iso) : null;
    const found = isoItem && isoItem.welds.find((x) => weldBase(x.weld) === base);
    if (found) { resolveWeld(found); return; }
    addExtraWeld({ iso: state.iso, weld: base, type: "field", spool: "", join: "", size: "", tp: (Data.iso(state.iso) || {}).tp || "" });
    Data.load();
    const isoAfter = Data.iso(state.iso);
    const made = isoAfter && isoAfter.welds.find((x) => weldBase(x.weld) === base);
    if (made) resolveWeld(made);
    else toast("مش عارف أضيف اللحام ده");
  }

  function chooseIso(iso) {
    state.iso = String(iso || "").trim();
    state.tpQuery = String(((Data.iso(state.iso) || {}).tp) || "").replace(/^0+(?=\d)/, "");
    state.weld = null;
    state.suffix = "";
    state.sfxPicked = false;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("isoInput").value = state.iso;
    $("weldInput").value = "";
    hideIsoResults();
    $("weldResults").hidden = true;
    $("weldResults").innerHTML = "";
    renderFields();
    loadIsoWelds(state.iso);
  }

  /* The ISO's welds are their own small file: it is fetched the first time he
     opens that ISO, and the list under the weld box fills in when it lands. */
  function loadIsoWelds(iso) {
    if (!iso) return;
    Data.ensure(iso).then((item) => {
      if (!item || state.iso !== iso) return;
      const typed = $("weldInput").value.trim();
      if (typed && !state.weld) renderWeldResults(typed);
    }).catch(() => {
      toast("بيانات الأيزو مش راضية تتحمل");
    });
  }

  function clearIso() {
    state.iso = "";
    state.weld = null;
    state.suffix = "";
    state.sfxPicked = false;
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("isoInput").value = "";
    $("weldInput").value = "";
    hideIsoResults();
    $("weldResults").hidden = true;
    $("weldResults").innerHTML = "";
    renderFields();
  }

  function resolveWeld(w) {
    state.weld = w;
    /* a shop weld is C1 unless he picks another; a field weld starts bare.
       A type he picked himself, FW included, stays picked when he takes a
       weld from the list. */
    if (!state.sfxPicked) state.suffix = defaultSfx(w);
    state.spoolFrom = String(w.spool || "");
    state.spoolTo = toSpoolOf(w);
    state.inch = sizeToInch(w.size) || lastInch() || "1";
    $("weldInput").value = weldBase(w.weld);
    $("weldResults").hidden = true;
    $("weldResults").innerHTML = "";
    hideSfxResults();
    renderFields();
    syncKbMode();
  }

  function clearWeld() {
    state.weld = null;
    state.suffix = "";
    state.sfxPicked = false;
    hideSfxResults();
    state.spoolFrom = "";
    state.spoolTo = "";
    state.inch = "";
    $("weldInput").value = "";
    $("weldResults").hidden = true;
    $("weldResults").innerHTML = "";
    renderFields();
    syncKbMode();
  }

  function pushRow(w, from, to, inch) {
    state.today.push({
      weld: weldBase(w.weld),
      weldLabel: weldLabel(w, state.suffix),
      sfx: state.suffix,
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
    if (isDup()) {
      renderDupNote(true);
      toast("اللحام " + weldLabel(state.weld, state.suffix) + " متسجل خلاص في لوج النهاردة");
      return;
    }
    pushRow(state.weld, state.spoolFrom, state.spoolTo, state.inch);
    rememberSpoolTo(state.iso, state.spoolTo);
    rememberInch(state.inch);
    saveToday();
    renderToday();
    clearWeld();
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

  /* ISO shape: <sub area>-<service>-<drawing>-<subline>, e.g.
     1B03A07-INA-1B03051320-0002. The app always shows the whole number,
     subline included; only the service code and the area are read off it. */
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
    /* the sheet gives the whole test pack name; keep it whole */
    if (raw.indexOf("-") !== -1) return raw;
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

  /* the code in the corner of the card: the machine's name and its extra
     data ride in it, so they never have to appear on the screen */
  function cardCode() {
    if (typeof qrcode !== "function") return null;
    const bits = ["PROGRESS"];
    const name = machineName();
    const sup = machineSup();
    if (name) bits.push(name);
    bits.push("ID: " + (welder() || "-"));
    if (sup) bits.push("SUP: " + sup);
    bits.push(fmtDate(new Date()));
    let text = bits.join(" | ");
    if (text.length > 120) text = text.slice(0, 120);
    try {
      if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs["UTF-8"]) {
        qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];
      }
      const qr = qrcode(0, "M");
      qr.addData(text, "Byte");
      qr.make();
      return { qr: qr, n: qr.getModuleCount(), text: text };
    } catch (e) {
      return null;
    }
  }

  function drawCode(ctx, code, x, y, m) {
    const n = code.n;
    const quiet = 2;
    const box = (n + quiet * 2) * m;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x, y, box, box);
    ctx.fillStyle = "#16302B";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (code.qr.isDark(r, c)) ctx.fillRect(x + (c + quiet) * m, y + (r + quiet) * m, m, m);
      }
    }
    return box;
  }

  function buildCard() {
    /* Table image, left to right: TP Number | Iso | Fw | inch | Spool.
       Nested: one test pack block, and inside it one ISO block per ISO -
       both the TP number and the ISO are shown once and span their welds.
       The header carries the fitter's ID on the left, the date in the
       centre and the title on the right.

       Every column is measured from the values it holds, so a long test pack
       number or ISO widens its own column instead of running into the next
       one. A value too wide for the card (a test pack listing several packs,
       say) is broken over lines inside its cell, and the cell's first row
       grows to hold them: no text ever crosses into another column. */
    const dpr = 2;
    const pad = 24;
    const code = cardCode();
    const codeM = 2;
    const codeBox = code ? (code.n + 4) * codeM : 0;
    const headH = Math.max(88, codeBox + 18);
    const colH = 46;
    const rowH = 48;
    const footH = 0; /* the ID moved into the header, so the card ends on the table */
    const tpGap = 12;
    const isoGap = 3;
    const cellPad = 14; /* text starts this far into its cell */
    const cellGap = 14; /* and stops this far before the next column */
    const F_TP = "700 21px Cairo, sans-serif";
    const F_ISO = "600 20px Cairo, sans-serif";
    const F_WELD = "700 21px Cairo, sans-serif";
    const F_BODY = "400 20px Cairo, sans-serif";
    const F_HEAD = "700 19px Cairo, sans-serif";
    const tpLH = 27;
    const isoLH = 26;

    /* the blocks, before any measuring: one test pack, its ISOs, their welds */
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

    const tpTextOf = (group) => tpLabel(group.tp, group.isos[0] && group.isos[0].iso);

    /* a throwaway context measures text in the very font a cell draws with */
    const mctx = document.createElement("canvas").getContext("2d");
    const widthOf = (text, font) => {
      mctx.font = font;
      return mctx.measureText(String(text)).width;
    };

    /* the widest value each column has to hold, its header included */
    const need = {
      tp: widthOf("TP Number", F_HEAD),
      iso: widthOf("Iso", F_HEAD),
      fw: widthOf("FW", F_HEAD),
      inch: widthOf("DI/IN", F_HEAD),
      spool: widthOf("Spool", F_HEAD)
    };
    order.forEach((group) => {
      need.tp = Math.max(need.tp, widthOf(tpTextOf(group), F_TP));
      group.isos.forEach((iso) => {
        need.iso = Math.max(need.iso, widthOf(iso.iso, F_ISO));
        iso.rows.forEach((r) => {
          need.fw = Math.max(need.fw, widthOf(r.weldLabel, F_WELD));
          need.inch = Math.max(need.inch, widthOf(inchText(r.inch), F_BODY));
          need.spool = Math.max(need.spool, widthOf(r.from + " + " + r.to, F_BODY));
        });
      });
    });

    /* the widths the card always had are the floor, so an ordinary day looks
       exactly as before; the cap keeps a freak number from stretching the
       picture off the screen - past it the text wraps inside its cell */
    const TP_MAX = 560;
    const ISO_MAX = 500;
    const cols = [
      { key: "tp", label: "TP Number", w: Math.min(TP_MAX, Math.max(214, Math.ceil(need.tp) + cellPad + cellGap)) },
      { key: "iso", label: "Iso", w: Math.min(ISO_MAX, Math.max(324, Math.ceil(need.iso) + cellPad + cellGap)) },
      { key: "fw", label: "FW", w: Math.max(112, Math.ceil(need.fw) + 12 + 12) },
      { key: "inch", label: "DI/IN", w: Math.max(104, Math.ceil(need.inch) + 12 + 12) },
      { key: "spool", label: "Spool", w: Math.max(214, Math.ceil(need.spool) + 12 + 12) }
    ];
    const tableW = cols.reduce((sum, c) => sum + c.w, 0);
    const W = pad * 2 + tableW;
    const right = pad + tableW;

    /* break a value into lines that fit its cell. A test pack that lists
       several packs breaks between them (after a comma); a single long number
       breaks after a dash, and inside a run with neither only as a last
       resort. Nothing is ever cut off. */
    const wrapText = (text, font, maxW) => {
      const s = String(text);
      if (widthOf(s, font) <= maxW) return [s];
      const lines = [];
      s.split(/(?<=,)/).forEach((seg) => {
        if (widthOf(seg, font) <= maxW) { lines.push(seg); return; }
        let line = "";
        seg.split(/(?<=-)/).forEach((tok) => {
          if (widthOf(line + tok, font) <= maxW) { line += tok; return; }
          if (line) { lines.push(line); line = ""; }
          if (widthOf(tok, font) <= maxW) { line = tok; return; }
          for (const ch of tok) {
            if (line && widthOf(line + ch, font) > maxW) { lines.push(line); line = ""; }
            line += ch;
          }
        });
        if (line) lines.push(line);
      });
      return lines.length ? lines : [s];
    };

    /* the lines each spanning cell carries, and the room its first row needs */
    const blocks = order.map((group) => {
      const tpText = tpTextOf(group);
      const tpLines = wrapText(tpText, F_TP, cols[0].w - cellPad - cellGap);
      const isos = group.isos.map((iso, ii) => {
        const isoLines = wrapText(iso.iso, F_ISO, cols[1].w - cellPad - cellGap);
        const heights = iso.rows.map(() => rowH);
        heights[0] = Math.max(heights[0], isoLines.length * isoLH + 12);
        if (ii === 0) heights[0] = Math.max(heights[0], tpLines.length * tpLH + 12);
        return { iso: iso.iso, rows: iso.rows, isoLines: isoLines, heights: heights };
      });
      return { tpText: tpText, tpLines: tpLines, isos: isos };
    });

    let bodyH = 0;
    blocks.forEach((block, bi) => {
      if (bi > 0) bodyH += tpGap;
      block.isos.forEach((iso, ii) => {
        if (ii > 0) bodyH += isoGap;
        iso.heights.forEach((h) => { bodyH += h; });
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

    // header: fitter's ID on the left, date in the centre, title on the right
    ctx.fillStyle = "#1E6B4F";
    ctx.fillRect(0, 0, W, headH);

    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 30px Cairo, sans-serif";
    ctx.fillText("إنتاجية البرادة", W - pad, headH / 2);

    ctx.direction = "ltr";
    ctx.textAlign = "center";
    ctx.font = "400 19px Cairo, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.fillText(fmtDate(new Date()), W / 2, headH / 2);

    let idX = pad;
    if (code) {
      drawCode(ctx, code, pad, (headH - codeBox) / 2, codeM);
      idX = pad + codeBox + 14;
    }

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 23px Cairo, sans-serif";
    ctx.fillText("ID: " + (welder() || "\u2014"), idX, headH / 2);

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
    ctx.font = F_HEAD;
    cols.forEach((c, i) => ctx.fillText(c.label, left[i] + 12, headH + colH / 2));

    // body
    let y = headH + colH;
    const weldX = left[2];
    const weldW = right - weldX;

    blocks.forEach((block, bi) => {
      if (bi > 0) {
        ctx.fillStyle = "#FAF6EC";
        ctx.fillRect(pad, y, tableW, tpGap);
        ctx.fillStyle = "#CFE0D4";
        ctx.fillRect(pad, y + tpGap / 2 - 1, tableW, 2);
        y += tpGap;
      }
      const tpTop = y;

      block.isos.forEach((iso, ii) => {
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
          const h = iso.heights[ri];
          ctx.fillStyle = tint;
          ctx.fillRect(weldX, y, weldW, h);
          if (ri > 0) {
            ctx.fillStyle = "#E9E4D6";
            ctx.fillRect(weldX, y, weldW, 1);
          }
          const mid = y + h / 2;

          ctx.direction = "ltr";
          ctx.textAlign = "left";
          ctx.fillStyle = "#1E6B4F";
          ctx.font = F_WELD;
          ctx.fillText(r.weldLabel, left[2] + 12, mid);

          ctx.fillStyle = "#33413A";
          ctx.font = F_BODY;
          ctx.fillText(inchText(r.inch), left[3] + 12, mid);
          ctx.fillText(r.from + " + " + r.to, left[4] + 12, mid);

          y += h;
        });

        // the ISO cell: covers exactly its own welds, label on its first row
        ctx.fillStyle = "#F6FAF7";
        ctx.fillRect(left[1], isoTop, cols[1].w, y - isoTop);
        ctx.fillStyle = "#DDE7DF";
        ctx.fillRect(left[1] + cols[1].w - 1, isoTop, 1, y - isoTop);

        ctx.direction = "ltr";
        ctx.textAlign = "left";
        ctx.fillStyle = "#1D2A23";
        ctx.font = F_ISO;
        const isoMid = isoTop + iso.heights[0] / 2;
        const isoShift = ((iso.isoLines.length - 1) / 2) * isoLH;
        iso.isoLines.forEach((line, li) => {
          ctx.fillText(line, left[1] + 14, isoMid - isoShift + li * isoLH);
        });
      });

      // the test pack cell: spans the whole pack, label on its first row
      ctx.fillStyle = "#EEF5EF";
      ctx.fillRect(left[0], tpTop, cols[0].w, y - tpTop);
      ctx.fillStyle = "#CFE0D4";
      ctx.fillRect(left[0] + cols[0].w - 1, tpTop, 1, y - tpTop);

      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.fillStyle = "#1E6B4F";
      ctx.font = F_TP;
      const tpMid = tpTop + block.isos[0].heights[0] / 2;
      const tpShift = ((block.tpLines.length - 1) / 2) * tpLH;
      block.tpLines.forEach((line, li) => {
        ctx.fillText(line, left[0] + 14, tpMid - tpShift + li * tpLH);
      });
    });

    // light column rules across the weld columns, and the frame
    const bodyTop = headH + colH;
    const bodyBot = H - footH;
    ctx.fillStyle = "#EDE8DA";
    [3, 4].forEach((i) => ctx.fillRect(left[i], bodyTop, 1, bodyBot - bodyTop));
    ctx.fillStyle = "#DDE7DF";
    ctx.fillRect(pad, bodyTop, tableW, 1);
    ctx.fillRect(pad, bodyBot - 1, tableW, 1);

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

  /* تصدير is the image itself: one tap builds the table and saves it */
  function cardName() { return "progress-" + todayKey() + ".png"; }

  function cardBlob() {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        c.getContext("2d").drawImage(img, 0, 0);
        c.toBlob((b) => resolve(b), "image/png");
      };
      img.onerror = () => resolve(null);
      img.src = buildCard();
    });
  }

  async function downloadImage() {
    if (!state.today.length) return;
    const blob = await cardBlob();
    if (!blob) { toast("مش عارف أعمل الصورة"); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = cardName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("تم تنزيل الصورة");
  }

  /* مشاركة: the phone's own share sheet with the image attached, so WhatsApp is
     first in the list; text on its own goes straight into WhatsApp */
  async function shareToday() {
    if (!state.today.length) return;
    const text = buildText();
    const blob = await cardBlob();
    const file = blob ? new File([blob], cardName(), { type: "image/png" }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: text });
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    /* no picture to hand over: the text goes straight into WhatsApp */
    const w = window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
    if (!w) toast("المتصفح ده مش بيدعم المشاركة، استخدم تصدير صورة أو نسخ");
  }

  /* Copy has to work in whatever browser the link opens in. Some of them
     refuse the clipboard API, and waiting on it spends the tap that allowed
     the copy. So the old synchronous copy goes first, the API second, and if
     both are refused the text opens in a sheet he copies from by hand - the
     button never claims it copied when it did not. */
  function legacyCopy(text) {
    let ta = null;
    try {
      ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "0";
      ta.style.left = "0";
      ta.style.width = "1px";
      ta.style.height = "1px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, text.length);
      return !!document.execCommand("copy");
    } catch (e) {
      return false;
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
    }
  }

  async function copyText() {
    if (!state.today.length) return;
    const text = buildText();
    if (legacyCopy(text)) { toast("تم النسخ"); return; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast("تم النسخ");
        return;
      }
    } catch (e) { /* the browser refused: fall through to the sheet */ }
    copyFallback(text);
  }

  function copyFallback(text) {
    openSheet(
      "انسخ من هنا",
      '<div class="sheet-note" style="margin-top:0">المتصفح مش سامح للبرنامج ينسخ لوحده. الكلام تحت محدد، دوس عليه وانسخه.</div>' +
      '<textarea class="copybox" id="copyBox" readonly spellcheck="false"></textarea>' +
      '<div class="sheet-form"><button class="btn btn-primary" id="copyClose" type="button">تم</button></div>'
    );
    const box = $("copyBox");
    box.value = text;
    box.focus({ preventScroll: true });
    box.select();
    box.setSelectionRange(0, text.length);
    $("copyClose").addEventListener("click", closeSheet);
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

    /* The test pack box is the filter: type it first and the ISO list narrows
       to that pack; pick an ISO and the pack fills itself in. Editing it while
       an ISO is open corrects that ISO's test pack for good. */
    const tpInput = $("tpInput");
    let tpDebounce = null;

    tpInput.addEventListener("input", () => {
      clearTimeout(tpDebounce);
      tpDebounce = setTimeout(() => {
        state.tpQuery = tpDigitsOf(tpInput.value);
        renderTpResults(tpInput.value);
      }, 90);
    });

    const pickTp = (target) => {
      const btn = target.closest("[data-tp]");
      if (!btn) return;
      const tp = btn.dataset.tp;
      const pack = Data.tps().find((t) => t.tp === tp);
      state.tpQuery = tp;
      tpInput.value = pack ? pack.label : tp;
      hideTpResults();
      tpInput.blur();
      const openTp = state.iso ? String((Data.iso(state.iso) || {}).tp || "").replace(/^0+(?=\d)/, "") : "";
      if (openTp && !openTp.startsWith(tp)) {
        state.iso = "";
        state.weld = null;
        state.spoolFrom = "";
        state.spoolTo = "";
        state.inch = "";
        $("isoInput").value = "";
        $("weldInput").value = "";
        hideIsoResults();
        $("weldResults").hidden = true;
        $("weldResults").innerHTML = "";
      }
      renderFields();
    };

    /* mousedown lands before the input's blur hides the list */
    $("tpResults").addEventListener("mousedown", (e) => pickTp(e.target));
    $("tpResults").addEventListener("click", (e) => pickTp(e.target));

    tpInput.addEventListener("change", () => {
      const digits = tpDigitsOf(tpInput.value);
      state.tpQuery = digits;
      hideTpResults();
      if (state.iso && digits) {
        const map = Object.assign({}, Data.tpMap || {});
        map[state.iso] = digits;
        Data.setTpMap(map);
        toast("تم حفظ التست باك");
      }
      tpInput.blur();
      renderFields();
      renderToday();
    });

    tpInput.addEventListener("focus", () => renderTpResults(tpInput.value));

    const isoInput = $("isoInput");
    let isoDebounce = null;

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
    });

    const weldInput = $("weldInput");
    let weldDebounce = null;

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
        /* the list stays open under the box and he taps the weld he means,
           so an exact number does not jump into the row on its own */
        renderWeldResults(v.trim());
      }, 90);
    });

    weldInput.addEventListener("focus", (e) => { if (e.target.value.trim() && !state.weld) renderWeldResults(e.target.value); });

    weldInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || !state.iso) return;
      const found = searchWelds(state.iso, weldInput.value);
      if (found.length === 1) { e.preventDefault(); resolveWeld(found[0]); }
    });

    $("weldResults").addEventListener("click", (e) => {
      if (e.target.closest("#manualBtn")) { addManualWeld(weldInput.value); return; }
      const btn = e.target.closest("[data-weld]");
      if (!btn || btn.disabled) return;
      const isoItem = Data.iso(state.iso);
      const weld = isoItem && isoItem.welds.find((x) => String(x.weld) === String(btn.dataset.weld));
      if (weld) resolveWeld(weld);
    });

    /* the chip in the weld box opens the three types */
    $("sfxChip").addEventListener("click", () => {
      if (!state.iso || (!state.weld && !$("weldInput").value.trim())) return;
      if (!$("sfxResults").hidden) { hideSfxResults(); syncKbMode(); return; }
      renderSfxResults();
      syncKbMode();
      setTimeout(revealSfx, 30);
    });

    $("sfxResults").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sfx]");
      if (!btn) return;
      /* FW is a choice of its own: the number stays bare, nothing added */
      const v = String(btn.dataset.sfx || "").toUpperCase();
      state.suffix = v === "FW" ? "" : v;
      state.sfxPicked = true;
      hideSfxResults();
      syncKbMode();
      renderFields();
      if (!$("weldResults").hidden) renderWeldResults($("weldInput").value);
    });

    document.addEventListener("click", (e) => {
      if ($("sfxResults").hidden) return;
      if (e.target.closest("#sfxResults") || e.target.closest("#sfxChip")) return;
      hideSfxResults();
    });

    /* diameter: typed over; the shown 2" or 3/4" is just his starting value */
    const inchInput = $("inchInput");
    inchInput.addEventListener("focus", () => inchInput.select());
    inchInput.addEventListener("input", () => {
      state.inch = sizeToInch(inchInput.value);
      updateAddState();
    });
    inchInput.addEventListener("blur", () => {
      state.inch = sizeToInch(inchInput.value);
      renderFields();
      if (state.inch) rememberInch(state.inch);
    });

    /* both spool boxes are typed over too */
    [["spoolFrom", "spoolFrom"], ["spoolTo", "spoolTo"]].forEach(([id, key]) => {
      const el = $(id);
      el.addEventListener("focus", () => el.select());
      el.addEventListener("input", () => {
        state[key] = el.value.trim().toUpperCase();
        updateAddState();
      });
      el.addEventListener("blur", () => {
        el.value = state[key] || "";
        updateAddState();
      });
    });

    $("addBtn").addEventListener("click", addWeld);

    $("todayList").addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (!del) return;
      state.today.splice(Number(del.dataset.del), 1);
      saveToday();
      renderToday();
    });

    $("clearAllBtn").addEventListener("click", askClearAll);
    $("copyBtn").addEventListener("click", copyText);
    $("exportBtn").addEventListener("click", downloadImage);
    $("shareBtn").addEventListener("click", shareToday);

    $("sheetClose").addEventListener("click", closeSheet);
    $("scrim").addEventListener("click", closeSheet);

    $("sheetBody").addEventListener("click", (e) => {
      const wb = e.target.closest("[data-weld]");
      if (wb) {
        const isoItem = Data.iso(state.iso);
        const weld = isoItem && isoItem.welds.find((x) => String(x.weld) === String(wb.dataset.weld));
        if (weld) { resolveWeld(weld); closeSheet(); }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      closeSheet();
    });
  }

  /* =====================================================================
     KEYBOARD
     On a phone the keyboard covers the bottom half, so while a field is
     focused the add button sits just above it and the field scrolls itself
     clear of the top bar and of that button.
     ===================================================================== */

  const vv = window.visualViewport || null;

  function kbHeight() {
    if (!vv) return 0;
    return Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  }

  function syncKb() {
    const kb = kbHeight();
    document.documentElement.style.setProperty("--kb", kb + "px");
  }

  function isField(el) {
    return !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName || "");
  }

  /* put the field he is typing in the band between the top bar and the
     floating add button, so neither of them covers it, and the list under it
     has room. Instant, so a second call measures the real position. */
  function reveal(el) {
    const box = el.closest(".f") || el;
    const bar = document.querySelector(".topbar");
    const top = (bar ? bar.getBoundingClientRect().bottom : 0) + 6;
    let bottom = window.innerHeight;
    if (vv) bottom = Math.min(bottom, vv.height + vv.offsetTop);
    if (document.documentElement.classList.contains("kb")) {
      bottom = Math.min(bottom, $("addBtn").getBoundingClientRect().top - 6);
    }
    const r = box.getBoundingClientRect();
    let delta = 0;
    if (r.top < top) delta = r.top - top - 2;
    else if (r.bottom > bottom) delta = Math.min(r.bottom - bottom + 2, r.top - top - 2);
    if (delta) { quietScroll(450); window.scrollBy({ top: delta, behavior: "auto" }); }
  }

  /* the list hangs under the number box: if it runs under the floating add
     button, nudge it up, but never push the number box off the top */
  function revealList() {
    const box = $("weldResults");
    if (!box || box.hidden) return;
    const field = $("weldInput").closest(".f");
    const bar = document.querySelector(".topbar");
    const top = (bar ? bar.getBoundingClientRect().bottom : 0) + 6;
    const bottom = Math.min(window.innerHeight, $("addBtn").getBoundingClientRect().top - 6);
    const r = box.getBoundingClientRect();
    if (r.bottom <= bottom) return;
    const room = Math.max(0, field.getBoundingClientRect().top - top);
    quietScroll(450);
    window.scrollBy({ top: Math.min(r.bottom - bottom + 2, room), behavior: "auto" });
  }

  /* the type menu opens from the chip: keep all four rows clear of the add
     button, the same way the weld list does */
  function revealSfx() {
    const box = $("sfxResults");
    if (!box || box.hidden) return;
    const field = $("weldInput").closest(".f");
    const bar = document.querySelector(".topbar");
    const top = (bar ? bar.getBoundingClientRect().bottom : 0) + 6;
    const bottom = Math.min(window.innerHeight, $("addBtn").getBoundingClientRect().top - 6);
    const r = box.getBoundingClientRect();
    if (r.bottom <= bottom) return;
    const room = Math.max(0, field.getBoundingClientRect().top - top);
    quietScroll(450);
    window.scrollBy({ top: Math.min(r.bottom - bottom + 2, room), behavior: "auto" });
  }

  /* typing mode: a field is focused, the weld list or the type menu is open
     under the box. In it the add button rides at the bottom of the screen and
     the bottom bar steps aside, so the row and its lists are never behind the
     keyboard. */
  let typingPaused = false;
  function kbMode() {
    return !typingPaused && (isField(document.activeElement) || !$("weldResults").hidden || !$("sfxResults").hidden);
  }
  function syncKbMode() {
    document.documentElement.classList.toggle("kb", kbMode());
    quietScroll(300);
    syncKb();
  }

  /* a small × inside each entry box, shown while he is in the field and there
     is something to clear: one tap empties it instead of holding backspace */
  function wireClear() {
    document.querySelectorAll(".card.entry .fbox input").forEach((input) => {
      const box = input.closest(".fbox");
      const chip = box.querySelector(".sfxchip");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "clr";
      btn.setAttribute("aria-label", "مسح");
      btn.textContent = "×";
      btn.hidden = true;
      if (chip) box.insertBefore(btn, chip);
      else box.appendChild(btn);

      const sync = () => {
        btn.hidden = !(document.activeElement === input && input.value.trim() !== "");
      };
      input.addEventListener("input", sync);
      input.addEventListener("focus", sync);
      input.addEventListener("blur", () => setTimeout(sync, 60));
      btn.addEventListener("pointerdown", (e) => e.preventDefault());
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        sync();
      });
    });
  }

  /* our own scrolling must not be mistaken for his */
  let quietScrollUntil = 0;
  function quietScroll(ms) { quietScrollUntil = Date.now() + ms; }

  function wireKeyboard() {
    /* the moment he scrolls, typing mode ends: the bottom bar comes back and
       the add button returns to its place in the card */
    window.addEventListener("scroll", () => {
      if (Date.now() < quietScrollUntil) return;
      if (!document.documentElement.classList.contains("kb")) return;
      typingPaused = true;
      syncKbMode();
    }, { passive: true });

    document.addEventListener("focusin", (e) => {
      if (!isField(e.target)) return;
      typingPaused = false;
      syncKbMode();
      /* the keyboard slides in, so measure and reveal once it has settled */
      setTimeout(() => { syncKbMode(); reveal(e.target); }, 300);
      setTimeout(() => { syncKbMode(); reveal(e.target); }, 650);
    });
    document.addEventListener("focusout", () => {
      setTimeout(syncKbMode, 80);
    });
    if (vv) {
      vv.addEventListener("resize", syncKb);
      vv.addEventListener("scroll", syncKb);
    }
    window.addEventListener("resize", syncKb);
    syncKb();
  }

  /* =====================================================================
     BOOT
     ===================================================================== */

  function boot() {
    Data.load();
    loadToday();
    wire();
    wireClear();
    wireKeyboard();
    renderChip();
    renderFields();
    renderToday();
    if (!welder()) setTimeout(openWelderSheet, 350);
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
