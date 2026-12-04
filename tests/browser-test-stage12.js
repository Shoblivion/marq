// Run with Playwright + Chromium: node tests/browser-test-stage12.js
// Exercises the template library through its UI and checks complete design snapshots.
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
  await page.waitForSelector('#template-manager');
  const name = 'Stage 12 verification ' + Date.now();
  const exactCard = title => page.locator('.template-item').filter({ has: page.getByText(title, { exact: true }) });
  await page.evaluate(() => {
    const project = MARQ.Store.state.project;
    const text = MARQ.Model.createElement('text', { name: 'Mapped asset text', props: { text: 'Asset {{Asset_ID}}' }, bindings: { text: 'Asset {{Asset_ID}}' } });
    const barcode = MARQ.Model.createElement('barcode', { name: 'Serial barcode', props: { format: 'CODE128', value: 'SAMPLE-1', moduleWidth: 0.4 }, bindings: { value: '{{Serial}}' } });
    const assetId = 'stage12-test-image';
    const image = MARQ.Model.createElement('image', { name: 'Asset image', props: { assetId, fit: 'contain' } });
    project.meta.name = 'Stage 12 design';
    project.label.width = 85;
    project.label.height = 42;
    project.label.background = '#fefefe';
    project.page.size = 'Custom';
    project.page.width = 220;
    project.page.height = 310;
    project.dataBinding = { datasetId: 'stage12-dataset', previewIndex: 4, rowFilter: { status: 'active' } };
    project.assets[assetId] = { name: 'one-pixel.png', mime: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pWQAAAAASUVORK5CYII=', w: 1, h: 1 };
    project.elements = [text, barcode, image];
    MARQ.Store.commit('prepare template test', () => {});
  });
  await page.click('#template-manager .template-save');
  await page.fill('#template-name', name);
  await page.fill('#template-category', 'Safety Equipment');
  await page.click('#modal-body button[type=submit]');
  await page.waitForFunction(title => MARQ.TemplateLibrary.list().then(items => items.some(item => item.name === title)), name);
  let state = await page.evaluate(async title => {
    const item = (await MARQ.TemplateLibrary.list()).find(template => template.name === title);
    return {
      count: (await MARQ.TemplateLibrary.list()).length,
      category: item.category,
      label: [item.project.label.width, item.project.label.height],
      page: [item.project.page.size, item.project.page.width, item.project.page.height],
      mappings: item.project.elements.map(element => element.bindings),
      barcode: item.project.elements.find(element => element.type === 'barcode').props,
      asset: !!item.project.assets['stage12-test-image'],
      dataBinding: item.project.dataBinding
    };
  }, name);
  test('saving stores the complete design, data mappings, barcode settings, and assets', state.category === 'Safety Equipment'
    && state.label.join() === '85,42' && state.page.join() === 'Custom,220,310'
    && state.mappings[0].text === 'Asset {{Asset_ID}}' && state.mappings[1].value === '{{Serial}}'
    && state.barcode.moduleWidth === 0.4 && state.asset && state.dataBinding.datasetId === 'stage12-dataset', state);

  await page.fill('#template-search', name);
  test('template search finds saved names', await page.locator('.template-item').count() === 1);
  await page.selectOption('#template-filter', 'Safety Equipment');
  test('category filter shows matching templates', await page.locator('.template-item').count() === 1);
  await page.click('.template-item button:has-text("Preview")');
  await page.waitForFunction(() => document.querySelector('.template-preview-canvas')?.width > 0);
  test('template preview renders the saved design', await page.locator('.template-preview-canvas').count() === 1);
  await page.click('#modal-x');

  await page.click('.template-item button:has-text("Edit")');
  await page.fill('#template-name', name + ' renamed');
  await page.fill('#template-category', 'Office Equipment');
  await page.click('#modal-body button[type=submit]');
  await page.waitForFunction(title => MARQ.TemplateLibrary.list().then(items => items.some(item => item.name === title && item.category === 'Office Equipment')), name + ' renamed');
  await page.locator('#template-search').fill('');
  await page.locator('#template-filter').selectOption('');
  test('renaming and categorizing updates the saved template', await exactCard(name + ' renamed').count() === 1);

  const originalTemplate = await page.evaluate(async title =>
    (await MARQ.TemplateLibrary.list()).find(item => item.name === title), name + ' renamed');
  await exactCard(name + ' renamed').locator('button:has-text("Duplicate")').click();
  await page.waitForFunction(title => MARQ.TemplateLibrary.list().then(items => items.some(item => item.name === title + ' copy')), name + ' renamed');
  await page.waitForFunction(title => {
    const names = [...document.querySelectorAll('.template-item strong')].map(node => node.textContent);
    return names.includes(title) && names.includes(title + ' copy');
  }, name + ' renamed');
  const duplicateResult = await page.evaluate(async ({ title, original }) => {
    const items = await MARQ.TemplateLibrary.list();
    const savedOriginal = items.find(item => item.id === original.id);
    const duplicate = items.find(item => item.name === title + ' copy');
    const stable = value => Array.isArray(value) ? value.map(stable)
      : value && typeof value === 'object'
        ? Object.keys(value).sort().reduce((result, key) => { result[key] = stable(value[key]); return result; }, {})
        : value;
    const normalizeDesign = template => {
      const project = JSON.parse(JSON.stringify(template.project));
      if (project.meta) project.meta.name = 'normalized template name';
      return JSON.stringify(stable(project));
    };
    return {
      names: items.map(item => item.name),
      originalId: original.id,
      savedOriginalId: savedOriginal && savedOriginal.id,
      duplicateId: duplicate && duplicate.id,
      originalUnchanged: !!savedOriginal && JSON.stringify(stable(savedOriginal)) === JSON.stringify(stable(original)),
      distinctIdentity: !!duplicate && duplicate.id !== original.id,
      duplicateDesignPreserved: !!duplicate && normalizeDesign(duplicate) === normalizeDesign(original),
      originalVisibleCount: [...document.querySelectorAll('.template-item strong')].filter(node => node.textContent === title).length,
      duplicateVisibleCount: [...document.querySelectorAll('.template-item strong')].filter(node => node.textContent === title + ' copy').length
    };
  }, { title: name + ' renamed', original: originalTemplate });
  test('duplicating creates an independent template with unchanged original and preserved design',
    duplicateResult.originalUnchanged && duplicateResult.distinctIdentity && duplicateResult.duplicateDesignPreserved
      && duplicateResult.originalVisibleCount === 1 && duplicateResult.duplicateVisibleCount === 1, duplicateResult);

  const originalProjectId = await page.evaluate(() => MARQ.Store.state.project.id);
  await exactCard(name + ' renamed').locator('button:has-text("Load")').click();
  await page.waitForFunction(title => MARQ.Store.state.project.meta.name === title, name + ' renamed');
  state = await page.evaluate(async id => {
    const project = MARQ.Store.state.project, previous = await MARQ.Storage.loadProject(id);
    return {
      id: project.id,
      name: project.meta.name,
      label: [project.label.width, project.label.height],
      page: [project.page.size, project.page.width, project.page.height],
      mappings: project.elements.map(element => element.bindings),
      barcode: project.elements.find(element => element.type === 'barcode').props,
      asset: !!project.assets['stage12-test-image'],
      dataBinding: project.dataBinding,
      previousSaved: !!previous && previous.meta.name === 'Stage 12 design'
    };
  }, originalProjectId);
  test('loading opens a new project with mappings and barcode data intact', state.id !== originalProjectId
    && state.name === name + ' renamed' && state.label.join() === '85,42'
    && state.page.join() === 'Custom,220,310'
    && state.mappings[0].text === 'Asset {{Asset_ID}}' && state.mappings[1].value === '{{Serial}}'
    && state.barcode.moduleWidth === 0.4 && state.asset && state.dataBinding.datasetId === 'stage12-dataset'
    && state.dataBinding.previewIndex === 4 && state.dataBinding.rowFilter.status === 'active'
    && state.previousSaved, state);

  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForSelector('#template-manager');
  await page.waitForFunction(title => MARQ.TemplateLibrary.list().then(items => items.some(item => item.name === title)), name + ' renamed');
  test('saved templates persist after reopening the application', await page.evaluate(async title => (await MARQ.TemplateLibrary.list()).some(item => item.name === title), name + ' renamed'));

  await page.evaluate(() => { window.__templateConfirmCalls = 0; window.confirm = () => { window.__templateConfirmCalls++; return false; }; });
  await page.click('#template-manager .template-save');
  await page.fill('#template-name', name + ' renamed');
  await page.click('#modal-body button[type=submit]');
  await page.waitForFunction(() => window.__templateConfirmCalls === 1);
  await page.waitForTimeout(100);
  test('saving over an existing name requires explicit confirmation', await page.evaluate(async title => {
    const item = (await MARQ.TemplateLibrary.list()).find(template => template.name === title);
    return window.__templateConfirmCalls === 1 && item.project.label.width === 85;
  }, name + ' renamed'));
  await page.click('#modal-x');

  await page.evaluate(() => { window.confirm = () => true; });
  for (const suffix of [' renamed copy', ' renamed']) {
    const item = exactCard(name + suffix);
    if (await item.count()) {
      await item.locator('button:has-text("Delete")').click();
      await page.waitForFunction(title => MARQ.TemplateLibrary.list().then(items => !items.some(template => template.name === title)), name + suffix);
      await item.waitFor({ state: 'detached' });
    }
  }
  const remainingTemplates = await page.evaluate(async title =>
    (await MARQ.TemplateLibrary.list()).filter(item => item.name.startsWith(title)).map(item => item.name), name);
  test('deleting removes saved templates from persistent storage', remainingTemplates.length === 0, remainingTemplates);

  test('no application page errors', errors.length === 0, errors);
  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
