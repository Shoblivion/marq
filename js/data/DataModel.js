(function (MARQ) {
  'use strict';
  const PAGE_SIZE = 100;
  const ui = { page: 0, search: '', filter: 'all', sort: null, direction: 1 };
  const remembered = new Set(), saveTimers = new Map();
  const $ = id => document.getElementById(id);
  const text = value => value == null ? '' : String(value).replace(/\u0000/g, '');
  const dataset = () => {
    const state = MARQ.Store.state, id = state.app.activeDatasetId;
    return id && state.data[id] || null;
  };
  const status = (message, error) => MARQ.Shell.toast(message, !!error);

  function detectHeader(rows) {
    if (!Array.isArray(rows) || rows.length < 2) return false;
    const first = Array.isArray(rows[0]) ? rows[0] : [];
    const populated = first.map(text).map(value => value.trim()).filter(Boolean);
    if (!populated.length) return false;
    const unique = new Set(populated.map(value => value.toLocaleLowerCase())).size === populated.length;
    const textRatio = populated.filter(value => !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value)).length / populated.length;
    const followingRowsHaveData = rows.slice(1, 6).some(row => (row || []).some(value => text(value).trim()));
    return unique && textRatio >= 0.6 && followingRowsHaveData;
  }

  function fromAOA(rows, meta) {
    meta = meta || {};
    if (!Array.isArray(rows) || !rows.length) throw new Error('The worksheet is empty.');
    let width = 0;
    for (const row of rows) if (Array.isArray(row) && row.length > width) width = row.length;
    if (!width) throw new Error('The worksheet has no columns.');
    const hasHeader = meta.hasHeader !== false;
    const header = hasHeader && Array.isArray(rows[0]) ? rows[0] : [];
    const used = new Set();
    const columns = Array.from({ length: width }, (_, index) => {
      const name = hasHeader ? text(header[index]).trim() || 'Column ' + (index + 1) : 'Column ' + (index + 1);
      let key = 'column_' + (index + 1), suffix = 2;
      while (used.has(key)) key = 'column_' + (index + 1) + '_' + suffix++;
      used.add(key);
      return { key, header: name, index };
    });
    const records = [], occurrences = new Map();
    for (let sourceIndex = hasHeader ? 1 : 0; sourceIndex < rows.length; sourceIndex++) {
      const source = Array.isArray(rows[sourceIndex]) ? rows[sourceIndex] : [];
      const values = columns.map(column => text(source[column.index]));
      if (values.every(value => !value.trim())) continue;
      const fingerprint = JSON.stringify(values), occurrence = (occurrences.get(fingerprint) || 0) + 1;
      occurrences.set(fingerprint, occurrence);
      const fields = {};
      columns.forEach((column, index) => { fields[column.key] = values[index]; });
      records.push({ id: MARQ.Model.uid('rec'), sourceRow: sourceIndex + 1, values: fields, selected: true, excluded: false, duplicate: occurrence > 1 });
    }
    const duplicateCount = [...occurrences.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
    return {
      id: MARQ.Model.uid('ds'), fileName: text(meta.fileName || ''), sheetName: text(meta.sheetName || ''),
      columns, records, totalRecords: records.length, duplicateRows: duplicateCount,
      selectedCount: records.length, excludedCount: 0, importedAt: new Date().toISOString(),
      previewIndex: 0
    };
  }
  function activateDataset(ds) {
    MARQ.Store.commit('import spreadsheet', state => {
      state.data[ds.id] = ds;
      state.project.dataBinding = Object.assign(state.project.dataBinding || {}, { datasetId: ds.id, previewIndex: 0 });
      state.app.activeDatasetId = ds.id;
      state.app.previewIndex = 0;
    });
  }

  function recount(ds) {
    ds.totalRecords = ds.records.length;
    ds.selectedCount = ds.records.filter(record => record.selected && !record.excluded).length;
    ds.excludedCount = ds.records.filter(record => record.excluded).length;
  }
  function persistenceError(error) {
    status('Could not save the spreadsheet on this device: ' + (error && error.message || error), true);
  }
  function saveDataset(ds) {
    if (!MARQ.DatasetStorage) return Promise.reject(new Error('Local spreadsheet storage is unavailable.'));
    if (MARQ.Store.state.app.activeDatasetId === ds.id) ds.previewIndex = previewIndex();
    return MARQ.DatasetStorage.save(ds).then(() => { remembered.add(ds.id); });
  }
  function scheduleDatasetSave(ds) {
    if (!ds || !remembered.has(ds.id)) return;
    clearTimeout(saveTimers.get(ds.id));
    saveTimers.set(ds.id, setTimeout(() => {
      saveTimers.delete(ds.id);
      if (remembered.has(ds.id)) saveDataset(ds).catch(persistenceError);
    }, 350));
  }
  async function setRemembered(ds, shouldRemember) {
    if (!ds) throw new Error('No spreadsheet is currently loaded.');
    clearTimeout(saveTimers.get(ds.id)); saveTimers.delete(ds.id);
    if (shouldRemember) return saveDataset(ds);
    if (remembered.has(ds.id)) await MARQ.DatasetStorage.remove(ds.id);
    remembered.delete(ds.id);
  }
  async function restoreProjectDataset(project) {
    const state = MARQ.Store.state, binding = project.dataBinding || {}, id = binding.datasetId;
    let ds = id && state.data[id] || null, storageError = null;
    if (id) {
      try {
        const saved = await MARQ.DatasetStorage.get(id);
        if (saved) { ds = saved; remembered.add(id); }
      } catch (error) { storageError = error; }
    }
    MARQ.Store.commit('restore spreadsheet', root => {
      root.app.activeDatasetId = ds ? ds.id : null;
      root.app.previewIndex = ds
        ? Math.min(Math.max(0, Number.isInteger(ds.previewIndex) ? ds.previewIndex : Number(binding.previewIndex) || 0), Math.max(0, ds.records.length - 1))
        : 0;
      if (ds) root.data[ds.id] = ds;
    }, 'app');
    return { available: !!ds, missing: !!id && !ds, error: storageError };
  }
  /* ---------- Stage 07A: dynamic data mapping ---------- */
  // Placeholders use the spreadsheet's column HEADER ({{Asset_Number}}); matching is exact first, then case/space-insensitive, then the internal key.
  // Only these element props can be bound: text elements -> 'text' (a template that may mix static text and placeholders), barcodes/QR -> 'value'.
  const BOUND = { text: 'text', barcode: 'value', qr: 'value' };
  const TOKEN = /\{\{\s*([^}]+?)\s*\}\}/g, has = (o, k) => Object.prototype.hasOwnProperty.call(o, k), norm = v => String(v).trim().toLocaleLowerCase();
  const active = () => {
    const s = MARQ.Store && MARQ.Store.state; if (!s) return null;
    const id = s.app.activeDatasetId || (s.project.dataBinding && s.project.dataBinding.datasetId);
    return id && s.data[id] || null;
  };
  const columns = () => { const ds = active(); return ds ? [...new Set(ds.columns.map(column => column.header))] : []; };
  const signature = () => { const ds = active(); return ds ? ds.id + ':' + ds.columns.length : ''; };
  const tokens = template => { const out = []; String(template == null ? '' : template).replace(TOKEN, (_, name) => { if (!out.includes(name)) out.push(name); return ''; }); return out; };
  // The record being previewed on the canvas: the dataset's records[app.previewIndex], decorated so placeholders resolve by header.
  let memo = null; const lowerCache = new WeakMap(); // header lookup tables are built once per dataset column list, not per record
  // Stage 08: the decorated, read-only view of ANY record (the preview and the bulk generator share it); never mutates the dataset.
  function recordView(index, ds) {
    ds = ds || active(); if (!ds || !Array.isArray(ds.records) || !ds.records.length) return null;
    index = Math.min(Math.max(0, index | 0), ds.records.length - 1);
    const record = ds.records[index];
    if (memo && memo.record === record && memo.columns === ds.columns) return memo.view;
    let lower = lowerCache.get(ds.columns);
    if (!lower) { lower = Object.create(null); ds.columns.forEach(column => { if (!has(lower, norm(column.header))) lower[norm(column.header)] = column.header; }); lowerCache.set(ds.columns, lower); }
    const byHeader = Object.create(null);
    ds.columns.forEach(column => { if (!has(byHeader, column.header)) byHeader[column.header] = record.values[column.key]; });
    const view = Object.assign({}, record, { byHeader, lower, index, count: ds.records.length });
    memo = { record, columns: ds.columns, view }; return view;
  }
  const previewRecord = () => recordView(MARQ.Store.state.app.previewIndex);
  function lookup(record, name) { // -> { found, value }
    if (!record) return { found: false };
    const by = record.byHeader;
    if (by) {
      if (has(by, name)) return { found: true, value: by[name] };
      const header = record.lower && record.lower[norm(name)]; if (header !== undefined) return { found: true, value: by[header] };
    }
    const values = record.values || {};
    return has(values, name) ? { found: true, value: values[name] } : { found: false };
  }
  // -> { text, missing[], empty[] }. Unknown columns (or no record at all) keep their {{placeholder}} unless opts.blank; empty cells give ''.
  function resolveTemplate(template, record, opts) {
    const missing = [], empty = [];
    const text = String(template == null ? '' : template).replace(TOKEN, (whole, name) => {
      const hit = lookup(record, name);
      if (!hit.found) { if (!missing.includes(name)) missing.push(name); return opts && opts.blank ? '' : whole; }
      const value = hit.value == null ? '' : String(hit.value);
      if (!value.trim() && !empty.includes(name)) empty.push(name);
      return value;
    });
    return { text, missing, empty };
  }
  const resolve = (template, record) => resolveTemplate(template, record, { blank: true }).text;
  // Per-record props; never mutates the element. A bound barcode/QR that cannot get a value carries props._bindingIssue for its drawer.
  function resolveProps(element, record) {
    const props = Object.assign({}, element.props), bindings = element.bindings || {};
    for (const key in bindings) {
      if (typeof bindings[key] !== 'string') continue;
      const result = resolveTemplate(bindings[key], record, { blank: element.type !== 'text' });
      props[key] = result.text;
      if (BOUND[element.type] === 'value' && key === 'value') {
        const issue = !bindings[key].trim() ? 'No spreadsheet column is selected.' : !record ? 'No spreadsheet record is available.'
          : result.missing.length ? 'Column “' + result.missing[0] + '” was not found in the spreadsheet.' : !result.text.trim() ? 'Column “' + tokens(bindings[key])[0] + '” is empty for this record.' : '';
        if (issue) props._bindingIssue = issue;
      }
    }
    return props;
  }
  // What the properties panel tells the user about a bound element: { preview, issues[] } or null for static elements.
  function diagnose(element) {
    const prop = BOUND[element.type], template = prop && element.bindings && element.bindings[prop];
    if (typeof template !== 'string') return null;
    const ds = active(), record = previewRecord(), issues = [];
    if (!ds) issues.push('No spreadsheet is loaded. This project needs its original spreadsheet re-imported to show real values.');
    else if (!record) issues.push('The imported spreadsheet has no records to preview.');
    else {
      const result = resolveTemplate(template, record);
      result.missing.forEach(name => issues.push('Column “' + name + '” was not found in the imported spreadsheet.'));
      result.empty.forEach(name => issues.push('Column “' + name + '” is empty for the previewed record.'));
    }
    if (!tokens(template).length && element.type !== 'text') issues.push('Choose a spreadsheet column for this barcode.');
    const props = resolveProps(element, record);
    if (element.type === 'barcode' && record && !props._bindingIssue) { const error = MARQ.Barcodes.validate(props.format, props.value); if (error) issues.push('Barcode cannot use “' + props.value + '”: ' + error); }
    const where = record ? 'Record ' + (record.index + 1) + ' of ' + record.count + ': ' : 'Preview: ';
    return { preview: where + (props[prop] === '' ? '(empty)' : '“' + props[prop] + '”'), issues };
  }
  // Preview navigation remains outside undo/modified history; only its recovery index is saved with the project and any remembered dataset.
  const recordCount = () => { const ds = active(); return ds && Array.isArray(ds.records) ? ds.records.length : 0; };
  const previewIndex = () => { const n = recordCount(); return n ? Math.min(Math.max(0, MARQ.Store.state.app.previewIndex | 0), n - 1) : 0; };
  function setPreviewIndex(index) { // -> the effective (clamped) index; no commit when nothing changes
    const n = recordCount(), next = n ? Math.min(Math.max(0, Math.trunc(Number(index)) || 0), n - 1) : 0;
    if ((MARQ.Store.state.app.previewIndex | 0) !== next) {
      MARQ.Store.commit('preview record', s => {
        s.app.previewIndex = next;
        const ds = active(); if (ds) ds.previewIndex = next;
        if (s.project.dataBinding) s.project.dataBinding.previewIndex = next;
      }, 'app');
      if (MARQ.Storage) MARQ.Storage.scheduleAutosave();
    }
    return next;
  }
  const stepPreview = delta => setPreviewIndex(previewIndex() + delta);
  MARQ.Data = Object.assign(MARQ.Data || {}, { fromAOA, detectHeader, resolve, resolveProps, recount, excelStatus, BOUND, active, columns, signature, tokens, previewRecord, recordView, resolveTemplate, diagnose, setPreviewIndex, stepPreview, previewIndex, recordCount, restoreProjectDataset });

  function workbookRows(workbook, name) {
    return XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', raw: false, blankrows: true });
  }
  function parseCsv(source) {
    const input = String(source || '').replace(/^\uFEFF/, '');
    const rows = [], row = [];
    let value = '', quoted = false;
    for (let i = 0; i < input.length; i++) {
      const character = input[i];
      if (quoted) {
        if (character === '"' && input[i + 1] === '"') { value += '"'; i++; }
        else if (character === '"') quoted = false;
        else value += character;
      } else if (character === '"' && value === '') quoted = true;
      else if (character === ',') { row.push(value); value = ''; }
      else if (character === '\r' || character === '\n') {
        row.push(value); value = '';
        if (row.some(cell => cell.trim())) rows.push(row.slice());
        row.length = 0;
        if (character === '\r' && input[i + 1] === '\n') i++;
      } else value += character;
    }
    if (quoted) throw new Error('The CSV file ends inside a quoted field.');
    row.push(value);
    if (row.some(cell => cell.trim())) rows.push(row);
    return rows;
  }
  async function completeImport(ds, remember, description) {
    activateDataset(ds);
    ui.page = 0; ui.search = ''; ui.filter = 'all'; ui.sort = null; ui.direction = 1;
    $('modal').close();
    let note = ' It will only remain available for this session.', failed = false;
    if (remember) {
      try { await setRemembered(ds, true); note = ' Remembered on this device.'; }
      catch (error) { failed = true; note = ' Could not remember this spreadsheet: ' + (error.message || error); }
    }
    showPreview();
    status('Imported ' + ds.totalRecords + ' records from ' + description + '.' + note, failed);
  }
  function importCsv(file) {
    const reader = new FileReader();
    reader.onerror = () => status('Could not read the selected CSV file.', true);
    reader.onload = () => {
      try {
        const rows = parseCsv(reader.result);
        const ds = fromAOA(rows, { fileName: file.name, sheetName: 'CSV', hasHeader: detectHeader(rows) });
        if (!ds.totalRecords) throw new Error('No non-empty records were found.');
        showImportConsent(ds, file.name);
      } catch (error) { status('Spreadsheet import failed: ' + (error.message || error), true); }
    };
    reader.readAsText(file);
  }
  function showImportConsent(ds, description) {
    const dialog = $('modal'), body = $('modal-body');
    $('modal-title').textContent = 'Remember spreadsheet?'; body.textContent = '';
    const note = document.createElement('p'); note.className = 'note';
    note.textContent = 'By default this spreadsheet stays in memory for this session only. Marq never uploads it. Remembering it saves its contents locally in this browser on this device so this project can restore it later.';
    body.appendChild(note);
    const label = document.createElement('label'); label.className = 'chk stage06-header';
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox';
    label.append(checkbox, document.createTextNode('Remember this spreadsheet on this device'));
    body.appendChild(label);
    const actions = document.createElement('div'); actions.className = 'stage06-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'chip act'; cancel.textContent = 'Cancel'; cancel.onclick = () => dialog.close();
    const submit = document.createElement('button'); submit.type = 'button'; submit.className = 'chip act'; submit.textContent = 'Import CSV';
    submit.onclick = () => completeImport(ds, checkbox.checked, description).catch(error => status('Import failed: ' + (error.message || error), true));
    actions.append(cancel, submit); body.appendChild(actions); dialog.showModal();
  }
  /* ---------- Stage 16: SheetJS availability ---------- */
  // SheetJS is the local file vendor/xlsx.full.min.js (loaded by a classic <script> before this file; there is deliberately no CDN fallback).
  // Versions below 0.20.2 have published security advisories, so an older bundle still works but is flagged.
  const MIN_SHEETJS = [0, 20, 2];
  function excelStatus() {
    const x = window.XLSX;
    if (!x) return { ok: false, reason: window.MARQ_XLSX_LOAD_ERROR ? 'missing' : 'not-loaded', version: '' };
    if (typeof x.read !== 'function' || !x.utils || typeof x.utils.sheet_to_json !== 'function') return { ok: false, reason: 'invalid', version: String(x.version || '') };
    const version = String(x.version || ''), p = version.split('.').map(n => parseInt(n, 10) || 0);
    const outdated = !!version && (p[0] < MIN_SHEETJS[0] || (p[0] === MIN_SHEETJS[0] && (p[1] < MIN_SHEETJS[1] || (p[1] === MIN_SHEETJS[1] && p[2] < MIN_SHEETJS[2]))));
    return { ok: true, reason: '', version, outdated };
  }
  const EXCEL_REASON = {
    missing: 'The file vendor/xlsx.full.min.js was not found next to index.html.',
    'not-loaded': 'The SheetJS library did not load (vendor/xlsx.full.min.js is missing, empty or not a valid script).',
    invalid: 'vendor/xlsx.full.min.js loaded but does not look like the SheetJS library (the XLSX.read / XLSX.utils API is missing). It may be a partial or wrong download.'
  };
  // A clear, persistent explanation (a toast disappears too quickly for instructions). CSV import is unaffected.
  function showExcelUnavailable(file, st) {
    const dialog = $('modal'), title = $('modal-title'), body = $('modal-body');
    if (!dialog || !title || !body) return status('Excel import is unavailable: vendor/xlsx.full.min.js is missing. CSV files still work.', true);
    title.textContent = 'Excel import is unavailable'; body.textContent = '';
    const para = (cls, content) => { const p = document.createElement('p'); if (cls) p.className = cls; if (typeof content === 'string') p.textContent = content; else p.append(...content); body.appendChild(p); return p; };
    const code = t => { const c = document.createElement('code'); c.textContent = t; return c; };
    para('', ['“' + (file && file.name || 'This file') + '” is an Excel workbook (.xlsx / .xls), and Marq reads those with the SheetJS library. ' + (EXCEL_REASON[st.reason] || EXCEL_REASON['not-loaded'])]);
    para('note', 'Nothing was imported and your project is unchanged. CSV files (.csv) can still be imported without SheetJS, so you can also export the sheet as CSV from Excel.');
    para('', ['To enable Excel import, save the official SheetJS file as ', code('vendor/xlsx.full.min.js'), ' (download steps are in ', code('vendor/README.md'), ') and reload this page. Marq then works fully offline.']);
    const actions = document.createElement('div'); actions.className = 'stage06-actions';
    const close = document.createElement('button'); close.type = 'button'; close.className = 'chip act'; close.textContent = 'Close'; close.onclick = () => dialog.close();
    actions.appendChild(close); body.appendChild(actions); dialog.showModal();
  }
  function importFile(file) {
    const st = excelStatus();
    if (!st.ok) {
      if (/\.csv$/i.test(file.name) || file.type === 'text/csv') return importCsv(file); // CSV never needs SheetJS
      return showExcelUnavailable(file, st);
    }
    const isCsv = /\.csv$/i.test(file.name) || file.type === 'text/csv';
    const reader = new FileReader();
    reader.onerror = () => status('Could not read the selected spreadsheet.', true);
    reader.onload = event => {
      try {
        // codepage 65001 = UTF-8 for CSV bytes (accents, symbols); it is ignored for real .xlsx/.xls workbooks, which carry their own encoding
        const options = { type: 'array', raw: false, cellDates: true, dense: true };
        if (isCsv) options.codepage = 65001;
        const workbook = XLSX.read(event.target.result, options);
        if (!workbook.SheetNames || !workbook.SheetNames.length) throw new Error('No worksheets found.');
        showWorksheetDialog(file, workbook);
      } catch (error) {
        const message = String(error && error.message || error);
        if (/password|encrypt/i.test(message)) status('This workbook is password-protected. Remove the password in Excel and try again.', true);
        else status('Spreadsheet import failed: ' + message + ' The file may be damaged or not a real ' + (isCsv ? 'CSV' : 'Excel') + ' file.', true);
      }
    };
    reader.readAsArrayBuffer(file); // The uploaded file is read only and never modified.
  }

  function showWorksheetDialog(file, workbook) {
    const dialog = $('modal'), title = $('modal-title'), body = $('modal-body');
    title.textContent = 'Import spreadsheet'; body.textContent = '';
    const intro = document.createElement('p'); intro.className = 'note';
    intro.textContent = file.name + ' · Choose a worksheet and confirm header detection. Spreadsheet contents stay in memory unless you explicitly choose to remember them on this device; Marq never uploads them.'; body.appendChild(intro);
    const controls = document.createElement('div'); controls.className = 'stage06-controls';
    const sheetLabel = document.createElement('label'); sheetLabel.className = 'fld'; sheetLabel.appendChild(document.createTextNode('Worksheet'));
    const sheetSelect = document.createElement('select'); workbook.SheetNames.forEach(name => sheetSelect.add(new Option(name, name)));
    sheetLabel.appendChild(sheetSelect); controls.appendChild(sheetLabel);
    const headerLabel = document.createElement('label'); headerLabel.className = 'chk stage06-header';
    const headerToggle = document.createElement('input'); headerToggle.type = 'checkbox';
    headerLabel.append(headerToggle, document.createTextNode('First row contains column names')); controls.appendChild(headerLabel); body.appendChild(controls);
    const rememberLabel = document.createElement('label'); rememberLabel.className = 'chk stage06-header';
    const rememberToggle = document.createElement('input'); rememberToggle.type = 'checkbox';
    rememberLabel.append(rememberToggle, document.createTextNode('Remember this spreadsheet on this device (off by default)')); body.appendChild(rememberLabel);
    const sample = document.createElement('div'); sample.className = 'stage06-sample'; body.appendChild(sample);
    function updateSample(detect) {
      const aoa = workbookRows(workbook, sheetSelect.value);
      if (detect) headerToggle.checked = detectHeader(aoa);
      sample.textContent = '';
      if (!aoa.length) { sample.textContent = 'This worksheet is empty.'; return; }
      const table = document.createElement('table'); table.className = 'stage06-table';
      aoa.slice(0, 6).forEach(row => {
        const tr = document.createElement('tr');
        (row || []).slice(0, 10).forEach(value => { const td = document.createElement('td'); td.textContent = text(value); tr.appendChild(td); });
        table.appendChild(tr);
      });
      sample.appendChild(table);
    }
    sheetSelect.addEventListener('change', () => updateSample(true)); updateSample(true);
    const actions = document.createElement('div'); actions.className = 'stage06-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'chip act'; cancel.textContent = 'Cancel'; cancel.onclick = () => dialog.close();
    const submit = document.createElement('button'); submit.type = 'button'; submit.className = 'chip act'; submit.textContent = 'Import worksheet';
    submit.onclick = () => {
      try {
        const name = sheetSelect.value;
        const ds = fromAOA(workbookRows(workbook, name), { fileName: file.name, sheetName: name, hasHeader: headerToggle.checked });
        if (!ds.totalRecords) throw new Error('No non-empty records were found.');
        completeImport(ds, rememberToggle.checked, name).catch(error => status('Import failed: ' + (error.message || error), true));
      } catch (error) { status('Import failed: ' + (error.message || error), true); }
    };
    actions.append(cancel, submit); body.appendChild(actions); dialog.showModal();
  }

  function filteredRecords(ds) {
    let rows = ds.records.map((record, index) => ({ record, index }));
    const query = ui.search.trim().toLocaleLowerCase();
    if (query) rows = rows.filter(({ record }) => ds.columns.some(column => String(record.values[column.key] || '').toLocaleLowerCase().includes(query)));
    if (ui.filter === 'selected') rows = rows.filter(({ record }) => record.selected && !record.excluded);
    else if (ui.filter === 'unselected') rows = rows.filter(({ record }) => !record.selected && !record.excluded);
    else if (ui.filter === 'excluded') rows = rows.filter(({ record }) => record.excluded);
    if (ui.sort) {
      const column = ds.columns.find(item => item.key === ui.sort);
      if (column) rows.sort((a, b) => String(a.record.values[column.key] || '').localeCompare(String(b.record.values[column.key] || ''), undefined, { numeric: true, sensitivity: 'base' }) * ui.direction || a.index - b.index);
    }
    return rows;
  }

  function updateRecords(label, mutate) {
    const state = MARQ.Store.state, id = state.app.activeDatasetId;
    if (!id || !state.data[id]) return;
    MARQ.Store.commit(label, root => { mutate(root.data[id]); recount(root.data[id]); }, 'data');
    if ($('stage06-table-wrap')) renderTable(dataset());
  }

  function renderTable(ds) {
    const host = $('stage06-table-wrap'), summary = $('stage06-summary'), paging = $('stage06-paging');
    if (!host || !summary || !paging || !ds) return;
    const filtered = filteredRecords(ds), pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    ui.page = Math.min(ui.page, pageCount - 1);
    const visible = filtered.slice(ui.page * PAGE_SIZE, (ui.page + 1) * PAGE_SIZE);
    summary.textContent = ds.fileName + ' · ' + ds.sheetName + ' · ' + ds.totalRecords + ' imported · ' + ds.selectedCount + ' selected · ' + ds.excludedCount + ' excluded' + (ds.duplicateRows ? ' · ' + ds.duplicateRows + ' duplicate rows retained' : '');
    host.textContent = '';
    const table = document.createElement('table'); table.className = 'stage06-table';
    const thead = document.createElement('thead'), headRow = document.createElement('tr');
    const selectTh = document.createElement('th'), selectVisible = document.createElement('input'); selectVisible.type = 'checkbox'; selectVisible.title = 'Select visible records';
    selectVisible.checked = visible.length > 0 && visible.every(item => item.record.selected && !item.record.excluded);
    selectVisible.onchange = () => updateRecords('select visible records', data => visible.forEach(item => { const record = data.records[item.index]; record.selected = selectVisible.checked; if (selectVisible.checked) record.excluded = false; }));
    selectTh.appendChild(selectVisible); headRow.appendChild(selectTh);
    const excludeTh = document.createElement('th'); excludeTh.textContent = 'Exclude'; headRow.appendChild(excludeTh);
    ds.columns.forEach(column => {
      const th = document.createElement('th'), button = document.createElement('button'); button.type = 'button'; button.className = 'stage06-sort';
      button.textContent = column.header + (ui.sort === column.key ? (ui.direction > 0 ? ' ▲' : ' ▼') : '');
      button.onclick = () => { if (ui.sort === column.key) ui.direction *= -1; else { ui.sort = column.key; ui.direction = 1; } renderTable(ds); };
      th.appendChild(button); headRow.appendChild(th);
    });
    thead.appendChild(headRow); table.appendChild(thead);
    const tbody = document.createElement('tbody');
    visible.forEach(({ record, index }) => {
      const tr = document.createElement('tr'); if (record.excluded) tr.className = 'stage06-excluded';
      const selectTd = document.createElement('td'), selected = document.createElement('input'); selected.type = 'checkbox'; selected.checked = record.selected && !record.excluded;
      selected.setAttribute('aria-label', 'Select record ' + (index + 1));
      selected.onchange = () => updateRecords('select record', data => { const row = data.records[index]; row.selected = selected.checked; if (selected.checked) row.excluded = false; });
      selectTd.appendChild(selected); tr.appendChild(selectTd);
      const excludeTd = document.createElement('td'), excluded = document.createElement('input'); excluded.type = 'checkbox'; excluded.checked = record.excluded;
      excluded.setAttribute('aria-label', 'Exclude record ' + (index + 1));
      excluded.onchange = () => updateRecords('exclude record', data => { const row = data.records[index]; row.excluded = excluded.checked; if (excluded.checked) row.selected = false; });
      excludeTd.appendChild(excluded); tr.appendChild(excludeTd);
      ds.columns.forEach(column => { const td = document.createElement('td'); td.textContent = record.values[column.key] == null ? '' : String(record.values[column.key]); if (record.duplicate) td.title = 'Duplicate row retained from the source file'; tr.appendChild(td); });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody); host.appendChild(table);
    paging.textContent = '';
    const previous = document.createElement('button'); previous.type = 'button'; previous.className = 'chip act'; previous.textContent = 'Previous'; previous.disabled = ui.page === 0;
    previous.onclick = () => { ui.page--; renderTable(ds); };
    const pageText = document.createElement('span'); pageText.textContent = 'Page ' + (ui.page + 1) + ' of ' + pageCount + ' · ' + filtered.length + ' matching records';
    const next = document.createElement('button'); next.type = 'button'; next.className = 'chip act'; next.textContent = 'Next'; next.disabled = ui.page >= pageCount - 1;
    next.onclick = () => { ui.page++; renderTable(ds); };
    paging.append(previous, pageText, next);
  }

  function showPreview() {
    const dialog = $('modal'), title = $('modal-title'), body = $('modal-body'), ds = dataset();
    if (!dialog || !title || !body) return;
    title.textContent = 'Data Preview'; body.textContent = '';
    if (!ds) {
      const empty = document.createElement('div'); empty.className = 'empty';
      empty.textContent = MARQ.Store.state.project.dataBinding && MARQ.Store.state.project.dataBinding.datasetId
        ? 'This project requires its original spreadsheet, but it is not available on this device. Re-import the original spreadsheet to restore previews and generate labels.'
        : 'Import an XLSX, XLS, or CSV spreadsheet to preview its records.';
      body.appendChild(empty);
      renderSavedDatasets(body);
      dialog.showModal(); return;
    }
    const toolbar = document.createElement('div'); toolbar.className = 'stage06-toolbar';
    const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Search records…'; search.setAttribute('aria-label', 'Search records'); search.value = ui.search;
    search.oninput = () => { ui.search = search.value; ui.page = 0; renderTable(ds); };
    const filter = document.createElement('select'); filter.setAttribute('aria-label', 'Filter records');
    [['all', 'All records'], ['selected', 'Selected'], ['unselected', 'Not selected'], ['excluded', 'Excluded']].forEach(([value, label]) => filter.add(new Option(label, value)));
    filter.value = ui.filter; filter.onchange = () => { ui.filter = filter.value; ui.page = 0; renderTable(ds); };
    const action = (label, callback) => { const button = document.createElement('button'); button.type = 'button'; button.className = 'chip act'; button.textContent = label; button.onclick = callback; return button; };
    toolbar.append(search, filter,
      action('Select all records', () => updateRecords('select all records', data => data.records.forEach(record => { if (!record.excluded) record.selected = true; }))),
      action('Clear selection', () => updateRecords('clear selection', data => data.records.forEach(record => { record.selected = false; }))),
      action('Exclude selected', () => updateRecords('exclude selected records', data => data.records.forEach(record => { if (record.selected) { record.selected = false; record.excluded = true; } }))),
      action('Include all', () => updateRecords('include all records', data => data.records.forEach(record => { record.excluded = false; }))));
    body.appendChild(toolbar);
    const persistence = document.createElement('div'); persistence.className = 'stage06-persistence';
    const rememberLabel = document.createElement('label'); rememberLabel.className = 'chk';
    const rememberToggle = document.createElement('input'); rememberToggle.type = 'checkbox'; rememberToggle.checked = remembered.has(ds.id);
    rememberLabel.append(rememberToggle, document.createTextNode('Remember this spreadsheet on this device'));
    const privacy = document.createElement('p'); privacy.className = 'note';
    privacy.textContent = remembered.has(ds.id)
      ? 'This spreadsheet is stored only in this browser on this device. It is not included in project exports or uploaded.'
      : 'Off by default: this spreadsheet is only in memory and will need to be re-imported after reopening. Marq never uploads it.';
    rememberToggle.onchange = async () => {
      rememberToggle.disabled = true;
      try {
        await setRemembered(ds, rememberToggle.checked);
        privacy.textContent = rememberToggle.checked
          ? 'This spreadsheet is stored only in this browser on this device. It is not included in project exports or uploaded.'
          : 'Off by default: this spreadsheet is only in memory and will need to be re-imported after reopening. Marq never uploads it.';
        status(rememberToggle.checked ? 'Spreadsheet remembered locally on this device.' : 'Local spreadsheet copy removed.');
      } catch (error) {
        rememberToggle.checked = remembered.has(ds.id);
        status('Could not update local spreadsheet storage: ' + (error.message || error), true);
      } finally { rememberToggle.disabled = false; }
    };
    persistence.append(rememberLabel, privacy); body.appendChild(persistence);
    renderSavedDatasets(body, ds.id);
    const summary = document.createElement('div'); summary.id = 'stage06-summary'; summary.className = 'stage06-summary'; body.appendChild(summary);
    const tableHost = document.createElement('div'); tableHost.id = 'stage06-table-wrap'; tableHost.className = 'stage06-table-wrap'; body.appendChild(tableHost);
    const paging = document.createElement('div'); paging.id = 'stage06-paging'; paging.className = 'stage06-paging'; body.appendChild(paging);
    renderTable(ds); dialog.showModal();
  }

  function renderSavedDatasets(body, activeId) {
    const section = document.createElement('section'); section.className = 'stage06-saved';
    const heading = document.createElement('strong'); heading.textContent = 'Saved spreadsheets on this device';
    section.appendChild(heading);
    const list = document.createElement('div'); list.className = 'stage06-saved-list';
    section.appendChild(list); body.appendChild(section);
    MARQ.DatasetStorage.list().then(items => {
      list.textContent = '';
      if (!items.length) { list.appendChild(document.createTextNode('None')); return; }
      items.forEach(item => {
        const row = document.createElement('div'); row.className = 'stage06-saved-item';
        const info = document.createElement('span');
        info.textContent = item.fileName + (item.sheetName ? ' · ' + item.sheetName : '') + ' · ' + item.recordCount + ' records';
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'chip act'; remove.textContent = 'Remove';
        remove.onclick = async () => {
          remove.disabled = true;
          try {
            clearTimeout(saveTimers.get(item.id)); saveTimers.delete(item.id);
            await MARQ.DatasetStorage.remove(item.id);
            remembered.delete(item.id);
            if (item.id === activeId) {
              const toggle = body.querySelector('.stage06-persistence input[type=checkbox]');
              if (toggle) toggle.checked = false;
              const note = body.querySelector('.stage06-persistence .note');
              if (note) note.textContent = 'Off by default: this spreadsheet is only in memory and will need to be re-imported after reopening. Marq never uploads it.';
            }
            row.remove();
            if (!list.children.length) list.textContent = 'None';
            status('Removed the locally saved spreadsheet.');
          } catch (error) {
            remove.disabled = false;
            status('Could not remove the saved spreadsheet: ' + (error.message || error), true);
          }
        };
        row.append(info, remove); list.appendChild(row);
      });
    }).catch(error => {
      list.textContent = 'Could not list locally saved spreadsheets: ' + (error.message || error);
    });
  }

  function init() {
    const fileInput = $('file-excel');
    if (fileInput) fileInput.onchange = event => { const file = event.target.files && event.target.files[0]; event.target.value = ''; if (file) importFile(file); };
    if ($('btn-excel') && fileInput) $('btn-excel').onclick = () => fileInput.click();
    if ($('btn-data')) $('btn-data').onclick = showPreview;
    MARQ.Bus.on('state:changed', () => { const current = dataset(); if (current && $('stage06-table-wrap')) renderTable(current); });
    MARQ.Bus.on('data:changed', () => scheduleDatasetSave(dataset()));
    MARQ.Bus.on('app:changed', event => {
      if (event && event.label === 'preview record') scheduleDatasetSave(dataset());
    });
  }

  MARQ.Data = Object.assign(MARQ.Data || {}, { fromAOA, detectHeader, resolve, resolveProps, recount });
  MARQ.Stage06 = { init, showPreview, importFile, parseCsv };
})(window.MARQ = window.MARQ || {});
