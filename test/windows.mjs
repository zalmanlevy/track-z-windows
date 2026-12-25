// On a real Windows, before a release (.github/workflows/release.yml): installs
// an older version, looks at how it sits there, and has it find this one, fetch
// it and be updated by it, as it will on somebody's computer. Pictures of the
// screen go in shots/.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { _electron } from 'playwright-core';

const NEW = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const PORT = 8099;
let bad = 0;
const check = (what, ok, more) => { console.log(ok ? '  ok ' : ' BAD ', what, ok || more === undefined ? '' : JSON.stringify(more).slice(0, 900)); if (!ok) bad++; };
const until = async (f, ms) => { const t = Date.now(); let v; do { try { v = await f(); } catch { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 250)); } while (Date.now() - t < ms); return v; };
const ps = (command) => { const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8' }); return `${r.stdout}${r.stderr}`.trim(); };
fs.mkdirSync('shots', { recursive: true });
const shoot = (name) => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.resolve('shots', `${name}.png`)}')`);
const running = () => ps('(Get-Process "Track Z" -ErrorAction SilentlyContinue | Measure-Object).Count') !== '0';

// Installed quietly, only for this: a person sees its window.
spawnSync(path.resolve('old', 'Track-Z-Setup.exe'), ['/S'], { stdio: 'inherit' });
const programs = path.join(process.env.LOCALAPPDATA, 'Programs');
const exe = await until(() => fs.readdirSync(programs).map((d) => path.join(programs, d, 'Track Z.exe')).find((f) => fs.existsSync(f)), 60_000);
check('it installs without asking for an administrator', !!exe, fs.existsSync(programs) && fs.readdirSync(programs));
if (!exe) process.exit(1);
await until(() => fs.existsSync(path.join(path.dirname(exe), 'resources', 'app-update.yml')), 30_000);
await new Promise((r) => setTimeout(r, 3000));
ps('Stop-Process -Name "Track Z" -Force -ErrorAction SilentlyContinue');

// The new version is handed out from here instead of from GitHub.
http.createServer((req, res) => {
    const f = path.join('release', path.basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(f).size;
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const from = m ? +m[1] : 0, to = m && m[2] ? +m[2] : size - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes', ...(m && { 'Content-Range': `bytes ${from}-${to}/${size}` }) });
    fs.createReadStream(f, { start: from, end: to }).pipe(res);
}).listen(PORT, '127.0.0.1');
fs.writeFileSync(path.join(path.dirname(exe), 'resources', 'app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${PORT}/\nupdaterCacheDirName: track-z-updater\n`);

const home = path.join(process.env.APPDATA, 'Track Z');
const settings = () => JSON.parse(fs.readFileSync(path.join(home, 'settings.json'), 'utf8'));
const app = await _electron.launch({ executablePath: exe, env: { ...process.env, TRACKZ_TEST: '1' }, colorScheme: null });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
check('it opens, with its own screens', await until(async () => /No account yet/.test(await page.evaluate(() => document.body.innerText)), 30_000), await page.evaluate(() => document.body.innerText).catch(String));
const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => /Geist/.test(f.family)).map((f) => f.status); });
check('in its own letters', fonts.filter((x) => x === 'loaded').length >= 3 && !fonts.includes('error'), fonts);
await new Promise((r) => setTimeout(r, 1500));
shoot('1-open');
const bounds = await app.evaluate(({ BrowserWindow, screen }) => ({ win: BrowserWindow.getAllWindows()[0].getBounds(), area: screen.getPrimaryDisplay().workArea, shown: BrowserWindow.getAllWindows()[0].isVisible() }));
check('at the bottom right, by the clock', bounds.shown && Math.abs(bounds.win.x + bounds.win.width - (bounds.area.x + bounds.area.width)) < 20 && Math.abs(bounds.win.y + bounds.win.height - (bounds.area.y + bounds.area.height)) < 20, bounds);
check('Google can come back to it', /Track Z\.exe/.test(ps('(Get-ItemProperty "HKCU:\\Software\\Classes\\trackz\\shell\\open\\command").\'(default)\'')), ps('reg query HKCU\\Software\\Classes\\trackz /s'));
check('it starts with Windows, with only the icon', /Track Z\.exe.*--hidden/.test(ps('reg query HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')), ps('reg query HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'));
check('the shortcut is taken', await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+T')));

// Larger and smaller, by keys pressed for real.
const keys = (k) => ps(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${k}')`);
const zoom = () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { is: Math.round(w.webContents.getZoomFactor() * 100), focused: w.isFocused(), width: w.getBounds().width }; });
await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setAlwaysOnTop(true); w.focus(); w.setAlwaysOnTop(false); });
if (await until(async () => (await zoom()).focused, 4000)) {
    const was = await zoom();
    keys('^{+}'); check('Ctrl and + makes it larger', await until(async () => { const z = await zoom(); return z.is === 115 && z.width > was.width; }, 5000), [was, await zoom()]); shoot('1-larger');
    keys('^0'); check('and Ctrl and 0 as it was', await until(async () => (await zoom()).is === 100, 5000), await zoom());
} else console.log('  --  the window can’t be given the keyboard here, so Ctrl and + wasn’t tried');

