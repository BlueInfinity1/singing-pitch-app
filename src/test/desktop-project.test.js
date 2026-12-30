import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { createFileLibrary } from '../../electron/fileLibrary.cjs';
import { createLyricAiService } from '../../electron/lyricAi.mjs';
import { formatAiDebugBundle } from '../../shared/lyricAiDebug.mjs';
import { aiFixture } from '../../scripts/ai-lyrics-fixture.mjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Exercise the actual IPC handlers; dialogs and disk writes are isolated.
const main = readFileSync(new URL('../../electron/main.cjs', import.meta.url), 'utf8');
const preload = readFileSync(new URL('../../electron/preload.cjs', import.meta.url), 'utf8');
let handlers, disk, dialog, app, aiFetch, windowOptions, loadedModules, clipboard;
function bootDesktop(aiFlag, environmentKey) {
  handlers = new Map();
  loadedModules = [];
  disk = { existsSync: vi.fn(() => false), readdirSync: vi.fn(() => []), writeFileSync: vi.fn(), renameSync: vi.fn(), readFileSync: vi.fn(), statSync: vi.fn(() => ({ size: 100 })) };
  dialog = { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() };
  aiFetch = vi.fn();
  clipboard = { writeText: vi.fn() };
  const paths = { appData: path.resolve('.verification/desktop-test-profiles'), userData: path.resolve('.verification/desktop-test-profiles/feathersing') };
  app = { whenReady: () => ({ then: (callback) => callback() }), on: vi.fn(), isPackaged: false,
    getPath: name => paths[name], getVersion: () => '0.1.0', setName: vi.fn(), setPath: vi.fn((name, value) => { paths[name] = value; }) };
  const electron = {
    app, clipboard,
    net: { fetch: (...args) => aiFetch(...args) },
    BrowserWindow: class { constructor(options) { windowOptions = options; } loadURL() {} },
    dialog, ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    session: { defaultSession: { setPermissionRequestHandler: vi.fn() } },
  };
  vm.runInNewContext(main, {
    require: (name) => {
      loadedModules.push(name);
      return ({ electron, fs: disk, path, './fileLibrary.cjs': { createFileLibrary }, './lyricAi.mjs': { createLyricAiService }, '../shared/lyricAiDebug.mjs': { formatAiDebugBundle }, crypto: { randomUUID: () => 'test-write' } })[name];
    },
    process: { env: { FEATHERSING_ENABLE_AI: aiFlag, OPENAI_API_KEY: environmentKey }, platform: 'win32' },
    __dirname: path.resolve('electron'), Buffer, AbortController,
  });
}
beforeEach(() => bootDesktop());

const aiCaller = () => {
  const sender = new EventEmitter(); sender.id = 7; sender.mainFrame = { url: 'http://127.0.0.1:5173/' };
  return { sender, senderFrame: sender.mainFrame };
};

