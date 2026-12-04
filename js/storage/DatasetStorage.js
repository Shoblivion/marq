(function (MARQ) {
  'use strict';
  const DB_NAME = 'marq.datasets.v1', DB_VERSION = 1;
  const DATASETS = 'datasets', CATALOG = 'catalog';
  let dbPromise = null;

  function openDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DATASETS)) db.createObjectStore(DATASETS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(CATALOG)) db.createObjectStore(CATALOG, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open local dataset storage.'));
      request.onblocked = () => reject(new Error('Local dataset storage is blocked by another open application window.'));
    }).catch(error => {
      dbPromise = null;
      throw error;
    });
    return dbPromise;
  }

  function transaction(stores, mode, action) {
    return openDatabase().then(db => new Promise((resolve, reject) => {
      let tx, result;
      try {
        tx = db.transaction(stores, mode);
        result = action(tx);
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('Local dataset storage transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('Local dataset storage transaction was aborted.'));
    }));
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Local dataset storage request failed.'));
    });
  }

  function validate(dataset, id) {
    if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset) || dataset.id !== id ||
        !Array.isArray(dataset.columns) || !Array.isArray(dataset.records))
      throw new Error('The saved spreadsheet data is corrupted or incomplete.');
    const keys = new Set();
    for (const column of dataset.columns) {
      if (!column || typeof column.key !== 'string' || typeof column.header !== 'string' || keys.has(column.key))
        throw new Error('The saved spreadsheet columns are corrupted or incomplete.');
      keys.add(column.key);
    }
    for (const record of dataset.records) {
      if (!record || typeof record !== 'object' || !record.values || typeof record.values !== 'object' ||
          typeof record.selected !== 'boolean' || typeof record.excluded !== 'boolean' ||
          dataset.columns.some(column => !Object.prototype.hasOwnProperty.call(record.values, column.key)))
        throw new Error('The saved spreadsheet records are corrupted or incomplete.');
    }
    return dataset;
  }

  function storageError(error) {
    if (error && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED'))
      return new Error('There is not enough browser storage space to remember this spreadsheet. Remove saved datasets or free device storage and try again.');
    return error;
  }

  async function save(dataset) {
    if (!dataset || !dataset.id) throw new Error('Cannot save a spreadsheet without an identity.');
    const copy = JSON.parse(JSON.stringify(dataset));
    validate(copy, dataset.id);
    const catalog = {
      id: dataset.id,
      fileName: String(dataset.fileName || 'Spreadsheet'),
      sheetName: String(dataset.sheetName || ''),
      importedAt: String(dataset.importedAt || ''),
      recordCount: dataset.records.length,
      savedAt: new Date().toISOString()
    };
    try {
      await transaction([DATASETS, CATALOG], 'readwrite', tx => {
        tx.objectStore(DATASETS).put(copy);
        tx.objectStore(CATALOG).put(catalog);
      });
    } catch (error) { throw storageError(error); }
    return catalog;
  }

  async function get(id) {
    if (!id) return null;
    const dataset = await transaction(DATASETS, 'readonly', tx => requestResult(tx.objectStore(DATASETS).get(id)));
    return dataset ? validate(dataset, id) : null;
  }

  async function list() {
    return transaction(CATALOG, 'readonly', tx => requestResult(tx.objectStore(CATALOG).getAll()));
  }

  async function remove(id) {
    if (!id) throw new Error('Choose a saved spreadsheet to remove.');
    await transaction([DATASETS, CATALOG], 'readwrite', tx => {
      tx.objectStore(DATASETS).delete(id);
      tx.objectStore(CATALOG).delete(id);
    });
  }

  MARQ.DatasetStorage = { save, get, list, remove };
})(window.MARQ = window.MARQ || {});
