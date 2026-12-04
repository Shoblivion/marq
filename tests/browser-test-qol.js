// Run with Playwright + Chromium: node tests/browser-test-qol.js
// Focused checks for editor alignment/groups, keyboard help, print presets, and actionable generator issues.
const { chromium } = require('playwright'); const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '../index.html');
let fails = 0;
let browser;
const t = (name, condition, extra) => { console.log(condition ? 'ok  ' : 'FAIL', name, condition || extra === undefined ? '' : '-> ' + JSON.stringify(extra)); if (!condition) fails++; };
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

(async () => {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
  await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await settle(page);

  const ids = await page.evaluate(() => {
    const list = [MARQ.Elements.add('rect'), MARQ.Elements.add('rect'), MARQ.Elements.add('rect')];
    list.forEach((id, i) => MARQ.Elements.setGeometry(id, { x: [10, 30, 70][i], y: [8, 24, 42][i], w: 30, h: 10 }));
    return list;
  });
  await page.evaluate(id => MARQ.CanvasView.select(id), ids[0]); await settle(page);
  t('size increment control exposes 0.1, 0.5, and 1 mm', await page.locator('#ep-size-step option').allTextContents().then(x => x.join() === '0.1,0.5,1'));
  await page.selectOption('#ep-size-step', '0.1'); await page.click('#ep-w-up'); await settle(page);
  t('size stepper applies the chosen increment', await page.evaluate(id => MARQ.Elements.get(id).w, ids[0]) === 30.1);
  await page.fill('#ep-w', '31.25'); await page.press('#ep-w', 'Tab'); await settle(page);
  t('size field remains directly editable', await page.evaluate(id => MARQ.Elements.get(id).w, ids[0]) === 31.25);

  await page.evaluate(ids => MARQ.Store.commit('test multi-select', state => { state.app.selection = ids; }, 'app'), ids); await settle(page);
  await page.locator('.rb[title="Layers"]').click(); await settle(page);
  t('multi-selection exposes alignment and distribution actions', await page.locator('#layers-align-left').count() === 1 && await page.locator('#layers-distribute-h').isEnabled());
  await page.click('#layers-align-top'); await settle(page);
  let geometry = await page.evaluate(ids => ids.map(id => MARQ.Elements.get(id).y), ids);
  t('align top uses the visual top edges', geometry.every(y => Math.abs(y - geometry[0]) < 0.001), geometry);
  await page.click('#layers-distribute-h'); await settle(page);
  geometry = await page.evaluate(ids => ids.map(id => MARQ.Elements.get(id).x), ids);
  const measuredGaps = await page.evaluate(ids => {
    const els = ids.map(id => MARQ.Elements.get(id)).sort((a, b) => a.x - b.x);
    return [els[1].x - els[0].x - els[0].w, els[2].x - els[1].x - els[1].w];
  }, ids);
  t('distribute horizontal creates even gaps', Math.abs(measuredGaps[0] - measuredGaps[1]) < 0.001, measuredGaps);
  await page.click('#layers-group'); await settle(page);
  let groups = await page.evaluate(ids => ids.map(id => MARQ.Elements.get(id).groupId), ids);
  t('group assigns one persisted group ID to selected elements', groups.every(id => id && id === groups[0]), groups);
  t('group membership survives project normalization', await page.evaluate(ids => {
    const copy = MARQ.Model.normalize(JSON.parse(JSON.stringify(MARQ.Store.state.project)));
    return ids.every(id => copy.elements.find(el => el.id === id).groupId === MARQ.Elements.get(id).groupId);
  }, ids));
  await page.evaluate(id => MARQ.CanvasView.select(id), ids[1]); await settle(page);
  t('selecting one grouped object selects its group', await page.evaluate(() => MARQ.Store.state.app.selection.length) === 3);
  await page.click('#layers-ungroup'); await settle(page);
  t('ungroup removes group membership', await page.evaluate(ids => ids.every(id => !MARQ.Elements.get(id).groupId), ids));

  await page.keyboard.press('F1'); await settle(page);
  t('F1 opens shortcut help', await page.locator('#modal-title').innerText() === 'Keyboard shortcuts' && await page.locator('.shortcut-table tr').count() >= 10);
  await page.locator('#modal-x').click(); await settle(page);
  t('save action is clearly labeled as local storage', (await page.locator('#btn-save').innerText()).includes('Save locally'));
  await page.click('#btn-open'); await settle(page);
  t('project manager distinguishes portable backup export', await page.getByRole('button', { name: 'Export backup (.marq.json)' }).count() === 1);
  await page.locator('#modal-x').click(); await settle(page);

  await page.click('#btn-print'); await settle(page); await settle(page);
  await page.fill('#pc-copies', '3'); await page.press('#pc-copies', 'Tab'); await settle(page);
  await page.locator('#pc-job-name').fill('Office setup');
  await page.click('text=Save current settings'); await settle(page);
  await page.fill('#pc-copies', '1'); await page.press('#pc-copies', 'Tab'); await settle(page);
  await page.selectOption('#pc-job-preset', 'Office setup'); await page.click('text=Apply preset'); await settle(page);
  t('applying a print preset restores saved job settings', await page.evaluate(() => MARQ.Store.state.project.page.copies) === 3);
  await page.locator('#modal-x').click(); await settle(page);
  await page.reload(); await settle(page);
  await page.click('#btn-print'); await settle(page); await settle(page);
  t('print presets persist locally across reloads', await page.locator('#pc-job-preset option').allTextContents().then(options => options.includes('Office setup')));
  await page.locator('#modal-x').click(); await settle(page);

  await page.evaluate(() => {
    const ds = MARQ.Data.fromAOA([['Asset'], ['A-1']], { fileName: 'qol.csv', sheetName: 'Assets' });
    MARQ.Store.state.data[ds.id] = ds; MARQ.Store.state.app.activeDatasetId = ds.id;
  });
  const badBarcode = await page.evaluate(() => {
    const id = MARQ.Elements.add('code128');
    MARQ.Elements.setBinding(id, 'value', '{{MissingColumn}}');
    return id;
  });
  await page.evaluate(() => MARQ.Generator.show()); await settle(page); await settle(page);
  t('generator missing-column issue offers direct navigation', await page.locator('#gen-notes .generator-issue button').count() === 1);
  if (await page.locator('#gen-notes .generator-issue button').count()) {
    await page.locator('#gen-notes .generator-issue button').click(); await settle(page);
    t('issue action closes generator and selects the affected element', !await page.locator('#modal').evaluate(dialog => dialog.open) && await page.evaluate(id => MARQ.Store.state.app.selection.includes(id), badBarcode));
  }
  t('no browser errors during QOL interactions', errors.length === 0, errors);
  await browser.close();
  process.exitCode = fails ? 1 : 0;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });
