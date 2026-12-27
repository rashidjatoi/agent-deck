'use strict';
// ui: [background, panel, raised, line, text, muted, accent, on-accent, second accent]
// ansi: black red green yellow blue magenta cyan white, then the bright eight
const T = (name, scene, light, ui, ansi) => ({ name, scene, light, ui, ansi });

window.THEMES = {
  twilight: T('Twilight', 'glow', false,
    ['#262c5a', '#2d346a', '#38407f', '#545ea6', '#f7f6ff', '#c3c8ea', '#ffb36b', '#2b1a08', '#7fe3d4'],
    ['#3d468a', '#ff9d9d', '#a5e89a', '#ffd97a', '#9cc4ff', '#f0b0f5', '#7fe3d4', '#f0f1ff', '#a9b0dc', '#ffbcbc', '#c4f5bb', '#ffe8a8', '#bfdaff', '#f8ccfb', '#aaf2e7', '#ffffff']),
  ember: T('Ember', 'glow', false,
    ['#3d2a25', '#472f29', '#583b33', '#7a5649', '#fff4ea', '#dcc4b4', '#ffa574', '#2b1710', '#f5cf80'],
    ['#5f463c', '#ff9c8d', '#bfe092', '#f5cf80', '#a8cdf0', '#eeb4d4', '#9adccf', '#fbeadb', '#c0a595', '#ffb9ad', '#d4efae', '#ffe0a3', '#c3defa', '#f8cbe2', '#b8ece2', '#ffffff']),
  tide: T('Tide', 'waves', false,
    ['#143c4d', '#19475a', '#21566c', '#357590', '#f1fbfd', '#b5d3dd', '#6fe0d5', '#06262b', '#ffc890'],
    ['#2b5f74', '#ffa598', '#a5e6b1', '#ffdc8c', '#96d0fb', '#dcbcf8', '#6fe0d5', '#e6f5f8', '#93bac8', '#ffbdb3', '#c0f2c9', '#ffe9b3', '#b6defd', '#e9d3fb', '#9cefe7', '#ffffff']),
  phosphor: T('Phosphor', 'scan', false,
    ['#07110a', '#0b190f', '#112417', '#1f3f29', '#b9f5c4', '#6fa87c', '#54e37a', '#04140a', '#e2e05a'],
    ['#16301e', '#ff7d6e', '#54e37a', '#e2e05a', '#5fc6d8', '#c69af0', '#5fe0bd', '#b9f5c4', '#5f9a6e', '#ff9f93', '#88f5a3', '#f2f08c', '#8fdeec', '#dbbcfa', '#93f1d8', '#e8ffed']),
  arcade: T('Arcade', 'grid', false,
    ['#311d5c', '#3a236c', '#492e84', '#6a49a8', '#fbf5ff', '#d0bfea', '#ff9cc9', '#35082a', '#74eef2'],
    ['#523a8c', '#ff9aa8', '#8ff5bb', '#ffe07f', '#a9c6ff', '#ff9cc9', '#74eef2', '#f3eaff', '#b39ddb', '#ffb4bf', '#b2fad0', '#ffeaa8', '#c5d9ff', '#ffbcdb', '#a4f5f7', '#ffffff']),
  fjord: T('Fjord', 'plain', false,
    ['#2a303c', '#313846', '#3b4352', '#505a6c', '#e6eaf1', '#aab4c5', '#8cc3d4', '#1e2630', '#ebcb8b'],
    ['#434c5e', '#e0808a', '#a9c791', '#ebcb8b', '#8bb0d6', '#c39cbd', '#8cc3d4', '#e5e9f0', '#97a3b8', '#ee9ca5', '#c0dba9', '#f6dda9', '#a9c8e8', '#d8b6d2', '#abd9e6', '#f8fafc']),
  carbon: T('Carbon', 'plain', false,
    ['#000000', '#0d0d0d', '#1b1b1b', '#5a5a5a', '#ffffff', '#c4c4c4', '#ffd400', '#000000', '#5cc8ff'],
    ['#333333', '#ff7070', '#5ef08a', '#ffd400', '#7db4ff', '#ff94e8', '#5ce8f0', '#f2f2f2', '#8a8a8a', '#ff9c9c', '#94f8b2', '#ffe566', '#a9ceff', '#ffb8f0', '#98f3f8', '#ffffff']),
  paper: T('Paper', 'dots', true,
    ['#f7f5ef', '#eeebe2', '#ffffff', '#d3cdbf', '#2b2a26', '#666156', '#a8461f', '#ffffff', '#2f6b62'],
    ['#2b2a26', '#b3261e', '#3f6f21', '#8a5a00', '#23609c', '#8a3a86', '#1c6f73', '#6d685d', '#59554b', '#cc3a30', '#457824', '#8f5f00', '#2a6cac', '#a34a9f', '#1f767b', '#3b3933']),
  blossom: T('Blossom', 'glow', true,
    ['#fff5f6', '#fbe9ec', '#ffffff', '#ebc9d0', '#3d2530', '#7d5866', '#b8325f', '#ffffff', '#4f6b3a'],
    ['#3d2530', '#b62338', '#44702a', '#8f5a00', '#35599f', '#9a2f7d', '#1f6d78', '#7d5866', '#6a4957', '#c5344a', '#497830', '#965f00', '#446cba', '#b34394', '#25737f', '#4d303d']),
};

