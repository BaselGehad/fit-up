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

The B03 weld dump ships with the app as `welds.b03.part1..6.js`: 169,026 welds on 7,158 ISOs and 1,942 test packs, loaded with the page. It is split into six files so each one stays small. Nothing is uploaded and nothing is typed in twice. Search reads it directly: the test pack box, the ISO box (which also takes a spool number) and the weld list of the open ISO all come from that file.

The file is generated from the sheet, never edited by hand:

```bash
python3 build-welds-data.py "Weld Dump 1B03 - 06.12.2026 (one row per weld).xlsx"
```

Rows are grouped per ISO and already in weld order, so the app builds an ISO's welds and spools the first time that ISO is opened. Each row carries: ISO, test pack, weld number, spool, shop or field (`S`/`F` in the sheet), diameter in inches. The sheet has no join column, so the second spool is the fitter's pick.

When the dump is re-exported, run the script again and commit the new part files (the script prints the script tags to keep in `index.html`).

## Files

```
index.html           markup and screens
styles.css           theme (cream + green), mobile-first
app.js               data layer, flow, export
welds.b03.part*.js   the B03 weld data (generated, 6 files)
build-welds-data.py  sheet to the part files
qrcode.js            the code in the corner of the exported card
fonts/               Cairo (bundled, so the app works offline)
```

--------|---------|
| `iso` | ISO number — the search list and the weld list are built from it |
| `weld` | weld number |
| `type` | `shop` / `field` (shop gets C1 automatically) |
| `spool` | the spool the weld sits on — filled in by default |
| `join` | the spool it joins — offered in the second-spool pick |
| `size` | inch |
| `tp` | test pack number — optional, only if the export carries it |

Headers are matched loosely (`ISO Number`, `Spool No.`, `Weld No.`, `Weld Type`, `Size` / `Dia Inch`, `Testpack No.`), so a real export loads without renaming columns. The spools offered for the second pick are the distinct spools that ISO has in the weld dump.

The test pack number normally lives in the Spool Dump, not the Weld Dump. When the weld dump has no test pack column, load the Spool Dump as well (second drop zone on the Files screen): the app reads `ISO Number` + `Testpack No.` from it and maps each ISO to its test pack. Without it, welds group under `TP Number: —`.

Open **الملفات** in the top bar and drop the files once — they are stored in the browser on the device and never uploaded anywhere. No data ships with the app and there are no demo rows: until a file is loaded the app shows nothing to pick from.

The data layer is one seam: `Data.load()` / `Data.build()` in `app.js` turn the flat rows into `{ iso, welds, spools, tp }`. Nothing in the UI reads a file or a column name directly.

## Files

```
index.html      markup and screens
styles.css      theme (cream + green), mobile-first
app.js          data layer, flow, export
fonts/          Cairo (bundled, so the app works offline)
```

---

Made with all 💕 by [Bassel Gehad](https://baselgehad.github.io/) · © 2026. All rights reserved.
