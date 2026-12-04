# Marq office test checklist

Manual checks for the intended office workstation, browsers, scanners, and printers. Do not use personal or production customer data unless authorized. Do not treat software-generated print previews as evidence of physical accuracy.

## Spreadsheet import and persistence

- [ ] Import representative real `.xlsx` and `.xls` workbooks, including multiple sheets, dates, Unicode, blank cells, and headers; verify the selected worksheet and displayed values against the source.
- [ ] Import representative UTF-8 CSV files and compare parsed rows and columns against the source.
- [ ] Confirm Remember is off by default and the privacy explanation is clear.
- [ ] Opt in to remembering a spreadsheet, close/reopen the project, and verify columns, records, preview position, selection state, excluded records, and dynamic text/barcode mappings.
- [ ] Remove the local dataset copy, reopen the project, and verify the re-import warning and preserved design/mappings.
- [ ] Test an authorized large dataset; observe import time, preview responsiveness, bulk generation, memory pressure, and browser storage/quota behavior.

## Scanners and printing

- [ ] Scan generated linear barcodes and QR codes with the intended physical scanners; confirm exact decoded values across representative label sizes.
- [ ] Print a calibration sheet and representative labels using the actual printer, driver, stock, and application print dialog.
- [ ] Confirm browser/driver scaling is disabled or set as required; measure physical label width and height with an appropriate ruler or caliper.
- [ ] Check alignment, margins, rotation, feed direction, and output near the edges of a full sheet.
- [ ] Test saved calibration profiles for each intended printer; verify switching profiles and physical scale/offset behavior without changing project label dimensions.

## Offline and privacy

- [ ] Disconnect from the network and confirm local startup, CSV import, project editing, locally saved dataset recovery, preview, and print preparation remain usable.
- [ ] Confirm the application makes no requests to external services during the offline workflow.
- [ ] Treat IndexedDB data as local but not encrypted or backed up. Confirm office device-access and data-retention policies before remembering sensitive spreadsheets.
