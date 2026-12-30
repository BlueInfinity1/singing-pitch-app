const { app, BrowserWindow, dialog, ipcMain, session, net, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_NAME = 'FeatherSing';
const featureFlags = Object.freeze({ ai: process.env.FEATHERSING_ENABLE_AI === '1' });
app.setName(APP_NAME);
// Keep the existing profile when the public name changes: preferences,
// localStorage, quick picks and recent files must survive the update.
app.setPath('userData', path.join(app.getPath('appData'), 'capella-clone'));

const MIDI_EXTENSIONS = new Set(['.mid', '.midi']);

const libraryDirectory = () => app.isPackaged
  ? path.join(process.resourcesPath, 'midi')
  : path.join(__dirname, '..', 'assets', 'midi');

const { createFileLibrary } = require('./fileLibrary.cjs');
const files = createFileLibrary(fs, path, libraryDirectory, () => app.getPath('userData'));
const projectPaths = new Set();
const readMidi = (filePath) => {
  if (!MIDI_EXTENSIONS.has(path.extname(filePath).toLowerCase())) throw new Error('Valittu tiedosto ei ole MIDI-tiedosto.');
  const data = fs.readFileSync(filePath);
  files.authorize(filePath);
  return { name: path.basename(filePath), path: filePath, kind: 'midi', data: Uint8Array.from(data) };
};
const readProject = (filePath) => {
  if (fs.statSync(filePath).size > 100 * 1024 * 1024) throw new Error('Projektin enimmäiskoko on 100 Mt.');
  const contents = fs.readFileSync(filePath, 'utf8');
  files.authorize(filePath);
  projectPaths.add(path.resolve(filePath).toLowerCase());
  return { name: path.basename(filePath), path: filePath, kind: 'project', contents };
};
const readPracticeFile = filePath => path.extname(filePath).toLowerCase() === '.pitchproject' ? readProject(filePath) : readMidi(filePath);

const registerMidiHandlers = () => {
  ipcMain.handle('project:open', async () => {
    const result = await dialog.showOpenDialog({ title: 'Avaa lauluprojekti', properties: ['openFile'], filters: [{ name: 'Lauluprojekti', extensions: ['pitchproject'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    return readProject(result.filePaths[0]);
  });
  ipcMain.handle('project:save', async (_event, contents, name, existingPath) => {
    if (typeof contents !== 'string' || Buffer.byteLength(contents, 'utf8') > 100 * 1024 * 1024) throw new Error('Projektin enimmäiskoko on 100 Mt.');
    const project = JSON.parse(contents);
    if (project.format !== 'singing-pitch-project' || project.version !== 1) throw new Error('Virheellinen projektitiedosto.');
    const safeName = typeof name === 'string' ? name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) : 'Harjoitus';
    let filePath;
    if (existingPath) {
      if (typeof existingPath !== 'string' || !projectPaths.has(path.resolve(existingPath).toLowerCase())) throw new Error('Projektin tallennuspolkua ei ole valittu.');
      filePath = existingPath;
    } else {
      const result = await dialog.showSaveDialog({ title: 'Tallenna lauluprojekti', defaultPath: `${safeName}.pitchproject`, filters: [{ name: 'Lauluprojekti', extensions: ['pitchproject'] }] });
      if (result.canceled || !result.filePath) return null;
      filePath = result.filePath.toLowerCase().endsWith('.pitchproject') ? result.filePath : `${result.filePath}.pitchproject`;
    }
    const temporaryPath = `${filePath}.${require('crypto').randomUUID()}.tmp`;
    fs.writeFileSync(temporaryPath, contents, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(temporaryPath, filePath);
    projectPaths.add(path.resolve(filePath).toLowerCase());
    files.authorize(filePath);
    return filePath;
  });
  ipcMain.handle('midi:list', () => files.list());
  ipcMain.handle('midi:open', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Avaa MIDI-tiedosto',
      properties: ['openFile'],
      filters: [{ name: 'MIDI-tiedostot', extensions: ['mid', 'midi'] }],
    });
    return result.canceled || !result.filePaths[0] ? null : readMidi(result.filePaths[0]);
  });
  ipcMain.handle('midi:open-known', (_event, filePath) => readPracticeFile(files.check(filePath)));
  ipcMain.handle('files:accepted', (_event, filePath) => files.record(filePath));
  ipcMain.handle('library:pick', async () => {
    const result = await dialog.showOpenDialog({ title: 'Lisää pikavalintoihin', properties: ['openFile'], filters: [{ name: 'MIDI tai lauluprojekti', extensions: ['mid', 'midi', 'pitchproject'] }] });
    return result.canceled || !result.filePaths[0] ? null : readPracticeFile(result.filePaths[0]);
  });
  ipcMain.handle('library:pin', (_event, filePath) => files.pin(filePath));
  ipcMain.handle('library:remove', (_event, filePath) => files.remove(filePath));
};

const registerAiHandlers = () => {
  const checkSender = event => {
    const expected = app.isPackaged
      ? require('node:url').pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href
      : 'http://127.0.0.1:5173/';
    if (event.senderFrame !== event.sender.mainFrame || event.senderFrame.url.split(/[?#]/)[0] !== expected)
      throw new Error('AI-yhteys on käytettävissä vain FeatherSing-ikkunassa.');
  };
  if (!featureFlags.ai) {
    // Hiding the buttons alone must not leave a callable cloud API behind.
    ipcMain.handle('lyrics-ai:status', event => { checkSender(event); return { configured: false, source: 'none', models: [] }; });
    for (const action of ['key', 'run', 'cancel', 'copy-debug']) ipcMain.handle(`lyrics-ai:${action}`, event => {
      checkSender(event); throw new Error('AI-toiminnot eivät ole käytössä tässä versiossa.');
    });
    return;
  }
  const { createLyricAiService } = require('./lyricAi.mjs');
  const { formatAiDebugBundle } = require('../shared/lyricAiDebug.mjs');
  // Chromium networking respects the user's OS trust store and proxy settings.
  const ai = createLyricAiService({ fetchImpl: (...args) => net.fetch(...args) });
  const jobs = new Map();
  // One diagnostic per window, in memory only. Never reuse another window's response.
  const diagnostics = new WeakMap();
  ipcMain.handle('lyrics-ai:copy-debug', (event, context) => {
    checkSender(event);
    if (!context || typeof context !== 'object' || Array.isArray(context)
      || Buffer.byteLength(JSON.stringify(context), 'utf8') > 16 * 1024 * 1024) throw new Error('Debug-tiedot ovat virheelliset tai liian suuret.');
    const record = diagnostics.get(event.sender);
    const diagnostic = record?.requestId === context.lastAttempt?.id ? record : null;
    const bundle = formatAiDebugBundle(ai.redactDebug({
      app: { name: APP_NAME, version: app.getVersion(), platform: process.platform, versions: process.versions,
        build: app.isPackaged ? path.basename(path.dirname(path.dirname(app.getPath('exe')))) : 'development' },
      context, diagnostic,
    }));
    const bytes = Buffer.byteLength(bundle, 'utf8');
    if (bytes > 24 * 1024 * 1024) throw new Error('Debug-paketti on liian suuri leikepöydälle.');
    clipboard.writeText(bundle);
    return { bytes, hasDiagnostic: !!diagnostic };
  });
  ipcMain.handle('lyrics-ai:status', event => { checkSender(event); return ai.status(); });
  ipcMain.handle('lyrics-ai:key', (event, key) => { checkSender(event); ai.setKey(key); return ai.status(); });
  ipcMain.handle('lyrics-ai:cancel', (event, id) => {
    checkSender(event);
    const job = jobs.get(event.sender.id);
    if (job?.id === id) job.controller.abort();
  });
  ipcMain.handle('lyrics-ai:run', async (event, id, request) => {
    checkSender(event);
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new Error('Virheellinen AI-pyynnön tunniste.');
    const owner = event.sender.id;
    if (jobs.has(owner)) throw new Error('Odota edellisen AI-pyynnön päättymistä.');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    jobs.set(owner, { id, controller });
    event.sender.once('destroyed', cancel);
    event.sender.once('render-process-gone', cancel);
    try { return await ai.run(request, controller.signal, trace => diagnostics.set(event.sender, { requestId: id, ...trace })); }
    finally {
      jobs.delete(owner);
      event.sender.removeListener('destroyed', cancel);
      event.sender.removeListener('render-process-gone', cancel);
    }
  });
};

const createWindow = () => {
  const win = new BrowserWindow({
    title: APP_NAME,
    icon: app.isPackaged
      ? path.join(process.resourcesPath, 'brand', 'feathersing.ico')
      : path.join(__dirname, '..', 'assets', 'brand', 'feathersing', 'feathersing.ico'),
    width: 1440,
    height: 920,
    minWidth: 1060,
    minHeight: 680,
    backgroundColor: '#10151D',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#10151D',
      symbolColor: '#AFB9C8',
      height: 42,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [`--feathersing-ai=${featureFlags.ai ? '1' : '0'}`],
    },
  });

  if (app.isPackaged) {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  } else {
    win.loadURL('http://127.0.0.1:5173');
  }
};

app.whenReady().then(() => {
  registerMidiHandlers();
  registerAiHandlers();
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media');
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
