'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const pty = require('node-pty');
const { ClaudeWatcher } = require('./src/claude-watcher');
const { Workspace } = require('./src/workspace');
const { readConfig } = require('./src/claude-access');
const { planLimits, TokenHistory } = require('./src/claude-usage');
const { MemoryStore } = require('./src/memory');
const { folderFromArgs, sameFolder } = require('./src/open-target');

const SMOKE = process.argv.includes('--smoke');
if (SMOKE) app.commandLine.appendSwitch('use-fake-device-for-media-stream'); // tests never use the real microphone
if (SMOKE) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // keep drawing test windows that are covered
if (SMOKE) app.setPath('userData', path.join(os.tmpdir(), `agent-deck-smoke-${process.pid}`));
const HOME = os.homedir();
const APP_DIR = __dirname;

protocol.registerSchemesAsPrivileged([{ scheme: 'deck', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// One entry per window: its folder, terminals and the chat it is watching.
const windows = new Map();
let nextTerm = 1;
const running = new Set(); // terminals whose program has not ended yet

// ---- settings (shared by all windows)
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = { theme: 'twilight', fontSize: 14, motion: true, characters: 'famous', cast: 0, termBg: '#0f4c5c', termText: '#ffedc2', speak: false, handsFree: false, voiceReady: false, voiceName: '', recents: [], commands: [], folder: '' };
let settings = { ...defaults };
function loadSettings() { try { settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* first run */ } if (!settings.cast) { settings.cast = 1; settings.characters = 'famous'; if (['ember', 'carbon', 'phosphor'].includes(settings.theme)) settings.theme = 'twilight'; } }
function saveSettings() { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); }

// ---- environment for terminals
function childEnv() {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'AgentDeck' };
  // If this app was started from inside Claude Code, don't pass that session on.
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_.*|ELECTRON_RUN_AS_NODE)$/i.test(k)) delete env[k];
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'Path';
  const have = (env[key] || '').split(';').filter(Boolean);
  const lower = new Set(have.map((p) => p.toLowerCase().replace(/\\$/, '')));
  // Tools installed since Windows last refreshed PATH.
  const extra = ['C:\\Program Files\\nodejs', 'C:\\Program Files\\Git\\cmd', path.join(HOME, '.local', 'bin'), 'C:\\Program Files\\Docker\\Docker\\resources\\bin', 'C:\\src\\flutter\\bin', path.join(HOME, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools'), path.join(HOME, 'AppData', 'Roaming', 'npm')];
  for (const p of extra) if (!lower.has(p.toLowerCase()) && fs.existsSync(p)) have.push(p);
  env[key] = have.join(';');
  return env;
}

const PROFILES = {
  powershell: () => ['powershell.exe', ['-NoLogo']],
  cmd: () => ['cmd.exe', []],
  gitbash: () => ['C:\\Program Files\\Git\\bin\\bash.exe', ['--login', '-i']],
  claude: () => ['powershell.exe', ['-NoLogo', '-NoExit', '-Command', `claude ${memory.flags()}`]],
  'claude-continue': () => ['powershell.exe', ['-NoLogo', '-NoExit', '-Command', `claude --continue ${memory.flags()}`]],
  'claude-resume': () => ['powershell.exe', ['-NoLogo', '-NoExit', '-Command', `claude --resume ${memory.flags()}`]],
  'claude-plan': () => ['powershell.exe', ['-NoLogo', '-NoExit', '-Command', `claude --permission-mode plan ${memory.flags()}`]],
};

if (SMOKE) require('./test/smoke').prepare();

// The memory of every session on this PC, shared by all windows.
const memory = new MemoryStore((SMOKE && process.env.DECK_SMOKE_MEMORY) || undefined, (SMOKE && process.env.DECK_SMOKE_CLAUDE) || undefined);
const remember = () => memory.sync().catch((e) => console.error(`Memory not updated: ${e.message}`));

const send = (c, ch, data) => { if (!c.win.isDestroyed()) c.win.webContents.send(ch, data); };
// The window a message came from, or undefined if it is not one of our pages.
const contextOf = (e) => (e.senderFrame && e.senderFrame.url.startsWith('deck://app/') ? windows.get(e.sender.id) : undefined);

function handle(name, fn) {
  ipcMain.handle(name, async (e, ...args) => {
    const c = contextOf(e);
    if (!c) throw new Error('Not allowed');
    try { return { ok: true, value: await fn(c, ...args) }; } catch (err) { return { ok: false, error: err.message }; }
  });
}
const ws = (c) => { if (!c.workspace) throw new Error('Open a folder first'); return c.workspace; };

function openFolder(c, dir) {
  if (!fs.statSync(dir).isDirectory()) throw new Error('That is not a folder');
  c.workspace = new Workspace(dir);
  const { root } = c.workspace;
  settings.folder = root;
  settings.recents = [root, ...settings.recents.filter((r) => !sameFolder(r, root))].slice(0, 8);
  saveSettings();
  return { root, name: path.basename(root) || root, recents: settings.recents };
}

function registerIpc() {
  handle('app:init', (c) => {
    let folder = null, problem = '';
    if (c.initial) { try { folder = openFolder(c, c.initial); } catch { problem = `Could not open ${c.initial}`; } }
    return { settings, folder, problem, gitbash: fs.existsSync(PROFILES.gitbash()[0]) };
  });
  handle('settings:set', (_c, patch) => {
    for (const k of ['theme', 'fontSize', 'motion', 'characters', 'commands']) if (k in patch) settings[k] = patch[k];
    for (const k of ['speak', 'handsFree', 'voiceReady']) if (k in patch) settings[k] = !!patch[k];
    if ('voiceName' in patch) settings.voiceName = String(patch.voiceName);
    for (const k of ['termBg', 'termText']) if (k in patch && /^(#[0-9a-f]{6})?$/i.test(patch[k])) settings[k] = patch[k];
    saveSettings();
  });
  handle('folder:pick', async (c) => {
    const r = await dialog.showOpenDialog(c.win, { properties: ['openDirectory'] });
    return r.canceled ? null : openFolder(c, r.filePaths[0]);
  });
  handle('folder:recent', (c, dir) => { if (!settings.recents.includes(dir)) throw new Error('Not a recent folder'); return openFolder(c, dir); });
  handle('win:new', () => { createWindow(null); });

  handle('fs:list', (c, rel) => ws(c).list(rel));
  handle('fs:read', (c, rel) => ws(c).read(rel));
  handle('fs:write', (c, rel, text, mtime) => ws(c).write(rel, String(text), mtime));
  handle('fs:create', (c, rel, dir) => ws(c).create(rel, dir));
  handle('fs:trash', async (c, rel) => { if (!rel) throw new Error('Nothing selected'); await shell.trashItem(await ws(c).safe(rel)); });
  handle('fs:reveal', async (c, rel) => shell.showItemInFolder(await ws(c).safe(rel)));
  handle('fs:files', (c) => ws(c).files());
  handle('fs:search', (c, q) => ws(c).search(String(q)));
  handle('fs:commands', (c) => ws(c).projectCommands());

  handle('git:status', (c) => ws(c).gitStatus(childEnv()));
  handle('git:diff', (c, p) => ws(c).gitDiff(p, childEnv()));
  handle('git:open', async (c, p) => path.relative(ws(c).root, path.join(await ws(c).gitTop(childEnv()), p)));
  handle('git:stage', (c, p) => ws(c).stage(p, childEnv()));
  handle('git:unstage', (c, p) => ws(c).unstage(p, childEnv()));
  handle('git:commit', (c, msg) => { if (!String(msg).trim()) throw new Error('Write a commit message first'); return ws(c).git(['commit', '-m', String(msg)], childEnv()); });

  handle('term:create', async (c, { profile, cols, rows, cwd, session: old }) => {
    const again = profile === 'claude-session' ? memory.resumeCommand(String(old?.project), String(old?.id)) : null;
    if (!again && !Object.hasOwn(PROFILES, profile)) throw new Error('Unknown terminal type');
    const [file, args] = again ? ['powershell.exe', ['-NoLogo', '-NoExit', '-Command', again.command]] : PROFILES[profile]();
    const dir = again ? again.cwd : c.workspace ? await c.workspace.safe(cwd || '.') : HOME;
    const id = nextTerm++;
    // Windows 10's own console layer drops full-screen mode and the mouse wheel, which Claude
    // needs for scrolling. The newer layer that comes with node-pty passes them on.
    const p = pty.spawn(file, args, { useConptyDll: true, name: 'xterm-256color', cols: cols || 80, rows: rows || 24, cwd: dir, env: childEnv() });
    c.terms.set(id, p);
    p.onData((d) => send(c, 'term:data', { id, d }));
    running.add(p);
    p.onExit(({ exitCode }) => { running.delete(p); c.terms.delete(id); send(c, 'term:exit', { id, exitCode }); });
    return id;
  });
  ipcMain.on('term:write', (e, id, d) => contextOf(e)?.terms.get(id)?.write(String(d)));
  ipcMain.on('term:resize', (e, id, cols, rows) => {
    if (cols > 1 && rows > 0) { try { contextOf(e)?.terms.get(id)?.resize(cols, rows); } catch { /* just closed */ } }
  });
  handle('term:kill', (c, id) => { const p = c.terms.get(id); c.terms.delete(id); p?.kill(); });

  handle('claude:sessions', (c) => c.watcher.sessions());
  handle('claude:select', (c, project, id) => c.watcher.select(String(project), String(id)));
  handle('claude:access', async (c) => ({ chat: c.watcher.access(), config: await readConfig(c.workspace?.root) }));
  handle('memory:list', () => memory.list());
  handle('memory:read', (_c, project, id) => memory.read(String(project), String(id)));
  handle('memory:notes', (_c, project) => memory.notes(String(project)));
  handle('memory:folder', async () => { const problem = await shell.openPath(memory.root); if (problem) throw new Error(problem); });
  handle('usage:limits', (_c, fresh) => {
    // Shared by all windows, and asked for at most once every 5 minutes unless refreshed.
    if (!limits || Date.now() - limits.at > (fresh ? 5000 : 5 * 60 * 1000)) limits = { at: Date.now(), ask: SMOKE ? Promise.resolve(require('./test/smoke').limits) : planLimits(childEnv()) };
    return limits.ask;
  });
  handle('usage:tokens', () => (counting ||= history.read().finally(() => { counting = null; })));
  handle('sys:stats', () => ({ used: 1 - os.freemem() / os.totalmem(), total: os.totalmem() }));
  handle('link:open', (_c, url) => { if (/^https?:\/\//i.test(url)) return shell.openExternal(url); throw new Error('Only web links can be opened'); });
  handle('win:overlay', (c, color, symbolColor) => c.win.setTitleBarOverlay({ color, symbolColor, height: 38 }));
}

let limits = null, counting = null;
const history = new TokenHistory((SMOKE && process.env.DECK_SMOKE_CLAUDE) || undefined);

function release(c) {
  c.watcher.stop();
  for (const p of c.terms.values()) { try { p.kill(); } catch { /* gone */ } }
  c.terms.clear();
}

function createWindow(initial) {
  const win = new BrowserWindow({
    width: 1440, height: 880, minWidth: 940, minHeight: 600, show: false,
    backgroundColor: '#262c5a', icon: path.join(APP_DIR, 'icon.ico'), title: 'Agent Deck', titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#2d346a', symbolColor: '#f7f6ff', height: 38 },
    webPreferences: { preload: path.join(APP_DIR, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const key = win.webContents.id;
  const c = { win, initial, workspace: null, terms: new Map() };
  c.watcher = new ClaudeWatcher((u) => send(c, 'claude:update', u), (SMOKE && process.env.DECK_SMOKE_CLAUDE) || undefined);
  windows.set(key, c);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => { if (!SMOKE) win.show(); });
  win.on('close', (e) => {
    if (SMOKE || !c.terms.size) return;
    const pick = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Close', 'Keep open'], defaultId: 1, cancelId: 1, message: 'Close this window?', detail: `${c.terms.size} terminal(s) are open here. Anything running in them will stop, and unsaved edits will be lost.` });
    if (pick !== 0) e.preventDefault();
  });
  win.on('closed', () => { release(c); windows.delete(key); });
  win.loadURL('deck://app/renderer/index.html');
  return c;
}

// Used by File Explorer, the deck command and the desktop shortcut.
function openTarget(folder) {
  const all = [...windows.values()];
  const open = folder ? all.find((c) => sameFolder(c.workspace?.root || c.initial || os.devNull, folder)) : all[all.length - 1];
  if (!open) return createWindow(folder);
  if (open.win.isMinimized()) open.win.restore();
  open.win.focus();
  return open;
}

const target = SMOKE ? null : folderFromArgs(process.argv, process.cwd());
if (!app.requestSingleInstanceLock({ folder: target })) app.exit(0);
else {
  app.on('second-instance', (_e, _argv, _cwd, data) => { app.whenReady().then(() => openTarget(data?.folder || null)); });
  app.whenReady().then(() => {
    loadSettings();
    Menu.setApplicationMenu(null);
    // Only the window's own files and its libraries are served.
    protocol.handle('deck', (req) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
      const full = path.resolve(APP_DIR, rel);
      const ok = ['renderer', 'node_modules'].some((d) => full.startsWith(path.join(APP_DIR, d) + path.sep));
      return ok ? net.fetch(pathToFileURL(full).toString()) : new Response('Not found', { status: 404 });
    });
    // The microphone (sound only) for hands-free talking, and copying text. Nothing else.
    session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) => {
      const ours = windows.has(wc.id);
      const sound = permission === 'media' && (details.mediaTypes || []).every((m) => m === 'audio');
      done(ours && (sound || permission === 'clipboard-sanitized-write'));
    });
    registerIpc();
    fs.mkdirSync(memory.root, { recursive: true });
    setTimeout(remember, 3000); // let the window open first
    setInterval(remember, 60 * 1000);
    const c = createWindow(target || settings.folder || null);
    if (SMOKE) require('./test/smoke').run({ app, win: c.win, settings, windows, openTarget });
  });
}

app.on('window-all-closed', () => app.quit());
// Leaving while a terminal is still shutting down crashes its helper thread, so wait briefly.
let settled = false;
app.on('will-quit', (e) => {
  if (settled) return;
  e.preventDefault();
  const end = Date.now() + 4000;
  const wait = setInterval(() => {
    if (running.size && Date.now() < end) return;
    clearInterval(wait); settled = true;
    setTimeout(() => app.quit(), 300);
  }, 50);
});
// Terminal helper threads can keep the process alive after the last window has gone.
app.on('quit', (_e, code) => process.exit(process.exitCode || code));
