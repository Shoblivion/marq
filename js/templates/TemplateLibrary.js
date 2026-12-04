(function (MARQ) {
  'use strict';
  const DB_NAME = 'marq.templates.v1', STORE_NAME = 'templates';
  const CATEGORIES = ['Standard Asset Label', 'Electronic Equipment', 'Safety Equipment', 'Office Equipment', 'Furniture'];
  const $ = id => document.getElementById(id);
  const mk = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  };
  let dbPromise = null, entries = [], generation = 0;

  function openDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME))
          request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open template storage.'));
      request.onblocked = () => reject(new Error('Template storage is blocked by another open application window.'));
    }).catch(error => {
      dbPromise = null;
      throw error;
    });
    return dbPromise;
  }

  function transact(mode, action) {
    return openDatabase().then(db => new Promise((resolve, reject) => {
      let transaction, request;
      try {
        transaction = db.transaction(STORE_NAME, mode);
        request = action(transaction.objectStore(STORE_NAME));
      } catch (error) {
        reject(error);
        return;
      }
      transaction.oncomplete = () => resolve(request && request.result);
      transaction.onerror = () => reject(transaction.error || new Error('Template storage transaction failed.'));
      transaction.onabort = () => reject(transaction.error || new Error('Template storage transaction was aborted.'));
    }));
  }

  function list() {
    return transact('readonly', store => store.getAll()).then(items =>
      items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    );
  }

  function save(record, removeId) {
    return transact('readwrite', store => {
      if (removeId && removeId !== record.id) store.delete(removeId);
      return store.put(record);
    });
  }
  function remove(id) { return transact('readwrite', store => store.delete(id)); }
  const clone = value => JSON.parse(JSON.stringify(value));
  const cleanName = value => String(value || '').trim().slice(0, 100);
  const normalName = value => cleanName(value).toLocaleLowerCase();

  function toast(message, error) {
    if (MARQ.Shell) MARQ.Shell.toast(message, !!error);
  }

  function showModal(title, build) {
    const dialog = $('modal');
    if (dialog.open) dialog.close();
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.textContent = '';
    build(body);
    dialog.classList.remove('print-wide');
    dialog.showModal();
  }

  function formField(label, id, type, value) {
    const field = mk('label', 'fld full', label), input = mk('input');
    input.id = id;
    input.type = type || 'text';
    input.value = value || '';
    if (id === 'template-category') {
      input.setAttribute('list', 'template-category-options');
      const options = mk('datalist');
      options.id = 'template-category-options';
      CATEGORIES.forEach(category => {
        const option = mk('option');
        option.value = category;
        options.appendChild(option);
      });
      field.append(input, options);
    } else field.appendChild(input);
    return { field, input };
  }

  function showTemplateForm(existing) {
    showModal(existing ? 'Edit template' : 'Save as template', body => {
      const form = mk('form', 'template-form');
      const name = formField('Template name', 'template-name', 'text', existing ? existing.name : MARQ.Store.state.project.meta.name);
      name.input.maxLength = 100;
      name.input.required = true;
      const category = formField('Category', 'template-category', 'text', existing ? existing.category : CATEGORIES[0]);
      category.input.maxLength = 60;
      const note = mk('p', 'note', 'The complete design is saved, including dimensions, elements, barcodes, text, settings, and data mappings.');
      const actions = mk('div', 'btnrow template-actions');
      const cancel = mk('button', 'chip act', 'Cancel');
      cancel.type = 'button';
      cancel.onclick = () => $('modal').close();
      const submit = mk('button', 'chip act', existing ? 'Save changes' : 'Save template');
      submit.type = 'submit';
      form.onsubmit = async event => {
        event.preventDefault();
        const title = cleanName(name.input.value), group = cleanName(category.input.value) || 'Uncategorized';
        if (!title) {
          toast('Enter a template name.', true);
          name.input.focus();
          return;
        }
        submit.disabled = true;
        try {
          const current = await list();
          const collision = current.find(item => normalName(item.name) === normalName(title) && item.id !== (existing && existing.id));
          if (collision && !window.confirm('A template named "' + collision.name + '" already exists. Replace it?')) {
            submit.disabled = false;
            return;
          }
          const timestamp = new Date().toISOString();
          const template = existing ? clone(existing) : {
            id: collision ? collision.id : MARQ.Model.uid('tpl'),
            createdAt: collision ? collision.createdAt : timestamp
          };
          if (!existing && collision) Object.assign(template, clone(collision));
          template.name = title;
          template.category = group;
          template.project = MARQ.Model.serializable(clone(MARQ.Store.state.project));
          template.project.meta = Object.assign({}, template.project.meta, { name: title });
          template.updatedAt = timestamp;
          await save(template, existing && collision ? collision.id : null);
          $('modal').close();
          toast(existing ? 'Template updated.' : collision ? 'Template replaced.' : 'Template saved.');
          await refreshEntries();
        } catch (error) {
          console.error(error);
          toast('Could not save template: ' + (error && error.message || error), true);
          submit.disabled = false;
        }
      };
      actions.append(cancel, submit);
      form.append(name.field, category.field, note, actions);
      body.appendChild(form);
      name.input.focus();
      name.input.select();
    });
  }

  function uniqueCopyName(name) {
    const base = cleanName(name) + ' copy';
    let candidate = base, suffix = 2;
    while (entries.some(item => normalName(item.name) === normalName(candidate))) candidate = base + ' ' + suffix++;
    return candidate;
  }

  async function duplicateTemplate(template) {
    const timestamp = new Date().toISOString();
    const copy = clone(template);
    copy.id = MARQ.Model.uid('tpl');
    copy.name = uniqueCopyName(template.name);
    copy.project.meta = Object.assign({}, copy.project.meta, { name: copy.name });
    copy.createdAt = timestamp;
    copy.updatedAt = timestamp;
    await save(copy);
    toast('Template duplicated.');
    await refreshEntries();
  }

  async function deleteTemplate(template) {
    if (!window.confirm('Delete the template "' + template.name + '"? This cannot be undone.')) return;
    await remove(template.id);
    toast('Template deleted.');
    await refreshEntries();
  }

  async function loadTemplate(template) {
    const project = MARQ.Model.migrate(clone(template.project));
    const timestamp = new Date().toISOString();
    project.id = MARQ.Model.uid('prj');
    project.meta = Object.assign({}, project.meta, { name: template.name, created: timestamp, modified: timestamp });
    await MARQ.Storage.saveProject(MARQ.Store.state.project, { activate: false });
    MARQ.Images.clear();
    MARQ.Store.replaceProject(project);
    MARQ.CanvasView.fit();
    MARQ.Storage.scheduleAutosave();
    $('modal').close();
    toast('Loaded "' + template.name + '". The previous project was saved and remains available.');
  }

  async function previewTemplate(template) {
    showModal('Template preview', body => {
      body.appendChild(mk('p', 'note', template.name + ' · ' + template.category + ' · ' + template.project.label.width + ' × ' + template.project.label.height + ' mm'));
      const canvas = mk('canvas', 'template-preview-canvas');
      canvas.setAttribute('aria-label', 'Preview of ' + template.name);
      body.appendChild(canvas);
      body.appendChild(mk('p', 'note', template.project.elements.length + ' elements · Dynamic text and barcode mappings are preserved.'));
      MARQ.Images.ready(template.project).then(() => {
        if (!canvas.isConnected) return;
        const label = template.project.label, scale = Math.min(680 / label.width, 390 / label.height);
        canvas.width = Math.max(1, Math.round(label.width * scale));
        canvas.height = Math.max(1, Math.round(label.height * scale));
        canvas.style.width = canvas.width + 'px';
        canvas.style.height = canvas.height + 'px';
        const context = canvas.getContext('2d');
        MARQ.Renderer.draw(context, template.project, null, canvas.width / label.width, {});
      }).catch(error => {
        console.error(error);
        toast('Could not render template preview: ' + (error && error.message || error), true);
      });
    });
  }

  function renderCards(container) {
    const listNode = container.querySelector('.template-list');
    if (!listNode) return;
    listNode.textContent = '';
    const search = container.querySelector('#template-search').value.trim().toLocaleLowerCase();
    const category = container.querySelector('#template-filter').value;
    const filtered = entries.filter(template => {
      if (category && template.category !== category) return false;
      const searchable = [template.name, template.category, ...template.project.elements.map(element => element.name + ' ' + element.type)].join(' ').toLocaleLowerCase();
      return !search || searchable.includes(search);
    });
    if (!filtered.length) {
      listNode.appendChild(mk('div', 'empty', entries.length ? 'No templates match your search.' : 'No saved templates yet.'));
      return;
    }
    filtered.forEach(template => {
      const card = mk('article', 'template-item');
      const heading = mk('div', 'template-heading');
      const title = mk('strong', null, template.name);
      const categoryLabel = mk('span', 'tag', template.category || 'Uncategorized');
      heading.append(title, categoryLabel);
      card.append(heading);
      card.appendChild(mk('small', 'template-meta', template.project.label.width + ' × ' + template.project.label.height + ' mm · ' + template.project.elements.length + ' elements'));
      const actions = mk('div', 'template-actions');
      const action = (label, handler, extra) => {
        const button = mk('button', 'chip act' + (extra ? ' ' + extra : ''), label);
        button.type = 'button';
        button.onclick = async () => {
          button.disabled = true;
          try { await handler(template); }
          catch (error) {
            console.error(error);
            toast('Template action failed: ' + (error && error.message || error), true);
          } finally {
            button.disabled = false;
          }
        };
        return button;
      };
      actions.append(
        action('Preview', previewTemplate),
        action('Load', loadTemplate, 'template-load'),
        action('Edit', showTemplateForm),
        action('Duplicate', duplicateTemplate),
        action('Delete', deleteTemplate, 'danger')
      );
      card.appendChild(actions);
      listNode.appendChild(card);
    });
  }

  async function refreshEntries() {
    entries = await list();
    const container = document.getElementById('template-manager');
    if (!container) return;
    const filter = container.querySelector('#template-filter'), selected = filter.value;
    filter.textContent = '';
    const all = mk('option');
    all.value = '';
    all.textContent = 'All categories';
    filter.appendChild(all);
    [...new Set(entries.map(item => item.category).filter(Boolean))].sort().forEach(value => {
      const option = mk('option');
      option.value = value;
      option.textContent = value;
      filter.appendChild(option);
    });
    filter.value = [...filter.options].some(option => option.value === selected) ? selected : '';
    renderCards(container);
  }

  function render(container) {
    const root = mk('section', 'template-manager');
    root.id = 'template-manager';
    const saveButton = mk('button', 'chip act template-save', 'Save current design as template');
    saveButton.type = 'button';
    saveButton.onclick = () => showTemplateForm(null);
    root.appendChild(saveButton);
    const search = mk('label', 'fld full', 'Search templates');
    const searchInput = mk('input');
    searchInput.id = 'template-search';
    searchInput.type = 'search';
    searchInput.placeholder = 'Name, category, or element';
    search.appendChild(searchInput);
    root.appendChild(search);
    const filterLabel = mk('label', 'fld full', 'Category');
    const filter = mk('select');
    filter.id = 'template-filter';
    filterLabel.appendChild(filter);
    root.appendChild(filterLabel);
    const cards = mk('div', 'template-list');
    cards.setAttribute('aria-live', 'polite');
    cards.appendChild(mk('div', 'empty', 'Loading templates…'));
    root.appendChild(cards);
    searchInput.oninput = () => renderCards(root);
    filter.onchange = () => renderCards(root);
    container.appendChild(root);
    const token = ++generation;
    refreshEntries().catch(error => {
      console.error(error);
      if (token !== generation || !root.isConnected) return;
      cards.textContent = '';
      cards.appendChild(mk('div', 'empty', 'Could not load templates: ' + (error && error.message || error)));
      toast('Template storage unavailable: ' + (error && error.message || error), true);
    });
  }

  MARQ.TemplateLibrary = { render, list, save, remove, categories: CATEGORIES };
})(window.MARQ = window.MARQ || {});
