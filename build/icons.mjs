// Draws the Windows app's icons: the treemap mark, small, for beside the clock,
// faded while nothing runs, and in full color with a red dot while a timer does
// (owner's pick from a page of options, Dec 25, 2026: in greys one couldn't tell
// what it is), for a light and a dark taskbar. Each size is drawn on whole pixels, or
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
    'on-light': ['#2F7DE1', '#F2703A', '#17B37B'], 'on-dark': ['#5AA2F5', '#FF8A5B', '#34D399'],
    'off-light': ['#A9C6EE', '#F3C0AA', '#A5DCC5'], 'off-dark': ['#5C7DAC', '#A06E5C', '#4A8F75'],
};
/**
 * The same with its right side in halves, or the dot would hide the last part. The
 * dot has a gap around it that is cut out, not painted, as a taskbar can have any
 * color and is another under the mouse.
 */
function tray(size, [left, top, bottom], running) {
    const inset = Math.max(1, Math.round(size / 16)), s = size - 2 * inset, w = Math.round(s * 0.53), h = Math.round(s / 2);
    const dot = size * 0.2, at = size - dot - size * 0.02, gap = Math.max(1, size * 0.065);
    return `<defs><clipPath id="c"><rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${s * 0.26}"/></clipPath><mask id="m"><rect width="${size}" height="${size}" fill="#fff"/>${running ? `<circle cx="${at}" cy="${at}" r="${dot + gap}" fill="#000"/>` : ''}</mask></defs>`
        + `<g mask="url(#m)"><g clip-path="url(#c)"><rect x="${inset}" y="${inset}" width="${w}" height="${s}" fill="${left}"/><rect x="${inset + w}" y="${inset}" width="${s - w}" height="${h}" fill="${top}"/><rect x="${inset + w}" y="${inset + h}" width="${s - w}" height="${s - h}" fill="${bottom}"/></g></g>`
        + (running ? `<circle cx="${at}" cy="${at}" r="${dot}" fill="#EF4444"/>` : '');
}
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
    writeFileSync(out(`tray-${name}.ico`), ico(await all([16, 20, 24, 28, 32, 40, 48, 64], (z) => tray(z, colors, name.startsWith('on')))));
    writeFileSync(out(`tray-${name}.png`), await png(32, tray(32, colors, name.startsWith('on'))));
}
// The app's own, in the mark's halfway tones as everywhere else.
const TONES = ['#8CB7EC', '#F6AF91', '#82D9B8'];
writeFileSync(out('icon.ico'), ico(await all([16, 24, 32, 48, 64, 128, 256], (z) => mark(z, TONES))));
writeFileSync(out('icon.png'), await png(512, mark(512, TONES)));
// The red dot on the regular taskbar icon while a timer runs.
writeFileSync(out('running.png'), await png(32, '<circle cx="16" cy="16" r="13" fill="#E5352B" stroke="#fff" stroke-width="3"/>'));
console.log('Icons drawn.');