// The X and the shortcut close it: off the taskbar too, with the icon by the clock left. Only minimize leaves it there.
const how = () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { shown: w.isVisible(), down: w.isMinimized() }; });
await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); });
check('the X closes it, and doesn’t only minimize it', await until(async () => { const h = await how(); return !h.shown && !h.down; }, 5000), await how()); shoot('2-closed');
await app.evaluate(() => { globalThis.trackz.show(); }); check('and it opens again', await until(async () => { const h = await how(); return h.shown && !h.down; }, 5000), await how());
await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setAlwaysOnTop(true); w.focus(); w.setAlwaysOnTop(false); });
if (await until(async () => (await zoom()).focused, 4000)) {
    keys('^%t'); check('Ctrl Alt T closes it as the X does', await until(async () => { const h = await how(); return !h.shown && !h.down; }, 5000), await how());
    keys('^%t'); check('and opens it', await until(async () => { const h = await how(); return h.shown && !h.down; }, 5000), await how());
} else console.log('  --  the window can’t be given the keyboard here, so the shortcut wasn’t pressed');
await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].minimize(); }); await until(async () => (await how()).down, 4000);
await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].restore(); }); check('minimized, it opens by its icon on the taskbar', await until(async () => (await how()).shown, 5000), await how());
await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].minimize(); }); await until(async () => (await how()).down, 4000); await app.evaluate(() => { globalThis.trackz.pressed(); });
check('and by the one by the clock', await until(async () => { const h = await how(); return h.shown && !h.down; }, 5000), await how());

