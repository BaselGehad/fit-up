# Progress

Weld production log for the fitter: pick the ISO, pick the weld, the app fills the rest, then copy or export the day's production for the WhatsApp group.

Built for Bassel's B03 area. Arabic interface, Latin digits, one screen, big touch targets.

## Run it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

No build step, no dependencies, works offline. The app is static: `index.html`, `styles.css`, `app.js`, `qrcode.js`.

## The flow

1. **ISO** — type any fragment of the ISO number (`61871`), the app lists every ISO containing it with its weld count; pick one.
2. **Weld** — "لحامات الأيزو" opens the weld list of that ISO; pick the weld, or add a new one.
3. **C1** — a shop weld gets `C1` written automatically (tap the C1 chip to remove it).
4. **Spool** — the spool the weld sits on is filled from the data; the second spool is chosen by the fitter.
5. **Inch** — 1", 2" or 3/4".
6. **Add** — the weld joins today's list with the running dia-inch total.
7. **Copy / Export** — the copied text groups by test pack, then by ISO, one `Fw :` line per weld (inch before the spools), and the fitter's ID last; the export also gives a card image.

The welder's ID is entered once and kept on the device. Today's list is kept per day.

## Data

The B03 weld dump ships with the app in two layers. The page loads the **index**
first - 7,158 ISOs, 1,942 test packs and the spool map, about 400 KB (65 KB over
the wire) - and an ISO's welds arrive in their own small file only when that ISO
is opened: 100 ISOs per file, about 35 KB each. Nothing is uploaded and nothing
is typed in twice.

```
welds.b03.index.js    the ISO list, the test pack map, the spool map
welds.b03.001.js ...  the welds, 100 ISOs per file (72 files)
```

The files are generated from the sheet, never edited by hand:

```bash
python3 build-welds-data.py "Weld Dump 1B03 - 06.12.2026 (one row per weld).xlsx"
```

The dump can be the `.xlsx` (needs openpyxl) or a `.csv` exported from it. The
script prints the row, ISO, test pack and shard counts. When the dump is
re-exported, run it again and commit the new index and shard files.

Each weld row carries: weld number, spool, shop or field (`S`/`F` in the sheet),
diameter in inches. Rows are grouped per ISO and already in weld order. The
sheet has no join column, so the second spool is the fitter's pick.

The data layer is one seam in `app.js`: `Data.load()` builds the index,
`Data.ensure(iso)` fetches that ISO's shard once, and `Data.iso(iso).welds` /
`.spools` read it. Nothing in the UI reads a file or a column name directly.

## Files

```
index.html            markup and screens
styles.css            theme (cream + green), mobile-first
app.js                data layer, flow, export
welds.b03.index.js    the index (generated)
welds.b03.0??.js      one shard per 100 ISOs (generated, 72 files)
build-welds-data.py   sheet to the index and the shards
qrcode.js             the code in the corner of the exported card
fonts/                Cairo (bundled, so the app works offline)
```

---

Made with all 💕 by [Bassel Gehad](https://baselgehad.github.io/) · © 2026. All rights reserved.
