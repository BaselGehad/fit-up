#!/usr/bin/env python3
"""Build Progress's data from the B03 weld dump.

The app never loads the whole dump. It loads an index first - the ISO list,
the test pack map and the spool map - and then, only when an ISO is opened,
the one shard file that carries that ISO's welds.

    python3 build-welds-data.py "Weld Dump 1B03 - 06.12.2026 (one row per weld).xlsx"

The dump can be an .xlsx (needs openpyxl) or a .csv exported from the sheet.
Writes, next to this script:

  welds.b03.index.js    window.PROGRESS_INDEX = {
                          v, area, source, built, rows, shard,
                          tps:    [test pack name, ...],
                          isos:   [ISO number, ...],        sorted
                          iso:    [tpIndex, ...],           one per ISO, -1 = none
                          spool:  [spool name, ...],
                          sps:    [[spoolId, ...], ...]     one per ISO
                        }

  welds.b03.001.js      (window.PROGRESS_SHARDS = window.PROGRESS_SHARDS || {})["001"] = {
  ...                     b: first ISO index this shard covers,
  welds.b03.072.js        n: [weld count per ISO, in ISO order],
                          w: [["004", spoolId, 0 = shop / 1 = field, diameter], ...]
                        }

A shard holds 100 ISOs, so opening an ISO fetches about 35 KB instead of the
whole 3.6 MB dump. Rows are grouped per ISO and already in weld order, so the
app builds an ISO's welds and spools the first time that ISO is opened.
"""
import csv
import datetime
import json
import os
import re
import sys

SHARD = 100  # ISOs per shard file

try:
    import openpyxl
except ImportError:
    openpyxl = None


def col_index(header):
    norm = [re.sub(r"[\s._\-/\\(]+", "", str(h or "").lower()) for h in header]
    want = {
        "tp": ["testpackno", "testpack", "tp"],
        "iso": ["iso", "isonumber", "isono"],
        "spool": ["spool", "spoolno"],
        "weld": ["weld", "weldno"],
        "shop": ["shopfield", "shop or field"],
        "dia": ["diameter", "size", "diainch"],
    }
    out = {}
    for key, aliases in want.items():
        out[key] = -1
        for alias in aliases:
            if alias in norm:
                out[key] = norm.index(alias)
                break
    missing = [k for k, v in out.items() if v == -1]
    if missing:
        sys.exit("missing columns: %s (header: %s)" % (", ".join(missing), header))
    return out


def weld_key(w):
    m = re.match(r"^(\d+)(.*)$", w)
    return (0, int(m.group(1)), m.group(2)) if m else (1, 0, w)


def read_rows(path):
    """Rows of the first sheet, header first, as tuples."""
    if path.lower().endswith(".csv"):
        with open(path, newline="", encoding="utf-8-sig") as f:
            for row in csv.reader(f):
                if any(str(c).strip() for c in row):
                    yield tuple(row)
        return
    if openpyxl is None:
        sys.exit("openpyxl is needed for .xlsx: pip install openpyxl")
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    for row in ws.iter_rows(values_only=True):
        yield row


def transform(rows):
    """The dump's rows -> the index and the shard payloads."""
    rows = iter(rows)
    header = next(rows)
    idx = col_index(header)

    per_iso = {}
    total = 0
    for r in rows:
        iso = str(r[idx["iso"]] or "").strip()
        if not iso:
            continue
        total += 1
        tp = str(r[idx["tp"]] or "").strip()
        spool = str(r[idx["spool"]] or "").strip()
        weld = str(r[idx["weld"]] or "").strip()
        shop = str(r[idx["shop"]] or "").strip().upper()
        dia = r[idx["dia"]]
        if isinstance(dia, str) and re.match(r"^-?\d+(\.\d+)?$", dia.strip()):
            dia = float(dia.strip())  # a CSV gives every cell as text
        if isinstance(dia, float) and dia.is_integer():
            dia = int(dia)
        entry = per_iso.setdefault(iso, {"tp": tp, "welds": []})
        if tp and not entry["tp"]:
            entry["tp"] = tp
        entry["welds"].append([weld, spool, 1 if shop.startswith("F") else 0, dia])

    isos = sorted(per_iso)

    tp_names = []
    tp_at = {}
    for iso in isos:
        tp = per_iso[iso]["tp"]
        if tp and tp not in tp_at:
            tp_at[tp] = len(tp_names)
            tp_names.append(tp)

    spool_names = []
    spool_at = {}
    tp_index = []
    per_iso_spools = []
    shards = []
    base = 0
    counts = []
    welds = []
    for iso in isos:
        entry = per_iso[iso]
        tp = entry["tp"]
        tp_index.append(tp_at[tp] if tp else -1)

        seen = []
        for w in entry["welds"]:
            name = w[1].upper()
            if not name:
                continue
            if name not in spool_at:
                spool_at[name] = len(spool_names)
                spool_names.append(name)
            if spool_at[name] not in seen:
                seen.append(spool_at[name])
        per_iso_spools.append(seen)

        rows_sorted = sorted(entry["welds"], key=lambda w: weld_key(w[0]))
        counts.append(len(rows_sorted))
        for w in rows_sorted:
            name = w[1].upper()
            welds.append([w[0], spool_at[name] if name else -1, w[2], w[3]])

        if len(counts) == SHARD:
            shards.append({"b": base, "n": counts, "w": welds})
            base += len(counts)
            counts = []
            welds = []
    if counts:
        shards.append({"b": base, "n": counts, "w": welds})

    index = {
        "v": 2,
        "area": "B03",
        "rows": total,
        "shard": SHARD,
        "tps": tp_names,
        "isos": isos,
        "iso": tp_index,
        "spool": spool_names,
        "sps": per_iso_spools,
    }
    return index, shards


def write(path, head, body):
    with open(path, "w", encoding="utf-8") as f:
        f.write(head)
        f.write(body)
        f.write("\n")
    return os.path.getsize(path)


def main(src, out_dir):
    index, shards = transform(read_rows(src))
    index["source"] = re.sub(r"-[0-9a-f]{8}(?=\.[a-z]+$)", "", os.path.basename(src))
    index["built"] = datetime.date.today().isoformat()

    tag = "/* Progress - B03 %s. Generated by build-welds-data.py from %s. Do not edit by hand. */\n"
    index_size = write(
        os.path.join(out_dir, "welds.b03.index.js"),
        tag % ("index", index["source"]),
        "window.PROGRESS_INDEX=" + json.dumps(index, ensure_ascii=False, separators=(",", ":")) + ";",
    )

    biggest = 0
    for i, shard in enumerate(shards, 1):
        sid = "%03d" % i
        size = write(
            os.path.join(out_dir, "welds.b03.%s.js" % sid),
            tag % ("welds, shard %s of %03d" % (sid, len(shards)), index["source"]),
            '(window.PROGRESS_SHARDS=window.PROGRESS_SHARDS||{})["%s"]=%s;'
            % (sid, json.dumps(shard, ensure_ascii=False, separators=(",", ":"))),
        )
        biggest = max(biggest, size)

    print("rows %d, isos %d, test packs %d, spools %d" % (
        index["rows"], len(index["isos"]), len(index["tps"]), len(index["spool"])))
    print("index %.1f KB, %d shards, biggest shard %.1f KB" % (
        index_size / 1024.0, len(shards), biggest / 1024.0))


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else None
    if not src:
        sys.exit(__doc__)
    out_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__))
    main(src, out_dir)
