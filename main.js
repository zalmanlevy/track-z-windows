// Track Z for Windows: an icon by the clock, and one small window over it with
// the timer. The window is Track Z's own screens (../app/src/desk), built with
// the website and put in `ui/`, so it opens with no internet. This file is the
// rest: the icon, what comes up over it, its menu, the shortcut, Windows'
// settings, and updating. It follows Math Pad X, which works the same way.
const { app, BrowserWindow, Tray, Menu, nativeImage, nativeTheme, ipcMain, screen, session, globalShortcut, shell, protocol } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { autoUpdater } = require('electron-updater');

const WINDOWS = process.platform === 'win32';
const SITE = 'https://toggl.zalmanlevy.com';
const SCHEME = 'trackz'; // where Google's sign-in comes back to, as on the phone
const SIZE = { width: 384, height: 622 }, LEAST = { width: 340, height: 460 };
const BAR = 36; // the row with the window's own buttons, as in app/src/desk/Window.web.tsx
const FIRST_LOOK = 30 * 1000, LOOK_EVERY = 4 * 60 * 60 * 1000;
const GROUND = { light: '#F5F5F3', dark: '#111216' }, INK = { light: '#16181D', dark: '#F2F3F5' };

let win = null, tray = null, hover = null;
let quitting = false;
/** What the page says of the timer (app/src/desk/bridge.ts, DeskState). */
let state = { signedIn: false, running: null, day: '', tracked: 0, last: null };
let update = { phase: 'idle' };
let ready = false; // the page is there to be told things
const waiting = []; // what it is told once it is

// ── What is kept on this computer ──────────────────────────────────────────

const file = (name) => path.join(app.getPath('userData'), name);
// It doesn't close when something else is clicked until that is asked for, and it is on the taskbar too (owner, Dec 24, 2026).
const START = { keys: 'Control+Alt+T', login: true, stay: true, away: false, taskbar: true, theme: 'auto', zoom: 1, bounds: null, version: null };
let settings = START;
function load() { try { settings = { ...START, ...JSON.parse(fs.readFileSync(file('settings.json'), 'utf8')) }; } catch { settings = { ...START }; } }
function save(patch) {
  settings = { ...settings, ...patch };
  // Written beside it first, so a computer that goes off halfway leaves the old one whole.
  try { fs.writeFileSync(file('settings.new'), JSON.stringify(settings, null, 2)); fs.renameSync(file('settings.new'), file('settings.json')); } catch (err) { log('settings', err); }
}
function log(what, x) {
  try {
    const to = file('track-z.log');
    if (fs.existsSync(to) && fs.statSync(to).size > 500_000) fs.renameSync(to, file('track-z.old.log'));
    fs.appendFileSync(to, `[${new Date().toISOString()}] ${what} ${x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x)}\n`);
  } catch { /* Not worth stopping for. */ }
}

// ── The window ─────────────────────────────────────────────────────────────

