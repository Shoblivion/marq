(function (MARQ) {
  'use strict';
  const $ = id => document.getElementById(id), S = () => MARQ.Store.state;
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const NEXT = 'Soon';

  function toast(msg, err) {
    const t = $('status-msg'); t.textContent = msg; t.className = err ? 'err' : '';
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.textContent = ''; }, 4000);
  }

  /* ---------- left rail + flyout ---------- */
  const TOOLS = [
    ['templates', '▦', 'Templates'], ['text', 'T', 'Text'], ['barcode', '▌▌', 'Barcode'],
    ['qr', '▣', 'QR Code'], ['shapes', '◆', 'Shapes'], ['images', '▨', 'Images'], ['layers', '☰', 'Layers']
  ];
  const PRESETS = [
    ['Asset tag', 50, 25], ['Cable flag', 80, 20], ['Mini tag', 30, 15], ['Shelf label', 76, 38], ['Shipping', 100, 150]
  ];
  let tool = 'templates', open = true;

  function card(glyph, title, sub, tag, onclick) {
    const c = el(onclick ? 'button' : 'div', 'card');
    c.append(el('span', 'g', glyph));
    const d = el('div'); d.append(el('b', null, title)); d.append(el('small', null, sub)); c.append(d);
    if (tag) c.append(el('span', 'tag' + (onclick ? ' ok' : ''), tag));
    if (onclick) c.onclick = onclick; else c.setAttribute('aria-disabled', 'true');
    return c;
  }
  function renderRail() {
    const r = $('rail'); r.textContent = '';
    TOOLS.forEach(([id, g, name]) => {
      const b = el('button', 'rb' + (open && tool === id ? ' on' : '')); b.title = name;
      b.append(el('span', null, g), document.createTextNode(name.split(' ')[0]));
      b.onclick = () => { if (tool === id) open = !open; else { tool = id; open = true; } renderRail(); renderFlyout(); };
      r.appendChild(b);
    });
  }
  function renderFlyout() {
    const f = $('flyout'), b = $('fly-body'); b.textContent = '';
    f.classList.toggle('shut', !open);
    $('fly-title').textContent = TOOLS.find(t => t[0] === tool)[2];
    const st = S(), cur = st.project.label;
    if (tool === 'templates') {
      PRESETS.forEach(([n, w, h]) => {
        const on = Math.abs(cur.width - w) < .01 && Math.abs(cur.height - h) < .01;
        b.append(card('▭', n, w + ' × ' + h + ' mm', on ? 'Current' : 'Apply', () => setLabel(w, h)));
      });
      b.append(el('p', 'note', 'Quick sizes set only the label dimensions. Saved templates include the complete design.'));
      if (MARQ.TemplateLibrary) MARQ.TemplateLibrary.render(b);
    } else if (tool === 'text') {
      b.append(card('T', 'Heading', 'Bold, 18 pt', 'Add', () => addEl('heading')), card('t', 'Body text', 'Regular, 10 pt', 'Add', () => addEl('text')));
      b.append(card('{ }', 'Data field', '{{Column}} placeholder', NEXT));
      b.append(el('p', 'note', 'Select text on the canvas, then edit font, size, colour and spacing on the right.'));
    } else if (tool === 'barcode') {
      const KIND = { CODE128: 'code128', CODE39: 'code39', EAN13: 'ean13', EAN8: 'ean8', ITF14: 'itf14' };
      MARQ.Barcodes.formats().filter(f => f.kind === 'linear').forEach(f => b.append(card('▌▌', f.label || f.id, f.available ? 'Linear barcode' : 'Unavailable', f.available ? 'Add' : 'Off', f.available ? () => addEl(KIND[f.id]) : null)));
      b.append(el('p', 'note', 'Select a barcode, then type the value to encode on the right. Quiet zones are added automatically.'));
    } else if (tool === 'qr') {
      b.append(card('▣', 'QR Code', 'Link or text', 'Add', () => addEl('qr')));
    } else if (tool === 'shapes') {
      [['▭', 'Rectangle', 'rect', 'Square corners'], ['▢', 'Rounded rectangle', 'rrect', 'Soft corners'], ['◯', 'Circle', 'circle', 'Keeps 1 : 1'], ['⬭', 'Ellipse', 'ellipse', 'Free width and height'],
       ['╱', 'Line', 'line', 'Straight, solid'], ['┄', 'Dashed line', 'dashed', 'Straight, dashed']].forEach(x => b.append(card(x[0], x[1], x[3], 'Add', () => addEl(x[2]))));
    } else if (tool === 'images') {
      b.append(card('▨', 'Upload image', 'PNG, JPG, GIF, WebP, SVG', 'Choose', () => pickImage()));
      b.append(el('p', 'note', 'Images are stored inside the project. Resize and rotate them in the sidebar; keep “Lock aspect ratio” on to avoid distortion.'));
    } else {
      MARQ.ElementPanel.layers(b);
    }
  }
  function addEl(kind) { try { MARQ.Elements.add(kind); } catch (e) { toast(e.message, true); } }
  // one hidden file input serves both "add image" and "replace image" (replaceId set)
  let imageTarget = null;
  function pickImage(replaceId) { imageTarget = replaceId || null; const i = $('file-image'); i.value = ''; i.click(); }
  function onImageFile(f) {
    if (!f) return;
    const job = imageTarget ? MARQ.Elements.replaceImage(imageTarget, f) : MARQ.Elements.addImage(f);
    imageTarget = null; job.then(() => toast('Image added'), e => toast(e.message, true));
  }

  /* ---------- right properties panel ---------- */
  // Element sections are built by ElementPanel into #el-props; the label sections below are always available.
  const SECTIONS = [['Label', 'label'], ['Canvas', 'canvas'], ['Margins', 'margins']];
  const LS = () => MARQ.LabelSpec, U = () => MARQ.Units, unit = () => S().app.unit;
  const shown = mm => U().display(mm, unit());                       // stored mm -> number in the current unit
  const range = (lo, hi) => U().format(lo, unit()) + ' and ' + U().format(hi, unit());

  // text input holding a length in the current display unit; accepts "12", "12.5", "1,5", "2in", "10 mm"
  function numField(lbl, id, onSet, cls) {
    const w = el('label', 'fld ' + (cls || ''), lbl), i = el('input');
    i.type = 'text'; i.id = id; i.inputMode = 'decimal'; i.autocomplete = 'off'; i.spellcheck = false;
    i.onchange = e => onSet(U().parse(e.target.value, unit()), e.target);
    w.append(i); return w;
  }
  function colorField(lbl, id, onSet) {
    const w = el('label', 'fld', lbl), i = el('input'); i.type = 'color'; i.id = id; i.onchange = e => onSet(e.target.value); w.append(i); return w;
  }
  function reject(input, msg) { // bad input: explain, flash the field, put the real value back
    toast(msg, true);
    const f = input.closest('.fld'); if (f) { f.classList.add('err'); setTimeout(() => f.classList.remove('err'), 1600); }
    syncProps(true);
  }

  function setLabel(w, h) { MARQ.Store.commit('label size', s => { LS().setSize(s.project.label, w, h); }); }
  function setSize(axis, mm, input) {
    const L = S().project.label;
    if (LS().validateSize(mm)) return reject(input, 'Enter a size between ' + range(LS().MIN_MM, LS().MAX_MM));
    MARQ.Store.commit('label size', s => { LS().setSize(s.project.label, axis === 'width' ? mm : L.width, axis === 'height' ? mm : L.height); });
  }
  function setPreset(id) {
    MARQ.Store.commit('label preset', s => { LS().setPreset(s.project.label, id); });
    if (id === 'custom') { const i = $('label-w'); i.focus(); i.select(); }
  }
  function setOrientation(o) {
    if (S().project.label.orientation === o) return; // orientation always mirrors width/height (squares keep their flag)
    MARQ.Store.commit('orientation', s => { LS().setOrientation(s.project.label, o); });
  }
  function setBorderWidth(mm, input) {
    const err = LS().validateBorder(S().project.label, mm);
    if (err) return reject(input, 'Border must be between ' + range(0, err.max));
    MARQ.Store.commit('border', s => { s.project.label.borderWidth = Math.round(mm * 1e4) / 1e4; });
  }
  function setMargin(side, mm, input) {
    const err = LS().validateMargin(S().project.label, side, mm);
    if (err) return reject(input, 'Margin must be between ' + range(0, err.max));
    MARQ.Store.commit('margin', s => { LS().setMargin(s.project.label, side, mm); });
  }
  function setGridSize(mm, input) {
    if (!(mm >= 0.1 && mm <= 500)) return reject(input, 'Grid size must be between ' + range(0.1, 500));
    MARQ.Store.commit('grid', s => { s.app.grid.size = Math.round(mm * 1e4) / 1e4; }, 'app');
  }

  function buildLabel(inn) {
    const pw = el('label', 'fld full', 'Preset'), ps = el('select'); ps.id = 'label-preset';
    LS().PRESETS.forEach(p => ps.add(new Option(p.name, p.id))); ps.add(new Option('Custom', 'custom'));
    ps.onchange = e => setPreset(e.target.value); pw.append(ps);
    const u = el('select'); u.id = 'unit-select'; U().list.forEach(x => u.add(new Option(x, x)));
    u.onchange = e => MARQ.Store.commit('unit', st => { st.app.unit = e.target.value; }, 'app');
    const uw = el('label', 'fld full', 'Unit'); uw.append(u);
    const seg = el('div', 'seg');
    [['portrait', '▯ Portrait'], ['landscape', '▭ Landscape']].forEach(([id, t]) => {
      const b = el('button', 'chip', t); b.type = 'button'; b.id = 'orient-' + id; b.onclick = () => setOrientation(id); seg.append(b);
    });
    const ow = el('div', 'fld full', 'Orientation'); ow.append(seg);
    inn.append(pw, numField('Width', 'label-w', (mm, i) => setSize('width', mm, i)), numField('Height', 'label-h', (mm, i) => setSize('height', mm, i)), uw, ow);
  }
  function buildCanvas(inn) {
    inn.append(
      colorField('Background', 'label-bg', v => MARQ.Store.commit('background', s => { s.project.label.background = v; })),
      colorField('Border colour', 'label-border-color', v => MARQ.Store.commit('border', s => { s.project.label.borderColor = v; })),
      numField('Border width', 'label-border-w', setBorderWidth),
      numField('Grid spacing', 'grid-size', setGridSize));
  }
  function buildMargins(inn) {
    [['Top', 'top'], ['Bottom', 'bottom'], ['Left', 'left'], ['Right', 'right']].forEach(([l, side]) => inn.append(numField(l, 'm-' + side, (mm, i) => setMargin(side, mm, i))));
    inn.append(el('div', 'hint', 'Margins mark the safe area. The dashed guide is for the editor only and never prints.'));
  }
  function renderProps() {
    const p = $('props'); p.textContent = '';
    const box = el('div'); box.id = 'el-props'; p.append(box); MARQ.ElementPanel.init(box);
    SECTIONS.forEach(([title, kind]) => {
      const s = el('section', 'sec'), h = el('button', null, title), inn = el('div', 'in');
      h.onclick = () => s.classList.toggle('closed');
      if (kind === 'label') buildLabel(inn); else if (kind === 'canvas') buildCanvas(inn); else buildMargins(inn);
      s.append(h, inn); p.append(s);
    });
  }
  // push model values into the panel; never overwrite the field the user is typing in (unless force)
  function syncProps(force) {
    const st = S(), L = st.project.label, set = (id, v) => { const e = $(id); if (e && (force || document.activeElement !== e)) e.value = v; };
    set('label-preset', L.preset); $('unit-select').value = unit();
    set('label-w', shown(L.width)); set('label-h', shown(L.height));
    set('label-bg', L.background); set('label-border-color', L.borderColor); set('label-border-w', shown(L.borderWidth));
    set('grid-size', shown(st.app.grid.size));
    LS().SIDES.forEach(side => set('m-' + side, shown(L.margin[side])));
    ['portrait', 'landscape'].forEach(o => $('orient-' + o).setAttribute('aria-pressed', L.orientation === o));
  }

  /* ---------- state refresh ---------- */
  function refresh() {
    const st = S(), u = st.app.unit, L = st.project.label;
    $('project-name').value = st.project.meta.name;
    syncProps(false); MARQ.ElementPanel.sync(false);
    $('btn-grid').setAttribute('aria-pressed', st.app.grid.show); $('btn-rulers').setAttribute('aria-pressed', st.app.rulers);
    $('btn-undo').disabled = !MARQ.Store.canUndo(); $('btn-redo').disabled = !MARQ.Store.canRedo();
    $('zoom-label').textContent = Math.round(st.app.view.zoom * 100) + '%';
    $('btn-zoom-in').disabled = st.app.view.zoom >= MARQ.Viewport.MAX_ZOOM - 1e-9; $('btn-zoom-out').disabled = st.app.view.zoom <= MARQ.Viewport.MIN_ZOOM + 1e-9;
    $('st-size').textContent = MARQ.Units.format(L.width, u) + ' × ' + MARQ.Units.format(L.height, u);
    const lay = MARQ.PrintPlanner.layout(st.project.page, L);
    $('st-sheet').textContent = st.project.page.size + ': ' + lay.cols + '×' + lay.rows + ' = ' + lay.perPage + ' labels/page';
    syncRecordNav();
    const ds = currentData(); $('btn-data').disabled = false; $('btn-data').title = ds ? ds.totalRecords + ' rows loaded' : 'No data imported yet';
    if (tool === 'templates' || tool === 'layers') renderFlyout();
  }
  function refreshLibs() {
    const f = MARQ.Barcodes.formats(), has = id => f.some(x => x.id === id && x.available), x = MARQ.Data.excelStatus();
    const sheet = x.ok ? '✓' + (x.version ? ' ' + x.version : '') + (x.outdated ? ' ⚠ update' : '') : '✗ (Excel off, CSV ok)';
    $('st-libs').textContent = 'SheetJS ' + sheet + '  Barcode ' + (has('CODE128') ? '✓' : '✗') + '  QR ' + (has('QR') ? '✓' : '✗');
    $('st-libs').title = x.ok ? (x.outdated ? 'SheetJS ' + x.version + ' is older than 0.20.2 (known security advisories). Replace vendor/xlsx.full.min.js; see vendor/README.md.' : 'SheetJS ' + (x.version || '') + ' loaded from vendor/xlsx.full.min.js')
      : 'Excel (.xlsx/.xls) import is unavailable: vendor/xlsx.full.min.js is missing or invalid. CSV import still works. See vendor/README.md.';
    $('btn-excel').title = x.ok ? 'Import an Excel (.xlsx, .xls) or CSV file' : 'Import a CSV file. Excel (.xlsx/.xls) import needs vendor/xlsx.full.min.js (see vendor/README.md)';
  }
  // Stage 07B: record navigation. Only touches the DOM when a value changed, so pan/zoom/other state changes cost nothing.
  function syncRecordNav() {
    const n = MARQ.Data.recordCount(), i = MARQ.Data.previewIndex(), box = $('rec-nav'), num = $('rec-num');
    box.hidden = $('rec-sep').hidden = !n;
    if (!n) return;
    if ($('rec-total').textContent !== String(n)) { $('rec-total').textContent = n; num.max = n; }
    if (document.activeElement !== num && num.value !== String(i + 1)) num.value = i + 1;
    $('rec-prev').disabled = i <= 0; $('rec-next').disabled = i >= n - 1;
  }
  const currentData = () => { const s = S(), id = s.project.dataBinding && s.project.dataBinding.datasetId; return id && s.data[id]; };

  /* ---------- modals ---------- */
  function modal(title, build) { $('modal-title').textContent = title; const b = $('modal-body'); b.textContent = ''; build(b); $('modal').showModal(); }
  const projectName = project => project.meta && project.meta.name || 'Untitled Project';
  function showDatasetRecovery(result) {
    if (result.error) toast('Could not restore the saved spreadsheet (' + result.error.message + '). Re-import the original spreadsheet if it is unavailable.', true);
    else if (result.missing) toast('This project requires its original spreadsheet to be re-imported. Use Import Excel to restore its data.', true);
  }
  async function restoreDataset(project) {
    const result = await MARQ.Data.restoreProjectDataset(project);
    showDatasetRecovery(result);
    return result;
  }
  async function applyProject(project) {
    MARQ.Images.clear();
    MARQ.Store.replaceProject(project);
    const result = await MARQ.Data.restoreProjectDataset(project);
    MARQ.CanvasView.fit();
    return result;
  }
  function projectAction(label, run, extra) {
    const button = el('button', 'chip act' + (extra ? ' ' + extra : ''), label);
    button.type = 'button';
    button.onclick = async () => {
      button.disabled = true;
      try { await run(); }
      catch (error) {
        console.error(error);
        toast('Project action failed: ' + (error && error.message || error), true);
      } finally { button.disabled = false; }
    };
    return button;
  }
  async function loadProject(id) {
    if (id === S().project.id) { $('modal').close(); return; }
    await MARQ.Storage.saveProject(S().project, { activate: false });
    const project = await MARQ.Storage.loadProject(id);
    if (!project) throw new Error('The selected project no longer exists.');
    await MARQ.Storage.saveProject(project);
    const recovery = await applyProject(project);
    $('modal').close();
    toast('Opened "' + projectName(project) + '".');
    showDatasetRecovery(recovery);
  }
  async function duplicateProject(id) {
    await MARQ.Storage.saveProject(S().project, { activate: false });
    const project = await MARQ.Storage.duplicateProject(id);
    const recovery = await applyProject(project);
    $('modal').close();
    toast('Duplicated "' + projectName(project) + '".');
    showDatasetRecovery(recovery);
  }
  async function renameProject(id, currentName) {
    const name = window.prompt('Project name', currentName);
    if (name == null) return;
    const clean = name.trim().slice(0, 100);
    if (!clean) { toast('Project name cannot be empty.', true); return; }
    if (id === S().project.id) {
      MARQ.Store.commit('rename project', state => { state.project.meta.name = clean; });
      await MARQ.Storage.saveProject(S().project);
    } else {
      const project = await MARQ.Storage.loadProject(id);
      if (!project) throw new Error('The selected project no longer exists.');
      project.meta.name = clean;
      project.meta.modified = new Date().toISOString();
      await MARQ.Storage.saveProject(project, { activate: false });
    }
    toast('Project renamed.');
    await renderProjectManager();
  }
  async function deleteProject(id, name) {
    if (!window.confirm('Delete the project "' + name + '"? This cannot be undone.')) return;
    await MARQ.Storage.deleteProject(id);
    if (id === S().project.id) {
      const project = MARQ.Model.createProject();
      await MARQ.Storage.saveProject(project);
      await applyProject(project);
    }
    toast('Project deleted.');
    await renderProjectManager();
  }
  async function exportProject(id) {
    const project = id === S().project.id ? S().project : await MARQ.Storage.loadProject(id);
    if (!project) throw new Error('The selected project no longer exists.');
    MARQ.Storage.exportFile(project);
  }
  async function renderProjectManager() {
    const body = $('modal-body');
    if (!body) return;
    const projects = await MARQ.Storage.listProjects();
    if (!$('modal').open || $('modal-title').textContent !== 'Projects') return;
    body.textContent = '';
    const actions = el('div', 'project-manager-actions');
    actions.append(
      projectAction('Export backup (.marq.json)', () => exportProject(S().project.id)),
      projectAction('Import backup (.marq.json)', () => { $('modal').close(); $('file-open').click(); })
    );
    body.appendChild(actions);
    if (!projects.length) {
      body.appendChild(el('div', 'empty', 'No saved projects yet. Your current design will be saved automatically.'));
      return;
    }
    const list = el('div', 'project-list');
    projects.forEach(project => {
      const card = el('article', 'project-item');
      const heading = el('div', 'project-heading');
      heading.append(el('strong', null, project.name), el('span', 'tag', project.id === S().project.id ? 'Current' : 'Saved'));
      card.append(heading);
      const modified = project.modified ? new Date(project.modified).toLocaleString() : 'Not modified';
      card.appendChild(el('small', 'project-meta', project.width + ' × ' + project.height + ' mm · ' + project.elementCount + ' elements · ' + modified));
      const buttons = el('div', 'project-actions');
      buttons.append(
        projectAction('Load', () => loadProject(project.id), 'project-load'),
        projectAction('Rename', () => renameProject(project.id, project.name)),
        projectAction('Duplicate', () => duplicateProject(project.id)),
        projectAction('Export backup', () => exportProject(project.id)),
        projectAction('Delete', () => deleteProject(project.id, project.name), 'danger')
      );
      card.appendChild(buttons);
      list.appendChild(card);
    });
    body.appendChild(list);
  }
  async function openProjectManager() {
    const dialog = $('modal');
    if (dialog.open) dialog.close();
    $('modal-title').textContent = 'Projects';
    $('modal-body').textContent = '';
    $('modal-body').appendChild(el('div', 'empty', 'Saving current project…'));
    dialog.classList.remove('print-wide');
    dialog.showModal();
    try {
      await MARQ.Storage.saveProject(S().project);
      await renderProjectManager();
    } catch (error) {
      console.error(error);
      $('modal-body').textContent = '';
      $('modal-body').appendChild(el('div', 'empty', 'Could not open projects: ' + (error && error.message || error)));
      toast('Could not open projects: ' + (error && error.message || error), true);
    }
  }
  async function createProject() {
    if (!window.confirm('Start a new project? The current project will be saved and remain available.')) return;
    await MARQ.Storage.saveProject(S().project, { activate: false });
    const project = MARQ.Model.createProject();
    await MARQ.Storage.saveProject(project);
    await applyProject(project);
    toast('New project created.');
  }
  function printPreview() { if (MARQ.PrintConfig) MARQ.PrintConfig.show(); }
  function showShortcuts() {
    modal('Keyboard shortcuts', body => {
      const rows = [
        ['Save locally', 'Ctrl+S'], ['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Y / Ctrl+Shift+Z'],
        ['Copy / Paste / Duplicate', 'Ctrl+C / Ctrl+V / Ctrl+D'], ['Select all visible elements', 'Ctrl+A'],
        ['Move selected elements', 'Arrow keys (0.2 mm)'], ['Move selected elements precisely', 'Shift+Arrow keys (1 mm)'],
        ['Bring forward / Send backward', 'Ctrl+] / Ctrl+['], ['Bring to front / Send to back', 'Ctrl+Shift+] / Ctrl+Shift+['],
        ['Zoom in / out', 'Ctrl++ / Ctrl+-'], ['Fit / 100% zoom', 'Ctrl+0 / Ctrl+1'],
        ['Previous / Next data record', 'Alt+← / Alt+→'], ['Print setup / print', 'Ctrl+P'],
        ['Finish / cancel inline text editing', 'Enter / Escape'],
        ['Keyboard shortcuts', 'F1']
      ];
      const table = el('table', 'shortcut-table'), head = el('thead'), hr = el('tr');
      ['Action', 'Shortcut'].forEach(text => hr.appendChild(el('th', null, text)));
      head.appendChild(hr); table.appendChild(head);
      const rowsNode = el('tbody');
      rows.forEach(([action, shortcut]) => {
        const row = el('tr'); row.append(el('td', null, action), el('td', null, shortcut)); rowsNode.appendChild(row);
      });
      table.appendChild(rowsNode); body.appendChild(table);
      body.appendChild(el('p', 'hint', 'Save locally stores the project in this browser on this device. Export backup downloads a portable project file; spreadsheet contents are not included.'));
    });
  }

  function init() {
    renderRail(); renderFlyout(); renderProps();
    $('project-name').onchange = e => MARQ.Store.commit('rename', s => { s.project.meta.name = e.target.value.trim() || 'Untitled Label'; });
    $('btn-grid').onclick = () => MARQ.Store.commit('grid', s => { s.app.grid.show = !s.app.grid.show; }, 'app');
    $('btn-rulers').onclick = () => MARQ.Store.commit('rulers', s => { s.app.rulers = !s.app.rulers; }, 'app');
    $('btn-undo').onclick = () => MARQ.Store.undo(); $('btn-redo').onclick = () => MARQ.Store.redo();
    $('btn-zoom-in').onclick = () => MARQ.CanvasView.zoomBy(1.25); $('btn-zoom-out').onclick = () => MARQ.CanvasView.zoomBy(0.8);
    $('btn-zoom-100').onclick = () => MARQ.CanvasView.zoomTo(1); $('btn-fit').onclick = () => MARQ.CanvasView.fit();
    $('btn-new').onclick = () => createProject().catch(error => toast('Could not create project: ' + error.message, true));
    $('btn-save').onclick = () => MARQ.Storage.saveProject(S().project).then(() => toast('Project saved on this device.')).catch(error => toast('Save failed: ' + error.message, true));
    $('btn-shortcuts').onclick = showShortcuts;
    $('btn-open').onclick = () => openProjectManager();
    $('file-open').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const project = await MARQ.Storage.importFile(f);
        await MARQ.Storage.saveProject(S().project, { activate: false });
        await MARQ.Storage.saveProject(project);
        const recovery = await applyProject(project);
        toast('Imported "' + f.name + '".');
        showDatasetRecovery(recovery);
      } catch (error) { toast('Import failed: ' + error.message, true); }
    };
    $('file-image').onchange = e => { const f = e.target.files[0]; e.target.value = ''; onImageFile(f); };
    $('btn-pprev').onclick = printPreview; $('btn-print').onclick = printPreview;
    $('rec-prev').onclick = () => MARQ.Data.stepPreview(-1); $('rec-next').onclick = () => MARQ.Data.stepPreview(1);
    const jump = () => { const v = parseInt($('rec-num').value, 10); MARQ.Data.setPreviewIndex(Number.isFinite(v) ? v - 1 : MARQ.Data.previewIndex()); $('rec-num').value = MARQ.Data.previewIndex() + 1; };
    $('rec-num').onchange = jump; $('rec-num').onkeydown = e => { if (e.key === 'Enter') { jump(); e.target.blur(); } else if (e.key === 'Escape') { e.target.value = MARQ.Data.previewIndex() + 1; e.target.blur(); } };
    document.addEventListener('keydown', e => { if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !$('modal').open) { e.preventDefault(); MARQ.Data.stepPreview(e.key === 'ArrowLeft' ? -1 : 1); } });
    $('modal-x').onclick = () => $('modal').close();
    $('modal').onclick = e => { if (e.target === $('modal')) $('modal').close(); };
    document.addEventListener('keydown', e => {
      if (e.key === 'F1' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        e.preventDefault(); if (!$('modal').open) showShortcuts(); return;
      }
      if (!(e.ctrlKey || e.metaKey) || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'p') {
        e.preventDefault();
        if (MARQ.PrintConfig && MARQ.PrintConfig.ui && MARQ.PrintConfig.ui.open) MARQ.PrintConfig.print();
        else if (!$('modal').open) printPreview();
      }
      else if (k === 'z') { e.preventDefault(); e.shiftKey ? MARQ.Store.redo() : MARQ.Store.undo(); }
      else if (k === 'y') { e.preventDefault(); MARQ.Store.redo(); }
      else if (k === 's') { e.preventDefault(); $('btn-save').click(); }
      else if (k === '=' || k === '+') { e.preventDefault(); MARQ.CanvasView.zoomBy(1.25); }
      else if (k === '-') { e.preventDefault(); MARQ.CanvasView.zoomBy(0.8); }
      else if (k === '0') { e.preventDefault(); MARQ.CanvasView.fit(); }
      else if (k === '1') { e.preventDefault(); MARQ.CanvasView.zoomTo(1); }
    });
    MARQ.Bus.on('cursor:moved', pt => { const u = unit(); $('st-cursor').textContent = pt ? 'X ' + U().display(pt.x, u) + '   Y ' + U().display(pt.y, u) + ' ' + u : ''; });
    MARQ.Bus.on('state:changed', refresh); MARQ.Bus.on('state:replaced', refresh);
    MARQ.Bus.on('storage:saved', e => { $('st-saved').textContent = 'Autosaved ' + e.at.toLocaleTimeString(); });
    MARQ.Bus.on('storage:error', e => toast('Autosave failed: ' + e.error.message, true));
    refresh(); refreshLibs();
  }
  MARQ.Shell = { init, toast, pickImage, restoreDataset };
})(window.MARQ = window.MARQ || {});