describe('desktop AI feature flag', () => {
  it.each([undefined, '', '0', 'false', 'true'])('blocks AI for flag %s even when an API key exists', value => {
    bootDesktop(value, 'test-environment-key');
    const event = aiCaller();
    expect(windowOptions.webPreferences.additionalArguments).toEqual(['--feathersing-ai=0']);
    expect(loadedModules).not.toContain('./lyricAi.mjs');
    expect(handlers.get('lyrics-ai:status')(event)).toEqual({ configured: false, source: 'none', models: [] });
    for (const action of ['key', 'run', 'cancel', 'copy-debug']) expect(() => handlers.get(`lyrics-ai:${action}`)(event, 'test')).toThrow('eivät ole käytössä');
    expect(aiFetch).not.toHaveBeenCalled();
    expect(disk.writeFileSync).not.toHaveBeenCalled();
  });
  it('enables the desktop service and tells preload only after an explicit opt-in', () => {
    bootDesktop('1');
    expect(windowOptions.webPreferences.additionalArguments).toEqual(['--feathersing-ai=1']);
    expect(loadedModules).toContain('./lyricAi.mjs');
    expect(handlers.get('lyrics-ai:key')(aiCaller(), 'test-only-key')).toMatchObject({ configured: true, source: 'session' });
  });

  const preloadBridge = args => {
    const exposeInMainWorld = vi.fn(), invoke = vi.fn(async () => null);
    vm.runInNewContext(preload, { require: () => ({ contextBridge: { exposeInMainWorld }, ipcRenderer: { invoke } }), process: { argv: args, platform: 'win32', versions: {} } });
    expect(exposeInMainWorld.mock.calls[0][0]).toBe('desktop');
    return { desktop: exposeInMainWorld.mock.calls[0][1], invoke };
  };
  it.each([{ args: [] }, { args: ['--feathersing-ai=0'] }, { args: ['--feathersing-ai=1', '--feathersing-ai=0'] }])('keeps AI out of preload for $args while project IO remains available', async ({ args }) => {
    const { desktop, invoke } = preloadBridge(args);
    expect(desktop.features.ai).toBe(false);
    for (const method of ['lyricAiStatus', 'setLyricAiKey', 'runLyricAi', 'cancelLyricAi', 'copyLyricAiDebug']) expect(desktop[method]).toBeUndefined();
    await desktop.openProject();
    expect(invoke).toHaveBeenCalledWith('project:open');
  });
  it('exposes the existing AI bridge for an enabled development session', async () => {
    const { desktop, invoke } = preloadBridge(['--feathersing-ai=1']);
    expect(desktop.features.ai).toBe(true);
    await desktop.runLyricAi('test-run', aiFixture().request);
    expect(invoke).toHaveBeenCalledWith('lyrics-ai:run', 'test-run', aiFixture().request);
    expect(invoke).toHaveBeenCalledOnce();
    await desktop.copyLyricAiDebug({ currentDraft: { lyricsText: 'Laula' } });
    expect(invoke).toHaveBeenLastCalledWith('lyrics-ai:copy-debug', { currentDraft: { lyricsText: 'Laula' } });
  });
});