const look = () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
const buttons = () => ({ color: GROUND[look()], symbolColor: INK[look()], height: Math.round(BAR * settings.zoom) });
function say(what, x) { if (win && ready) win.webContents.send(what, x); else waiting.push([what, x]); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
// Its own address, so it has a place of its own to keep things in, and nothing else of the disk can be asked for.
// One small window needs no graphics card, and the part of the program that talks to it is a good deal of what this takes (owner, Dec 24, 2026: 180 MB).
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
function serve() {
  const root = path.join(__dirname, 'ui');
  const rules = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://toggl.zalmanlevy.com" + (app.isPackaged ? '' : ' http://127.0.0.1:* ws://127.0.0.1:*');
  protocol.handle('app', (req) => {
    let at = path.normalize(path.join(root, decodeURIComponent(new URL(req.url).pathname)));
    if (at !== root && !at.startsWith(root + path.sep)) return new Response('', { status: 403 });
    if (!path.extname(at)) at = path.join(root, 'index.html');
    try { return new Response(fs.readFileSync(at), { headers: { 'Content-Type': TYPES[path.extname(at)] || 'application/octet-stream', 'Content-Security-Policy': rules } }); } catch { return new Response('', { status: 404 }); }
  });
}

/** Over the clock, at the bottom right; or where it was put, while that is still on a screen. */
function place() {
  const at = settings.bounds;
  if (at && screen.getAllDisplays().some(({ workArea: a }) => at.x + at.width > a.x + 60 && at.x < a.x + a.width - 60 && at.y >= a.y - 10 && at.y < a.y + a.height - BAR)) return at;
  const { workArea: a } = screen.getPrimaryDisplay();
  const width = Math.min(at?.width ?? SIZE.width, a.width - 24), height = Math.min(at?.height ?? SIZE.height, a.height - 24);
  return { width, height, x: a.x + a.width - width - 12, y: a.y + a.height - height - 12 };
}

function open(first) {
  win = new BrowserWindow({
    ...place(), minWidth: LEAST.width, minHeight: LEAST.height, show: false, title: 'Track Z', icon: path.join(__dirname, 'assets', WINDOWS ? 'icon.ico' : 'icon.png'),
    // Windows draws minimize, maximize and close itself, over the page's own first row.
    titleBarStyle: 'hidden', titleBarOverlay: buttons(), backgroundColor: GROUND[look()], skipTaskbar: !settings.taskbar, fullscreenable: false,
    // Put away it still has to hear of a timer started on the phone, for the icon. It stands still then, so that costs next to nothing.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, zoomFactor: settings.zoom },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://trackz/')) { e.preventDefault(); outside(url); } });
  win.webContents.on('before-input-event', (e, k) => {
    // As in a browser (owner, Dec 25, 2026). It isn't loaded anew, which would only close what is open: it reads what is new.
    if (k.type === 'keyDown' && !k.alt && !asking && (k.key === 'F5' || ((k.control || k.meta) && k.key.toLowerCase() === 'r'))) { e.preventDefault(); if (!k.isAutoRepeat) say('do', 'refresh'); return; }
    if (k.type !== 'keyDown' || !(k.control || k.meta) || k.alt || asking) return;
    const to = /^[+=]$|^Add$/.test(k.key) ? 1 : /^[-_]$|^Subtract$/.test(k.key) ? -1 : k.key === '0' ? 0 : null;
    if (to !== null) { e.preventDefault(); zoom(to); }
  });
  win.webContents.on('zoom-changed', (_, way) => zoom(way === 'in' ? 1 : -1)); // Ctrl and the wheel
  win.webContents.on('did-finish-load', () => { sized(); ready = true; win.webContents.send(win.isVisible() ? 'shown' : 'hidden'); for (const [what, x] of waiting.splice(0)) win.webContents.send(what, x); });
  win.webContents.on('render-process-gone', (_, d) => { log('page gone', d); ready = false; if (d.reason !== 'clean-exit') setTimeout(() => win && !win.isDestroyed() && win.reload(), 500); });
  // The X only closes the window, and the icon by the clock stays, unless it is asked in Settings to quit. A timer runs on either way.
  win.on('close', (e) => { if (quitting) return; e.preventDefault(); if (settings.stay) hide(); else setImmediate(() => app.quit()); /* Not in here: a close that is turned down calls the quitting off. */ });
  // With no icon on the taskbar there is nothing to bring a minimized window back by.
  win.on('minimize', () => { if (settings.taskbar) { say('hidden'); light(5000); } else hide(); });
  // By its icon there, which is a new one each time it opens and has to be told again that a timer runs.
  win.on('restore', seen);
  win.on('show', redraw);
  let gone = null;
  win.on('blur', () => { front = false; left = Date.now(); light(5 * 60_000); clearTimeout(gone); if (settings.away) gone = setTimeout(() => { if (win.isVisible() && !win.isFocused() && !win.webContents.isDevToolsFocused()) { hide(); lost = Date.now(); } }, 80); });
  win.on('focus', () => { front = true; clearTimeout(gone); });
  const moved = () => { if (win.isVisible() && !win.isMaximized() && !win.isMinimized()) save({ bounds: win.getBounds() }); };
  win.on('moved', moved); win.on('resized', moved);
  void win.loadURL('app://trackz/');
  win.once('ready-to-show', () => { if (first) show(); else light(20_000); });
  // Windows' own menu over the title bar is as large as the window, and all it can do there are buttons and edges for (owner, Dec 24, 2026).
  win.on('system-context-menu', (e) => e.preventDefault());
}
let toldAt = 0;
function seen() { if (Date.now() - toldAt > 300) say('shown'); toldAt = Date.now(); if (due()) void check(); }
const ZOOMS = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];
/** The words' size, and with it the window's own buttons and how small it may be. */
function sized() {
  win.webContents.setZoomFactor(settings.zoom);
  win.setMinimumSize(Math.round(LEAST.width * settings.zoom), Math.round(LEAST.height * Math.min(settings.zoom, 1.15)));
  if (WINDOWS) win.setTitleBarOverlay(buttons());
}
/** Ctrl with + and - makes everything larger and smaller, and 0 as it was (owner, Dec 24, 2026). The window grows along, up from its corner, or its lines would only wrap. */
function zoom(way) {
  const next = way ? ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.findIndex((z) => z >= settings.zoom - 0.001) + way))] : 1;
  const by = next / settings.zoom;
  if (by === 1) return;
  save({ zoom: next });
  sized();
  say('settings', shared());
  if (win.isMaximized()) return;
  const b = win.getBounds(), { workArea: a } = screen.getDisplayMatching(b);
  const width = Math.min(Math.round(b.width * by), a.width), height = Math.min(Math.round(b.height * by), a.height);
  win.setBounds({ width, height, x: Math.max(a.x, Math.min(b.x + b.width - width, a.x + a.width - width)), y: Math.max(a.y, Math.min(b.y + b.height - height, a.y + a.height - height)) });
  save({ bounds: win.getBounds() });
}
/** When it last closed because something else was clicked. */
let lost = 0;
/** In use: brought up, and nothing else clicked since. And when something else was. */
let front = false, left = 0;
function show() {
  over(false);
  if (win.isMinimized()) win.restore();
  if (!win.isMaximized() && !win.isVisible()) win.setBounds(place());
  win.show(); win.focus(); front = true;
  seen();
}
/** Closed, by the X, the shortcut or a click elsewhere: gone from the taskbar too, and only the icon by the clock is left (owner, Dec 24, 2026: not minimized, and not quit). */
function hide() {
  if (win.isMinimized()) win.restore();
  front = false; left = 0;
  win.hide(); say('hidden');
  light(5000);
}
/**
 * Closed, minimized or not used for a while, it takes less: what the page can make
 * again, such as drawn letters and what it is done with, is let go of. It grows
 * with use to several times what it needs. The page itself stays, as it hears at
 * once of what is done on the phone or in a browser: that is what is left.
 */
