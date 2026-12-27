'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'themes.js'), 'utf8'), { window });

const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('ready-made terminal colours are easy to read', () => {
  for (const [name, bg, fg] of window.TERM_COLORS) assert.ok(contrast(bg, fg) >= 7, name);
});

test('text is easy to read in every theme', () => {
  const low = [];
  for (const [name, t] of Object.entries(window.THEMES)) {
    const [bg, panel, raised, , text, muted, accent, onAccent, accent2] = t.ui;
    const need = (what, a, b, min) => { const c = contrast(a, b); if (c < min) low.push(`${name}: ${what} ${c.toFixed(2)} (needs ${min})`); };
    for (const [n, b] of [['terminal', bg], ['panel', panel], ['button', raised]]) { need(`text on ${n}`, text, b, 7); need(`grey text on ${n}`, muted, b, 4.5); }
    need('text on accent', onAccent, accent, 4.5); need('accent on panel', accent, panel, 4.5); need('second accent on panel', accent2, panel, 4.5);
    // The first colour is "black", which programs use as a background.
    t.ansi.slice(1).forEach((c, i) => need(`terminal colour ${i + 1}`, c, bg, 4.5));
  }
  assert.deepEqual(low, []);
});
