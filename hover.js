const { ipcRenderer } = require('electron');

// Everything is put in as words, never as HTML: descriptions are whatever was typed.
const add = (to, tag, cls, words) => { const e = document.createElement(tag); if (cls) e.className = cls; if (words !== undefined) e.textContent = words; to.append(e); return e; };
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const length = (to, seconds) => {
  const m = Math.round(seconds / 60), h = Math.floor(m / 60), b = add(to, 'b');
  if (h) { b.append(String(h)); add(b, 'i', '', 'h'); if (m % 60) b.append(' '); }
  if (m % 60 || !h) { b.append(String(m % 60)); add(b, 'i', '', 'm'); }
};
let now = null, timer;

function draw() {
  const card = document.getElementById('card');
  card.textContent = '';
  if (!now) return;
  const r = now.running, one = add(card, 'div'), words = add(one, 'span', 'grow');
  if (!now.signedIn) { add(words, 'span', 'soft', 'Sign in to start tracking'); return; }
  const so = r ? Date.now() - r.startedAt : 0;
  if (!r) add(words, 'span', 'soft', 'Nothing is running');
  else {
    add(words, 'strong', r.description ? '' : 'soft', r.description || 'No description');
    if (r.clientFirst && r.client) add(words, 'em', '', r.client);
    const line = add(words, 'span', 'line'), dot = add(line, 'span', 'dot');
    dot.style.background = r.color;
    add(line, 'span', '', r.project || 'No project');
    if (r.client && !r.clientFirst) add(line, 'span', 'soft', `· ${r.client}`);
    add(one, 'b', 'time', clock(so));
  }
  const two = add(card, 'div');
  add(two, 'span', 'grow today', 'Today');
  length(two, now.tracked + so / 1000);
}
ipcRenderer.on('show', (_, state) => {
  now = state;
  draw();
  clearInterval(timer);
  timer = setInterval(draw, 1000);
  ipcRenderer.send('tall', document.body.scrollHeight);
});
ipcRenderer.on('hide', () => clearInterval(timer));