let thin = null, soon = 0, slim = 0;
function light(wait) {
  // Of two reasons for it the sooner one counts: closing it also takes the focus away.
  if (thin && soon <= Date.now() + wait) return;
  clearTimeout(thin); soon = Date.now() + wait;
  thin = setTimeout(async () => {
    thin = null;
    if (win.isDestroyed() || (win.isVisible() && win.isFocused())) return;
    const d = win.webContents.debugger;
    try {
      if (d.isAttached()) return;
      d.attach('1.3');
      await d.sendCommand('Memory.simulatePressureNotification', { level: 'critical' });
      await new Promise((r) => setTimeout(r, 300));
      await d.sendCommand('HeapProfiler.collectGarbage');
      slim++;
    } catch (err) { log('memory', err); } finally { try { d.detach(); } catch { /* It never was. */ } }
    light(30 * 60_000);
  }, wait);
}
const toggle = () => (win.isVisible() && win.isFocused() ? hide() : show());
/** Only the web, in the person's own browser. */
function outside(url) { if (/^https:\/\//i.test(url) || (!app.isPackaged && url.startsWith('http://127.0.0.1:'))) void shell.openExternal(url); }

// ── The icon by the clock ──────────────────────────────────────────────────

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Faded, and in full color with a red dot while a timer runs (owner's pick, Dec 25, 2026). Whether the taskbar is dark is a choice of its own in Windows. */
function icon() {
  const dark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors;
  return nativeImage.createFromPath(path.join(__dirname, 'assets', `tray-${state.running ? 'on' : 'off'}-${dark ? 'dark' : 'light'}.${WINDOWS ? 'ico' : 'png'}`));
}
let drawn = '';
function redraw() {
  const now = `${!!state.running}${nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors}`;
  if (tray && now !== drawn) { drawn = now; tray.setImage(icon()); }
  if (win && WINDOWS) win.setOverlayIcon(state.running && settings.taskbar ? nativeImage.createFromPath(path.join(__dirname, 'assets', 'running.png')) : null, state.running ? 'A timer is running' : '');
}
function menu() {
  const { running, last, signedIn } = state;
  const short = (t) => (t.length > 34 ? `${t.slice(0, 33)}…` : t).replace(/&/g, '&&');
  return Menu.buildFromTemplate([
    ...(update.phase === 'ready' ? [{ label: 'Install the update', click: restart }, { type: 'separator' }] : []),
    ...(signedIn && running ? [{ label: 'Stop', click: () => say('do', 'stop') }] : signedIn && last ? [{ label: `Start “${short(last)}”`, click: () => say('do', 'again') }] : []),
    { label: win.isVisible() ? 'Close Track Z' : 'Open Track Z', click: () => (win.isVisible() ? hide() : show()) },
    { label: 'Open the website', click: () => outside(SITE) },
    ...(signedIn ? [{ label: 'Settings', click: () => { show(); say('do', 'settings'); } }] : []),
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}
function stand() {
  tray = new Tray(icon());
  drawn = '';
  // A click on it takes the window's focus first, which may have just closed it: then it stays closed.
  tray.on('click', pressed);
  tray.on('right-click', () => { over(false); tray.popUpContextMenu(menu()); });
  tray.on('mouse-enter', () => { clearTimeout(coming); coming = setTimeout(() => over(true), 160); });
  tray.on('mouse-leave', () => over(false));
}

/**
 * A click on the icon closes the window while it is in use, and brings it up when
 * it isn't, as the buttons on Windows' taskbar do (owner, Dec 25, 2026). The click
 * itself has taken the keyboard from it by then, so what counts is whether it had
 * it until just now: asked whether it is focused, it was opened again instead of
 * closed. The two seconds are for an icon behind the arrow, which takes a click
 * of its own first.
 */
function pressed() {
  over(false);
  const closed = Date.now() - lost < 700; lost = 0;
  if (closed) return;
  if (win.isVisible() && !win.isMinimized() && (front || Date.now() - left < 2000)) hide(); else show();
}

/** What runs and since when, over the icon while the mouse is on it. It has a window of its own, made when it is wanted and given up a little after. */
let idle = null, watch = null, coming = null;
/** It is to be there. Its page says how tall it is a moment after it is asked for, and until then a click may have sent it away: it came up all the same, and stayed (owner, Dec 25, 2026). */
let wanted = false;
const WIDE = 336;
function over(on) {
  clearInterval(watch); clearTimeout(coming);
  wanted = on && !win.isVisible();
  if (!on) {
    if (!hover) return;
    hover.webContents.send('hide'); hover.hide();
    clearTimeout(idle);
    idle = setTimeout(() => { hover?.destroy(); hover = null; }, 15_000);
    return;
  }
  clearTimeout(idle);
  if (!wanted) return;
  const send = () => wanted && hover?.webContents.send('show', { ...state, tracked: state.day === today() ? state.tracked : 0 });
  if (!hover) {
    hover = new BrowserWindow({ width: WIDE, height: 150, show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, webPreferences: { preload: path.join(__dirname, 'hover.js'), contextIsolation: true, sandbox: true, spellcheck: false } });
    hover.setAlwaysOnTop(true, 'pop-up-menu');
    hover.setIgnoreMouseEvents(true);
    hover.webContents.once('did-finish-load', send);
    void hover.loadFile(path.join(__dirname, 'hover.html'));
  } else send();
  // The mouse can leave without the icon saying so, as when the icons hidden behind the arrow close.
  // Nor does Windows always tell where the icon is; then it goes by where the mouse was.
  const from = screen.getCursorScreenPoint();
  watch = setInterval(() => {
    const p = screen.getCursorScreenPoint(), b = tray.getBounds();
    const off = b.width ? p.x < b.x - 4 || p.x > b.x + b.width + 4 || p.y < b.y - 4 || p.y > b.y + b.height + 4 : Math.hypot(p.x - from.x, p.y - from.y) > 40;
    if (off || win.isVisible()) over(false);
  }, 400);
}
ipcMain.on('tall', (_, height) => {
  if (!hover || !wanted) return;
  const b = tray.getBounds(), { workArea: a } = screen.getDisplayNearestPoint({ x: b.x, y: b.y });
  const x = Math.round(Math.min(Math.max(b.x + b.width / 2 - WIDE / 2, a.x), a.x + a.width - WIDE));
  // Over the icon, or under it when the taskbar is at the top.
  const y = b.y + b.height / 2 > a.y + a.height / 2 ? Math.min(b.y, a.y + a.height) - height : Math.max(b.y + b.height, a.y);
  hover.setBounds({ x, y: Math.round(y), width: WIDE, height: Math.ceil(height) });
  hover.showInactive();
});

// ── The shortcut, and Windows' own settings ────────────────────────────────

let taken = false;
let asking = false; // new keys are being pressed, which are for the page
function keys(on = true) {
  asking = !on;
  globalShortcut.unregisterAll();
  if (!on) return;
  try { taken = !globalShortcut.register(settings.keys, toggle); } catch (err) { log('shortcut', err); taken = true; }
}
function login() { if (WINDOWS && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.login, path: process.execPath, args: ['--hidden'] }); }
const shared = () => ({ keys: settings.keys, taken, login: settings.login, stay: settings.stay, away: settings.away, taskbar: settings.taskbar, zoom: settings.zoom });

ipcMain.on('first', (e) => { e.returnValue = { version: app.getVersion(), updated: news }; });
ipcMain.on('tell', (_, s) => { state = s; redraw(); });
ipcMain.handle('settings', shared);
ipcMain.handle('set', (_, patch) => {
  const next = {};
  for (const k of ['login', 'stay', 'away', 'taskbar']) if (typeof patch?.[k] === 'boolean') next[k] = patch[k];
  if (typeof patch?.keys === 'string') next.keys = patch.keys;
  save(next);
  if ('keys' in next) keys();
  if ('login' in next) login();
  if ('taskbar' in next) { win.setSkipTaskbar(!settings.taskbar); redraw(); }
  return shared();
});
ipcMain.on('recording', (_, on) => keys(!on));
ipcMain.on('hide', () => hide());
ipcMain.on('quit', () => app.quit());
ipcMain.on('zoom', (_, way) => { if ([-1, 0, 1].includes(way)) zoom(way); });
ipcMain.handle('notes', () => {
  try {
    const n = (v) => v.split('.').reduce((x, y) => x * 1000 + Number(y), 0);
    return Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'notes.json'), 'utf8'))).map(([version, notes]) => ({ version, notes })).sort((x, y) => n(y.version) - n(x.version));
  } catch (err) { log('notes', err); return []; }
});
ipcMain.on('open', (_, url) => outside(String(url)));
ipcMain.on('theme', (_, t) => { if (!['auto', 'light', 'dark'].includes(t)) return; if (t !== settings.theme) save({ theme: t }); nativeTheme.themeSource = t === 'auto' ? 'system' : t; });

