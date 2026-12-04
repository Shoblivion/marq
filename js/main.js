(function (MARQ) {
  'use strict';
  MARQ.VERSION = '0.17.0-stage17';
  async function boot() {
    let project = null;
    let storageError = null;
    try {
      const result = await MARQ.Storage.initialize();
      project = await MARQ.Storage.loadLastProject();
      if (result.errors) storageError = new Error(result.errors + ' legacy project(s) could not be migrated.');
    } catch (error) {
      storageError = error;
      console.error(error);
    }
    MARQ.Store.init({
      app: { unit: 'mm', view: { zoom: 1, panX: 40, panY: 40, fitted: true }, grid: { show: true, size: 5, snap: true }, rulers: true, selection: [], tool: 'select', activeDatasetId: null, previewIndex: 0 },
      project: project || MARQ.Model.createProject(), data: {}
    });
    MARQ.Bus.on('project:changed', MARQ.Storage.scheduleAutosave);
    MARQ.Elements.init();
    MARQ.Shell.init();
    if (MARQ.Stage05) MARQ.Stage05.init();
    MARQ.Stage06.init();
    MARQ.Generator.init();
    MARQ.PrintConfig.init();
    MARQ.Rulers.init();
    MARQ.CanvasView.init();
    if (storageError) MARQ.Shell.toast('Project storage warning: ' + storageError.message, true);
    if (project) await MARQ.Shell.restoreDataset(project);
  }
  document.addEventListener('DOMContentLoaded', () => { boot().catch(error => { console.error(error); }); });
})(window.MARQ = window.MARQ || {});
