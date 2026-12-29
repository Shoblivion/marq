# Marq

A web-based barcode label designer and batch printer. Design custom labels, map spreadsheet data, and print straight to thermal or office printers — offline.

## Run

- Open `index.html` in Chrome or Edge. No install, build, or server required.
- On Windows, `Start-Marq-Direct-Print.bat` sends **Print labels** directly to the Windows print dialog.

## Features

* **Visual Label Editor:** Drag, resize, and rotate text, shapes, images, barcodes, and QR codes on a canvas with grid, rulers, layers, grouping, alignment, and undo/redo.
* **Label Setup:** Preset sizes (50×30, 60×40, 70×50, 100×50, A4), custom dimensions, orientation, background, border, and margins in mm/cm/in/px.
* **Barcode & QR Generator:** Built-in encoders for Code 128, Code 39, EAN-13, EAN-8, ITF-14, and QR (v1–40, L/M/Q/H) with validation and automatic quiet zones.
* **Spreadsheet Import:** Import Excel (`.xlsx` / `.xls`) or CSV, with multi-sheet support and duplicate/blank header handling.
* **Dynamic Data Mapping:** Bind text templates (`{{Column}}`) and barcode/QR values to spreadsheet columns; preview updates live per record.
* **Data Preview & Navigation:** Search, select, exclude, and step through records directly on the canvas.
* **Bulk Label Generator:** Validate all selected or in-scope records, report warnings/failures and duplicate values, and preview generated labels.
* **Print Setup:** Single label, sheet, continuous/roll, and thermal layouts; control margins, gaps, columns/rows, copies, scale, and print selected rows.
* **Printing & Calibration:** 600-dpi label output, saved print presets, per-printer calibration profiles, and a printable calibration sheet.
* **Templates & Projects:** Save and reuse label designs with categories/search; local project store with autosave, duplicate/rename, and `.marq.json` backup import/export.
* **Offline & Local:** No uploads or external requests; projects, templates, and opted-in datasets stay in the browser on your device.