// ── Updating ───────────────────────────────────────────────────────────────
// A look 30 seconds after it starts, every four hours, and when the window is opened
// with the last look over an hour ago (owner, Dec 24, 2026). A new one is fetched
// while the person goes on, with how far it is on screen, and is put in only when
// they press Install, in the installer's own window, never out of sight.

function now(next) { update = next; say('update', update); }
/** When it last looked, or started: that look has a time of its own. */
let looked = Date.now();
const began = looked;
/** Whether opening the window is worth a look. One that failed, as with no internet, is tried again sooner. */
const due = () => Date.now() - looked > (update.phase === 'failed' ? 5 : 60) * 60_000;
/** Each look is as the first after starting: on a new connection, with nothing kept from the last. (On Dec 24, 2026 "Check now" didn't find a version that was a minute old, and it did once started again.) */
async function check() {
  if (update.phase === 'getting' || update.phase === 'looking') return;
  looked = Date.now();
  if (!app.isPackaged) return;
  try { const s = session.fromPartition('electron-updater', { cache: false }); await Promise.all([s.closeAllConnections(), s.clearStorageData({ storages: ['cookies'] })]); } catch (err) { log('update session', err); }
  autoUpdater.checkForUpdates().catch(() => undefined);
}
function restart() {
  if (update.phase !== 'ready') return;
  quitting = true;
  autoUpdater.quitAndInstall(false, true);
}
/** Kept once one is ready: looking again, or a bad connection, takes nothing away. */
const unlessReady = (next) => { if (update.phase !== 'ready') now(next); };
function updates() {
  const to = (level) => (m) => log(`update ${level}`, m instanceof Error || typeof m === 'string' ? m : JSON.stringify(m));
  autoUpdater.logger = { info: to('info'), warn: to('warn'), error: to('error'), debug: () => undefined };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('checking-for-update', () => unlessReady({ phase: 'looking' }));
  autoUpdater.on('update-not-available', () => unlessReady({ phase: 'none', at: Date.now() }));
  autoUpdater.on('update-available', ({ version }) => { if (update.phase !== 'ready' || update.version !== version) now({ phase: 'getting', version, percent: 0 }); });
  autoUpdater.on('download-progress', ({ percent }) => { if (update.phase === 'getting' && Math.round(percent) !== update.percent) now({ ...update, percent: Math.round(percent) }); });
  autoUpdater.on('update-downloaded', ({ version }) => now({ phase: 'ready', version }));
  autoUpdater.on('error', (err) => { log('update', err); unlessReady({ phase: 'failed', version: update.version }); });
  // Not when it has looked by then, as when one pressed "Check now".
  if (app.isPackaged) { setTimeout(() => { if (looked === began) void check(); }, FIRST_LOOK); setInterval(check, LOOK_EVERY); }
}
ipcMain.handle('update', () => update);
ipcMain.on('look', () => { if (app.isPackaged) check(); else now({ phase: 'none', at: Date.now() }); });
ipcMain.on('restart', restart);
/** What is new, the first time a newer version opens. */
let news = null;
function whatsNew() {
  const v = app.getVersion();
  if (settings.version && settings.version !== v) { let notes = []; try { notes = JSON.parse(fs.readFileSync(path.join(__dirname, 'notes.json'), 'utf8'))[v] ?? []; } catch { /* then it only says which */ } news = { version: v, notes }; }
  // The first version began with these two the other way round.
  if (settings.version === '1.0.0' && v !== '1.0.0') save({ away: START.away, taskbar: START.taskbar });
  if (settings.version !== v) save({ version: v });
}

