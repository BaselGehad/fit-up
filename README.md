# Fit-Up

Weld production log for the fitter: pick the ISO, pick the weld, the app fills the rest, then copy or export the day's production for the WhatsApp group.

Built for Bassel's B03 area. Arabic interface, Latin digits, one screen, big touch targets.

## Run it

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

No build step, no dependencies, works offline. The app is static: `index.html`, `styles.css`, `app.js`, `data/sample.js`.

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

The Weld Dump (B03) is the file the app needs. Everything the flow shows comes from it:

| column | meaning |
|--------|---------|
| `iso` | ISO number — the search list and the weld list are built from it |
| `weld` | weld number |
| `type` | `shop` / `field` (shop gets C1 automatically) |
| `spool` | the spool the weld sits on — filled in by default |
| `join` | the spool it joins — offered in the second-spool pick |
| `size` | inch |
| `tp` | test pack number — optional, only if the export carries it |

Headers are matched loosely (`ISO Number`, `Spool No.`, `Weld No.`, `Weld Type`, `Size` / `Dia Inch`, `Testpack No.`), so a real export loads without renaming columns. The spools offered for the second pick are the distinct spools that ISO has in the weld dump.

The test pack number normally lives in the Spool Dump, not the Weld Dump. When the weld dump has no test pack column, load the Spool Dump as well (second drop zone on the Files screen): the app reads `ISO Number` + `Testpack No.` from it and maps each ISO to its test pack. Without it, welds group under `TP Number: —`.

Open **الملفات** in the top bar and drop the files once — they are stored in the browser on the device and never uploaded anywhere. No data ships with the app: until a file is loaded it runs on a handful of invented demo rows inside `app.js`, which disappear as soon as a real file is loaded.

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
