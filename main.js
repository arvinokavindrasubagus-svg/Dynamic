const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;

let mainWindow = null;

const notesDir = () => path.join(app.getPath('documents'), 'Dynamic');
const extDir = () => path.join(app.getPath('userData'), 'extensions');

async function ensureDirs() {
  await fsp.mkdir(notesDir(), { recursive: true });
  await fsp.mkdir(extDir(), { recursive: true });
}

function safeName(name) {
  const base = path.basename(String(name ?? ''))
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  if (!base || base === '.' || base === '..') throw new Error('Invalid file name');
  return base;
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function createWindow() {
  const iconName = process.platform === 'win32' ? 'Dynamic.ico' : 'Dynamic.png';
  const iconPath = path.join(__dirname, iconName);
  const validIcon = fs.existsSync(iconPath) ? iconPath : undefined;

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 760,
    minHeight: 480,
    frame: false,
    backgroundColor: '#111111',
    show: false,
    title: 'Dynamic',
    icon: validIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  await ensureDirs();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('win:minimize', () => mainWindow?.minimize());
ipcMain.handle('win:maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});
ipcMain.handle('win:close', () => mainWindow?.close());

ipcMain.handle('files:list', async () => {
  await ensureDirs();
  const entries = await fsp.readdir(notesDir(), { withFileTypes: true });
  const out = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    if (ent.name.startsWith('.')) continue;
    const full = path.join(notesDir(), ent.name);
    try {
      const st = await fsp.stat(full);
      out.push({ name: ent.name, size: st.size, mtime: st.mtimeMs });
    } catch { }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
});

ipcMain.handle('files:read', async (_e, name) => {
  await ensureDirs();
  const full = path.join(notesDir(), safeName(name));
  if (!fs.existsSync(full)) throw new Error('File not found');
  return await fsp.readFile(full, 'utf8');
});

ipcMain.handle('files:write', async (_e, name, content) => {
  await ensureDirs();
  const full = path.join(notesDir(), safeName(name));
  await fsp.writeFile(full, String(content ?? ''), 'utf8');
  return { ok: true };
});

ipcMain.handle('files:create', async (_e, name, content = '') => {
  await ensureDirs();
  const safe = safeName(name);
  const full = path.join(notesDir(), safe);
  if (fs.existsSync(full)) throw new Error('File already exists');
  await fsp.writeFile(full, String(content), 'utf8');
  return { ok: true, name: safe };
});

ipcMain.handle('files:delete', async (_e, name) => {
  const full = path.join(notesDir(), safeName(name));
  await fsp.unlink(full);
  return { ok: true };
});

ipcMain.handle('files:reveal', async () => {
  await ensureDirs();
  await shell.openPath(notesDir());
  return { ok: true, path: notesDir() };
});

ipcMain.handle('dialog:open-external', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Open File or Folder',
    properties: ['openFile', 'openDirectory']
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  
  const p = res.filePaths[0];
  try {
    const stat = await fsp.stat(p);
    if (stat.isFile()) {
      const content = await fsp.readFile(p, 'utf8');
      const name = path.basename(p);
      await fsp.writeFile(path.join(notesDir(), safeName(name)), content, 'utf8');
      return { ok: true, type: 'file', name };
    } else {
      const files = await fsp.readdir(p, { withFileTypes: true });
      let count = 0;
      for (const f of files) {
        if (f.isFile() && !f.name.startsWith('.')) {
          try {
            const content = await fsp.readFile(path.join(p, f.name), 'utf8');
            await fsp.writeFile(path.join(notesDir(), safeName(f.name)), content, 'utf8');
            count++;
          } catch (e) { }
        }
      }
      return { ok: true, type: 'folder', count };
    }
  } catch (err) {
    throw new Error('Failed to open: ' + err.message);
  }
});

ipcMain.handle('dialog:pick-folder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select extension folder',
    properties: ['openDirectory']
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true };
  return { canceled: false, path: res.filePaths[0] };
});