// ── Starting ───────────────────────────────────────────────────────────────

const linkIn = (argv) => argv.find((a) => a.startsWith(`${SCHEME}://`));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  // Opened again: by the person, or by the browser with what Google said.
  app.on('second-instance', (_, argv) => { const link = linkIn(argv); if (link) say('link', link); if (win) show(); });
  void app.whenReady().then(() => {
    if (WINDOWS) app.setAppUserModelId('com.zalmanlevy.trackz');
    if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);
    load(); whatsNew();
    nativeTheme.themeSource = settings.theme === 'auto' ? 'system' : settings.theme;
    nativeTheme.on('updated', () => { if (win) { win.setBackgroundColor(GROUND[look()]); if (WINDOWS) win.setTitleBarOverlay(buttons()); } redraw(); });
    serve();
    // At the start of Windows only the icon shows.
    open(!process.argv.includes('--hidden'));
    stand(); keys(); login(); updates();
    const link = linkIn(process.argv);
    if (link) say('link', link);
  });
  // The first reading of what is new is the page's; opened again by itself it has nothing new to say.
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}

// For the tests, which can't press an icon by the clock (test/).
if (!app.isPackaged || process.env.TRACKZ_TEST) globalThis.trackz = { autoUpdater, pressed, away: (ago) => { front = false; left = Date.now() - ago; }, light, slim: () => slim, looked: (at) => (at === undefined ? looked : (looked = at)), state: () => state, menu, over, show, hide, at: () => tray.getBounds(), forget: () => { clearInterval(watch); hover?.destroy(); hover = null; } };
