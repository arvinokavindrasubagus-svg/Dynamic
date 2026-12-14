const api = window.dynamic;
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const svgMoon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
const svgSun = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
const svgFile = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><path d="M13 2v7h7"></path></svg>';
const svgClose = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

const state = {
  theme: localStorage.getItem('dyn:theme') || 'dark',
  files: [],
  fileSort: localStorage.getItem('dyn:file-sort') || 'modified',
  customFileOrder: loadCustomFileOrder(),
  draggedFile: null,
  dragOrderSeed: null,
  lastFileDropAt: 0,
  fileModes: loadFileModes(),
  current: null,
  savedContent: '',
  mode: 'readonly',
  tabHeld: false,
  switchIndex: 0,
  tabScrolled: false,
  saveTimer: null,
  snapshots: new Map(),
  previewingIndex: -1,
  sound: false,
  speaking: false,
  sessionStart: Date.now(),
  extFolder: null,
  keystrokes: []
};

const dom = {
  editor: $('#editor'),
  gutter: $('#gutter'),
  fileList: $('#file-list'),
  currentFile: $('#current-file'),
  saveState: $('#save-state'),
  modeBtn: $('#mode-btn'),
  modeMenu: $('#mode-menu'),
  switcher: $('#switcher'),
  switcherList: $('#switcher-list'),
  palette: $('#palette'),
  paletteInput: $('#palette-input'),
  paletteList: $('#palette-list'),
  fileSearch: $('#file-search'),
  fileSort: $('#file-sort'),
  fileContextMenu: $('#file-context-menu'),
  toasts: $('#toasts'),
  vibeFill: $('#vibe-fill'),
  vibeLabel: $('#vibe-label'),
  statWords: $('#stat-words'),
  statChars: $('#stat-chars'),
  statRead: $('#stat-read'),
  statSession: $('#stat-session'),
  snapRange: $('#snapshot-range'),
  snapLabel: $('#snapshot-label')
};

function loadFileModes() {
  try {
    const stored = JSON.parse(localStorage.getItem('dyn:file-modes') || '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(
      Object.entries(stored).filter(([, mode]) => mode === 'edit' || mode === 'readonly')
    );
  } catch {
    return {};
  }
}

function loadCustomFileOrder() {
  try {
    const stored = JSON.parse(localStorage.getItem('dyn:file-order') || '[]');
    return Array.isArray(stored)
      ? [...new Set(stored.filter(name => typeof name === 'string'))]
      : [];
  } catch {
    return [];
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return s + 's ago';
  const m = Math.round(s / 60);
  if (m < 60) return m + 'm ago';
  return Math.round(m / 60) + 'h ago';
}

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  dom.toasts.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 260);
  }, 2600);
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('dyn:theme', theme);
  $('#btn-theme').innerHTML = theme === 'dark' ? svgMoon : svgSun;
}

async function refreshFiles() {
  try {
    state.files = await api.listFiles();
    reconcileFileOrder();
    renderFileList();
  } catch (err) {
    toast('Could not list files: ' + err.message, 'error');
  }
}

function renderFileList() {
  dom.fileList.innerHTML = '';
  const query = dom.fileSearch.value.trim().toLowerCase();
  sortFiles();
  $('#file-order-hint').textContent = state.fileSort === 'custom'
    ? 'Drag notes to set their Tab + scroll order.'
    : 'Drag any note to create a custom Tab + scroll order.';
  const files = state.files.filter(file => file.name.toLowerCase().includes(query));

  if (!files.length) {
    const li = document.createElement('li');
    li.className = 'file-item';
    const label = state.files.length ? 'No matching files' : 'No files yet — press +';
    li.innerHTML = `<span class="file-name" style="color:var(--text-muted)">${label}</span>`;
    dom.fileList.appendChild(li);
    return;
  }

  for (const f of files) {
    const li = document.createElement('li');
    li.className = 'file-item' + (state.current === f.name ? ' active' : '');
    li.draggable = true;
    li.innerHTML = `
      <span class="file-icon">${svgFile}</span>
      <span class="file-name">${escapeHtml(f.name)}</span>
      <span class="file-del" title="Delete">${svgClose}</span>`;
    li.addEventListener('click', (ev) => {
      hideFileContextMenu();
      if (Date.now() - state.lastFileDropAt < 400) { ev.preventDefault(); return; }
      if (ev.target.closest('.file-del')) { confirmDelete(f.name); return; }
      openFile(f.name);
    });
    li.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      showFileContextMenu(f, ev.clientX, ev.clientY);
    });
    li.addEventListener('dragstart', (ev) => {
      state.draggedFile = f.name;
      state.dragOrderSeed = state.files.map(file => file.name);
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', f.name);
      li.classList.add('dragging');
    });
    li.addEventListener('dragover', (ev) => {
      if (!state.draggedFile || state.draggedFile === f.name) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      clearDropTargets();
      const after = ev.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
      li.classList.add(after ? 'drop-after' : 'drop-before');
    });
    li.addEventListener('dragleave', (ev) => {
      if (!li.contains(ev.relatedTarget)) {
        li.classList.remove('drop-before', 'drop-after');
      }
    });
    li.addEventListener('drop', (ev) => {
      if (!state.draggedFile) return;
      ev.preventDefault();
      const after = ev.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
      if (state.draggedFile !== f.name) {
        reorderFiles(state.draggedFile, f.name, after);
        state.lastFileDropAt = Date.now();
      }
      state.draggedFile = null;
      state.dragOrderSeed = null;
      clearDropTargets();
    });
    li.addEventListener('dragend', () => {
      state.draggedFile = null;
      state.dragOrderSeed = null;
      clearDropTargets();
    });
    dom.fileList.appendChild(li);
  }
}