describe('desktop AI bridge', () => {
  beforeEach(() => bootDesktop('1'));
  const caller = aiCaller;
  it('rejects calls from foreign pages and subframes, including key configuration', () => {
    const event = caller(); event.senderFrame = { url: event.sender.mainFrame.url };
    expect(() => handlers.get('lyrics-ai:status')(event)).toThrow('FeatherSing');
    event.senderFrame = event.sender.mainFrame; event.senderFrame.url = 'https://example.com/';
    expect(() => handlers.get('lyrics-ai:key')(event, 'test')).toThrow('FeatherSing');
    expect(() => handlers.get('lyrics-ai:copy-debug')(event, {})).toThrow('FeatherSing');
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(aiFetch).not.toHaveBeenCalled();
  });
  it('configures a session key through IPC without writing it to disk', () => {
    const event = caller();
    expect(handlers.get('lyrics-ai:key')(event, 'test-only-secret')).toMatchObject({ source: 'session', configured: true });
    expect(JSON.stringify(handlers.get('lyrics-ai:status')(event))).not.toContain('test-only-secret');
    expect(disk.writeFileSync).not.toHaveBeenCalled();
  });
  it('allows one job at a time, cancels only its owner ID and releases listeners', async () => {
    const event = caller(); handlers.get('lyrics-ai:key')(event, 'test');
    let signal;
    aiFetch.mockImplementation((_url, options) => { signal = options.signal; return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))); });
    const pending = handlers.get('lyrics-ai:run')(event, 'request-1', aiFixture().request);
    await expect(handlers.get('lyrics-ai:run')(event, 'request-2', aiFixture().request)).rejects.toThrow('edellisen');
    handlers.get('lyrics-ai:cancel')(event, 'other-request'); expect(signal.aborted).toBe(false);
    handlers.get('lyrics-ai:cancel')(event, 'request-1');
    await expect(pending).rejects.toThrow('peruttiin');
    expect(event.sender.listenerCount('destroyed')).toBe(0);
    expect(event.sender.listenerCount('render-process-gone')).toBe(0);
  });
  it('aborts a request when its renderer is destroyed', async () => {
    const event = caller(); handlers.get('lyrics-ai:key')(event, 'test');
    aiFetch.mockImplementation((_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('closed')))));
    const pending = handlers.get('lyrics-ai:run')(event, 'request-close', aiFixture().request);
    event.sender.emit('destroyed'); await expect(pending).rejects.toThrow('peruttiin');
  });

  it('copies a failed attempt and later edits with the original response, but no key or additional API call', async () => {
    const event = caller(); handlers.get('lyrics-ai:key')(event, 'test-only-secret');
    const { request, result } = aiFixture(); result.words[0].parts[0].text = 'Different';
    aiFetch.mockResolvedValue(new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(result) }] }] })));
    await expect(handlers.get('lyrics-ai:run')(event, 'request-debug', request)).rejects.toThrow();
    const copied = handlers.get('lyrics-ai:copy-debug')(event, { lastAttempt: { id: 'request-debug' }, currentDraft: { instructions: 'Later edits', apiKey: 'test-only-secret' } });
    const bundle = JSON.parse(clipboard.writeText.mock.calls[0][0]);
    expect(copied).toMatchObject({ hasDiagnostic: true });
    expect(copied.bytes).toBe(Buffer.byteLength(clipboard.writeText.mock.calls[0][0], 'utf8'));
    expect(bundle.diagnostic).toMatchObject({ requestId: 'request-debug', status: 'failed', stage: 'result-validation', request: { instructions: request.instructions } });
    expect(bundle.diagnostic.parsedOutput).toEqual(result);
    expect(bundle.context.currentDraft.instructions).toBe('Later edits');
    expect(clipboard.writeText.mock.calls[0][0]).not.toContain('test-only-secret');
    expect(aiFetch).toHaveBeenCalledOnce(); expect(disk.writeFileSync).not.toHaveBeenCalled();
    // An unrelated window or a locally rejected new request must not inherit this response.
    expect(handlers.get('lyrics-ai:copy-debug')(caller(), { lastAttempt: { id: 'request-debug' } }).hasDiagnostic).toBe(false);
    expect(handlers.get('lyrics-ai:copy-debug')(event, { lastAttempt: { id: 'request-not-sent' } }).hasDiagnostic).toBe(false);
    expect(JSON.parse(clipboard.writeText.mock.calls.at(-1)[0]).diagnostic).toBeNull();
  });

  it('can copy a draft before a request and reports clipboard failures without changing the project', () => {
    const event = caller(); const context = { currentDraft: { lyricsText: 'Laula nyt', instructions: 'Aloita tahdista 8' } };
    clipboard.writeText.mockImplementationOnce(() => { throw new Error('Clipboard busy'); });
    expect(() => handlers.get('lyrics-ai:copy-debug')(event, context)).toThrow('Clipboard busy');
    expect(handlers.get('lyrics-ai:copy-debug')(event, context).hasDiagnostic).toBe(false);
    expect(JSON.parse(clipboard.writeText.mock.calls.at(-1)[0]).context).toEqual(context);
    expect(aiFetch).not.toHaveBeenCalled(); expect(disk.writeFileSync).not.toHaveBeenCalled();
  });

  it('rejects malformed debug context before accessing the clipboard', () => {
    for (const value of [null, 'arbitrary clipboard text', [], { text: 'x'.repeat(16 * 1024 * 1024) }])
      expect(() => handlers.get('lyrics-ai:copy-debug')(caller(), value)).toThrow('Debug');
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });
});

