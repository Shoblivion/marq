(function (MARQ) {
  'use strict';
  const DB_NAME = 'marq.projects.v1', DB_VERSION = 1;
  const PROJECTS = 'projects', SETTINGS = 'settings';
  const PFX = 'marq.', INDEX = PFX + 'index', LAST = PFX + 'last';
  let timer = null, lastSaved = null, dbPromise = null, initialized = false;
  const ls = () => window.localStorage;
  const readIndex = () => {
    try {
      const index = JSON.parse(ls().getItem(INDEX) || '[]');
      if (Array.isArray(index)) return index;
      console.error('Ignoring invalid legacy project index.');
      return [];
    } catch (error) {
      console.error('Could not read the legacy project index:', error);
      return [];
    }
  };

  function openDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECTS)) {
          const projects = db.createObjectStore(PROJECTS, { keyPath: 'id' });
          projects.createIndex('modified', 'meta.modified', { unique: false });
        }
        if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open project storage.'));
      request.onblocked = () => reject(new Error('Project storage is blocked by another open application window.'));
    }).catch(error => {
      dbPromise = null;
      throw error;
    });
    return dbPromise;
  }

  function transaction(storeNames, mode, action) {
    return openDatabase().then(db => new Promise((resolve, reject) => {
      let tx, result;
      try {
        tx = db.transaction(storeNames, mode);
        result = action(tx);
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('Project storage transaction failed.'));
      tx.onabort = () => reject(tx.error || new Error('Project storage transaction was aborted.'));
    }));
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Project storage request failed.'));
    });
  }

  function cleanProject(project) {
    const value = MARQ.Model.serializable(project);
    if (!value || !value.id || !value.meta || !value.meta.name) throw new Error('Project is missing its identity or name.');
    return JSON.parse(JSON.stringify(value));
  }

  function validateDocument(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('The file must contain one project object.');
    if (value.schema != null && (!Number.isInteger(value.schema) || value.schema > 1 || value.schema < 1))
      throw new Error('This project uses an unsupported schema version.');
    if (!value.label || typeof value.label !== 'object' || !Array.isArray(value.elements))
      throw new Error('The file is missing required project design data.');
    return value;
  }

  async function initialize() {
    if (initialized) return;
    await openDatabase();
    const legacy = readIndex();
    const lastId = ls().getItem(LAST);
    const migrationErrors = [];
    const marker = await transaction(SETTINGS, 'readonly', tx => requestResult(tx.objectStore(SETTINGS).get('legacyMigrationComplete')));
    if (!marker || marker.value !== true) {
      await transaction([PROJECTS, SETTINGS], 'readwrite', tx => {
        const projects = tx.objectStore(PROJECTS), settings = tx.objectStore(SETTINGS);
        legacy.forEach(item => {
          try {
            const raw = ls().getItem(PFX + 'project.' + item.id);
            if (!raw) return;
            const project = cleanProject(MARQ.Model.migrate(validateDocument(JSON.parse(raw))));
            projects.put(project);
          } catch (error) {
            migrationErrors.push({ id: item.id, error });
          }
        });
        if (lastId) settings.put({ id: 'lastProject', projectId: lastId });
        settings.put({ id: 'legacyMigrationComplete', value: true });
      });
    }
    initialized = true;
    migrationErrors.forEach(item => {
      console.error('Could not migrate legacy project ' + item.id + ':', item.error);
      MARQ.Bus.emit('storage:warning', { error: item.error, id: item.id });
    });
    return { migrated: legacy.length - migrationErrors.length, errors: migrationErrors.length };
  }

  async function saveProject(project, options) {
    const record = cleanProject(project);
    options = options || {};
    await initialize();
    await transaction([PROJECTS, SETTINGS], 'readwrite', tx => {
      tx.objectStore(PROJECTS).put(record);
      if (options.activate !== false) tx.objectStore(SETTINGS).put({ id: 'lastProject', projectId: record.id });
    });
    lastSaved = new Date();
    MARQ.Bus.emit('storage:saved', { at: lastSaved, id: record.id });
    return record;
  }

  async function loadProject(id) {
    if (!id) return null;
    await initialize();
    const record = await transaction(PROJECTS, 'readonly', tx => requestResult(tx.objectStore(PROJECTS).get(id)));
    if (!record) return null;
    try {
      const project = MARQ.Model.migrate(validateDocument(record));
      if (project.id !== id) throw new Error('Stored project identity does not match its database key.');
      return project;
    } catch (error) {
      console.error('Could not open stored project:', error);
      throw new Error('Project "' + (record.meta && record.meta.name || id) + '" is corrupted or incompatible: ' + error.message);
    }
  }

  async function listProjects() {
    await initialize();
    const records = await transaction(PROJECTS, 'readonly', tx => requestResult(tx.objectStore(PROJECTS).getAll()));
    return records.map(record => ({
      id: record.id,
      name: record.meta && record.meta.name || 'Unnamed project',
      modified: record.meta && record.meta.modified || '',
      created: record.meta && record.meta.created || '',
      width: record.label && record.label.width,
      height: record.label && record.label.height,
      elementCount: Array.isArray(record.elements) ? record.elements.length : 0
    })).sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
  }

  async function loadLastProject() {
    await initialize();
    const setting = await transaction(SETTINGS, 'readonly', tx => requestResult(tx.objectStore(SETTINGS).get('lastProject')));
    const id = setting && setting.projectId || ls().getItem(LAST);
    return id ? loadProject(id) : null;
  }

  async function deleteProject(id) {
    if (!id) throw new Error('Choose a project to delete.');
    await initialize();
    await transaction([PROJECTS, SETTINGS], 'readwrite', tx => {
      tx.objectStore(PROJECTS).delete(id);
      const settings = tx.objectStore(SETTINGS);
      const request = settings.get('lastProject');
      request.onsuccess = () => {
        if (request.result && request.result.projectId === id) settings.delete('lastProject');
      };
    });
    const legacy = readIndex().filter(item => item.id !== id);
    try {
      ls().setItem(INDEX, JSON.stringify(legacy));
      ls().removeItem(PFX + 'project.' + id);
      if (ls().getItem(LAST) === id) ls().removeItem(LAST);
    } catch (error) { console.error('Could not remove the legacy project copy:', error); }
  }

  async function duplicateProject(id) {
    const source = await loadProject(id);
    if (!source) throw new Error('The selected project no longer exists.');
    const timestamp = new Date().toISOString();
    source.id = MARQ.Model.uid('prj');
    source.meta = Object.assign({}, source.meta, { name: source.meta.name + ' copy', created: timestamp, modified: timestamp });
    await saveProject(source);
    return source;
  }

  function scheduleAutosave() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const project = MARQ.Store.state && MARQ.Store.state.project;
      if (project) saveProject(project).catch(error => MARQ.Bus.emit('storage:error', { error }));
    }, 600);
  }

  function exportFile(project) {
    const blob = new Blob([JSON.stringify(MARQ.Model.serializable(project), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (project.meta.name || 'label').replace(/[^\w\-]+/g, '_') + '.marq.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = validateDocument(JSON.parse(reader.result));
          const project = MARQ.Model.migrate(parsed);
          project.id = MARQ.Model.uid('prj');
          resolve(project);
        } catch (error) {
          reject(new Error('Could not import this project: ' + (error && error.message || error)));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Could not read the selected project file.'));
      reader.readAsText(file);
    });
  }

  function saveLegacy(project) {
    const json = JSON.stringify(MARQ.Model.serializable(project));
    ls().setItem(PFX + 'project.' + project.id, json);
    const idx = readIndex().filter(item => item.id !== project.id);
    idx.unshift({ id: project.id, name: project.meta.name, modified: project.meta.modified });
    ls().setItem(INDEX, JSON.stringify(idx));
    ls().setItem(LAST, project.id);
    return project;
  }
  function loadLegacy(id) {
    const json = ls().getItem(PFX + 'project.' + id);
    return json ? MARQ.Model.migrate(JSON.parse(json)) : null;
  }

  MARQ.Storage = {
    initialize, saveProject, loadProject, listProjects, loadLastProject, deleteProject, duplicateProject,
    scheduleAutosave, exportFile, importFile,
    save: saveLegacy,
    load: loadLegacy,
    loadLast() { const id = ls().getItem(LAST); return id ? loadLegacy(id) : null; },
    remove(id) {
      ls().removeItem(PFX + 'project.' + id);
      ls().setItem(INDEX, JSON.stringify(readIndex().filter(item => item.id !== id)));
    },
    list: readIndex,
    get lastSaved() { return lastSaved; }
  };
})(window.MARQ = window.MARQ || {});
