(function (MARQ) {
  'use strict';
  // Reuses the shared template + Renderer for artwork, and Generator.scope() for which records print.
  const $ = id => document.getElementById(id);
  const S = () => MARQ.Store.state;
  const P = () => MARQ.PrintPlanner;
  const LS = () => MARQ.LabelSpec;
  const U = () => MARQ.Units;
  const CALIBRATION_KEY = 'marq.printCalibration.v1';
  const JOB_PRESETS_KEY = 'marq.printJobPresets.v1';
  const DEFAULT_PROFILE = 'Default printer';
  const CAL_MIN_SCALE = 0.5, CAL_MAX_SCALE = 1.5, CAL_MAX_OFFSET = 100;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ui = {
    open: false, page: 0, raf: 0, last: null, printing: false,
    jobPresets: [], jobPreset: '', recordSearch: '', recordPage: 0,
    calibration: { profile: DEFAULT_PROFILE, profiles: Object.assign(Object.create(null), { [DEFAULT_PROFILE]: { scale: 1, offsetX: 0, offsetY: 0 } }) }
  };

  const unit = () => S().app.unit;
  // Print dialog shows the stored value, not a 2-decimal approximation (66.675 mm must not read 66.68): up to 4 decimals, zeros trimmed.
  const shown = mm => Math.round(U().fromMM(mm, unit()) * 1e4) / 1e4;
  const exact = mm => shown(mm) + ' ' + unit();
  const range = (lo, hi) => U().format(lo, unit()) + ' and ' + U().format(hi, unit());

  function toast(msg, err) { if (MARQ.Shell && MARQ.Shell.toast) MARQ.Shell.toast(msg, err); }
  function loadJobPresets() {
    try {
      const raw = window.localStorage.getItem(JOB_PRESETS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved) || saved.some(item => !item || typeof item.name !== 'string' || !item.name.trim() || !item.page || typeof item.page !== 'object'))
        throw new Error('Stored print presets are invalid.');
      ui.jobPresets = saved.map(item => ({ name: item.name.trim().slice(0, 60), page: P().normalize(JSON.parse(JSON.stringify(item.page))) }));
    } catch (error) {
      console.error(error);
      toast('Could not load saved print presets: ' + (error && error.message || error), true);
    }
  }
  function saveJobPresets() {
    try { window.localStorage.setItem(JOB_PRESETS_KEY, JSON.stringify(ui.jobPresets)); }
    catch (error) {
      console.error(error);
      toast('Could not save print presets: ' + (error && error.message || error), true);
      return false;
    }
    return true;
  }
  function syncJobPresets() {
    const select = $('pc-job-preset');
    if (!select) return;
    select.textContent = '';
    select.add(new Option('— choose a preset —', ''));
    ui.jobPresets.forEach(item => select.add(new Option(item.name, item.name)));
    select.value = ui.jobPresets.some(item => item.name === ui.jobPreset) ? ui.jobPreset : '';
  }
  function saveJobPreset() {
    const input = $('pc-job-name'), name = input.value.trim().slice(0, 60);
    if (!name) { toast('Enter a name for this print preset.', true); input.focus(); return; }
    const page = JSON.parse(JSON.stringify(S().project.page)), existing = ui.jobPresets.findIndex(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    const item = { name, page: P().normalize(page) };
    const previous = ui.jobPresets.slice();
    if (existing < 0) ui.jobPresets.push(item); else ui.jobPresets[existing] = item;
    if (!saveJobPresets()) { ui.jobPresets = previous; return; }
    ui.jobPreset = name; input.value = ''; syncJobPresets();
    toast('Print preset saved on this device.');
  }
  function applyJobPreset() {
    const item = ui.jobPresets.find(x => x.name === $('pc-job-preset').value);
    if (!item) { toast('Choose a saved print preset first.', true); return; }
    const page = P().normalize(JSON.parse(JSON.stringify(item.page)));
    commit('apply print preset', state => { state.project.page = page; });
    ui.page = 0; ui.jobPreset = item.name;
  }
  function deleteJobPreset() {
    const name = $('pc-job-preset').value;
    if (!name) { toast('Choose a saved print preset first.', true); return; }
    ui.jobPresets = ui.jobPresets.filter(item => item.name !== name);
    if (!saveJobPresets()) { loadJobPresets(); syncJobPresets(); return; }
    ui.jobPreset = ''; syncJobPresets(); toast('Print preset removed from this device.');
  }
  function reject(input, msg) {
    toast(msg, true);
    const f = input && input.closest && input.closest('.fld');
    if (f) { f.classList.add('err'); setTimeout(() => f.classList.remove('err'), 1600); }
    sync(true);
  }

  function commit(label, fn) { MARQ.Store.commit(label, fn); }
  function dataset() { return MARQ.Data && MARQ.Data.active ? MARQ.Data.active() : null; }
  function indices() {
    const ds = dataset(), page = S().project.page;
    if (!ds || !ds.records.length) return [null];
    const mode = page.scope === 'selected' ? 'selected' : 'all';
    return MARQ.Generator.scope(ds, mode);
  }

  function fld(lbl, id, onSet, extra) {
    const w = mk('label', 'fld' + (extra && extra.full ? ' full' : ''), lbl), i = mk('input');
    i.type = 'text'; i.id = id; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.spellcheck = false;
    i.onchange = e => onSet(U().parse(e.target.value, unit()), e.target);
    w.append(i); return w;
  }
  function sel(lbl, id, opts, onSet, extra) {
    const w = mk('label', 'fld' + (extra && extra.full ? ' full' : ''), lbl), s = mk('select');
    s.id = id; opts.forEach(([v, t]) => s.add(new Option(t, v))); s.onchange = e => onSet(e.target.value);
    w.append(s); return w;
  }
  function seg(lbl, id, items, onPick) {
    const w = mk('div', 'fld full', lbl), g = mk('div', 'seg'); g.id = id;
    items.forEach(([v, t]) => { const b = mk('button', 'chip', t); b.type = 'button'; b.dataset.v = v; b.onclick = () => onPick(v); g.append(b); });
    w.append(g); return w;
  }

  function setPaper(size) {
    commit('paper', s => { P().setPaper(s.project.page, size); });
  }
  function setCustom(axis, mm, input) {
    const err = P().validateSize(mm);
    if (err) return reject(input, 'Enter a size between ' + range(err.min, err.max));
    commit('paper size', s => {
      const p = s.project.page;
      P().setCustomSize(p, axis === 'width' ? mm : p.width, axis === 'height' ? mm : p.height);
    });
  }
  function setPageOrient(o) { commit('page orientation', s => { P().setOrientation(s.project.page, o); }); }
  function setPageMargin(side, mm, input) {
    const err = P().validateNonNeg(mm);
    if (err) return reject(input, 'Margin must be between ' + range(0, err.max));
    commit('page margin', s => { P().setMargin(s.project.page, side, mm); });
  }
  function setGap(axis, mm, input) {
    const err = P().validateNonNeg(mm);
    if (err) return reject(input, 'Gap must be between ' + range(0, err.max));
    commit('label gap', s => { P().setGap(s.project.page, axis, mm); });
  }
  function setGrid(which, raw, input) {
    if (raw === 'auto' || raw === '') { commit('labels per page', s => { which === 'columns' ? P().setColumns(s.project.page, 'auto') : P().setRows(s.project.page, 'auto'); }); return; }
    const n = Math.trunc(Number(raw));
    const err = P().validateGrid(n);
    if (err) return reject(input, 'Enter auto, or a whole number between ' + err.min + ' and ' + err.max);
    commit('labels per page', s => { which === 'columns' ? P().setColumns(s.project.page, n) : P().setRows(s.project.page, n); });
  }
  function setAlign(axis, v) { commit('print align', s => { P().setAlign(s.project.page, axis, v); }); }
  function setLayout(mode) { commit('print layout', s => { P().setLayout(s.project.page, mode, s.project.label); }); }
  function setScale(v, input) {
    const err = P().validateScale(v);
    if (err) return reject(input, 'Print scale must be between ' + Math.round(err.min * 100) + '% and ' + Math.round(err.max * 100) + '%');
    commit('print scale', s => { P().setScale(s.project.page, v); });
  }
  function setCopies(raw, input) {
    const err = P().validateCopies(raw);
    if (err) return reject(input, 'Copies must be a whole number between ' + err.min + ' and ' + err.max);
    commit('print copies', s => { P().setCopies(s.project.page, raw); });
  }
  function setScope(v) { commit('print scope', s => { P().setScope(s.project.page, v); }); }
  const RECORD_PAGE_SIZE = 100;
  function recordSelectionChanged(label, mutate) {
    const ds = dataset();
    if (!ds) return;
    commit(label, state => {
      mutate(state.data[ds.id]);
      MARQ.Data.recount(state.data[ds.id]);
    }, 'data');
  }
  function recordMatches(record, ds, query) {
    if (!query) return true;
    const needle = query.toLocaleLowerCase();
    return ds.columns.some(column => String(record.values[column.key] == null ? '' : record.values[column.key]).toLocaleLowerCase().includes(needle));
  }
  function paintRecordSelection() {
    const host = $('pc-record-rows'), ds = dataset();
    if (!host) return;
    host.textContent = '';
    const section = $('pc-record-selection');
    if (section) section.hidden = !ds || !ds.records.length;
    if (!ds || !ds.records.length) return;
    const matches = [];
    ds.records.forEach((record, index) => { if (recordMatches(record, ds, ui.recordSearch)) matches.push(index); });
    const pages = Math.max(1, Math.ceil(matches.length / RECORD_PAGE_SIZE));
    ui.recordPage = Math.min(Math.max(0, ui.recordPage), pages - 1);
    const start = ui.recordPage * RECORD_PAGE_SIZE, shown = matches.slice(start, start + RECORD_PAGE_SIZE);
    const primary = MARQ.Generator.primaryColumn(ds);
    shown.forEach(index => {
      const record = ds.records[index], row = mk('label', 'pc-record-row' + (record.excluded ? ' excluded' : ''));
      const checkbox = mk('input'); checkbox.type = 'checkbox'; checkbox.id = 'pc-record-' + index;
      checkbox.checked = !!record.selected && !record.excluded; checkbox.disabled = !!record.excluded;
      checkbox.setAttribute('aria-label', 'Print spreadsheet row ' + record.sourceRow);
      checkbox.onchange = () => recordSelectionChanged('select print record', data => {
        const item = data.records[index]; item.selected = checkbox.checked;
        if (checkbox.checked) item.excluded = false;
      });
      const value = record.values[primary.key] == null ? '' : String(record.values[primary.key]);
      row.append(checkbox, mk('span', 'pc-record-number', String(record.sourceRow)), mk('span', 'pc-record-value', value));
      if (record.excluded) row.title = 'This row is excluded. Unskip it in Generate Labels before printing.';
      host.appendChild(row);
    });
    const count = ds.records.filter(record => record.selected && !record.excluded).length;
    const countNode = $('pc-selected-count');
    if (countNode) countNode.textContent = count + ' selected of ' + ds.records.length + ' rows';
    const pageNode = $('pc-record-page');
    if (pageNode) pageNode.textContent = matches.length
      ? 'Rows ' + (start + 1) + '–' + (start + shown.length) + ' of ' + matches.length + ' · page ' + (ui.recordPage + 1) + ' of ' + pages
      : 'No rows match this search.';
    const prev = $('pc-record-prev'), next = $('pc-record-next');
    if (prev) prev.disabled = ui.recordPage <= 0;
    if (next) next.disabled = ui.recordPage >= pages - 1;
  }
  function setAllRecordSelection(selected) {
    recordSelectionChanged(selected ? 'select all print records' : 'clear print records', ds => {
      ds.records.forEach(record => { record.selected = !!selected && !record.excluded; });
    });
  }
  function setLabelSize(axis, mm, input) {
    const err = LS().validateSize(mm);
    if (err) return reject(input, 'Enter a size between ' + range(LS().MIN_MM, LS().MAX_MM));
    const L = S().project.label;
    commit('label size', s => { LS().setSize(s.project.label, axis === 'width' ? mm : L.width, axis === 'height' ? mm : L.height); });
  }
  function setLabelOrient(o) {
    if (S().project.label.orientation === o) return;
    commit('orientation', s => { LS().setOrientation(s.project.label, o); });
  }

  function currentCalibration() { return ui.calibration.profiles[ui.calibration.profile]; }
  function validCalibration(value) {
    return value && typeof value.scale === 'number' && isFinite(value.scale) && value.scale >= CAL_MIN_SCALE && value.scale <= CAL_MAX_SCALE
      && typeof value.offsetX === 'number' && isFinite(value.offsetX) && Math.abs(value.offsetX) <= CAL_MAX_OFFSET
      && typeof value.offsetY === 'number' && isFinite(value.offsetY) && Math.abs(value.offsetY) <= CAL_MAX_OFFSET;
  }
  function calibrationSnapshot() {
    return {
      profile: ui.calibration.profile,
      profiles: Object.keys(ui.calibration.profiles).reduce((out, name) => {
        const c = ui.calibration.profiles[name];
        out[name] = { scale: c.scale, offsetX: c.offsetX, offsetY: c.offsetY };
        return out;
      }, Object.create(null))
    };
  }
  function saveCalibration() {
    try { window.localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibrationSnapshot())); }
    catch (error) {
      console.error(error);
      toast('Could not save printer calibration: ' + (error && error.message || error), true);
      return false;
    }
    return true;
  }
  function loadCalibration() {
    try {
      const raw = window.localStorage.getItem(CALIBRATION_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object' || !saved.profiles || typeof saved.profiles !== 'object')
        throw new Error('Stored printer profiles are invalid.');
      const profiles = Object.create(null);
      Object.keys(saved.profiles).forEach(name => {
        const cleanName = name.trim().slice(0, 60), value = saved.profiles[name];
        if (cleanName && validCalibration(value)) profiles[cleanName] = { scale: value.scale, offsetX: value.offsetX, offsetY: value.offsetY };
        else console.error('Ignoring invalid printer calibration profile:', name);
      });
      if (!Object.keys(profiles).length) throw new Error('No valid printer profiles were found.');
      ui.calibration.profiles = profiles;
      ui.calibration.profile = profiles[saved.profile] ? saved.profile : Object.keys(profiles)[0];
    } catch (error) {
      console.error(error);
      toast('Could not load saved printer calibration: ' + (error && error.message || error), true);
    }
  }
  function syncCalibration(force) {
    const profile = $('pc-cal-profile'), scale = $('pc-cal-scale'), x = $('pc-cal-x'), y = $('pc-cal-y');
    if (!profile || !scale || !x || !y) return;
    profile.textContent = '';
    Object.keys(ui.calibration.profiles).forEach(name => profile.add(new Option(name, name)));
    profile.value = ui.calibration.profile;
    if (force || document.activeElement !== scale) scale.value = String(Math.round(currentCalibration().scale * 10000) / 100);
    if (force || document.activeElement !== x) x.value = String(shown(currentCalibration().offsetX));
    if (force || document.activeElement !== y) y.value = String(shown(currentCalibration().offsetY));
  }
  function selectCalibrationProfile(name) {
    if (!ui.calibration.profiles[name]) return;
    ui.calibration.profile = name;
    ui.calibration.recommendedScale = null;
    saveCalibration();
    syncCalibration(true);
    if ($('pc-cal-result')) $('pc-cal-result').textContent = '';
    if ($('pc-cal-apply')) $('pc-cal-apply').disabled = true;
  }
  function setCalibrationScale(percent, input) {
    const value = percent / 100;
    if (!isFinite(value) || value < CAL_MIN_SCALE || value > CAL_MAX_SCALE)
      return reject(input, 'Calibration scale must be between 50% and 150%.');
    currentCalibration().scale = value;
    ui.calibration.recommendedScale = null;
    saveCalibration();
  }
  function setCalibrationOffset(axis, mm, input) {
    if (!isFinite(mm) || Math.abs(mm) > CAL_MAX_OFFSET)
      return reject(input, 'Calibration offset must be between −' + U().format(CAL_MAX_OFFSET, unit()) + ' and ' + U().format(CAL_MAX_OFFSET, unit()) + '.');
    currentCalibration()[axis === 'x' ? 'offsetX' : 'offsetY'] = Math.round(mm * 1e4) / 1e4;
    saveCalibration();
  }
  function saveCalibrationProfile() {
    const input = $('pc-cal-profile-name'), name = input.value.trim().slice(0, 60);
    if (!name) return reject(input, 'Enter a printer profile name.');
    ui.calibration.profiles[name] = Object.assign({}, currentCalibration());
    ui.calibration.profile = name;
    if (saveCalibration()) toast('Printer calibration saved for “' + name + '”.');
    syncCalibration(true);
  }
  function verifyCalibrationMeasurements() {
    const horizontal = U().parse($('pc-cal-measured-x').value, unit());
    const vertical = U().parse($('pc-cal-measured-y').value, unit());
    if (!isFinite(horizontal) || horizontal <= 0 || horizontal > 1000)
      return reject($('pc-cal-measured-x'), 'Enter the printed horizontal measurement in the range 0–' + U().format(1000, unit()) + '.');
    if (!isFinite(vertical) || vertical <= 0 || vertical > 1000)
      return reject($('pc-cal-measured-y'), 'Enter the printed vertical measurement in the range 0–' + U().format(1000, unit()) + '.');
    const calibration = currentCalibration();
    const scaleX = calibration.scale * 100 / horizontal, scaleY = calibration.scale * 100 / vertical;
    ui.calibration.recommendedScale = (scaleX + scaleY) / 2;
    const result = $('pc-cal-result');
    result.textContent = 'Recommended scale — horizontal: ' + (scaleX * 100).toFixed(2) + '%, vertical: ' + (scaleY * 100).toFixed(2) + '%.'
      + (Math.abs(scaleX - scaleY) > 0.01 ? ' The axes differ; one shared scale cannot correct both. Check paper feed and driver settings.' : ' The axes are close; you can apply their average.');
    $('pc-cal-apply').disabled = ui.calibration.recommendedScale < CAL_MIN_SCALE || ui.calibration.recommendedScale > CAL_MAX_SCALE;
  }
  function applyRecommendedScale() {
    if (typeof ui.calibration.recommendedScale !== 'number') return;
    currentCalibration().scale = ui.calibration.recommendedScale;
    saveCalibration();
    syncCalibration(true);
    ui.calibration.recommendedScale = null;
    $('pc-cal-result').textContent = 'Average correction applied to the printer profile.';
    $('pc-cal-apply').disabled = true;
  }

  function buildForm(host) {
    const paper = mk('section', 'print-sec'); paper.append(mk('h4', null, 'Paper'));
    paper.append(
      sel('Size', 'pc-paper', P().PAPERS.map(p => [p.id, p.name]), setPaper, { full: true }),
      fld('Width', 'pc-pw', (mm, i) => setCustom('width', mm, i)),
      fld('Height', 'pc-ph', (mm, i) => setCustom('height', mm, i)),
      seg('Page orientation', 'pc-porient', [['portrait', '▯ Portrait'], ['landscape', '▭ Landscape']], setPageOrient)
    );
    const label = mk('section', 'print-sec'); label.append(mk('h4', null, 'Label'));
    label.append(
      fld('Width', 'pc-lw', (mm, i) => setLabelSize('width', mm, i)),
      fld('Height', 'pc-lh', (mm, i) => setLabelSize('height', mm, i)),
      seg('Orientation', 'pc-lorient', [['portrait', '▯ Portrait'], ['landscape', '▭ Landscape']], setLabelOrient)
    );
    const margins = mk('section', 'print-sec'); margins.append(mk('h4', null, 'Page margins'));
    [['Top', 'top'], ['Bottom', 'bottom'], ['Left', 'left'], ['Right', 'right']].forEach(([t, s]) => {
      margins.append(fld(t, 'pc-m-' + s, (mm, i) => setPageMargin(s, mm, i)));
    });
    const lay = mk('section', 'print-sec'); lay.append(mk('h4', null, 'Layout'));
    lay.append(
      sel('Arrangement', 'pc-layout', [
        ['single', 'Single label'],
        ['sheet', 'Multiple labels per sheet'],
        ['continuous', 'Continuous / roll'],
        ['thermal', 'Thermal / custom die-cut']
      ], setLayout, { full: true }),
      fld('Labels per row', 'pc-cols', (v, i) => setGrid('columns', i.value.trim(), i)),
      fld('Labels per column', 'pc-rows', (v, i) => setGrid('rows', i.value.trim(), i)),
      fld('Horizontal gap', 'pc-gx', (mm, i) => setGap('x', mm, i)),
      fld('Vertical gap', 'pc-gy', (mm, i) => setGap('y', mm, i)),
      seg('Horizontal alignment', 'pc-ax', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], v => setAlign('x', v)),
      seg('Vertical alignment', 'pc-ay', [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], v => setAlign('y', v))
    );
    const print = mk('section', 'print-sec'); print.append(mk('h4', null, 'Print'));
    print.append(
      seg('Records', 'pc-scope', [['all', 'Print all'], ['selected', 'Print selected rows']], setScope),
      fld('Number of copies', 'pc-copies', (v, i) => setCopies(i.value, i)),
      fld('Print scale', 'pc-scale', (v, i) => {
        const n = parseFloat(String(i.value).replace(',', '.').replace('%', ''));
        setScale(n / 100, i);
      }, { full: true })
    );
    const recordSelection = mk('section', 'print-sec pc-record-selection'); recordSelection.id = 'pc-record-selection';
    recordSelection.append(mk('h4', null, 'Excel rows to print'));
    const selectionHelp = mk('div', 'hint full', 'Choose Print selected to print only checked rows. Imported rows start checked; use Clear all, then check only the rows you need.');
    const recordSearch = mk('label', 'fld full', 'Find rows'), searchInput = mk('input');
    searchInput.id = 'pc-record-search'; searchInput.type = 'search'; searchInput.placeholder = 'Search any spreadsheet value…';
    searchInput.oninput = () => { ui.recordSearch = searchInput.value; ui.recordPage = 0; paintRecordSelection(); };
    recordSearch.append(searchInput);
    const countRow = mk('div', 'pc-record-count full'), countNode = mk('strong', null, '0 selected'); countNode.id = 'pc-selected-count';
    const selectAll = mk('button', 'chip act', 'Select all'); selectAll.type = 'button'; selectAll.id = 'pc-select-all'; selectAll.onclick = () => setAllRecordSelection(true);
    const clearSelection = mk('button', 'chip act', 'Clear all'); clearSelection.type = 'button'; clearSelection.id = 'pc-clear-selection'; clearSelection.onclick = () => setAllRecordSelection(false);
    countRow.append(countNode, selectAll, clearSelection);
    const rows = mk('div', 'pc-record-rows full'); rows.id = 'pc-record-rows';
    const paging = mk('div', 'pc-record-paging full'), prev = mk('button', 'chip act', 'Previous 100'); prev.type = 'button'; prev.id = 'pc-record-prev';
    prev.onclick = () => { ui.recordPage--; paintRecordSelection(); };
    const pageText = mk('span', 'note'); pageText.id = 'pc-record-page';
    const next = mk('button', 'chip act', 'Next 100'); next.type = 'button'; next.id = 'pc-record-next';
    next.onclick = () => { ui.recordPage++; paintRecordSelection(); };
    paging.append(prev, pageText, next);
    recordSelection.append(selectionHelp, recordSearch, countRow, rows, paging);
    const presets = mk('section', 'print-sec'); presets.append(mk('h4', null, 'Print job presets'));
    const presetSelect = mk('label', 'fld full', 'Saved on this device'), preset = mk('select'); preset.id = 'pc-job-preset';
    preset.onchange = () => { ui.jobPreset = preset.value; };
    presetSelect.append(preset);
    const presetName = mk('label', 'fld full', 'Preset name'), nameInput = mk('input');
    nameInput.id = 'pc-job-name'; nameInput.type = 'text'; nameInput.maxLength = 60; nameInput.autocomplete = 'off';
    presetName.append(nameInput);
    const presetActions = mk('div', 'print-calibration-actions full');
    const savePreset = mk('button', 'chip act', 'Save current settings'); savePreset.type = 'button'; savePreset.onclick = saveJobPreset;
    const applyPreset = mk('button', 'chip act', 'Apply preset'); applyPreset.type = 'button'; applyPreset.onclick = applyJobPreset;
    const removePreset = mk('button', 'chip act danger', 'Remove'); removePreset.type = 'button'; removePreset.onclick = deleteJobPreset;
    presetActions.append(savePreset, applyPreset, removePreset);
    presets.append(presetSelect, presetName, presetActions,
      mk('div', 'hint full', 'Presets store print layout settings separately on this device. They do not include label artwork or spreadsheet data.'));
    const calibration = mk('section', 'print-sec'); calibration.append(mk('h4', null, 'Printer calibration'));
    const profile = mk('label', 'fld full', 'Printer profile'), profileSelect = mk('select');
    profileSelect.id = 'pc-cal-profile';
    profileSelect.onchange = e => selectCalibrationProfile(e.target.value);
    profile.append(profileSelect);
    const scaleField = mk('label', 'fld', 'Calibration scale (%)'), scaleInput = mk('input');
    scaleInput.id = 'pc-cal-scale'; scaleInput.type = 'text'; scaleInput.inputMode = 'decimal'; scaleInput.autocomplete = 'off';
    scaleInput.onchange = e => setCalibrationScale(parseFloat(String(e.target.value).replace(',', '.').replace('%', '')), e.target);
    scaleField.append(scaleInput);
    calibration.append(profile, scaleField,
      fld('Horizontal offset', 'pc-cal-x', (mm, i) => setCalibrationOffset('x', mm, i)),
      fld('Vertical offset', 'pc-cal-y', (mm, i) => setCalibrationOffset('y', mm, i))
    );
    const profileActions = mk('div', 'print-calibration-actions full');
    const profileName = mk('input'); profileName.id = 'pc-cal-profile-name'; profileName.type = 'text';
    profileName.maxLength = 60; profileName.placeholder = 'New printer profile name'; profileName.setAttribute('aria-label', 'New printer profile name');
    const saveProfile = mk('button', 'chip act', 'Save profile as'); saveProfile.type = 'button'; saveProfile.onclick = saveCalibrationProfile;
    const printTest = mk('button', 'chip act', 'Print calibration sheet'); printTest.type = 'button'; printTest.id = 'pc-cal-print'; printTest.onclick = printCalibrationSheet;
    profileActions.append(profileName, saveProfile, printTest);
    calibration.appendChild(profileActions);
    const measureX = fld('Printed horizontal ruler (100 mm target)', 'pc-cal-measured-x', function () {});
    const measureY = fld('Printed vertical ruler (100 mm target)', 'pc-cal-measured-y', function () {});
    measureX.querySelector('input').placeholder = 'Measure in ' + unit();
    measureY.querySelector('input').placeholder = 'Measure in ' + unit();
    const verify = mk('button', 'chip act', 'Verify measurements'); verify.type = 'button'; verify.id = 'pc-cal-verify'; verify.onclick = verifyCalibrationMeasurements;
    const apply = mk('button', 'chip act', 'Apply average scale'); apply.type = 'button'; apply.id = 'pc-cal-apply'; apply.disabled = true; apply.onclick = applyRecommendedScale;
    const measurementActions = mk('div', 'print-calibration-actions full');
    const result = mk('div', 'hint full'); result.id = 'pc-cal-result'; result.setAttribute('aria-live', 'polite');
    measurementActions.append(verify, apply);
    calibration.append(measureX, measureY, measurementActions, result);
    const calHelp = mk('div', 'hint full', 'Print the ruler and grid at 100% scale, with browser and driver scaling disabled. Measure each 100 mm ruler and enter the actual lengths above; recommendations include the current profile scale. Use horizontal/vertical offsets to align stock; driver non-printable margins can limit placement. Repeated feed drift needs a printer feed/pitch adjustment, not a design-size change.');
    calibration.appendChild(calHelp);
    const unitRow = mk('label', 'fld full', 'Display unit'), us = mk('select'); us.id = 'pc-unit';
    U().list.forEach(x => us.add(new Option(x, x)));
    us.onchange = e => MARQ.Store.commit('unit', st => { st.app.unit = e.target.value; }, 'app');
    unitRow.append(us); paper.appendChild(unitRow);
    const note = mk('div', 'hint', 'Dimensions are physical (stored in millimetres). The browser print dialog lets you choose an available printer. Use 100% scale and no extra margins or headers/footers.');
    host.append(paper, label, margins, lay, print, recordSelection, presets, calibration, note);
    syncJobPresets();
    paintRecordSelection();
  }

  function press(id, value) {
    const g = $(id); if (!g) return;
    Array.prototype.forEach.call(g.querySelectorAll('.chip'), b => b.setAttribute('aria-pressed', b.dataset.v === value));
  }
  function setv(id, v, force) {
    const e = $(id); if (!e) return;
    if (!force && document.activeElement === e) return;
    e.value = v;
  }

  function sync(force) {
    if (!ui.open || !$('pc-paper')) return;
    const st = S(), page = st.project.page, L = st.project.label, u = unit();
    setv('pc-paper', P().PAPERS.some(p => p.id === page.size) ? page.size : 'Custom', force);
    const raw = page.size === 'Custom' ? { w: page.width, h: page.height } : P().paperDims(page.size, page.width, page.height);
    setv('pc-pw', shown(raw.w), force); setv('pc-ph', shown(raw.h), force);
    const thermal = page.layout === 'thermal';
    if (thermal) { const sh = P().layout(page, L).sheet; setv('pc-pw', shown(sh.w), force); setv('pc-ph', shown(sh.h), force); }
    $('pc-pw').disabled = $('pc-ph').disabled = thermal || page.size !== 'Custom';
    $('pc-paper').disabled = thermal;
    Array.prototype.forEach.call($('pc-porient').querySelectorAll('.chip'), b => { b.disabled = thermal; });
    press('pc-porient', page.orientation);
    setv('pc-lw', shown(L.width), force); setv('pc-lh', shown(L.height), force);
    press('pc-lorient', L.orientation);
    P().SIDES.forEach(s => setv('pc-m-' + s, shown(page.margin[s]), force));
    setv('pc-layout', page.layout || 'sheet', force);
    const gridTxt = v => v === 'auto' ? 'auto' : String(v);
    setv('pc-cols', gridTxt(page.columns), force); setv('pc-rows', gridTxt(page.rows), force);
    const lockedGrid = page.layout === 'single' || page.layout === 'thermal';
    $('pc-cols').disabled = $('pc-rows').disabled = lockedGrid;
    setv('pc-gx', shown(page.gap.x), force); setv('pc-gy', shown(page.gap.y), force);
    press('pc-ax', page.alignX || 'left'); press('pc-ay', page.alignY || 'top');
    press('pc-scope', page.scope === 'selected' ? 'selected' : 'all');
    setv('pc-copies', String(page.copies || 1), force);
    syncJobPresets();
    setv('pc-scale', String(U().round((page.scale || 1) * 100, 'mm')), force); // percent, unit-independent
    $('pc-unit').value = u;
    syncCalibration(false);
    paintRecordSelection();
    paintPreview();
  }

  function paintPreview() {
    const cv = $('pc-canvas'), meta = $('pc-meta'), warn = $('pc-warn'); if (!cv) return;
    const st = S(), page = st.project.page, L = st.project.label, u = unit();
    const lay = P().layout(page, L);
    const idx = indices();
    const job = P().plan(page, L, idx[0] === null && idx.length === 1 && !dataset() ? [null] : idx);
    const pageCount = Math.max(1, job.pageCount);
    ui.page = Math.min(Math.max(0, ui.page), pageCount - 1);
    const sheet = lay.sheet;
    const box = cv.parentElement.getBoundingClientRect();
    const pad = 16, maxW = Math.max(80, box.width - pad), maxH = Math.max(80, box.height - pad);
    const k = Math.min(maxW / sheet.w, maxH / sheet.h);
    const dpr = window.devicePixelRatio || 1;
    const cssW = Math.max(1, sheet.w * k), cssH = Math.max(1, sheet.h * k);
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);
    g.fillStyle = '#dfe3ea'; g.fillRect(0, 0, cssW, cssH);
    // page margin
    g.save();
    g.strokeStyle = '#8aa3c0'; g.lineWidth = 1; g.setLineDash([4, 3]);
    g.strokeRect(lay.printable.x * k, lay.printable.y * k, Math.max(0, lay.printable.w * k), Math.max(0, lay.printable.h * k));
    g.restore();
    const slots = job.pages[ui.page] || [];
    const ds = dataset();
    lay.cells.forEach((cell, i) => {
      const x = cell.x * k, y = cell.y * k, w = cell.w * k, h = cell.h * k;
      g.save();
      g.beginPath(); g.rect(x, y, w, h); g.clip();
      const slot = slots[i];
      const recIndex = slot ? slot.index : undefined;
      if (recIndex == null && !(slot && slot.index === null)) {
        g.fillStyle = '#e8f2c4'; g.fillRect(x, y, w, h);
      } else {
        g.translate(x, y);
        try {
          const rec = recIndex == null || !ds ? null : MARQ.Data.recordView(recIndex, ds);
          MARQ.Renderer.draw(g, st.project, rec, k * (lay.footprint.scale || 1), {});
        } catch (e) {
          g.fillStyle = '#fff4f4'; g.fillRect(0, 0, w, h);
          g.fillStyle = '#b00'; g.font = '11px sans-serif'; g.fillText(String(e && e.message || e), 4, 14);
        }
      }
      g.restore();
      g.strokeStyle = '#3d4a2a'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
    });
    ui.last = {
      k, dpr, cssW, cssH, sheet, cells: lay.cells, printable: lay.printable, used: lay.used,
      cols: lay.cols, rows: lay.rows, perPage: lay.perPage, fit: lay.fit, mode: lay.mode,
      pageIndex: ui.page, pageCount, count: job.count, unique: idx[0] === null ? 1 : idx.length, copies: job.copies,
      sequence: job.sequence, footprint: lay.footprint
    };
    const fmt = exact;
    const src = !ds ? 'template (no spreadsheet)' : (page.scope === 'selected' ? 'selected Excel rows' : 'all Excel rows');
    meta.textContent = fmt(sheet.w) + ' × ' + fmt(sheet.h) + ' sheet · ' + lay.cols + ' × ' + lay.rows + ' = ' + lay.perPage + ' labels/page · '
      + job.count + ' impression' + (job.count === 1 ? '' : 's') + ' from ' + src
      + (job.copies > 1 ? ' × ' + job.copies + ' copies' : '')
      + ' · ' + pageCount + ' sheet' + (pageCount === 1 ? '' : 's')
      + ' · label ' + fmt(lay.footprint.w) + ' × ' + fmt(lay.footprint.h)
      + (lay.footprint.scale !== 1 ? ' at ' + Math.round(lay.footprint.scale * 100) + '%' : '')
      + ' · origin of first cell ' + (lay.cells[0] ? fmt(lay.cells[0].x) + ', ' + fmt(lay.cells[0].y) : '—');
    warn.textContent = '';
    const over = [];
    if (lay.mode !== 'single' && lay.mode !== 'thermal') {
      if (typeof page.columns === 'number' && page.columns > lay.auto.cols) over.push(page.columns + ' per row requested, only ' + lay.auto.cols + ' fit');
      if (typeof page.rows === 'number' && page.rows > lay.auto.rows) over.push(page.rows + ' per column requested, only ' + lay.auto.rows + ' fit');
    }
    if (!lay.fit) warn.textContent = 'The label does not fit this sheet. Reduce the label size, margins, or scale, or choose a larger paper.';
    else if (over.length) warn.textContent = 'Layout limited by the sheet: ' + over.join('; ') + '. Reduce label size, gaps or margins to fit more.';
    else if (ds && idx.length === 0) warn.textContent = 'No Excel rows are selected. Check one or more rows in this dialog, or switch to Print all.';
    $('pc-prev').disabled = ui.page <= 0;
    $('pc-next').disabled = ui.page >= pageCount - 1;
    $('pc-page').textContent = 'Sheet ' + (ui.page + 1) + ' of ' + pageCount;
  }

  const PRINT_DPI = 600, MAX_CANVAS_EDGE = 16000, MAX_CANVAS_PIXELS = 24000000;
  let printStyle = null;
  function cleanupPrint() {
    const root = $('print-root');
    if (root) { root.hidden = true; root.textContent = ''; }
    if (printStyle) { printStyle.remove(); printStyle = null; }
  }
  function renderDpi(label, scale) {
    const w = label.width * scale, h = label.height * scale;
    return Math.max(1, Math.floor(Math.min(
      PRINT_DPI,
      MAX_CANVAS_EDGE * 25.4 / Math.max(w, h),
      Math.sqrt(MAX_CANVAS_PIXELS / (w * h)) * 25.4
    )));
  }
  function renderLabel(project, ds, slot, cell, scale, dpi, imageCache) {
    const key = slot.index == null ? '__template__' : String(slot.index);
    let src = imageCache && imageCache.get(key);
    if (!src) {
      const label = project.label, pxPerMM = dpi * scale / 25.4;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(label.width * pxPerMM));
      canvas.height = Math.max(1, Math.round(label.height * pxPerMM));
      if (canvas.width > MAX_CANVAS_EDGE || canvas.height > MAX_CANVAS_EDGE || canvas.width * canvas.height > MAX_CANVAS_PIXELS)
        throw new Error('The label is too large to render for printing in this browser.');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not create a canvas for print rendering.');
      const record = slot.index == null || !ds ? null : MARQ.Data.recordView(slot.index, ds);
      MARQ.Renderer.draw(ctx, project, record, pxPerMM, {});
      src = canvas.toDataURL('image/png');
      if (src === 'data:,') throw new Error('The browser could not encode a print label image.');
      if (imageCache) imageCache.set(key, src);
    }
    const img = document.createElement('img');
    img.className = 'print-label-art';
    img.alt = 'Printed label';
    img.draggable = false;
    img.src = src;
    const node = document.createElement('div');
    node.className = 'print-label';
    node.dataset.recordIndex = slot.index == null ? '' : String(slot.index);
    node.dataset.dpi = String(dpi);
    node.style.left = cell.x + 'mm';
    node.style.top = cell.y + 'mm';
    node.style.width = cell.w + 'mm';
    node.style.height = cell.h + 'mm';
    node.appendChild(img);
    return node;
  }
  function applyCalibration(content, calibration) {
    content.className = 'print-content';
    content.style.width = content.dataset.width + 'mm';
    content.style.height = content.dataset.height + 'mm';
    content.style.transformOrigin = '0 0';
    content.style.transform = 'translate(' + calibration.offsetX + 'mm,' + calibration.offsetY + 'mm) scale(' + calibration.scale + ')';
  }
  function svgNode(name, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.keys(attrs).forEach(key => node.setAttribute(key, attrs[key]));
    if (text != null) node.textContent = text;
    return node;
  }
  function calibrationSvg(width, height, label, profile) {
    const svg = svgNode('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': 'Printer calibration rulers and measurement grid' });
    const grid = svgNode('g', { fill: 'none', stroke: '#c9cdd4', 'stroke-width': '0.15' });
    for (let x = 0; x <= width; x += 10) grid.appendChild(svgNode('line', { x1: x, y1: 0, x2: x, y2: height }));
    for (let y = 0; y <= height; y += 10) grid.appendChild(svgNode('line', { x1: 0, y1: y, x2: width, y2: y }));
    for (let x = 0; x <= width; x += 50) grid.appendChild(svgNode('line', { x1: x, y1: 0, x2: x, y2: height, stroke: '#89919e', 'stroke-width': '0.25' }));
    for (let y = 0; y <= height; y += 50) grid.appendChild(svgNode('line', { x1: 0, y1: y, x2: width, y2: y, stroke: '#89919e', 'stroke-width': '0.25' }));
    svg.appendChild(grid);
    svg.appendChild(svgNode('text', { x: 10, y: 8, fill: '#111', 'font-family': 'Arial,sans-serif', 'font-size': 3.2, 'font-weight': 'bold' }, 'PRINT CALIBRATION — ' + profile));
    const horizontalLength = Math.max(0, Math.min(100, width - 30));
    const verticalLength = Math.max(0, Math.min(100, height - 45));
    const ruler = svgNode('g', { fill: '#111', stroke: '#111', 'stroke-width': '0.2', 'font-family': 'Arial,sans-serif', 'font-size': 2.4 });
    ruler.appendChild(svgNode('line', { x1: 15, y1: 22, x2: 15 + horizontalLength, y2: 22 }));
    for (let mm = 0; mm <= horizontalLength; mm++) {
      const major = mm % 10 === 0;
      ruler.appendChild(svgNode('line', { x1: 15 + mm, y1: 22, x2: 15 + mm, y2: 22 - (major ? 4 : mm % 5 === 0 ? 2.5 : 1.2) }));
      if (major) ruler.appendChild(svgNode('text', { x: 15 + mm, y: 18, 'text-anchor': 'middle', stroke: 'none' }, String(mm)));
    }
    ruler.appendChild(svgNode('text', { x: 15, y: 27, stroke: 'none' }, 'Horizontal ruler (mm)'));
    ruler.appendChild(svgNode('line', { x1: 22, y1: 38, x2: 22, y2: 38 + verticalLength }));
    for (let mm = 0; mm <= verticalLength; mm++) {
      const major = mm % 10 === 0;
      ruler.appendChild(svgNode('line', { x1: 22, y1: 38 + mm, x2: 22 - (major ? 4 : mm % 5 === 0 ? 2.5 : 1.2), y2: 38 + mm }));
      if (major) ruler.appendChild(svgNode('text', { x: 17, y: 39 + mm, 'text-anchor': 'end', stroke: 'none' }, String(mm)));
    }
    ruler.appendChild(svgNode('text', { x: 25, y: 45, stroke: 'none' }, 'Vertical ruler (mm)'));
    svg.appendChild(ruler);
    const x = 35, y = Math.max(75, Math.min(height - 12, 125));
    svg.appendChild(svgNode('rect', { x, y, width: label.width, height: label.height, fill: 'none', stroke: '#111', 'stroke-width': '0.35' }));
    svg.appendChild(svgNode('line', { x1: x - 3, y1: y + label.height / 2, x2: x + label.width + 3, y2: y + label.height / 2, stroke: '#555', 'stroke-width': '0.15', 'stroke-dasharray': '1 1' }));
    svg.appendChild(svgNode('line', { x1: x + label.width / 2, y1: y - 3, x2: x + label.width / 2, y2: y + label.height + 3, stroke: '#555', 'stroke-width': '0.15', 'stroke-dasharray': '1 1' }));
    svg.appendChild(svgNode('text', { x, y: y - 2, fill: '#111', 'font-family': 'Arial,sans-serif', 'font-size': 2.7 }, 'Calibration label: ' + label.width + ' × ' + label.height + ' mm (design size)'));
    svg.appendChild(svgNode('text', { x: 10, y: height - 5, fill: '#111', 'font-family': 'Arial,sans-serif', 'font-size': 2.4 }, 'Measure both rulers and the outlined label. Compare to the configured dimensions.'));
    return svg;
  }
  function calibrationPage() {
    const project = S().project, page = Object.assign({}, project.page), label = project.label;
    const sheet = P().layout(page, label).sheet;
    const minW = Math.max(130, label.width + 50), minH = Math.max(160, label.height + 145);
    return page.layout === 'thermal' || sheet.w < minW || sheet.h < minH
      ? { w: Math.max(210, minW), h: Math.max(297, minH) } : sheet;
  }
  function showPrintContent(sheet, build) {
    const root = $('print-root'), calibration = currentCalibration();
    if (!root) throw new Error('Print output container is missing.');
    cleanupPrint();
    root.textContent = '';
    const style = document.createElement('style');
    style.id = 'marq-print-page-rules';
    style.textContent = '@page{size:' + sheet.w + 'mm ' + sheet.h + 'mm;margin:0;}';
    document.head.appendChild(style); printStyle = style;
    build(root, calibration);
    const seenSrc = new Set();
    const decodeTargets = Array.from(root.querySelectorAll('img')).filter(img => {
      if (seenSrc.has(img.src)) return false;
      seenSrc.add(img.src);
      return true;
    });
    return Promise.all(decodeTargets.map(img => img.decode())).then(() => {
      root.hidden = false;
      const dialog = $('modal');
      if (dialog && dialog.open) dialog.close();
      window.print();
    });
  }
  async function printCalibrationSheet() {
    if (ui.printing) return;
    if (typeof window.print !== 'function') { toast('Browser printing is not available in this browser.', true); return; }
    ui.printing = true;
    const button = $('pc-cal-print');
    if (button) { button.disabled = true; button.textContent = 'Preparing…'; }
    try {
      const project = S().project, sheet = calibrationPage();
      await showPrintContent(sheet, (root, calibration) => {
        const page = document.createElement('section');
        page.className = 'print-sheet print-calibration-sheet';
        page.style.width = sheet.w + 'mm'; page.style.height = sheet.h + 'mm';
        const content = document.createElement('div');
        content.dataset.width = String(sheet.w); content.dataset.height = String(sheet.h);
        applyCalibration(content, calibration);
        content.appendChild(calibrationSvg(sheet.w, sheet.h, project.label, ui.calibration.profile));
        page.appendChild(content); root.appendChild(page);
      });
    } catch (error) {
      cleanupPrint();
      console.error(error);
      toast('Could not prepare calibration sheet: ' + (error && error.message || error), true);
    } finally {
      ui.printing = false;
      if (button) { button.disabled = false; button.textContent = 'Print calibration sheet'; }
    }
  }
  async function printLabels() {
    const button = $('pc-print'), root = $('print-root');
    if (ui.printing) return;
    if (typeof window.print !== 'function') { toast('Browser printing is not available in this browser.', true); return; }
    const project = S().project, page = project.page, label = project.label, ds = dataset();
    if (!root) { toast('Print output container is missing.', true); return; }
    const selected = indices();
    if (ds && !selected.length) { toast('No records are in the selected print scope.', true); return; }
    const job = P().plan(page, label, selected[0] === null && selected.length === 1 && !ds ? [null] : selected);
    if (!job.layout.fit || !job.pageCount) { toast('The label does not fit the configured paper, or there are no labels to print.', true); return; }
    ui.printing = true;
    if (button) { button.disabled = true; button.textContent = 'Preparing…'; }
    try {
      if (MARQ.Images && MARQ.Images.ready) await MARQ.Images.ready(project);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const dpi = renderDpi(label, job.layout.footprint.scale);
      const imageCache = new Map();
      await showPrintContent(job.layout.sheet, (printRoot, calibration) => {
        const frag = document.createDocumentFragment();
        job.pages.forEach((slots, pageIndex) => {
          const sheet = document.createElement('section');
          sheet.className = 'print-sheet';
          sheet.setAttribute('aria-label', 'Print sheet ' + (pageIndex + 1));
          sheet.dataset.pageIndex = String(pageIndex);
          sheet.style.width = job.layout.sheet.w + 'mm';
          sheet.style.height = job.layout.sheet.h + 'mm';
          const content = document.createElement('div');
          content.dataset.width = String(job.layout.sheet.w); content.dataset.height = String(job.layout.sheet.h);
          applyCalibration(content, calibration);
          slots.forEach(slot => content.appendChild(renderLabel(project, ds, slot, slot, job.layout.footprint.scale, dpi, imageCache)));
          sheet.appendChild(content);
          frag.appendChild(sheet);
        });
        printRoot.appendChild(frag);
      });
    } catch (error) {
      cleanupPrint();
      console.error(error);
      toast('Could not prepare labels for printing: ' + (error && error.message || error), true);
    } finally {
      ui.printing = false;
      if (button) { button.disabled = false; button.textContent = 'Print labels'; }
    }
  }

  function show() {
    cleanupPrint();
    const dialog = $('modal'), body = $('modal-body');
    if (dialog.open) dialog.close();
    ui.open = true; ui.page = 0;
    $('modal-title').textContent = 'Print setup';
    body.textContent = ''; dialog.classList.add('print-wide');
    const grid = mk('div', 'print-grid'), form = mk('div', 'print-form'); form.id = 'pc-form';
    buildForm(form);
    const right = mk('div', 'print-right'), stage = mk('div', 'print-stage'), cv = mk('canvas');
    cv.id = 'pc-canvas'; cv.setAttribute('aria-label', 'Print layout preview'); stage.appendChild(cv);
    const nav = mk('div', 'print-nav');
    const prev = mk('button', 'chip act', '◀'); prev.id = 'pc-prev'; prev.type = 'button'; prev.onclick = () => { ui.page--; paintPreview(); };
    const next = mk('button', 'chip act', '▶'); next.id = 'pc-next'; next.type = 'button'; next.onclick = () => { ui.page++; paintPreview(); };
    const lab = mk('span', 'note'); lab.id = 'pc-page';
    nav.append(prev, lab, next);
    const meta = mk('div', 'print-meta'); meta.id = 'pc-meta';
    const warn = mk('div', 'hint warn'); warn.id = 'pc-warn';
    const printButton = mk('button', 'chip act pc-print-btn', 'Print labels'); printButton.type = 'button'; printButton.id = 'pc-print';
    printButton.title = 'Print labels (Enter / Ctrl+Enter)';
    printButton.onclick = printLabels;
    right.append(stage, nav, meta, warn, printButton);
    grid.append(form, right); body.appendChild(grid);
    dialog.showModal();
    sync(true);
    printButton.focus({ preventScroll: true });
  }

  function onState() { if (ui.open) sync(false); }
  function init() {
    loadJobPresets();
    loadCalibration();
    const a = $('btn-pprev'), b = $('btn-print');
    if (a) a.onclick = show; if (b) b.onclick = show;
    const dialog = $('modal');
    if (dialog) {
      dialog.addEventListener('close', () => {
        if (!dialog.classList.contains('print-wide') && !ui.open) return;
        ui.open = false; cancelAnimationFrame(ui.raf); dialog.classList.remove('print-wide');
      });
      dialog.addEventListener('keydown', e => {
        if (!ui.open || !dialog.open) return;
        if (e.key !== 'Enter') return;
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          printLabels();
          return;
        }
        if (e.shiftKey || e.altKey) return;
        const active = document.activeElement;
        if (active && active.id === 'pc-print') {
          e.preventDefault();
          printLabels();
          return;
        }
        if (active && /INPUT|SELECT|TEXTAREA|BUTTON/.test(active.tagName)) return;
        e.preventDefault();
        printLabels();
      });
    }
    window.addEventListener('afterprint', cleanupPrint);
    MARQ.Bus.on('state:changed', onState); MARQ.Bus.on('state:replaced', onState);
    MARQ.Bus.on('images:loaded', () => { if (ui.open) paintPreview(); });
    window.addEventListener('resize', () => { if (ui.open) paintPreview(); });
  }

  MARQ.PrintConfig = { init, show, sync, paintPreview, indices, print: printLabels, printCalibration: printCalibrationSheet, cleanupPrint, ui, get last() { return ui.last; } };
})(window.MARQ = window.MARQ || {});