// What comes up over the icon. A timer is pretended, as nobody is signed in here.
await app.evaluate(({ ipcMain, BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.hide(); ipcMain.emit('tell', {}, { signedIn: true, day: '', tracked: 0, last: 'Invoices', running: { description: 'December invoices', project: 'Bookkeeping', client: 'Harbor Dental', color: '#2A78D6', startedAt: Date.now() - 1334e3, clientFirst: false } }); });
const icon = await app.evaluate(() => globalThis.trackz.at());
ps(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${Math.round(icon.x + icon.width / 2)},${Math.round(icon.y + icon.height / 2)})`);
const [tip] = await Promise.all([app.waitForEvent('window', { timeout: 15_000 }).catch(() => null), app.evaluate(() => { globalThis.trackz.over(true); })]);
check('what runs comes up over the icon', !!tip && await until(async () => /December invoices[\s\S]*Bookkeeping[\s\S]*0:22:/.test(await tip.evaluate(() => document.body.innerText)), 8000), icon);
await new Promise((r) => setTimeout(r, 700)); shoot('3-over-the-icon');
check('its menu', await app.evaluate(() => globalThis.trackz.menu().items.map((i) => i.label).filter(Boolean).join('|')) === 'Stop|Open Track Z|Open the website|Settings|Quit');
check('no script errors', !errors.length, errors);

// ── What it takes, and the menu Windows has for a window ──
const takes = async (when) => { const l = await app.evaluate(({ app }) => app.getAppMetrics().map((m) => [m.name || m.type, Math.round((m.memory.privateBytes ?? 0) / 1024), Math.round(m.memory.workingSetSize / 1024)])); console.log(`  --  memory ${when}: ${l.reduce((x, y) => x + y[1], 0)} MB of its own (${l.map((x) => `${x[0]} ${x[1]}`).join(', ')})`); return l; };
await app.evaluate(() => { globalThis.trackz.forget(); globalThis.trackz.show(); }); await new Promise((r) => setTimeout(r, 1500)); const parts = await takes('open');
check('no part of it is for a graphics card', !parts.some(([n, mb]) => /gpu/i.test(n) && mb > 40), parts);
const at = await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0], b = w.getBounds(); return screen.dipToScreenPoint({ x: b.x + 120, y: b.y + 14 }); });
const native = `Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,int e); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c,string n); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);'`;
const rightClick = () => /True/.test(ps(`${native}; [W.U]::SetCursorPos(${at.x},${at.y}) | Out-Null; [W.U]::mouse_event(8,0,0,0,0); [W.U]::mouse_event(16,0,0,0,0); Start-Sleep -Milliseconds 900; [W.U]::IsWindowVisible([W.U]::FindWindow('#32768', $null))`));
// The logo is in the row the window is dragged by, and still has to hear a click.
const lg = await app.evaluate(({ BrowserWindow, screen }) => { const b = BrowserWindow.getAllWindows()[0].getBounds(); return screen.dipToScreenPoint({ x: b.x + 21, y: b.y + 18 }); });
ps(`${native}; [W.U]::SetCursorPos(${lg.x},${lg.y}) | Out-Null; [W.U]::mouse_event(2,0,0,0,0); [W.U]::mouse_event(4,0,0,0,0)`);
const menuIn = () => page.evaluate(() => document.querySelector('[role=menu]')?.innerText ?? ''); check('a click on the logo opens its menu', await until(async () => /Zoom[\s\S]*What’s new[\s\S]*Quit Track Z/.test(await menuIn()), 5000), await menuIn()); shoot('3-logo');
// A click on the bar beside it, by the name and further on, closes it: with the menu shut, Windows keeps those for moving the window.
const click = async (x, y) => { const c = await app.evaluate(({ BrowserWindow, screen }, [x, y]) => { const b = BrowserWindow.getAllWindows()[0].getBounds(); return screen.dipToScreenPoint({ x: b.x + x, y: b.y + y }); }, [x, y]); ps(`${native}; [W.U]::SetCursorPos(${c.x},${c.y}) | Out-Null; [W.U]::mouse_event(2,0,0,0,0); [W.U]::mouse_event(4,0,0,0,0)`); };
for (const [where, x] of [['by its name', 62], ['right next to it', 130]]) { if (!(await menuIn())) { await click(21, 18); await until(async () => !!(await menuIn()), 4000); } await click(x, 18); check(`a click on the bar ${where} closes the menu`, await until(async () => !(await menuIn()), 3000), await menuIn()); }
// The icon by the clock, clicked for real where it can be: it closes the window, and opens it.
await app.evaluate(() => { globalThis.trackz.show(); }); await new Promise((r) => setTimeout(r, 1200));
const onIcon = () => { ps(`${native}; [W.U]::SetCursorPos(${Math.round(ic.x)},${Math.round(ic.y)}) | Out-Null; Start-Sleep -Milliseconds 150; [W.U]::mouse_event(2,0,0,0,0); Start-Sleep -Milliseconds 60; [W.U]::mouse_event(4,0,0,0,0)`); };
const ic = await app.evaluate(({ screen }) => { const b = globalThis.trackz.at(); return screen.dipToScreenPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }); });
onIcon();
if (await until(async () => !(await how()).shown, 4000)) { console.log('  ok  a click on the icon closes the window'); await new Promise((r) => setTimeout(r, 900)); onIcon(); check('and another opens it', await until(async () => (await how()).shown, 4000), await how()); }
else { shoot('3-icon'); console.log(`  --  the icon was clicked at ${ic.x},${ic.y} and nothing came of it: it may be behind the arrow here`); }
await app.evaluate(() => { globalThis.trackz.show(); }); await new Promise((r) => setTimeout(r, 600));
const none = !rightClick(); shoot('3-right-click');
await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].removeAllListeners('system-context-menu'); });
if (rightClick()) { shoot('3-right-click-before'); check('a right-click on the top brings up no menu', none); } else console.log('  --  Windows’ menu can’t be seen from here, so its absence says nothing');
keys('{ESC}');
await app.evaluate(() => { globalThis.trackz.hide(); }); await new Promise((r) => setTimeout(r, 9000)); await takes('closed');