window.applyTheme = (key) => {
  const t = THEMES[key] || THEMES.twilight;
  const names = ['bg', 'panel', 'raised', 'line', 'text', 'muted', 'accent', 'on-accent', 'accent2'];
  const root = document.documentElement;
  names.forEach((n, i) => root.style.setProperty(`--${n}`, t.ui[i]));
  ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'].forEach((n, i) => root.style.setProperty(`--${n}`, t.ansi[i + 1]));
  root.style.colorScheme = t.light ? 'light' : 'dark';
  root.dataset.scene = t.scene;
  return t;
};

// Rough brightness, 0 dark to 1 light, and how clearly two colours stand apart.
const bright = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
window.contrastOf = (a, b) => { const [x, y] = [bright(a), bright(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// Ready-made terminal colours: name, background, text
window.TERM_COLORS = [
  ['Navy', '#1e2a5a', '#f4f6ff'], ['Ocean', '#0f4c5c', '#eafcff'], ['Forest', '#1f4a38', '#eefbea'],
  ['Plum', '#47285f', '#fbf0ff'], ['Wine', '#5a2436', '#fff0f2'], ['Slate', '#39424e', '#f3f6fa'],
  ['Cream', '#fdf6e3', '#3a3222'], ['White', '#ffffff', '#1f2328'], ['Mint', '#e4f7ec', '#173a2a'],
];

window.xtermTheme = (t) => {
  const keys = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'];
  const out = { background: t.ui[0], foreground: t.ui[4], cursor: t.ui[6], cursorAccent: t.ui[0], selectionBackground: t.ui[6] + '55' };
  keys.forEach((k, i) => { out[k] = t.ansi[i]; });
  return out;
};

window.monacoTheme = (t) => {
  const hex = (c) => c.slice(1);
  return {
    base: t.light ? 'vs' : 'vs-dark', inherit: true,
    rules: [
      { token: 'comment', foreground: hex(t.ui[5]), fontStyle: 'italic' },
      { token: 'keyword', foreground: hex(t.ansi[5]) }, { token: 'string', foreground: hex(t.ansi[2]) },
      { token: 'number', foreground: hex(t.ansi[3]) }, { token: 'type', foreground: hex(t.ansi[6]) },
    ],
    colors: {
      'editor.background': t.ui[0], 'editor.foreground': t.ui[4], 'editorLineNumber.foreground': t.ui[5],
      'editorCursor.foreground': t.ui[6], 'editor.selectionBackground': t.ui[6] + '44',
      'editor.lineHighlightBackground': t.ui[1], 'editorWidget.background': t.ui[2], 'editorWidget.border': t.ui[3],
    },
  };
};
