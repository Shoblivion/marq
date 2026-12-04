// Run with Playwright + Chromium: node tests/browser-test-stage11.js
// Covers calibration artwork, per-printer persistence, positioning, and separation from design dimensions.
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
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.evaluate(() => {
    window.__printCalls = 0;
    window.print = () => { window.__printCalls++; };
  });
  const original = await page.evaluate(() => ({
    width: MARQ.Store.state.project.label.width,
    height: MARQ.Store.state.project.label.height
  }));
  await page.click('#btn-print');
  await page.fill('#pc-cal-scale', '102');
  await page.press('#pc-cal-scale', 'Tab');
  await page.fill('#pc-cal-x', '1.5');
  await page.press('#pc-cal-x', 'Tab');
  await page.fill('#pc-cal-y', '-2');
  await page.press('#pc-cal-y', 'Tab');
  await page.fill('#pc-cal-profile-name', 'Desk printer');
  await page.click('#pc-cal-profile-name + button');
  let state = await page.evaluate(() => ({
    label: [MARQ.Store.state.project.label.width, MARQ.Store.state.project.label.height],
    saved: JSON.parse(localStorage.getItem('marq.printCalibration.v1')),
    profile: document.getElementById('pc-cal-profile').value
  }));
  test('saving calibration preserves label design dimensions and stores a separate named printer profile', state.label.join() === original.width + ',' + original.height
    && state.profile === 'Desk printer' && state.saved.profiles['Desk printer'].scale === 1.02
    && state.saved.profiles['Desk printer'].offsetX === 1.5 && state.saved.profiles['Desk printer'].offsetY === -2, state);

  await page.selectOption('#pc-cal-profile', 'Default printer');
  await page.fill('#pc-cal-scale', '99');
  await page.press('#pc-cal-scale', 'Tab');
  await page.selectOption('#pc-cal-profile', 'Desk printer');
  state = await page.evaluate(() => ({
    selected: document.getElementById('pc-cal-profile').value,
    scale: document.getElementById('pc-cal-scale').value,
    profiles: JSON.parse(localStorage.getItem('marq.printCalibration.v1')).profiles
  }));
  test('printer profiles keep independent calibration settings', state.selected === 'Desk printer'
    && state.scale === '102' && state.profiles['Default printer'].scale === 0.99
    && state.profiles['Desk printer'].scale === 1.02, state);

  await page.fill('#pc-cal-measured-x', '98');
  await page.fill('#pc-cal-measured-y', '102');
  await page.click('#pc-cal-verify');
  state = await page.evaluate(() => ({
    recommendation: document.getElementById('pc-cal-result').textContent,
    enabled: !document.getElementById('pc-cal-apply').disabled
  }));
  test('different measured axes produce separate scale recommendations and feed guidance', state.enabled
    && /horizontal: 104\.08%/.test(state.recommendation) && /vertical: 100\.00%/.test(state.recommendation)
    && /Check paper feed and driver settings/.test(state.recommendation), state);
  await page.fill('#pc-cal-measured-x', '100');
  await page.fill('#pc-cal-measured-y', '100');
  await page.click('#pc-cal-verify');
  state = await page.evaluate(() => ({
    recommendation: document.getElementById('pc-cal-result').textContent,
    enabled: !document.getElementById('pc-cal-apply').disabled
  }));
  test('matching ruler measurements recommend the current scale and allow applying it', state.enabled
    && /horizontal: 102\.00%/.test(state.recommendation) && /vertical: 102\.00%/.test(state.recommendation), state);
  await page.click('#pc-cal-apply');

  await page.click('#pc-cal-print');
  state = await page.evaluate(() => {
    const sheet = document.querySelector('.print-calibration-sheet'), content = document.querySelector('.print-content');
    const svg = sheet && sheet.querySelector('svg');
    const labels = svg ? Array.from(svg.querySelectorAll('text')).map(node => node.textContent) : [];
    return {
      calls: window.__printCalls,
      size: sheet && [sheet.style.width, sheet.style.height],
      transform: content && content.style.transform,
      viewBox: svg && svg.getAttribute('viewBox'),
      dimension: labels.find(text => text.includes('design size')),
      horizontalTicks: svg && svg.querySelectorAll('g:nth-of-type(2) line').length,
      rootVisible: !document.getElementById('print-root').hidden,
      printRule: document.getElementById('marq-print-page-rules').textContent
    };
  });
  test('calibration sheet prints rulers, a measurement grid, and the configured label outline', state.calls === 1
    && state.size.join() === '210mm,297mm' && state.transform.replace(/\s/g, '') === 'translate(1.5mm,-2mm)scale(1.02)'
    && state.dimension.includes(original.width + ' × ' + original.height + ' mm')
    && state.viewBox === '0 0 210 297' && state.rootVisible
    && /@page\{size:210mm 297mm;margin:0;\}/.test(state.printRule)
    && state.horizontalTicks >= 100, state);

  await page.evaluate(() => MARQ.PrintConfig.cleanupPrint());
  await page.click('#btn-print');
  await page.click('#pc-print');
  await page.waitForFunction(() => window.__printCalls === 2);
  state = await page.evaluate(() => ({
    transform: document.querySelector('#print-root .print-content').style.transform,
    labelSize: [MARQ.Store.state.project.label.width, MARQ.Store.state.project.label.height],
    printScale: MARQ.Store.state.project.page.scale
  }));
  test('normal label printing applies calibration to output while keeping project label and print scale unchanged', state.transform.replace(/\s/g, '') === 'translate(1.5mm,-2mm)scale(1.02)'
    && state.labelSize.join() === original.width + ',' + original.height && state.printScale === 1, state);

  await page.reload();
  await page.click('#btn-print');
  state = await page.evaluate(() => ({
    profile: document.getElementById('pc-cal-profile').value,
    scale: document.getElementById('pc-cal-scale').value,
    offsetX: document.getElementById('pc-cal-x').value,
    offsetY: document.getElementById('pc-cal-y').value,
    saved: JSON.parse(localStorage.getItem('marq.printCalibration.v1')).profiles['Desk printer']
  }));
  test('printer profile and adjustments persist across an application reload', state.profile === 'Desk printer'
    && state.scale === '102' && state.offsetX === '1.5' && state.offsetY === '-2'
    && state.saved.scale === 1.02 && state.saved.offsetX === 1.5 && state.saved.offsetY === -2, state);
  test('no browser page errors', errors.length === 0, errors);

  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