ipcMain.handle('ext:compile', async (_e, { folder, name }) => {
  if (!folder) throw new Error('No folder selected');

  const files = {};
  async function walk(dir, rel = '') {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) await walk(full, r);
      else {
        const buf = await fsp.readFile(full);
        files[r] = buf.toString('base64');
      }
    }
  }
  await walk(folder);

  if (!files['manifest.json']) throw new Error('manifest.json is required');

  let manifest;
  try {
    manifest = JSON.parse(Buffer.from(files['manifest.json'], 'base64').toString('utf8'));
  } catch {
    throw new Error('manifest.json is not valid JSON');
  }
  if (!files['main.js']) throw new Error('main.js is required');

  const safeId = (name || manifest.name || path.basename(folder))
    .replace(/[^a-z0-9._-]/gi, '_');

  const payload = {
    format: 'DTE',
    version: 1,
    name: safeId,
    manifest,
    files
  };
  const dte = 'DTE1\n' + JSON.stringify(payload, null, 2);

  const save = await dialog.showSaveDialog(mainWindow, {
    title: 'Save compiled extension',
    defaultPath: path.join(app.getPath('documents'), `${safeId}.DTE`),
    filters: [{ name: 'Dynamic Extension', extensions: ['DTE'] }]
  });
  if (save.canceled || !save.filePath) return { canceled: true };

  await fsp.writeFile(save.filePath, dte, 'utf8');
  return {
    ok: true,
    path: save.filePath,
    size: dte.length,
    files: Object.keys(files).length
  };
});

ipcMain.handle('ext:import', async () => {
  const open = await dialog.showOpenDialog(mainWindow, {
    title: 'Import extension',
    filters: [{ name: 'Dynamic Extension', extensions: ['DTE'] }],
    properties: ['openFile']
  });
  if (open.canceled || !open.filePaths.length) return { canceled: true };

  const raw = await fsp.readFile(open.filePaths[0], 'utf8');
  if (!raw.startsWith('DTE1\n')) throw new Error('Not a valid .DTE file');

  let payload;
  try { payload = JSON.parse(raw.slice(5)); }
  catch { throw new Error('Corrupted .DTE payload'); }

  if (!payload.files || typeof payload.files !== 'object')
    throw new Error('Malformed .DTE (missing files)');

  const id = (payload.name || path.basename(open.filePaths[0], path.extname(open.filePaths[0])))
    .replace(/[^a-z0-9._-]/gi, '_');

  const target = path.join(extDir(), id);
  await fsp.mkdir(target, { recursive: true });

  for (const [rel, b64] of Object.entries(payload.files)) {
    const full = path.join(target, rel);
    if (!isInside(target, full)) continue;
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, Buffer.from(b64, 'base64'));
  }

  return { ok: true, id, name: payload.name || id, path: target };
});

ipcMain.handle('ext:list', async () => {
  await ensureDirs();
  const entries = await fsp.readdir(extDir(), { withFileTypes: true });
  const out = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const dir = path.join(extDir(), ent.name);
    let manifest = {};
    try {
      manifest = JSON.parse(await fsp.readFile(path.join(dir, 'manifest.json'), 'utf8'));
    } catch { }
    out.push({
      id: ent.name,
      name: manifest.name || ent.name,
      version: manifest.version || '0.0.0',
      description: manifest.description || '',
      hasUI: fs.existsSync(path.join(dir, 'index.html'))
    });
  }
  return out;
});

ipcMain.handle('ext:open', async (_e, id) => {
  const dir = path.join(extDir(), String(id));
  const ui = path.join(dir, 'index.html');
  if (!isInside(extDir(), ui)) throw new Error('Invalid extension id');
  if (!fs.existsSync(ui)) throw new Error('This extension has no UI');

  const win = new BrowserWindow({
    width: 560,
    height: 460,
    title: String(id),
    backgroundColor: '#111111',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  await win.loadFile(ui);
  return { ok: true };
});