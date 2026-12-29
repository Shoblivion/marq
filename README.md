# Marq

A web-based barcode label designer and batch printer. Design labels visually, bind spreadsheet columns to text and barcodes, and print straight to thermal or office printers — fully offline, with no install, build step, or server.

## Run

Clone or download this repository, then open `index.html` in Chrome or Edge.

- No server, no build, no network connection required (`file://` works because all scripts are classic scripts).
- On Windows, `Start-Marq-Direct-Print.bat` opens Marq in a Chrome/Edge app window with `--disable-print-preview`, so **Print labels** goes directly to the Windows system print dialog instead of Chromium's built-in preview.

## Features

| Area | What it does |
|---|---|
| **Visual label editor** | Drag, resize, and rotate elements on a canvas with grid, rulers (mm/cm/in/px), zoom/fit, opacity, locking, visibility, layer ordering, grouping, alignment, and distribution. Undo/redo covers project edits. |
| **Elements** | Text (font, size, bold/italic, alignment, colour, letter spacing, line height, background, auto height), rectangle/rounded rectangle, ellipse/circle, solid/dashed line, image (PNG, JPG, GIF, WebP, BMP, SVG), linear barcode, and QR code. |
| **Barcodes & QR** | Built-in encoders — no vendor barcode library. Code 128, Code 39, EAN-13, EAN-8, ITF-14, and QR (versions 1–40, L/M/Q/H). Vector output in the editor and print, automatic quiet zones, validation, and on-canvas error boxes for invalid values. |
| **Label & orientation** | Label presets (50×30, 60×40, 70×50, 100×50, A4 mm), custom sizes, orientation, background, border, and margins, all in physical millimetres. |
| **Spreadsheet import** | Import `.xlsx` / `.xls` through the bundled SheetJS 0.20.3 (`vendor/xlsx.full.min.js`) or `.csv` via the built-in parser. Handles multiple sheets, blank rows, and duplicate/blank headers. |
| **Dynamic data mapping** | Bind text with `{{Column}}` templates (mix static words and several placeholders) and bind barcode/QR values to columns. Preview updates live per record; missing columns or invalid values are flagged. |
| **Data preview** | Search rows, select/unselect, skip or exclude records, and opt in to remember the spreadsheet locally on this device (off by default). |
| **Record navigation** | Step through records with ◀ / ▶, Alt+←/→, or direct number entry while the label previews on the canvas. |
| **Bulk generator** | **Generate Labels** validates every in-scope record (selected or all, excluding skipped rows) with per-record warnings/failures, duplicate-value checks, search, filters, and paged navigation. Large datasets are time-sliced and cancellable. |
| **Print setup** | Arrangements: single label, multiple labels per sheet, continuous/roll, and thermal/custom die-cut. Configure paper size, page margins, label size, labels per row/column, gaps, alignment, copies, print scale, and print all vs selected rows (with row search). Live preview drawn by the same renderer. |
| **Printing** | Labels are freshly rendered at up to 600 dpi (capped for browser canvas limits), positioned in millimetres, and sent to the browser print dialog. Print layout presets can be saved locally. |
| **Printer calibration** | Named per-printer profiles (scale + X/Y offset) stored locally, a printable calibration sheet with 10 mm grid and millimetre rulers, and a recommended-scale calculator from measured rulers. Calibration never changes design dimensions. |
| **Templates** | Save complete designs to an IndexedDB template library with categories, search, category filter, preview, edit, duplicate, and delete; load a template as a new project. |
| **Projects** | Local project store in IndexedDB with autosave, save, reopen, rename, duplicate, delete, and portable `.marq.json` backup import/export. Spreadsheet rows are never embedded in project JSON. |
| **Offline & local-first** | Everything runs locally; no uploads or external requests. Projects, templates, and opted-in datasets live in browser IndexedDB on the current device. |

## Barcode formats

| Format | Type | Notes |
|---|---|---|
| Code 128 | Linear | Printable ASCII, auto A/B/C |
| Code 39 | Linear | A–Z, 0–9, space, - . $ / + % |
| EAN-13 | Linear | 13 digits with checksum validation |
| EAN-8 | Linear | 8 digits with checksum validation |
| ITF-14 | Linear | 14 digits |
| QR Code | 2D | UTF-8 byte mode, versions 1–40, EC levels L/M/Q/H, auto mask |

## Hotkeys

| Key | Action |
|-----|--------|
| Ctrl+S | Save locally |
| Ctrl+Z | Undo |
| Ctrl+Y / Ctrl+Shift+Z | Redo |
| Ctrl+C / Ctrl+V / Ctrl+D | Copy / Paste / Duplicate |
| Ctrl+A | Select all visible elements |
| Arrow keys | Move selected elements (0.2 mm) |
| Shift+Arrow keys | Move selected elements precisely (1 mm) |
| Ctrl+] / Ctrl+[ | Bring forward / Send backward |
| Ctrl+Shift+] / Ctrl+Shift+[ | Bring to front / Send to back |
| Ctrl++ / Ctrl+- | Zoom in / out |
| Ctrl+0 / Ctrl+1 | Fit / 100% zoom |
| Alt+← / Alt+→ | Previous / Next data record |
| Ctrl+P | Print setup / print |
| Enter / Escape | Finish / cancel inline text editing |
| F1 | Keyboard shortcuts |

## Printing tips

- In the browser print dialog, use **100% scale** with no extra margins, headers, or footers.
- Browser/OS printer selection and paper settings stay in the native print dialog.
- For thermal printers, print a calibration sheet, measure the 100 mm rulers, and save a calibration profile per printer.
- Printer non-printable areas can limit edge-to-edge output.

## Project structure

```
index.html                 app shell + script load order
Start-Marq-Direct-Print.bat Windows direct-print launcher (Chrome/Edge)
css/                       editor styles
js/core/                   event bus, units, undoable store
js/canvas/                 label rules, viewport, rulers, canvas view
js/elements/               element schema, editing, validation
js/render/                 shared editor/print renderer and drawers
js/barcode/                built-in linear and QR encoders + adapters
js/data/                   dataset model, templates, persistence
js/generate/               bulk label validation/generator
js/print/                  print planner, setup dialog, calibration
js/storage/                projects, datasets
js/templates/              template library
js/ui/                     shell, toolbar, panels
vendor/                    SheetJS 0.20.3 (local, offline)
tests/                     logic + Playwright browser suites
docs/ARCHITECTURE.md       internal design notes
```

## Tests

Logic suite (no DOM needed):

```bash
node tests/run-tests.js
```

Browser suite (Chromium via Playwright):

```bash
NODE_PATH=$(npm root -g) node tests/browser-test-suite.js
```

See `tests/BROWSER-QA.md` for automated coverage and `tests/OFFICE-TEST-CHECKLIST.md` for physical printer/scanner checks.