function reconcileFileOrder() {
  if (!state.customFileOrder.length && state.fileSort !== 'custom') sortFiles();
  const available = new Set(state.files.map(file => file.name));
  const order = state.customFileOrder.filter(name => available.has(name));
  for (const file of state.files) {
    if (!order.includes(file.name)) order.push(file.name);
  }
  state.customFileOrder = order;
  localStorage.setItem('dyn:file-order', JSON.stringify(order));
}

function clearDropTargets() {
  dom.fileList.querySelectorAll('.drop-before, .drop-after')
    .forEach(item => item.classList.remove('drop-before', 'drop-after'));
}

function reorderFiles(sourceName, targetName, after) {
  if (sourceName === targetName) return;
  if (state.fileSort !== 'custom') {
    state.customFileOrder = state.dragOrderSeed || state.files.map(file => file.name);
    state.fileSort = 'custom';
    dom.fileSort.value = 'custom';
    localStorage.setItem('dyn:file-sort', 'custom');
  }
  const order = state.customFileOrder.filter(name => name !== sourceName);
  const targetIndex = order.indexOf(targetName);
  if (targetIndex < 0) return;
  order.splice(targetIndex + (after ? 1 : 0), 0, sourceName);
  state.customFileOrder = order;
  localStorage.setItem('dyn:file-order', JSON.stringify(order));
  sortFiles();
  renderFileList();
  toast('Custom Tab order saved', 'success');
}

function sortFiles() {
  if (state.fileSort === 'custom') {
    const order = new Map(state.customFileOrder.map((name, index) => [name, index]));
    state.files.sort((a, b) => (order.get(a.name) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.name) ?? Number.MAX_SAFE_INTEGER));
    return;
  }

  state.files.sort((a, b) => {
    if (state.fileSort === 'name-asc') return a.name.localeCompare(b.name);
    if (state.fileSort === 'name-desc') return b.name.localeCompare(a.name);
    if (state.fileSort === 'size-desc') return b.size - a.size || a.name.localeCompare(b.name);
    if (state.fileSort === 'modified-asc') return a.mtime - b.mtime;
    return b.mtime - a.mtime;
  });
}

async function openFile(name) {
  if (state.current === name) return;

  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
    if (state.mode === 'edit') await persist();
  }

  try {
    const content = await api.readFile(name);
    state.current = name;
    state.savedContent = content;
    state.previewingIndex = -1;

    dom.editor.value = content;
    dom.editor.scrollTop = 0;
    dom.currentFile.textContent = name;

    setMode(state.fileModes[name] || 'readonly');
    renderFileList();
    updateStats();
    renderGutter();
    renderSnapshots();
    setSaveState('saved', 'saved');
  } catch (err) {
    toast('Failed to open: ' + err.message, 'error');
  }
}

function confirmDelete(name) {
  if (localStorage.getItem('dyn:skip-delete-confirmation') === 'true') {
    deleteFile(name);
    return;
  }

  showModal({
    title: 'Delete file',
    desc: `Delete "${name}"? This cannot be undone.`,
    value: '',
    placeholder: '',
    okLabel: 'Delete',
    hideInput: true,
    checkboxLabel: 'Do not show this confirmation again',
    onOk: async (_value, skipConfirmation) => {
      const deleted = await deleteFile(name);
      if (deleted && skipConfirmation) {
        localStorage.setItem('dyn:skip-delete-confirmation', 'true');
      }
      return deleted;
    }
  });
}

async function deleteFile(name) {
  const restoreSave = state.current === name && Boolean(state.saveTimer);
  if (restoreSave) {
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
  }

  try {
    await api.deleteFile(name);
    if (state.current === name) {
      state.current = null;
      dom.editor.value = '';
      state.savedContent = '';
      dom.currentFile.textContent = 'No file';
      setMode('readonly');
      renderGutter();
      updateStats();
      renderSnapshots();
    }
    delete state.fileModes[name];
    state.customFileOrder = state.customFileOrder.filter(fileName => fileName !== name);
    localStorage.setItem('dyn:file-order', JSON.stringify(state.customFileOrder));
    localStorage.setItem('dyn:file-modes', JSON.stringify(state.fileModes));
    await refreshFiles();
    toast('Deleted ' + name, 'success');
    return true;
  } catch (err) {
    if (restoreSave && state.current === name && state.mode === 'edit') {
      state.saveTimer = setTimeout(persist, 1000);
    }
    toast('Delete failed: ' + err.message, 'error');
    return false;
  }
}

