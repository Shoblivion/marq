# Marq browser QA

The browser suite drives the real application in Chromium through Playwright. Each existing test launches an isolated, temporary browser context; test projects and IndexedDB data do not use the user's regular browser profile. The Stage 17 test also checks that project exports do not contain spreadsheet rows, that opt-in recovery preserves dataset state, and that corrupt or removed data produces a recovery warning.

The test site is opened from the local `index.html` file. No web server, application build, or network connection is required. The offline check reports any HTTP(S) request made by the application during startup.

## Requirements

- Node.js 18 or newer.
- Playwright and its Chromium browser.
- No application packages are installed or added by this QA setup. Image test PNG fixtures are produced in the browser, so the complete runner no longer requires `sharp`.
- Excel fixture import uses the application's local SheetJS bundle when present; CSV coverage remains available if it is not.

If Playwright is not already available, install it globally and install only its Chromium browser:

```powershell
npm install --global playwright
playwright install chromium
```

From the Marq project directory, expose the global package to Node and run the complete browser suite:

```powershell
$env:NODE_PATH = (npm root -g)
node tests\browser-test-suite.js
```

To run one focused suite later:

```powershell
$env:NODE_PATH = (npm root -g)
node tests\browser-test-stage17.js
```

The runner prints each suite's output, a PASS/FAIL status, and a final suite count. Test files print individual checks and details for failures. A nonzero process exit code indicates failure. The runner does not execute `tests/run-tests.js`; that remains the separate logic-test suite.

## Automated coverage map

| Area | Browser suite |
|---|---|
| Startup, canvas rendering, core UI, export/import, undo/redo | `browser-test.js` |
| Text creation/editing, shapes, image insertion/replacement, barcode and QR rendering | `browser-test-elements.js` |
| QOL alignment, grouping, size increments, shortcut help, print presets, and actionable generator issues | `browser-test-qol.js` |
| Dynamic mapping, CSV import path, missing columns and errors | `browser-test-stage07a.js` |
| Previous/Next navigation and preview rendering | `browser-test-stage07b.js` |
| Bulk generation, record selection/exclusion, large datasets and generator errors | `browser-test-stage08.js` |
| Print configuration and preview | `browser-test-stage09.js` |
| Print output generation and browser handoff | `browser-test-stage10.js` |
| Calibration profiles and calibration preview/output | `browser-test-stage11.js` |
| Template save, edit, load, and persistence | `browser-test-stage12.js` |
| Project save, export/import, reopen, autosave, and errors | `browser-test-stage13.js` |
| Excel worksheet import, dataset opt-in, local persistence/recovery/removal, corrupted storage, export separation, and offline startup | `browser-test-stage17.js` |
| Print planner pixel/layout verification | `browser-test-print-layout.js` |

This suite does not print to a physical printer or require a barcode scanner. Browser print tests replace the browser print handoff and validate generated output in software.

The physical and device-specific checks are listed separately in [OFFICE-TEST-CHECKLIST.md](./OFFICE-TEST-CHECKLIST.md). Do not treat browser results as evidence of scanner compatibility or physical print accuracy.