// ── Updating ──
const phase = () => page.evaluate(() => window.trackz.update());
// By itself when the window is opened, at most once an hour.
await until(async () => !['getting', 'looking'].includes((await phase()).phase), 120_000);
await app.evaluate(() => { globalThis.looks = 0; globalThis.trackz.autoUpdater.on('checking-for-update', () => { globalThis.looks++; }); });
const opened = async (ago) => { await app.evaluate((_, at) => { globalThis.trackz.hide(); globalThis.trackz.looked(at); globalThis.trackz.show(); }, Date.now() - ago * 60_000); await new Promise((r) => setTimeout(r, 2500)); return app.evaluate(() => globalThis.looks); };
const twice = [await opened(20), await opened(61)]; check('opening the window looks for a new version, at most once an hour', twice.join() === '0,1', twice);
await until(async () => !['getting', 'looking'].includes((await phase()).phase), 120_000);
await page.evaluate(() => window.trackz.look());
check('it finds the new version and fetches it by itself', (await until(async () => ['ready', 'failed'].includes((await phase()).phase), 120_000)) && (await phase()).phase === 'ready' && (await phase()).version === NEW, await phase());
check('and installs nothing before Install is pressed', running() && settings().version === '0.0.1', settings());
await page.evaluate(() => window.trackz.restart()).catch(() => undefined);
for (let i = 1; i <= 6; i++) { await new Promise((r) => setTimeout(r, 1500)); shoot(`4-updating-${i}`); }
check('Install puts it in, and it opens again as the new version', await until(() => settings().version === NEW && running(), 90_000), [fs.existsSync(home) && settings(), running()]);
await new Promise((r) => setTimeout(r, 4000)); shoot('5-updated');
// The pictures, for somebody who can only read what a run says: small, in lines of the log.
for (const f of fs.readdirSync('shots').filter((x) => x.endsWith('.png'))) {
    const small = path.resolve('shots', f.replace('.png', '.jpg'));
    ps(`Add-Type -AssemblyName System.Drawing; $a=[System.Drawing.Image]::FromFile('${path.resolve('shots', f)}'); $b=New-Object System.Drawing.Bitmap $a; $b.Save('${small}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`);
    const s = fs.existsSync(small) ? fs.readFileSync(small).toString('base64') : '';
    for (let i = 0; i * 8000 < s.length; i++) console.log(`PIC ${f} ${i} ${s.slice(i * 8000, (i + 1) * 8000)}`);
}
const log = path.join(home, 'track-z.log');
if (bad && fs.existsSync(log)) console.log(fs.readFileSync(log, 'utf8').slice(-6000));

// ── Taking it off ──
ps('Stop-Process -Name "Track Z" -Force -ErrorAction SilentlyContinue');
const un = fs.readdirSync(path.dirname(exe)).find((f) => /^Uninstall.*\.exe$/i.test(f));
spawn(path.join(path.dirname(exe), un), ['/S'], { detached: true, stdio: 'ignore' }).unref();
check('uninstalled, nothing of it is left to open', await until(() => !fs.existsSync(exe) && !/trackz/.test(ps('reg query HKCU\\Software\\Classes /f trackz /k')), 60_000), ps('reg query HKCU\\Software\\Classes /f trackz /k'));
console.log(bad ? `${bad} failed` : 'All of it works.');
process.exit(bad ? 1 : 0);