function showFileContextMenu(file, x, y) {
  const menu = dom.fileContextMenu;
  const isPermanentEdit = state.fileModes[file.name] === 'edit';
  menu.innerHTML = `
    <button role="menuitem" data-action="open">Open</button>
    <button role="menuitem" data-action="properties">Properties</button>
    <div class="context-separator"></div>
    <button role="menuitem" data-action="edit">${isPermanentEdit ? '✓ ' : ''}Permanent edit</button>
    <button role="menuitem" data-action="readonly">${!isPermanentEdit && state.fileModes[file.name] === 'readonly' ? '✓ ' : ''}Permanent read-only</button>
    <button role="menuitem" data-action="default">Use default opening mode</button>
    <div class="context-separator"></div>
    <button role="menuitem" class="context-danger" data-action="delete">Delete</button>`;
  menu.classList.remove('hidden');
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4))}px`;
  menu.onclick = (event) => {
    const action = event.target.closest('button')?.dataset.action;
    if (!action) return;
    hideFileContextMenu();
    if (action === 'open') openFile(file.name);
    if (action === 'delete') confirmDelete(file.name);
    if (action === 'properties') showFileProperties(file);
    if (action === 'edit' || action === 'readonly') setPermanentMode(file.name, action);
    if (action === 'default') setPermanentMode(file.name, 'default');
  };
}

function hideFileContextMenu() {
  dom.fileContextMenu.classList.add('hidden');
  dom.fileContextMenu.onclick = null;
}

function setPermanentMode(name, mode) {
  if (mode === 'default') delete state.fileModes[name];
  else state.fileModes[name] = mode;
  localStorage.setItem('dyn:file-modes', JSON.stringify(state.fileModes));
  if (state.current === name) setMode(mode === 'default' ? 'readonly' : mode);
  renderFileList();
  const label = mode === 'default' ? 'the default mode' : mode === 'edit' ? 'edit mode' : 'read-only';
  toast(`${name} will always open in ${label}`, 'success');
}

function showFileProperties(file) {
  const modified = new Date(file.mtime).toLocaleString();
  const size = file.size < 1024 ? `${file.size} B` : `${(file.size / 1024).toFixed(1)} KB`;
  const mode = state.fileModes[file.name] === 'edit' ? 'Permanent edit' :
    state.fileModes[file.name] === 'readonly' ? 'Permanent read-only' : 'Default';
  showModal({
    title: 'File properties',
    desc: `${file.name}\n${size} · Modified ${modified}\nOpening mode: ${mode}`,
    hideInput: true,
    okLabel: 'Close',
    onOk: async () => true
  });
}

const dailyPrompts = [
  'Write about a small kindness you still remember.',
  'Describe a place where you feel most like yourself.',
  'Tell the story of an object you would save in a fire.',
  'Write a letter to someone you have not seen in years.',
  'Describe an ordinary day as if it were a treasured memory.',
  'What sound takes you somewhere else? Follow it into a story.',
  'Write about a time you changed your mind.',
  'Imagine meeting your younger self for one quiet afternoon.',
  'Describe something beautiful that most people overlook.',
  'Write the first page of a story that begins with an unexpected knock.',
  'What would you keep if you could only keep one memory from this year?',
  'Describe a meal that means more to you than the food itself.'
];

function getDailyPrompt() {
  const now = new Date();
  const date = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const stored = localStorage.getItem('dyn:daily-prompt');
  let saved = null;
  if (stored) {
    try {
      saved = JSON.parse(stored);
    } catch (err) {
      localStorage.removeItem('dyn:daily-prompt');
      toast(`Could not read the saved writing prompt: ${err.message}`, 'error');
    }
  }
  if (saved && saved.date === date && Number.isInteger(saved.index) &&
    saved.index >= 0 && saved.index < dailyPrompts.length) {
    return dailyPrompts[saved.index];
  }

  const seed = Array.from(date).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const index = seed % dailyPrompts.length;
  localStorage.setItem('dyn:daily-prompt', JSON.stringify({ date, index }));
  return dailyPrompts[index];
}

function showDailyPrompt() {
  const prompt = getDailyPrompt();
  showModal({
    title: 'Today’s writing prompt',
    desc: prompt,
    hideInput: true,
    okLabel: 'Add to note',
    onOk: async () => {
      if (!state.current || state.mode !== 'edit') {
        toast('Open a note in Edit mode to add this prompt', 'error');
        return false;
      }

      dom.editor.focus();
      const currentText = dom.editor.value;
      const spacing = currentText.length === 0 ? '' :
        currentText.endsWith('\n\n') ? '' : currentText.endsWith('\n') ? '\n' : '\n\n';
      dom.editor.value += `${spacing}${prompt}\n`;
      dom.editor.selectionStart = dom.editor.selectionEnd = dom.editor.value.length;
      onInput();
      toast('Prompt added to your note', 'success');
      return true;
    }
  });
}

async function findEcho() {
  const candidates = state.files.filter(file => file.name !== state.current);
  if (!candidates.length) {
    toast('Echo needs at least two notes. Create or import another note first.', 'error');
    return;
  }

  const file = candidates[Math.floor(Math.random() * candidates.length)];
  try {
    const text = await api.readFile(file.name);
    const paragraphs = text.split(/\n\s*\n/).map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!paragraphs.length) {
      toast(`"${file.name}" is empty, so there is no passage to echo.`, 'error');
      return;
    }

    let excerpt = paragraphs[Math.floor(Math.random() * paragraphs.length)];
    if (excerpt.length > 360) {
      excerpt = excerpt.slice(0, 360).replace(/\s+\S*$/, '') + '…';
    }

    showModal({
      title: `Echo from ${file.name}`,
      desc: `“${excerpt}”`,
      hideInput: true,
      okLabel: 'Open this note',
      onOk: async () => {
        await openFile(file.name);
        return true;
      }
    });
  } catch (err) {
    toast(`Could not find an Echo: ${err.message}`, 'error');
  }
}

function readTimeCapsules() {
  const key = 'dyn:time-capsules';
  const stored = localStorage.getItem(key);
  if (!stored) return [];

  let capsules;
  try {
    capsules = JSON.parse(stored);
  } catch (err) {
    localStorage.removeItem(key);
    toast(`Could not read saved time capsules: ${err.message}`, 'error');
    return [];
  }

  if (!Array.isArray(capsules)) {
    localStorage.removeItem(key);
    toast('Saved time capsules were invalid and have been cleared.', 'error');
    return [];
  }

  const valid = capsules.filter(capsule =>
    capsule && typeof capsule.id === 'string' &&
    typeof capsule.sourceName === 'string' &&
    typeof capsule.content === 'string' &&
    Number.isFinite(capsule.createdAt) &&
    Number.isFinite(capsule.unlockAt)
  );
  if (valid.length !== capsules.length) {
    localStorage.setItem(key, JSON.stringify(valid));
    toast('Skipped invalid saved time capsules.', 'error');
  }
  return valid;
}

function sealTimeCapsule() {
  if (!state.current) {
    toast('Open a note before sealing a time capsule', 'error');
    return;
  }

  const start = dom.editor.selectionStart;
  const end = dom.editor.selectionEnd;
  const hasSelection = start !== end;
  const content = hasSelection
    ? dom.editor.value.slice(start, end)
    : dom.editor.value;
  if (!content.trim()) {
    toast('Write or select a passage before sealing a capsule', 'error');
    return;
  }

  const createdAt = Date.now();
  const capsule = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    sourceName: state.current,
    content,
    createdAt,
    unlockAt: createdAt + 7 * 24 * 60 * 60 * 1000
  };
  const unlockDate = new Date(capsule.unlockAt).toLocaleDateString();

  showModal({
    title: 'Seal a time capsule',
    desc: `${hasSelection ? 'This selected passage' : 'This whole note'} will stay on this device and be ready on ${unlockDate}.`,
    hideInput: true,
    okLabel: 'Seal for a week',
    onOk: async () => {
      const capsules = readTimeCapsules();
      capsules.push(capsule);
      localStorage.setItem('dyn:time-capsules', JSON.stringify(capsules));
      toast(`Time capsule sealed for ${unlockDate}`, 'success');
      return true;
    }
  });
}

function openTimeCapsule() {
  const ready = readTimeCapsules()
    .filter(capsule => capsule.unlockAt <= Date.now())
    .sort((a, b) => a.unlockAt - b.unlockAt);
  if (!ready.length) {
    sealTimeCapsule();
    return;
  }

  const capsule = ready[0];
  const sourceExists = state.files.some(file => file.name === capsule.sourceName);
  showModal({
    title: 'A note from past you',
    desc: `Sealed ${new Date(capsule.createdAt).toLocaleDateString()} · ${capsule.sourceName}\n\n${capsule.content}`,
    hideInput: true,
    okLabel: sourceExists ? 'Open source note' : 'Close',
    cancelLabel: 'Seal another',
    onCancel: sealTimeCapsule,
    onOk: async () => {
      if (sourceExists) await openFile(capsule.sourceName);
      return true;
    }
  });
}

function newFile() {
  showModal({
    title: 'New file',
    desc: 'Give your new note a name. Extension is optional.',
    value: '',
    placeholder: 'untitled.txt',
    okLabel: 'Create',
    onOk: async (val) => {
      const name = val.trim();
      if (!name) return false;
      try {
        const res = await api.createFile(name, '');
        await refreshFiles();
        await openFile(res.name);
        toast('Created ' + res.name, 'success');
        return true;
      } catch (err) {
        toast(err.message, 'error');
        return false;
      }
    }
  });
}

function setMode(mode) {
  state.mode = mode;
  const editing = mode === 'edit';
  dom.editor.readOnly = !editing;
  dom.editor.classList.toggle('readonly-view', !editing);
  dom.modeBtn.textContent = editing ? 'edit' : 'read-only';
  dom.modeBtn.classList.toggle('editing', editing);
  dom.modeMenu.classList.add('hidden');
  if (editing) dom.editor.focus();
}

function setSaveState(kind, text) {
  dom.saveState.className = 'save-state ' + kind;
  dom.saveState.textContent = text;
}

function onInput() {
  if (state.mode !== 'edit') return;

  state.previewingIndex = -1;
  registerKeystroke();
  updateStats();
  renderGutter();

  if (state.saveTimer) clearTimeout(state.saveTimer);
  setSaveState('unsaved', 'unsaved');
  state.saveTimer = setTimeout(persist, 1000);
}

async function persist() {
  if (!state.current) return;
  const name = state.current;
  const content = dom.editor.value;
  try {
    await api.writeFile(name, content);
    state.savedContent = content;
    setSaveState('saved', 'saved');
    pushSnapshot(name, content);
  } catch (err) {
    setSaveState('error', 'save failed');
    toast('Save failed: ' + err.message, 'error');
  }
  state.saveTimer = null;
}

function pushSnapshot(name, content) {
  const arr = state.snapshots.get(name) || [];
  const last = arr[arr.length - 1];
  if (last && last.content === content) { renderSnapshots(); return; }

  arr.push({ t: Date.now(), content });
  while (arr.length > 40) arr.shift();
  state.snapshots.set(name, arr);
  renderSnapshots();
}

function renderSnapshots() {
  const arr = state.snapshots.get(state.current) || [];
  const max = Math.max(0, arr.length - 1);

  dom.snapRange.max = String(max);
  dom.snapRange.value = state.previewingIndex < 0 ? String(max) : String(state.previewingIndex);
  dom.snapRange.disabled = arr.length <= 1;

  if (arr.length === 0) {
    dom.snapLabel.textContent = '—';
  } else if (state.previewingIndex < 0 || state.previewingIndex === max) {
    dom.snapLabel.textContent = 'now';
  } else {
    dom.snapLabel.textContent = timeAgo(arr[state.previewingIndex].t);
  }
}

dom.snapRange.addEventListener('input', () => {
  const arr = state.snapshots.get(state.current) || [];
  if (!arr.length) return;

  const i = Number(dom.snapRange.value);
  const max = arr.length - 1;

  if (i === max) {
    state.previewingIndex = -1;
    dom.editor.value = state.savedContent;
    setSaveState('saved', 'saved');
  } else {
    state.previewingIndex = i;
    dom.editor.value = arr[i].content;
    setSaveState('', 'snapshot');
  }

  dom.snapLabel.textContent = state.previewingIndex === -1
    ? 'now'
    : timeAgo(arr[i].t);

  renderGutter();
  updateStats();
});

function renderGutter() {
  const lines = dom.editor.value.split('\n').length;
  let html = '';
  for (let i = 1; i <= lines; i++) html += `<div class="ln">${i}</div>`;
  dom.gutter.innerHTML = html;
  syncGutter();
}

function syncGutter() {
  dom.gutter.scrollTop = dom.editor.scrollTop;
}

function updateStats() {
  const text = dom.editor.value;
  const words = (text.match(/\S+/g) || []).length;
  const chars = text.length;
  const mins = Math.max(1, Math.round(words / 200));

  dom.statWords.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
  dom.statChars.textContent = `${chars} chars`;
  dom.statRead.textContent = `~${mins} min read`;
}

function showSwitcher() {
  dom.switcher.classList.remove('hidden');
  updateSwitcher();
}

function hideSwitcher() {
  dom.switcher.classList.add('hidden');
}

function updateSwitcher() {
  dom.switcherList.innerHTML = '';
  state.files.forEach((f, i) => {
    const li = document.createElement('li');
    li.className = 'switch-item' + (i === state.switchIndex ? ' active' : '');
    li.textContent = f.name;
    dom.switcherList.appendChild(li);
  });
  const active = dom.switcherList.children[state.switchIndex];
  if (active) active.scrollIntoView({ block: 'nearest' });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    if (state.tabHeld) { 
      e.preventDefault(); 
      return; 
    }
    if (!state.files.length) return; 
    
    e.preventDefault();
    state.tabHeld = true;
    state.tabScrolled = false;
    const idx = state.files.findIndex(f => f.name === state.current);
    state.switchIndex = idx < 0 ? 0 : idx;
    showSwitcher();
  }
}, true);

document.addEventListener('keyup', (e) => {
  if (e.key !== 'Tab' || !state.tabHeld) return;
  e.preventDefault();

  const wasScrolled = state.tabScrolled;
  const target = state.files[state.switchIndex];

  state.tabHeld = false;
  hideSwitcher();

  if (wasScrolled && target) {
    openFile(target.name);
  } else if (state.mode === 'edit' && document.activeElement === dom.editor) {
    insertAtCursor('\t');
  }
}, true);

document.addEventListener('wheel', (e) => {
  if (!state.tabHeld || !state.files.length) return;
  e.preventDefault();
  const dir = Math.sign(e.deltaY);
  if (!dir) return;
  state.tabScrolled = true;
  state.switchIndex = (state.switchIndex + dir + state.files.length) % state.files.length;
  updateSwitcher();
}, { passive: false });

document.addEventListener('blur', () => {
  if (state.tabHeld) { state.tabHeld = false; hideSwitcher(); }
});

function insertAtCursor(text) {
  const start = dom.editor.selectionStart;
  const end = dom.editor.selectionEnd;
  const val = dom.editor.value;
  dom.editor.value = val.slice(0, start) + text + val.slice(end);
  dom.editor.selectionStart = dom.editor.selectionEnd = start + text.length;
  onInput();
}

let paletteCurrent = [];
let paletteIndex = 0;

function buildPaletteItems(query) {
  const q = query.trim().toLowerCase();
  const items = [
    { label: 'Find an Echo in another note', hint: 'writing', run: findEcho },
    { label: 'Get today’s writing prompt', hint: 'writing', run: showDailyPrompt },
    { label: 'Open or seal a time capsule', hint: 'writing', run: openTimeCapsule },
    { label: 'Seal a thought for a week', hint: 'writing', run: sealTimeCapsule }
  ];

  if (localStorage.getItem('dyn:skip-delete-confirmation') === 'true') {
    items.push({
      label: 'Enable delete confirmations',
      hint: 'command',
      run: () => {
        localStorage.removeItem('dyn:skip-delete-confirmation');
        toast('Delete confirmations enabled', 'success');
      }
    });
  }

  for (const f of state.files) {
    items.push({ label: f.name, hint: 'file', run: () => openFile(f.name) });
  }

  items.push({ label: 'New file', hint: 'command', run: newFile });
  items.push({ label: 'Toggle theme', hint: 'command', run: () => applyTheme(state.theme === 'dark' ? 'light' : 'dark') });
  items.push({ label: 'Toggle edit mode', hint: 'command', run: () => setMode(state.mode === 'edit' ? 'readonly' : 'edit') });
  items.push({ label: 'Toggle zen mode', hint: 'command', run: toggleZen });
  items.push({ label: 'Toggle typewriter sound', hint: 'command', run: toggleSound });
  items.push({ label: 'Read aloud', hint: 'command', run: toggleSpeak });
  items.push({ label: 'Reveal notes folder', hint: 'command', run: () => api.revealNotes() });

  return q ? items.filter(i => i.label.toLowerCase().includes(q)) : items;
}

function openPalette() {
  hideFileContextMenu();
  dom.palette.classList.remove('hidden');
  dom.paletteInput.value = '';
  renderPaletteItems('');
  dom.paletteInput.focus();
}

function renderPaletteItems(query) {
  paletteCurrent = buildPaletteItems(query).slice(0, 30);
  paletteIndex = 0;
  dom.paletteList.innerHTML = '';

  paletteCurrent.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = i === 0 ? 'active' : '';
    li.innerHTML = `<span>${escapeHtml(item.label)}</span><span class="hint">${item.hint}</span>`;
    li.addEventListener('mouseenter', () => { paletteIndex = i; highlightPalette(); });
    li.addEventListener('click', () => { closeOverlays(); item.run(); });
    dom.paletteList.appendChild(li);
  });
}

function highlightPalette() {
  Array.from(dom.paletteList.children).forEach((li, i) =>
    li.classList.toggle('active', i === paletteIndex));
  const active = dom.paletteList.children[paletteIndex];
  if (active) active.scrollIntoView({ block: 'nearest' });
}

dom.paletteInput.addEventListener('input', () => {
  renderPaletteItems(dom.paletteInput.value);
});

dom.paletteInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeOverlays(); return; }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    paletteIndex = Math.min(paletteIndex + 1, paletteCurrent.length - 1);
    highlightPalette();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    paletteIndex = Math.max(paletteIndex - 1, 0);
    highlightPalette();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const item = paletteCurrent[paletteIndex];
    if (item) { closeOverlays(); item.run(); }
  }
});

dom.palette.onclick = (e) => {
  if (e.target === dom.palette) closeOverlays();
};

function toggleZen() {
  document.body.classList.toggle('zen');
  $('#btn-zen').classList.toggle('on', document.body.classList.contains('zen'));
}

function toggleSound() {
  state.sound = !state.sound;
  $('#btn-sound').classList.toggle('on', state.sound);
  toast(state.sound ? 'Typewriter sound on' : 'Typewriter sound off');
}

let audioCtx = null;
function playClick() {
  if (!state.sound) return;
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = 'square';
  osc.frequency.setValueAtTime(150 + Math.random() * 70, t);

  gain.gain.setValueAtTime(0.035, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + 0.05);
}

function toggleSpeak() {
  if (!('speechSynthesis' in window)) {
    toast('Speech not available', 'error');
    return;
  }
  if (state.speaking) {
    speechSynthesis.cancel();
    state.speaking = false;
    $('#btn-speak').classList.remove('on');
    return;
  }
  const text = dom.editor.value.trim();
  if (!text) { toast('Nothing to read', 'error'); return; }

  const u = new SpeechSynthesisUtterance(text.slice(0, 8000));
  u.onend = () => { state.speaking = false; $('#btn-speak').classList.remove('on'); };
  u.onerror = () => { state.speaking = false; $('#btn-speak').classList.remove('on'); };

  speechSynthesis.speak(u);
  state.speaking = true;
  $('#btn-speak').classList.add('on');
}

function registerKeystroke() {
  state.keystrokes.push(Date.now());
  if (state.keystrokes.length > 200) state.keystrokes.shift();
}

setInterval(() => {
  const now = Date.now();
  state.keystrokes = state.keystrokes.filter(t => now - t < 3000);
  const kps = state.keystrokes.length / 3;

  let label = 'Chill';
  if (kps > 6) label = 'Cooking';
  else if (kps > 3) label = 'Focused';
  else if (kps > 0.8) label = 'Flowing';

  const pct = Math.max(6, Math.min(100, kps * 9));
  dom.vibeFill.style.width = pct + '%';
  dom.vibeLabel.textContent = label;
}, 250);

function tickSession() {
  const s = Math.floor((Date.now() - state.sessionStart) / 1000);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  dom.statSession.textContent = `${mm}:${ss}`;

  if (state.previewingIndex >= 0) {
    const arr = state.snapshots.get(state.current) || [];
    const snap = arr[state.previewingIndex];
    if (snap) dom.snapLabel.textContent = timeAgo(snap.t);
  }
}
setInterval(tickSession, 1000);

function showModal({ title, desc = '', value = '', placeholder = '', okLabel = 'OK', cancelLabel = 'Cancel', hideInput = false, checkboxLabel = '', onCancel, onOk }) {
  hideFileContextMenu();
  const modal = $('#modal');
  const input = $('#modal-input');
  const checkboxRow = $('#modal-checkbox-row');
  const checkbox = $('#modal-checkbox');

  $('#modal-title').textContent = title;
  $('#modal-desc').textContent = desc;
  $('#modal-desc').style.whiteSpace = 'pre-line';
  $('#modal-ok').textContent = okLabel;
  $('#modal-cancel').textContent = cancelLabel;

  input.value = value;
  input.placeholder = placeholder;
  input.style.display = hideInput ? 'none' : '';
  checkbox.checked = false;
  $('#modal-checkbox-label').textContent = checkboxLabel;
  checkboxRow.classList.toggle('hidden', !checkboxLabel);

  modal.classList.remove('hidden');
  if (!hideInput) { input.focus(); input.select(); }

  const cleanup = () => {
    modal.classList.add('hidden');
    modal.onclick = null;
    $('#modal-ok').onclick = null;
    $('#modal-cancel').onclick = null;
    input.onkeydown = null;
    checkboxRow.classList.add('hidden');
  };

  modal.onclick = (e) => { if (e.target === modal) cleanup(); };
  $('#modal-cancel').onclick = () => {
    cleanup();
    if (onCancel) onCancel();
  };

  $('#modal-ok').onclick = async () => {
    try {
      const ok = await onOk(input.value, checkbox.checked);
      if (ok !== false) cleanup();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  input.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#modal-ok').click(); }
    if (e.key === 'Escape') cleanup();
  };
}

function closeOverlays() {
  dom.palette.classList.add('hidden');
  dom.modeMenu.classList.add('hidden');
  $('#modal').classList.add('hidden');
  hideFileContextMenu();
  if (state.tabHeld) { state.tabHeld = false; hideSwitcher(); }
}

$('#btn-min').addEventListener('click', () => api.minimize());
$('#btn-max').addEventListener('click', () => api.maximize());
$('#btn-close').addEventListener('click', () => api.close());

$('#btn-theme').addEventListener('click', () =>
  applyTheme(state.theme === 'dark' ? 'light' : 'dark'));

$$('.stab').forEach(btn => {
  btn.addEventListener('click', () => {
    $$('.stab').forEach(b => b.classList.toggle('active', b === btn));
    $$('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + btn.dataset.panel));
    if (btn.dataset.panel === 'extensions') refreshExtensions();
  });
});

$('#btn-open-os').addEventListener('click', async () => {
  try {
    const res = await api.openExternal();
    if (res.canceled) return;
    await refreshFiles();
    if (res.type === 'file') {
      await openFile(res.name);
      toast('Opened ' + res.name, 'success');
    } else {
      toast(`Imported ${res.count} files from folder`, 'success');
    }
  } catch (err) {
    toast('Failed to open: ' + err.message, 'error');
  }
});

$('#btn-new-file').addEventListener('click', newFile);
$('#btn-reveal').addEventListener('click', () => api.revealNotes());
$('#btn-echo').addEventListener('click', findEcho);
$('#btn-prompt').addEventListener('click', showDailyPrompt);
$('#btn-capsule').addEventListener('click', openTimeCapsule);
dom.fileSearch.addEventListener('input', renderFileList);
dom.fileSort.value = ['modified', 'name-asc', 'name-desc', 'size-desc', 'modified-asc', 'custom'].includes(state.fileSort)
  ? state.fileSort
  : 'modified';
state.fileSort = dom.fileSort.value;
dom.fileSort.addEventListener('change', () => {
  if (dom.fileSort.value === 'custom' && state.fileSort !== 'custom' && !state.customFileOrder.length) {
    state.customFileOrder = state.files.map(file => file.name);
    localStorage.setItem('dyn:file-order', JSON.stringify(state.customFileOrder));
  }
  state.fileSort = dom.fileSort.value;
  localStorage.setItem('dyn:file-sort', state.fileSort);
  sortFiles();
  renderFileList();
});

document.addEventListener('click', (event) => {
  if (!event.target.closest('#file-context-menu')) hideFileContextMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideFileContextMenu();
});
window.addEventListener('resize', hideFileContextMenu);
dom.fileList.addEventListener('scroll', hideFileContextMenu);

dom.modeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  dom.modeMenu.classList.toggle('hidden');
});
$$('#mode-menu button').forEach(btn =>
  btn.addEventListener('click', () => setMode(btn.dataset.mode)));
document.addEventListener('click', (e) => {
  if (!dom.modeMenu.classList.contains('hidden') && !e.target.closest('.mode-switch')) {
    dom.modeMenu.classList.add('hidden');
  }
});

$('#btn-palette').addEventListener('click', openPalette);
$('#btn-speak').addEventListener('click', toggleSpeak);
$('#btn-sound').addEventListener('click', toggleSound);
$('#btn-zen').addEventListener('click', toggleZen);
$('#btn-save').addEventListener('click', () => {
  if (state.mode === 'edit') { persist(); toast('Saved', 'success'); }
  else toast('Switch to Edit mode to save', 'error');
});

dom.editor.addEventListener('input', onInput);
dom.editor.addEventListener('scroll', syncGutter);
dom.editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') return;
  if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') playClick();
});

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;

  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (state.mode === 'edit') { persist(); toast('Saved', 'success'); }
    else toast('Switch to Edit mode to save', 'error');
  } else if (mod && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette();
  } else if (mod && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    newFile();
  } else if (mod && e.shiftKey && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    toggleZen();
  } else if (mod && e.shiftKey && e.key === 'Enter') {
    e.preventDefault();
    setMode('edit');
  } else if (mod && e.shiftKey && e.key === 'Backspace') {
    e.preventDefault();
    setMode('readonly');
  } else if (mod && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault();
    setMode(state.mode === 'edit' ? 'readonly' : 'edit');
  } else if (e.key === 'Escape') {
    closeOverlays();
  }
});

async function refreshExtensions() {
  const list = $('#ext-list');
  try {
    const items = await api.listExtensions();
    list.innerHTML = '';

    if (!items.length) {
      list.innerHTML = '<li style="color:var(--text-muted)">No extensions installed yet.</li>';
      return;
    }

    for (const it of items) {
      const li = document.createElement('li');
      li.style.cursor = 'pointer';
      li.innerHTML = `
        <strong>${escapeHtml(it.name)}</strong>
        <small>v${escapeHtml(it.version)} · ${it.hasUI ? 'has UI' : 'no UI'}</small>`;
      li.addEventListener('click', async () => {
        try { await api.openExtension(it.id); }
        catch (err) { toast(err.message, 'error'); }
      });
      list.appendChild(li);
    }
  } catch (err) {
    list.innerHTML = `<li style="color:var(--error)">Failed to list extensions: ${escapeHtml(err.message)}</li>`;
  }
}

$('#btn-pick-folder').addEventListener('click', async () => {
  const res = await api.pickFolder();
  if (!res || res.canceled || !res.path) return;

  state.extFolder = res.path;
  $('#compile-path').textContent = res.path;

  const guess = res.path.split(/[\\/]/).pop();
  if (!$('#compile-name').value) $('#compile-name').value = guess;
});

$('#btn-compile').addEventListener('click', async () => {
  const status = $('#compile-status');

  if (!state.extFolder) {
    toast('Pick a folder first', 'error');
    return;
  }

  status.textContent = 'Compiling…';
  try {
    const name = $('#compile-name').value.trim();
    const res = await api.compileExtension({ folder: state.extFolder, name });

    if (res.canceled) { status.textContent = 'Cancelled'; return; }

    status.textContent = `Bundled ${res.files} files → ${res.path}`;
    toast('Extension compiled to .DTE', 'success');
  } catch (err) {
    status.textContent = 'Failed: ' + err.message;
    toast('Compile failed: ' + err.message, 'error');
  }
});

$('#btn-import').addEventListener('click', async () => {
  try {
    const res = await api.importExtension();
    if (res.canceled) return;
    toast('Imported ' + res.name, 'success');
    await refreshExtensions();
  } catch (err) {
    toast('Import failed: ' + err.message, 'error');
  }
});

async function init() {
  applyTheme(state.theme);
  await refreshFiles();
  await refreshExtensions();

  if (state.files.length) {
    await openFile(state.files[0].name);
  } else {
    dom.editor.placeholder = 'No file open — create one with the + button.';
    renderGutter();
    updateStats();
  }
}

init();