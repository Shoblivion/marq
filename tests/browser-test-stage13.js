// Run with Playwright + Chromium: node tests/browser-test-stage13.js
// Exercises IndexedDB project management and full design-data round trips.
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '../index.html');
let failures = 0;
const test = (name, ok, detail) => {
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : '-> ' + JSON.stringify(detail));
  if (!ok) failures++;
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(URL);
  await page.waitForSelector('#btn-open');
  await page.evaluate(async () => {
    const projects = await MARQ.Storage.listProjects();
    for (const project of projects) if (project.name.startsWith('Stage 13 verification ')) await MARQ.Storage.deleteProject(project.id);
  });
  const name = 'Stage 13 verification ' + Date.now();
  await page.evaluate(title => {
    const project = MARQ.Store.state.project;
    const text = MARQ.Model.createElement('text', { name: 'Mapped product name', x: 7, y: 8, rotation: 12, props: { text: 'Product {{Product_ID}}', fontFamily: 'Arial', fontSize: 13, bold: true }, bindings: { text: 'Product {{Product_ID}}' } });
    const barcode = MARQ.Model.createElement('barcode', { name: 'Mapped serial barcode', x: 40, y: 12, props: { format: 'CODE128', value: 'SAMPLE-13', moduleWidth: 0.42, textSize: 9 }, bindings: { value: '{{Serial}}' } });
    const qr = MARQ.Model.createElement('qr', { name: 'Product QR', props: { value: 'https://example.test/13', ecLevel: 'Q', margin: 2 } });
    const assetId = 'stage13-test-image';
    const image = MARQ.Model.createElement('image', { name: 'Logo', props: { assetId, fit: 'contain' } });
    project.meta.name = title;
    project.label.width = 82;
    project.label.height = 43;
    project.label.background = '#fefefe';
    project.label.margin.left = 1.5;
    project.page.size = 'Custom';
    project.page.width = 215;
    project.page.height = 305;
    project.page.scale = 0.95;
    project.page.copies = 3;
    project.dataBinding = { datasetId: 'stage13-dataset', previewIndex: 6, rowFilter: { status: 'active' } };
    project.assets[assetId] = { name: 'logo.png', mime: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pWQAAAAASUVORK5CYII=', w: 1, h: 1 };
    project.elements = [text, barcode, qr, image];
    MARQ.Store.commit('prepare project test', () => {});
  }, name);
  await page.evaluate(() => MARQ.Storage.saveProject(MARQ.Store.state.project));
  const projectId = await page.evaluate(() => MARQ.Store.state.project.id);
  await page.evaluate(() => MARQ.Store.commit('test autosave', state => { state.project.page.copies = 4; }));
  await page.waitForTimeout(800);
  const autoSavedCopies = await page.evaluate(id => MARQ.Storage.loadProject(id).then(saved => saved.page.copies), projectId);
  test('project edits are automatically saved to IndexedDB', autoSavedCopies === 4, autoSavedCopies);
  await page.evaluate(() => MARQ.Store.commit('restore test copies', state => { state.project.page.copies = 3; }));
  await page.waitForTimeout(800);
  test('saved project appears in the project index', await page.evaluate(async title =>
    (await MARQ.Storage.listProjects()).some(item => item.name === title), name));
  let project = await page.evaluate(id => MARQ.Storage.loadProject(id), projectId);
  if (!project) throw new Error('The saved project could not be reopened by its persisted ID: ' + projectId);
  test('saving and reopening preserves canvas, print settings, elements, assets, mappings, and properties',
    !!project && project.label.width === 82 && project.label.height === 43 && project.label.margin.left === 1.5
    && project.page.size === 'Custom' && project.page.width === 215 && project.page.height === 305 && project.page.scale === 0.95 && project.page.copies === 3
    && project.elements.length === 4 && project.elements[0].x === 7 && project.elements[0].rotation === 12
    && project.elements[0].bindings.text === 'Product {{Product_ID}}'
    && project.elements[1].props.moduleWidth === 0.42 && project.elements[1].bindings.value === '{{Serial}}'
    && project.elements[2].props.ecLevel === 'Q' && !!project.assets['stage13-test-image']
    && project.dataBinding.datasetId === 'stage13-dataset', project && {
      label: project.label, page: project.page, elements: project.elements, assets: Object.keys(project.assets), dataBinding: project.dataBinding
    });

  const imported = await page.evaluate(async source => {
    const file = new File([JSON.stringify(source)], 'roundtrip.marq.json', { type: 'application/json' });
    return MARQ.Storage.importFile(file);
  }, project);
  test('JSON import validates and creates a separate project identity', imported.id !== project.id
    && imported.label.width === project.label.width && imported.elements[1].bindings.value === '{{Serial}}');
  const badImport = await page.evaluate(async () => {
    try {
      await MARQ.Storage.importFile(new File(['{"schema":999,"label":{},"elements":[]}'], 'unsupported.marq.json'));
      return '';
    } catch (error) { return error.message; }
  });
  test('corrupt or incompatible project JSON is rejected with a clear error', /unsupported schema version/.test(badImport), badImport);

  const importedName = name + ' imported';
  const importProject = Object.assign({}, project, { meta: Object.assign({}, project.meta, { name: importedName }) });
  await page.locator('#file-open').setInputFiles({
    name: 'stage13-import.marq.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(importProject))
  });
  await page.waitForFunction(title => MARQ.Store.state.project.meta.name === title, importedName);
  test('Import Project loads and persists a JSON file through the application UI',
    await page.evaluate(async title => (await MARQ.Storage.listProjects()).some(item => item.name === title), importedName));

  const duplicate = await page.evaluate(async id => MARQ.Storage.duplicateProject(id), project.id);
  test('duplicating produces a new stored project with complete design data', duplicate.id !== project.id
    && duplicate.meta.name === name + ' copy' && duplicate.elements[1].props.format === 'CODE128'
    && (await page.evaluate(async id => MARQ.Storage.loadProject(id), duplicate.id)).dataBinding.datasetId === 'stage13-dataset');

  await page.evaluate(() => {
    const exportFile = MARQ.Storage.exportFile;
    MARQ.Storage.exportFile = project => { window.__exportedProject = MARQ.Model.serializable(project); };
    window.__restoreExporter = () => { MARQ.Storage.exportFile = exportFile; };
  });
  await page.click('#btn-open');
  await page.waitForSelector('.project-item');
  const exactCard = title => page.locator('.project-item').filter({ has: page.getByText(title, { exact: true }) });
  await exactCard(name).locator('button:has-text("Export")').click();
  await page.waitForFunction(() => !!window.__exportedProject);
  let exported = await page.evaluate(() => window.__exportedProject);
  test('project export produces JSON-ready design data', exported.meta.name === name
    && exported.page.copies === 3 && exported.elements[0].bindings.text === 'Product {{Product_ID}}'
    && exported.elements[1].props.moduleWidth === 0.42 && !!exported.assets['stage13-test-image']);

  await page.evaluate(() => { window.prompt = () => 'Renamed Stage 13 project'; });
  await exactCard(name).locator('button:has-text("Rename")').click();
  await page.waitForFunction(title => MARQ.Storage.listProjects().then(items => items.some(item => item.name === title)), 'Renamed Stage 13 project');
  await exactCard('Renamed Stage 13 project').waitFor({ state: 'visible' });
  test('project manager renames and persists a saved project', await page.evaluate(async () => (await MARQ.Storage.listProjects()).some(item => item.name === 'Renamed Stage 13 project')));

  const calibrationBeforeLoad = await page.evaluate(() => window.localStorage.getItem('marq.printCalibration.v1'));
  const previousId = await page.evaluate(() => MARQ.Store.state.project.id);
  await exactCard('Renamed Stage 13 project').locator('button:has-text("Load")').click();
  await page.waitForFunction(title => MARQ.Store.state.project.meta.name === title, 'Renamed Stage 13 project');
  const loaded = await page.evaluate(async id => ({
    current: MARQ.Store.state.project.meta.name,
    previous: await MARQ.Storage.loadProject(id)
  }), previousId);
  test('project manager loads the selected project after saving the active one', loaded.current === 'Renamed Stage 13 project'
    && loaded.previous && loaded.previous.meta.name === importedName);

  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('#btn-open');
  const reopened = await page.evaluate(async title => {
    const project = await MARQ.Storage.loadLastProject();
    return {
      current: project && project.meta.name,
      stored: (await MARQ.Storage.listProjects()).some(item => item.name === title),
      calibration: window.localStorage.getItem('marq.printCalibration.v1')
    };
  }, 'Renamed Stage 13 project');
  test('projects, last-opened design, and independent printer calibration persist after a full app reload',
    reopened.current === 'Renamed Stage 13 project' && reopened.stored && reopened.calibration === calibrationBeforeLoad, reopened);

  await page.evaluate(() => { window.confirm = () => true; });
  await page.click('#btn-open');
  await page.waitForSelector('.project-item');
  for (const title of ['Renamed Stage 13 project', name + ' copy', importedName]) {
    const card = exactCard(title);
    if (await card.count()) {
      await card.locator('button:has-text("Delete")').click();
      await page.waitForFunction(value => MARQ.Storage.listProjects().then(items => !items.some(item => item.name === value)), title);
      await card.waitFor({ state: 'detached' });
    }
  }
  test('deleting selected projects removes them from IndexedDB', await page.evaluate(async title =>
    !(await MARQ.Storage.listProjects()).some(item => item.name === 'Renamed Stage 13 project'
      || item.name === title + ' copy' || item.name === title + ' imported'), name));

  await page.evaluate(() => window.__restoreExporter && window.__restoreExporter());
  test('no application page errors', errors.length === 0, errors);
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
