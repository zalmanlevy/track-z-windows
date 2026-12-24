// What the page may ask of the program: app/src/desk/bridge.ts has the same list
// with what each is for. Nothing else of the computer can be reached from it.
const { contextBridge, ipcRenderer } = require('electron');

const first = ipcRenderer.sendSync('first');
const HEARD = ['shown', 'hidden', 'do', 'link', 'update', 'settings'];

contextBridge.exposeInMainWorld('trackz', {
  version: first.version,
  updated: first.updated,
  tell: (state) => ipcRenderer.send('tell', state),
  settings: () => ipcRenderer.invoke('settings'),
  set: (patch) => ipcRenderer.invoke('set', patch),
  recording: (on) => ipcRenderer.send('recording', !!on),
  update: () => ipcRenderer.invoke('update'),
  look: () => ipcRenderer.send('look'),
  restart: () => ipcRenderer.send('restart'),
  hide: () => ipcRenderer.send('hide'),
  quit: () => ipcRenderer.send('quit'),
  zoom: (way) => ipcRenderer.send('zoom', way),
  notes: () => ipcRenderer.invoke('notes'),
  open: (url) => ipcRenderer.send('open', url),
  theme: (t) => ipcRenderer.send('theme', t),
  on: (what, f) => {
    if (!HEARD.includes(what)) return () => undefined;
    const heard = (_, x) => f(x);
    ipcRenderer.on(what, heard);
    return () => ipcRenderer.removeListener(what, heard);
  },
});
