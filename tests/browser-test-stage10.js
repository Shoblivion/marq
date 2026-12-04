// Run with Playwright + Chromium: node tests/browser-test-stage10.js
// Covers generated output, selected records, printer handoff, barcode raster quality, CSS sizing, and page breaks.
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '../index.html');
let failures = 0;
const test = (name, ok, detail) => {
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : '-> ' + JSON.stringify(detail));
  if (!ok) failures++;
};
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await settle(page);
  await page.evaluate(() => {
    window.__printCalls = 0;
    window.print = () => { window.__printCalls++; };
    MARQ.Store.commit('print test data', state => {
      state.project.elements = [
        MARQ.Model.createElement('text', {
          id: 'print-test-text', name: 'Asset', x: 5, y: 5, w: 60, h: 7,
          props: { text: '{{Asset}}', autoHeight: false }, bindings: { text: '{{Asset}}' }
        }),
        MARQ.Model.createElement('barcode', {
          id: 'print-test-barcode', name: 'Barcode', x: 5, y: 15, w: 90, h: 22,
          props: { format: 'CODE128', value: '{{Asset}}', showText: false },
          bindings: { value: '{{Asset}}' }
        })
      ];
      const records = Array.from({ length: 12 }, (_, index) => ({
        id: 'record-' + index, sourceRow: index + 2, values: { asset: 'ASSET-' + String(index + 1).padStart(3, '0') },
        selected: index % 2 === 0, excluded: index === 11
      }));
      state.data['print-test'] = {
        id: 'print-test', columns: [{ key: 'asset', header: 'Asset', index: 0 }],
        records, totalRecords: records.length, selectedCount: 6, excludedCount: 1
      };
      state.app.activeDatasetId = 'print-test';
      state.project.page.scope = 'all';
      state.project.page.layout = 'sheet';
      state.project.page.size = 'A4';
      state.project.page.width = 210;
      state.project.page.height = 297;
      state.project.page.orientation = 'portrait';
      state.project.page.margin = { top: 10, right: 10, bottom: 10, left: 10 };
      state.project.page.gap = { x: 2, y: 2 };
      state.project.page.columns = 'auto';
      state.project.page.rows = 'auto';
      state.project.page.scale = 1;
      state.project.page.copies = 1;
      state.project.page.alignX = 'left';
      state.project.page.alignY = 'top';
    });
  });
  test('A3, A4, A5, Letter, Legal and custom sizes are available', await page.evaluate(
    () => MARQ.PrintPlanner.PAPERS.map(paper => paper.id).join() === 'A3,A4,A5,Letter,Legal,Custom'
  ));

  const print = async () => {
    const previous = await page.evaluate(() => window.__printCalls);
    await page.click('#btn-print');
    await page.click('#pc-print');
    await page.waitForFunction(count => window.__printCalls > count, previous);
  };
  await print();
  let state = await page.evaluate(() => ({
    calls: window.__printCalls,
    pages: Array.from(document.querySelectorAll('#print-root .print-sheet')).map(sheet => ({
      width: sheet.style.width, height: sheet.style.height, labels: sheet.querySelectorAll('.print-label').length
    })),
    image: document.querySelector('#print-root .print-label-art') && {
      width: document.querySelector('#print-root .print-label-art').naturalWidth,
      height: document.querySelector('#print-root .print-label-art').naturalHeight,
      dpi: document.querySelector('#print-root .print-label').dataset.dpi
    },
    pageRule: Array.from(document.head.querySelectorAll('style')).find(style => style.id === 'marq-print-page-rules')?.textContent,
    labelStyle: document.querySelector('#print-root .print-label') && {
      left: document.querySelector('#print-root .print-label').style.left,
      top: document.querySelector('#print-root .print-label').style.top,
      width: document.querySelector('#print-root .print-label').style.width,
      height: document.querySelector('#print-root .print-label').style.height
    }
  }));
  test('bulk printing creates planned A4 sheets and all in-scope labels', state.calls === 1
    && state.pages.length === 3 && state.pages.map(item => item.labels).join() === '5,5,1', state);
  test('print pages and label positions retain exact physical millimetre dimensions', state.pages[0].width === '210mm'
    && state.pages[0].height === '297mm' && JSON.stringify(state.labelStyle) === JSON.stringify({ left: '10mm', top: '10mm', width: '100mm', height: '50mm' })
    && /@page\{size:210mm 297mm;margin:0;\}/.test(state.pageRule), state);
  test('label art is rendered at 600 dpi, not captured from the editor', !!state.image
    && state.image.dpi === '600' && state.image.width >= 2362 && state.image.height >= 1181, state.image);

  const barcode = await page.evaluate(() => {
    const img = document.querySelector('#print-root .print-label-art');
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
    const y = Math.round(25 / 50 * canvas.height), x0 = Math.round(8 / 100 * canvas.width), x1 = Math.round(92 / 100 * canvas.width);
    const pixels = ctx.getImageData(x0, y, x1 - x0, 1).data;
    let runs = 0, dark = false;
    for (let x = 0; x < pixels.length; x += 4) {
      const next = pixels[x] < 80;
      if (next !== dark) { runs++; dark = next; }
    }
    return { runs, naturalWidth: img.naturalWidth };
  });
  test('barcode raster preserves many distinct bars and the editor is hidden in print media', await (async () => {
    await page.emulateMedia({ media: 'print' });
    const result = await page.evaluate(() => ({
      display: getComputedStyle(document.getElementById('app')).display,
      root: getComputedStyle(document.getElementById('print-root')).display,
      breakAfter: getComputedStyle(document.querySelector('.print-sheet')).breakAfter,
      lastBreak: getComputedStyle(document.querySelector('.print-sheet:last-child')).breakAfter
    }));
    await page.emulateMedia({ media: 'screen' });
    return barcode.runs > 20 && result.display === 'none' && result.root !== 'none'
      && result.breakAfter === 'page' && result.lastBreak === 'auto';
  })(), { barcode, errors });

  await page.evaluate(() => MARQ.PrintConfig.cleanupPrint());
  await page.evaluate(() => {
    MARQ.Store.commit('selected print scope', state => {
      state.project.page.scope = 'selected';
      state.project.page.size = 'Letter';
      state.project.page.width = 215.9;
      state.project.page.height = 279.4;
    });
    window.__renderedRecords = [];
    const draw = MARQ.Renderer.draw;
    MARQ.Renderer.draw = function (ctx, project, record, k, options) {
      if (record && !ctx.canvas.id) window.__renderedRecords.push(record.byHeader.Asset);
      return draw.call(this, ctx, project, record, k, options);
    };
  });
  const previous = await page.evaluate(() => window.__printCalls);
  await page.click('#btn-print');
  await page.click('#pc-clear-selection');
  await page.check('#pc-record-0'); await page.check('#pc-record-2'); await page.check('#pc-record-4');
  await page.click('#pc-scope button[data-v="selected"]');
  await settle(page);
  test('print setup selection count matches exactly the checked Excel rows', await page.locator('#pc-selected-count').innerText() === '3 selected of 12 rows');
  await page.evaluate(() => { window.__renderedRecords = []; });
  await page.click('#pc-print');
  await page.waitForFunction(count => window.__printCalls > count, previous);
  state = await page.evaluate(() => ({
    width: document.querySelector('.print-sheet').style.width,
    height: document.querySelector('.print-sheet').style.height,
    labels: document.querySelectorAll('.print-label').length,
    records: window.__renderedRecords.slice(),
    rule: document.getElementById('marq-print-page-rules').textContent
  }));
  test('selected-record printing resolves only checked Excel rows on Letter paper', state.width === '215.9mm'
    && state.height === '279.4mm' && state.labels === 3 && state.records.join() === 'ASSET-001,ASSET-003,ASSET-005'
    && /215\.9mm 279\.4mm/.test(state.rule), state);

  await page.evaluate(() => {
    MARQ.PrintConfig.cleanupPrint();
    MARQ.Store.commit('single thermal label', state => {
      state.project.page.layout = 'single';
      state.project.page.size = 'A4';
      state.project.page.width = 210;
      state.project.page.height = 297;
      state.project.page.scope = 'selected';
      state.project.page.copies = 1;
    });
    MARQ.Data.active().records.forEach((record, index) => { record.selected = index === 8; });
  });
  await print();
  state = await page.evaluate(() => ({
    pages: document.querySelectorAll('.print-sheet').length,
    labels: document.querySelectorAll('.print-label').length,
    record: document.querySelector('.print-label').dataset.recordIndex
  }));
  test('single-label printing emits exactly the chosen record', state.pages === 1 && state.labels === 1 && state.record === '8', state);

  await page.evaluate(() => {
    MARQ.PrintConfig.cleanupPrint();
    MARQ.Store.commit('thermal paper', state => {
      MARQ.PrintPlanner.setLayout(state.project.page, 'thermal', state.project.label);
    });
  });
  await print();
  state = await page.evaluate(() => ({
    width: document.querySelector('.print-sheet').style.width,
    height: document.querySelector('.print-sheet').style.height,
    pageRule: document.getElementById('marq-print-page-rules').textContent
  }));
  test('custom thermal output uses the exact label dimensions', state.width === '100mm' && state.height === '50mm'
    && /@page\{size:100mm 50mm;margin:0;\}/.test(state.pageRule), state);

  const textRepros = [];
  for (const text of ['ALVA', 'TEST 123456', 'ASSET-000123', 'VVVV', 'AAAA']) {
    await page.evaluate(text => {
      MARQ.PrintConfig.cleanupPrint();
      MARQ.Store.commit('prepare text print reproduction', state => {
        state.app.activeDatasetId = null;
        state.project.label.width = 50; state.project.label.height = 20;
        state.project.label.borderWidth = 0;
        state.project.elements = [MARQ.Model.createElement('text', {
          x: 2, y: 2, w: 46, h: 16,
          props: { text, fontSize: 10, fontFamily: 'Arial', color: '#000000', autoHeight: false }
        })];
        state.project.page.layout = 'thermal'; state.project.page.size = 'Custom';
        state.project.page.width = 50; state.project.page.height = 20;
        state.project.page.margin = { top: 0, right: 0, bottom: 0, left: 0 };
        state.project.page.scope = 'all'; state.project.page.copies = 1;
      });
    }, text);
    await page.evaluate(() => MARQ.PrintConfig.print());
    textRepros.push(await page.evaluate(async () => {
      await document.querySelector('#print-root .print-label-art').decode();
      const img = document.querySelector('#print-root .print-label-art');
      const raster = document.createElement('canvas'); raster.width = img.naturalWidth; raster.height = img.naturalHeight;
      const ctx = raster.getContext('2d'); ctx.drawImage(img, 0, 0);
      const actual = ctx.getImageData(0, 0, raster.width, raster.height).data;
      const reduced = document.createElement('canvas'); reduced.width = 400; reduced.height = 160;
      const reducedCtx = reduced.getContext('2d'); reducedCtx.drawImage(img, 0, 0, reduced.width, reduced.height);
      const reducedData = reducedCtx.getImageData(0, 0, reduced.width, reduced.height).data;
      const expected = document.createElement('canvas'); expected.width = raster.width; expected.height = raster.height;
      MARQ.Renderer.draw(expected.getContext('2d'), MARQ.Store.state.project, null, 600 / 25.4, {});
      const reference = expected.getContext('2d').getImageData(0, 0, expected.width, expected.height).data;
      let ink = 0, reducedInk = 0, different = 0, minX = raster.width, maxX = -1, minY = raster.height, maxY = -1;
      for (let y = 0; y < raster.height; y++) for (let x = 0; x < raster.width; x++) {
        const i = (y * raster.width + x) * 4;
        if (actual[i] < 100 && actual[i + 1] < 100 && actual[i + 2] < 100) {
          ink++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
        if (actual[i] !== reference[i] || actual[i + 1] !== reference[i + 1] || actual[i + 2] !== reference[i + 2] || actual[i + 3] !== reference[i + 3]) different++;
      }
      for (let i = 0; i < reducedData.length; i += 4) if (reducedData[i] < 128 && reducedData[i + 1] < 128 && reducedData[i + 2] < 128) reducedInk++;
      return { ink, reducedInk, bounds: ink ? [minX, minY, maxX, maxY] : null, different, dpi: document.querySelector('.print-label').dataset.dpi };
    }));
  }
  test('ALVA, TEST 123456, ASSET-000123, VVVV and AAAA render as complete ink in the 600-DPI print raster, pixel-identical to the shared renderer',
    textRepros.every(item => item.ink > 1000 && item.reducedInk > 100 && item.bounds && item.bounds[2] - item.bounds[0] > 50 && item.bounds[3] - item.bounds[1] > 15 && item.different === 0 && item.dpi === '600'),
    textRepros);
  await page.evaluate(() => {
    MARQ.PrintConfig.cleanupPrint();
    MARQ.Store.commit('prepare transparent barcode print reproduction', state => {
      state.app.activeDatasetId = null;
      state.project.label.width = 100; state.project.label.height = 50; state.project.label.borderWidth = 0;
      state.project.elements = [
        MARQ.Model.createElement('text', { x: 20, y: 8, w: 60, h: 38, props: { text: 'V', fontSize: 60, color: '#ff0000', autoHeight: false } }),
        MARQ.Model.createElement('barcode', { x: 10, y: 15, w: 80, h: 25, props: { format: 'CODE128', value: 'ASSET-000123', showText: false } })
      ];
      state.project.page.layout = 'thermal'; state.project.page.size = 'Custom';
      state.project.page.width = 100; state.project.page.height = 50;
      state.project.page.margin = { top: 0, right: 0, bottom: 0, left: 0 };
      state.project.page.scope = 'all'; state.project.page.copies = 1;
    });
  });
  await settle(page);
  const editorRedPixels = await page.evaluate(() => {
    const canvas = document.getElementById('editor-canvas'), data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 80 && data[i + 2] < 80) red++;
    return red;
  });
  await page.click('#btn-print'); await settle(page);
  const previewRedPixels = await page.evaluate(() => {
    const canvas = document.getElementById('pc-canvas'), data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 80 && data[i + 2] < 80) red++;
    return red;
  });
  await page.evaluate(() => document.getElementById('modal').close());
  await page.evaluate(() => MARQ.PrintConfig.print());
  const printRedPixels = await page.evaluate(async () => {
    const img = document.querySelector('#print-root .print-label-art'); await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data; let red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 80 && data[i + 2] < 80) red++;
    return red;
  });
  test('editor, print preview, and printed barcode preserve a red V underneath its transparent background',
    editorRedPixels > 100 && previewRedPixels > 10 && printRedPixels > 100,
    { editorRedPixels, previewRedPixels, printRedPixels });
  test('no browser page errors', errors.length === 0, errors);

  await browser.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
