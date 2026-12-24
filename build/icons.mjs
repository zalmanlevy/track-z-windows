// Draws the Windows app's icons: the treemap mark, small, for beside the clock,
// grey while nothing runs and in color while a timer does (owner's pick, Dec 24,
// 2026), for a light and a dark taskbar. Each size is drawn on whole pixels, or
// the smallest, 16 across, is a blur.
//
//   node desktop/build/icons.mjs

import sharp from 'sharp';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = (name) => resolve(dirname(fileURLToPath(import.meta.url)), '../assets', name);
const svg = (size, inside) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${inside}</svg>`);
const png = (size, inside) => sharp(svg(size, inside)).png().toBuffer();

/** Left, top right, bottom right. */
const LOOKS = {
    'on-light': ['#3F88E5', '#F27C4B', '#22B683'], 'on-dark': ['#5E9FF0', '#F4906A', '#3CC998'],
    'off-light': ['#8A909B', '#B7BBC3', '#A2A7B0'], 'off-dark': ['#8F949F', '#61656F', '#777C87'],
};
function mark(size, [left, top, bottom], inset = Math.max(1, Math.round(size / 18)), round = 0.25) {
    const s = size - 2 * inset, w = Math.round(s * 0.55), h = Math.round(s * 0.6), r = s * round;
    return `<defs><clipPath id="c"><rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${r}"/></clipPath></defs><g clip-path="url(#c)">`
        + `<rect x="${inset}" y="${inset}" width="${w}" height="${s}" fill="${left}"/><rect x="${inset + w}" y="${inset}" width="${s - w}" height="${h}" fill="${top}"/><rect x="${inset + w}" y="${inset + h}" width="${s - w}" height="${s - h}" fill="${bottom}"/></g>`;
}
/** Windows' own kind of icon: one file with every size in it. */
function ico(list) {
    const head = Buffer.alloc(6 + 16 * list.length);
    head.writeUInt16LE(1, 2); head.writeUInt16LE(list.length, 4);
    let at = head.length;
    list.forEach(({ size, data }, i) => {
        const o = 6 + 16 * i;
        head[o] = size % 256; head[o + 1] = size % 256;
        head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(at, o + 12);
        at += data.length;
    });
    return Buffer.concat([head, ...list.map((x) => x.data)]);
}
const all = (sizes, draw) => Promise.all(sizes.map(async (size) => ({ size, data: await png(size, draw(size)) })));

for (const [name, colors] of Object.entries(LOOKS)) {
    writeFileSync(out(`tray-${name}.ico`), ico(await all([16, 20, 24, 32, 40, 48, 64], (z) => mark(z, colors))));
    writeFileSync(out(`tray-${name}.png`), await png(32, mark(32, colors)));
}
// The app's own, in the mark's halfway tones as everywhere else.
const TONES = ['#8CB7EC', '#F6AF91', '#82D9B8'];
writeFileSync(out('icon.ico'), ico(await all([16, 24, 32, 48, 64, 128, 256], (z) => mark(z, TONES))));
writeFileSync(out('icon.png'), await png(512, mark(512, TONES)));
// The red dot on the regular taskbar icon while a timer runs.
writeFileSync(out('running.png'), await png(32, '<circle cx="16" cy="16" r="13" fill="#E5352B" stroke="#fff" stroke-width="3"/>'));
console.log('Icons drawn.');