describe('desktop project persistence', () => {
  const contents = JSON.stringify({ format: 'singing-pitch-project', version: 1 });
  it('keeps the existing profile and its saved shortcuts after the FeatherSing rename', () => {
    const legacy = path.resolve('.verification/desktop-test-profiles/capella-clone');
    const song = path.resolve('.verification/previous-song.mid');
    disk.existsSync.mockImplementation(file => file === song);
    disk.readFileSync.mockImplementation(file => {
      if (file !== path.join(legacy, 'practice-library.json')) throw new Error('Wrong profile');
      return JSON.stringify({ favorites: [{ path: song }], recent: [{ path: song }], hidden: [] });
    });
    expect(app.getPath('userData')).toBe(legacy);
    const files = handlers.get('midi:list')();
    expect(files.library[0].path).toBe(song);
    expect(files.recent[0].path).toBe(song);
    expect(disk.writeFileSync).not.toHaveBeenCalled();
  });
  it('writes through a temporary file and preserves the project extension', async () => {
    const chosen = path.resolve('.verification', 'practice.mid');
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: chosen });
    const destination = await handlers.get('project:save')({}, contents, 'Harjoitus');
    expect(destination).toBe(`${chosen}.pitchproject`);
    expect(disk.writeFileSync).toHaveBeenCalledWith(`${destination}.test-write.tmp`, contents, { encoding: 'utf8', flag: 'wx' });
    expect(disk.renameSync).toHaveBeenCalledWith(`${destination}.test-write.tmp`, destination);
    expect(disk.writeFileSync).not.toHaveBeenCalledWith(chosen, expect.anything(), expect.anything());
  });
  it('does not write after cancel and propagates a failed disk write', async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: true });
    expect(await handlers.get('project:save')({}, contents, 'Harjoitus')).toBeNull();
    expect(disk.writeFileSync).not.toHaveBeenCalled();
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: path.resolve('.verification', 'practice.pitchproject') });
    disk.writeFileSync.mockImplementation(() => { throw new Error('Disk full'); });
    await expect(handlers.get('project:save')({}, contents, 'Harjoitus')).rejects.toThrow('Disk full');
    expect(disk.renameSync).not.toHaveBeenCalled();
  });
  it('opens the selected project and rejects oversized files before reading', async () => {
    const chosen = path.resolve('.verification', 'practice.pitchproject');
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [chosen] });
    disk.readFileSync.mockReturnValue(contents);
    expect(await handlers.get('project:open')()).toEqual({ name: 'practice.pitchproject', path: chosen, kind: 'project', contents });
    expect(disk.readFileSync).toHaveBeenCalledWith(chosen, 'utf8');
    disk.readFileSync.mockClear();
    disk.statSync.mockReturnValue({ size: 101 * 1024 * 1024 });
    await expect(handlers.get('project:open')()).rejects.toThrow('100 Mt');
    expect(disk.readFileSync).not.toHaveBeenCalled();
  });
});


describe('project Save and Save As', () => {
  const contents = JSON.stringify({ format: 'singing-pitch-project', version: 1 });
  it('reuses an explicitly selected destination and rejects arbitrary overwrite paths', async () => {
    const chosen = path.resolve('.verification', 'saved.pitchproject');
    dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: chosen });
    await handlers.get('project:save')({}, contents, 'Harjoitus');
    dialog.showSaveDialog.mockClear();
    expect(await handlers.get('project:save')({}, contents, 'Harjoitus', chosen)).toBe(chosen);
    expect(dialog.showSaveDialog).not.toHaveBeenCalled();
    await expect(handlers.get('project:save')({}, contents, 'Harjoitus', path.resolve('.verification', 'unselected.pitchproject'))).rejects.toThrow('tallennuspolkua');
  });
  it('reading a project does not record it in history before the renderer accepts it', async () => {
    const chosen = path.resolve('.verification', 'practice.pitchproject');
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [chosen] });
    disk.readFileSync.mockReturnValue(contents);
    await handlers.get('project:open')();
    expect(disk.writeFileSync).not.toHaveBeenCalled();
    handlers.get('files:accepted')({}, chosen);
    expect(disk.writeFileSync).toHaveBeenCalledTimes(1);
  });
});
