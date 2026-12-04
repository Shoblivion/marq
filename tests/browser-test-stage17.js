// Run with Playwright + Chromium: node tests/browser-test-stage17.js
// Uses a fresh, in-memory browser context so it cannot change the user's projects or stored data.
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '../index.html');
let failures = 0, checks = 0;
const test = (name, ok, detail) => {
  checks++;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '-> ' + JSON.stringify(detail));
  if (!ok) failures++;
};
const diagnostic = (checkpoint, details) => console.log('DIAGNOSTIC', checkpoint, JSON.stringify(details));
async function waitForAsyncCondition(page, condition, arg, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await page.evaluate(condition, arg)) return;
    await page.waitForTimeout(100);
  }
  throw new Error('Timed out waiting for ' + label + ' after ' + timeout + ' ms.');
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage(), errors = [], remoteRequests = [];
  await page.addInitScript(() => {
    window.__stage17StatusMessages = [];
    document.addEventListener('DOMContentLoaded', () => {
      const status = document.getElementById('status-msg');
      if (!status) return;
      const capture = () => {
        if (status.textContent) window.__stage17StatusMessages.push(status.textContent);
      };
      new MutationObserver(capture).observe(status, { childList: true, characterData: true, subtree: true });
      capture();
    }, { once: true });
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', request => {
    if (/^https?:/i.test(request.url())) remoteRequests.push(request.url());
  });
  try {
    await page.goto(URL);
    await page.waitForSelector('#btn-open');
    const startup = await page.evaluate(() => ({
      project: !!MARQ.Store.state.project,
      canvas: document.getElementById('editor-canvas').width > 0 && document.getElementById('editor-canvas').height > 0
    }));
    diagnostic('startup', await page.evaluate(async () => {
      const project = MARQ.Store.state.project, persisted = await MARQ.Storage.loadProject(project.id);
      const last = await MARQ.Storage.loadLastProject();
      return {
        activeProjectId: project.id, persistedProjectId: persisted && persisted.id,
        lastOpenedProjectId: last && last.id,
        projectDatasetId: project.dataBinding && project.dataBinding.datasetId
      };
    }));
    test('application starts and initializes the project and canvas', startup.project && startup.canvas, startup);

    await page.click('#btn-excel');
    await page.setInputFiles('#file-excel', {
      name: 'stage17-recovery.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Asset_Number,Asset_Name\nAST-001,Pump A\nAST-002,Pump B\nAST-003,Pump C\n')
    });
    await page.waitForFunction(() => ['Import spreadsheet', 'Remember spreadsheet?'].includes(document.getElementById('modal-title').textContent));
    const rememberPrompt = page.locator('#modal-body label').filter({ hasText: 'Remember this spreadsheet on this device' }).locator('input');
    test('spreadsheet remembering is explicitly opt-in and unchecked by default', !(await rememberPrompt.isChecked()));
    if (await page.locator('#modal-body button').filter({ hasText: 'Import worksheet' }).count()) {
      await page.click('#modal-body button:has-text("Import worksheet")');
    } else {
      await page.click('#modal-body button:has-text("Import CSV")');
    }
    await page.waitForFunction(() => document.getElementById('modal-title').textContent === 'Data Preview');
    test('default import keeps spreadsheet data out of local persistence',
      await page.evaluate(() => MARQ.DatasetStorage.list().then(items => items.length === 0)));
    diagnostic('after-import-before-opt-in', await page.evaluate(() => {
      const state = MARQ.Store.state, project = state.project, dataset = MARQ.Data.active();
      return {
        activeProjectId: project.id,
        projectDatasetId: project.dataBinding && project.dataBinding.datasetId,
        activeDatasetId: dataset && dataset.id,
        activeRecordCount: dataset && dataset.records.length,
        previewIndex: state.app.previewIndex
      };
    }));

    await page.locator('#stage06-table-wrap tbody tr').nth(1).locator('input[type=checkbox]').first().uncheck();
    await page.locator('#stage06-table-wrap tbody tr').nth(2).locator('input[type=checkbox]').nth(1).check();
    await page.evaluate(() => {
      const element = MARQ.Model.createElement('text', {
        id: 'stage17-mapped-text',
        name: 'Mapped asset number',
        props: { text: '{{Asset_Number}}' },
        bindings: { text: '{{Asset_Number}}' }
      });
      MARQ.Store.commit('prepare dataset recovery test', state => { state.project.elements = [element]; });
      MARQ.Data.setPreviewIndex(1);
    });
    await page.locator('.stage06-persistence label').filter({ hasText: 'Remember this spreadsheet on this device' }).locator('input').check();
    await waitForAsyncCondition(page, async () => {
      const dataset = await MARQ.DatasetStorage.get(MARQ.Store.state.project.dataBinding.datasetId);
      return !!dataset && dataset.records[1].selected === false && dataset.records[2].excluded === true && dataset.previewIndex === 1;
    }, undefined, 'remembered dataset contents');
    diagnostic('after-opt-in-storage-commit', await page.evaluate(async () => {
      const state = MARQ.Store.state, project = state.project;
      const datasetId = project.dataBinding && project.dataBinding.datasetId;
      const dataset = datasetId ? await MARQ.DatasetStorage.get(datasetId) : null;
      return {
        activeProjectId: project.id, projectDatasetId: project.dataBinding && project.dataBinding.datasetId,
        storedDatasetId: dataset && dataset.id, storedRecordCount: dataset && dataset.records.length,
        columns: dataset && dataset.columns.map(column => column.header),
        selection: dataset && dataset.records.map(record => record.selected),
        exclusions: dataset && dataset.records.map(record => record.excluded),
        previewIndex: dataset && dataset.previewIndex,
        datasetReadTransactionCompleted: true
      };
    }));
    await waitForAsyncCondition(page, async () => {
      const project = await MARQ.Storage.loadProject(MARQ.Store.state.project.id);
      return !!project && project.dataBinding.previewIndex === 1;
    }, undefined, 'persisted project preview position');
    const persistedBeforeReload = await page.evaluate(async () => {
      const activeProject = MARQ.Store.state.project;
      const persistedProject = await MARQ.Storage.loadProject(activeProject.id);
      const lastProject = await MARQ.Storage.loadLastProject();
      const datasetId = activeProject.dataBinding && activeProject.dataBinding.datasetId;
      const storedDataset = datasetId ? await MARQ.DatasetStorage.get(datasetId) : null;
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('marq.projects.v1');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const lastSetting = await new Promise((resolve, reject) => {
        const tx = db.transaction('settings', 'readonly');
        const request = tx.objectStore('settings').get('lastProject');
        let value = null;
        request.onsuccess = () => { value = request.result || null; };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return {
        activeProjectId: activeProject.id, persistedProjectId: persistedProject && persistedProject.id,
        lastOpenedProjectId: lastProject && lastProject.id,
        lastOpenedSettingProjectId: lastSetting && lastSetting.projectId,
        projectDatasetId: activeProject.dataBinding && activeProject.dataBinding.datasetId,
        persistedProjectDatasetId: persistedProject && persistedProject.dataBinding && persistedProject.dataBinding.datasetId,
        previewIndex: persistedProject && persistedProject.dataBinding && persistedProject.dataBinding.previewIndex,
        storedDatasetId: storedDataset && storedDataset.id,
        storedRecordCount: storedDataset && storedDataset.records.length,
        activeDatasetId: MARQ.Data.active() && MARQ.Data.active().id,
        activeRecordCount: MARQ.Data.active() && MARQ.Data.active().records.length,
        projectReadTransactionCompleted: !!persistedProject,
        datasetReadTransactionCompleted: !!storedDataset,
        lastSettingReadTransactionCompleted: true
      };
    });
    diagnostic('before-reload', persistedBeforeReload);
    const activeProjectId = persistedBeforeReload.activeProjectId;
    const expectedDatasetId = persistedBeforeReload.projectDatasetId;
    test('the last-opened project retains the remembered spreadsheet reference before reload',
      persistedBeforeReload.persistedProjectId === activeProjectId
        && persistedBeforeReload.lastOpenedProjectId === activeProjectId
        && persistedBeforeReload.lastOpenedSettingProjectId === activeProjectId
        && !!expectedDatasetId && persistedBeforeReload.persistedProjectDatasetId === expectedDatasetId
        && persistedBeforeReload.previewIndex === 1
        && persistedBeforeReload.storedDatasetId === expectedDatasetId
        && persistedBeforeReload.storedRecordCount === 3,
      persistedBeforeReload);
    test('opt-in saves columns, records, selection, exclusion, and preview position',
      await page.evaluate(async () => {
        const dataset = await MARQ.DatasetStorage.get(MARQ.Store.state.project.dataBinding.datasetId);
        return dataset.columns.map(column => column.header).join() === 'Asset_Number,Asset_Name'
          && dataset.records.length === 3 && !dataset.records[1].selected && dataset.records[2].excluded
          && dataset.previewIndex === 1;
      }));
    test('project export keeps mappings but does not embed spreadsheet rows',
      await page.evaluate(() => {
        const project = MARQ.Model.serializable(MARQ.Store.state.project);
        return project.elements[0].bindings.text === '{{Asset_Number}}'
          && project.dataBinding.datasetId && !JSON.stringify(project).includes('AST-001')
          && !Object.prototype.hasOwnProperty.call(project, 'records');
      }));

    await page.reload();
    try {
      await page.waitForFunction(() => MARQ.Data.active() && MARQ.Data.active().records.length === 3);
    } catch (error) {
      const recovery = await page.evaluate(async ({ expectedProjectId, expectedDatasetId }) => {
        const state = MARQ.Store && MARQ.Store.state, project = state && state.project;
        let expectedProject = null, lastProject = null, savedDataset = null, storageErrors = [];
        try { expectedProject = await MARQ.Storage.loadProject(expectedProjectId); } catch (storageError) { storageErrors.push('expected project: ' + storageError.message); }
        try { lastProject = await MARQ.Storage.loadLastProject(); } catch (storageError) { storageErrors.push('last project: ' + storageError.message); }
        try { savedDataset = expectedDatasetId ? await MARQ.DatasetStorage.get(expectedDatasetId) : null; } catch (storageError) { storageErrors.push('dataset: ' + storageError.message); }
        const active = MARQ.Data.active();
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('marq.projects.v1');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const lastSetting = await new Promise((resolve, reject) => {
          const tx = db.transaction('settings', 'readonly');
          const request = tx.objectStore('settings').get('lastProject');
          let value = null;
          request.onsuccess = () => { value = request.result || null; };
          request.onerror = () => reject(request.error);
          tx.oncomplete = () => resolve(value);
          tx.onerror = () => reject(tx.error);
        });
        db.close();
        return {
          activeProjectId: project && project.id, expectedProjectId,
          persistedProjectId: expectedProject && expectedProject.id,
          persistedProjectDatasetId: expectedProject && expectedProject.dataBinding && expectedProject.dataBinding.datasetId,
          lastOpenedProjectId: lastProject && lastProject.id,
          lastOpenedSettingProjectId: lastSetting && lastSetting.projectId,
          activeProjectDatasetId: project && project.dataBinding && project.dataBinding.datasetId,
          expectedDatasetId,
          savedDatasetId: savedDataset && savedDataset.id,
          savedRecordCount: savedDataset && savedDataset.records.length,
          activeDatasetId: active && active.id,
          activeRecordCount: active && active.records.length,
          previewIndex: state && state.app.previewIndex,
          status: document.getElementById('status-msg') && document.getElementById('status-msg').textContent,
          storageErrors
        };
      }, { expectedProjectId: activeProjectId, expectedDatasetId });
      diagnostic('after-reload-recovery-failed', { recovery, pageErrors: errors });
      throw new Error('Dataset restore wait failed: ' + error.message + '; recovery diagnostics: '
        + JSON.stringify({ recovery, pageErrors: errors }));
    }
    const restoredIdentity = await page.evaluate(async ({ expectedProjectId, expectedDatasetId }) => {
      const state = MARQ.Store.state, project = state.project;
      const persistedProject = await MARQ.Storage.loadProject(expectedProjectId);
      const lastProject = await MARQ.Storage.loadLastProject();
      const dataset = expectedDatasetId ? await MARQ.DatasetStorage.get(expectedDatasetId) : null;
      const active = MARQ.Data.active();
      return {
        activeProjectId: project.id, expectedProjectId,
        persistedProjectId: persistedProject && persistedProject.id,
        lastOpenedProjectId: lastProject && lastProject.id,
        projectDatasetId: project.dataBinding && project.dataBinding.datasetId,
        persistedProjectDatasetId: persistedProject && persistedProject.dataBinding && persistedProject.dataBinding.datasetId,
        storedDatasetId: dataset && dataset.id, storedRecordCount: dataset && dataset.records.length,
        activeDatasetId: active && active.id, activeRecordCount: active && active.records.length,
        previewIndex: state.app.previewIndex
      };
    }, { expectedProjectId: activeProjectId, expectedDatasetId });
    diagnostic('after-reload-restored', restoredIdentity);
    test('reload restores the same project and remembered dataset identities',
      restoredIdentity.activeProjectId === activeProjectId
        && restoredIdentity.persistedProjectId === activeProjectId
        && restoredIdentity.lastOpenedProjectId === activeProjectId
        && restoredIdentity.projectDatasetId === expectedDatasetId
        && restoredIdentity.storedDatasetId === expectedDatasetId
        && restoredIdentity.activeDatasetId === expectedDatasetId
        && restoredIdentity.activeRecordCount === 3,
      restoredIdentity);
    test('reopening restores the saved spreadsheet and preview position',
      await page.evaluate(() => MARQ.Data.active().records[1].values.column_1 === 'AST-002'
        && MARQ.Store.state.app.previewIndex === 1));
    test('reopening preserves selection, excluded records, and dynamic mappings',
      await page.evaluate(() => {
        const data = MARQ.Data.active(), mapping = MARQ.Store.state.project.elements[0].bindings.text;
        return !data.records[1].selected && data.records[2].excluded && mapping === '{{Asset_Number}}';
      }));

    const datasetId = await page.evaluate(() => MARQ.Store.state.project.dataBinding.datasetId);
    await page.evaluate(async id => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('marq.datasets.v1');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('datasets', 'readwrite');
        transaction.objectStore('datasets').put({
          id, columns: [{ key: 'column_1', header: 'Asset_Number' }],
          records: [{ values: {}, selected: true, excluded: false }]
        });
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
      db.close();
    }, datasetId);
    await page.reload();
    try {
      await page.waitForFunction(() => window.__stage17StatusMessages
        && window.__stage17StatusMessages.some(message => /Could not restore the saved spreadsheet/.test(message)), null, { timeout: 5000 });
    } catch (error) {
      const recoveryDiagnostic = await page.evaluate(async id => {
        const project = MARQ.Store && MARQ.Store.state && MARQ.Store.state.project;
        let datasetError = null;
        try { await MARQ.DatasetStorage.get(id); } catch (storageError) { datasetError = storageError.message; }
        return {
          projectId: project && project.id,
          projectDatasetId: project && project.dataBinding && project.dataBinding.datasetId,
          expectedDatasetId: id,
          activeDatasetId: MARQ.Data.active() && MARQ.Data.active().id,
          datasetError,
          status: document.getElementById('status-msg') && document.getElementById('status-msg').textContent,
          statusHistory: window.__stage17StatusMessages
        };
      }, datasetId);
      throw new Error('Corrupt-dataset recovery warning was not observed: ' + error.message
        + '; diagnostics: ' + JSON.stringify(recoveryDiagnostic));
    }
    test('corrupted local data produces a visible recovery warning and does not break project opening',
      await page.evaluate(() => MARQ.Store.state.project.elements[0].bindings.text === '{{Asset_Number}}'
        && MARQ.Data.active() === null));

    await page.click('#btn-data');
    await page.waitForSelector('.stage06-saved-item');
    await page.locator('.stage06-saved-item').filter({ hasText: 'stage17-recovery.csv' }).locator('button').click();
    await waitForAsyncCondition(page, async id => (await MARQ.DatasetStorage.get(id)) === null,
      datasetId, 'removed dataset record');
    await page.reload();
    await page.waitForFunction(() => window.__stage17StatusMessages
      && window.__stage17StatusMessages.some(message => /requires its original spreadsheet to be re-imported/.test(message)));
    test('removing a saved spreadsheet is honored on reopen with a re-import warning',
      await page.evaluate(() => MARQ.Data.active() === null
        && MARQ.Store.state.project.elements[0].bindings.text === '{{Asset_Number}}'));

    const workbookBytes = await page.evaluate(() => {
      if (!window.XLSX || !XLSX.utils || typeof XLSX.utils.aoa_to_sheet !== 'function' ||
          typeof XLSX.utils.book_new !== 'function' || typeof XLSX.write !== 'function') return null;
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ['Asset_Number', 'Asset_Name'],
        ['BOOK-001', 'Workbook row']
      ]), 'Inventory');
      return Array.from(new Uint8Array(XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })));
    });
    test('local SheetJS can create an isolated Excel import fixture', !!workbookBytes);
    if (workbookBytes) {
      await page.click('#btn-excel');
      await page.setInputFiles('#file-excel', {
        name: 'stage18-offline.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.from(workbookBytes)
      });
      try {
        await page.waitForFunction(() => document.getElementById('modal-title').textContent === 'Import spreadsheet');
      } catch (error) {
        const excelImportDiagnostic = await page.evaluate(() => ({
          modalTitle: document.getElementById('modal-title').textContent,
          status: document.getElementById('status-msg').textContent,
          excelStatus: MARQ.Data.excelStatus(),
          xlsxVersion: window.XLSX && window.XLSX.version
        }));
        throw new Error('Excel fixture did not reach worksheet selection: ' + error.message
          + '; diagnostics: ' + JSON.stringify({ excelImportDiagnostic, pageErrors: errors }));
      }
      const rememberExcel = page.locator('#modal-body label').filter({ hasText: 'Remember this spreadsheet on this device' }).locator('input');
      test('Excel worksheet import also defaults to session-only storage', !(await rememberExcel.isChecked()));
      await page.click('#modal-body button:has-text("Import worksheet")');
      try {
        await page.waitForFunction(() => document.getElementById('modal-title').textContent === 'Data Preview');
      } catch (error) {
        const excelImportDiagnostic = await page.evaluate(() => ({
          modalTitle: document.getElementById('modal-title').textContent,
          status: document.getElementById('status-msg').textContent,
          activeDatasetId: MARQ.Data.active() && MARQ.Data.active().id,
          activeRecordCount: MARQ.Data.active() && MARQ.Data.active().records.length,
          pageErrors: window.__stage17StatusMessages
        }));
        throw new Error('Excel worksheet import did not complete: ' + error.message
          + '; diagnostics: ' + JSON.stringify({ excelImportDiagnostic, pageErrors: errors }));
      }
      test('Excel workbook imports its selected worksheet and record',
        await page.evaluate(() => MARQ.Data.active().columns.map(column => column.header).join() === 'Asset_Number,Asset_Name'
          && MARQ.Data.active().records[0].values.column_1 === 'BOOK-001'
          && MARQ.DatasetStorage.list().then(items => items.length === 0)));
    }

    test('offline application startup makes no HTTP(S) requests', remoteRequests.length === 0, remoteRequests);
    test('no uncaught browser page errors', errors.length === 0, errors);
  } finally {
    await context.close();
    await browser.close();
  }
  console.log((checks - failures) + '/' + checks + ' checks passed' + (failures ? '; ' + failures + ' failed' : ''));
  process.exitCode = failures ? 1 : 0;
})().catch(error => {
  console.error('Browser QA could not complete:', error);
  process.exitCode = 1;
});
