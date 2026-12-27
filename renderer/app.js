'use strict';
const $ = (id) => document.getElementById(id);
const call = (name, ...a) => window.deck.call(name, ...a);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
function toast(text, bad) {
  const t = h('div', { class: `toast${bad ? ' bad' : ''}` }, text);
  $('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 8000 : 4500);
}
const attempt = async (fn) => { try { return await fn(); } catch (e) { toast(e.message, true); return undefined; } };

let settings, theme, folder = null, hasGitBash = false, view = 'files', projectCmds = [];

// ---------- questions
function ask({ title, text = '', yes = 'OK', input }) {
  return new Promise((resolve) => {
    const d = $('ask');
    $('askTitle').textContent = title; $('askText').textContent = text; $('askYes').textContent = yes;
    $('askInput').hidden = input === undefined; $('askInput').value = input || '';
    d.returnValue = 'no';
    d.onclose = () => resolve(d.returnValue === 'yes' ? (input === undefined ? true : $('askInput').value.trim()) : null);
    d.showModal();
    (input === undefined ? $('askNo') : $('askInput')).focus();
  });
}
$('askNo').onclick = () => $('ask').close('no');

// ---------- terminals
const terms = new Map();
const early = new Map();
let active = null;
const TITLES = { powershell: 'PowerShell', cmd: 'Command Prompt', gitbash: 'Git Bash' };
const isClaude = (t) => t && t.profile.startsWith('claude');

async function newTerm(profile = 'powershell', { title, cwd, run, session } = {}) {
  return attempt(async () => {
    const pane = h('div', { class: 'pane' });
    $('terms').append(pane);
    const x = new Terminal({ fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: settings.fontSize, theme: termTheme(), cursorBlink: settings.motion, scrollback: 8000, allowProposedApi: true, minimumContrastRatio: 4.5 });
    const fit = new FitAddon.FitAddon(), search = new SearchAddon.SearchAddon();
    x.loadAddon(fit); x.loadAddon(search);
    x.loadAddon(new WebLinksAddon.WebLinksAddon((_e, url) => attempt(() => call('link:open', url))));
    $('welcome').hidden = true;
    for (const t of terms.values()) t.pane.classList.remove('on');
    pane.classList.add('on');
    x.open(pane); fit.fit();
    let id;
    try { id = await call('term:create', { profile, cols: x.cols, rows: x.rows, cwd, session }); }
    catch (e) { x.dispose(); pane.remove(); if (terms.size) activate(active); else $('welcome').hidden = false; throw e; }
    const t = { id, x, fit, search, pane, profile, title: title || (profile.startsWith('claude') ? 'Claude' : TITLES[profile]), dead: false, busyTab: !!run };
    terms.set(id, t);
    for (const d of early.get(id) || []) x.write(d);
    early.delete(id);
    x.onData((d) => window.deck.write(id, d));
    x.onResize(({ cols, rows }) => window.deck.resize(id, cols, rows));
    x.attachCustomKeyEventHandler((e) => termKey(e, t));
    pane.addEventListener('mousedown', () => { if (active !== id) activate(id); });
    let timer;
    t.ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(() => { if (pane.offsetWidth) fit.fit(); }, 60); });
    t.ro.observe(pane);
    activate(id);
    if (run) window.deck.write(id, run + '\r');
    return t;
  });
}
function termKey(e, t) {
  if (e.type !== 'keydown') return true;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && !e.altKey && k === 'c' && t.x.hasSelection()) { navigator.clipboard.writeText(t.x.getSelection()); t.x.clearSelection(); e.preventDefault(); return false; }
  if (e.ctrlKey && !e.altKey && k === 'v') return false; // let the normal paste happen
  if (e.key === 'Enter' && e.shiftKey && isClaude(t)) { window.deck.write(t.id, '\x1b\r'); e.preventDefault(); return false; }
  if (e.ctrlKey && !e.altKey && (['`', 'p', 'b', 'j', 'f', '=', '-'].includes(k) || (e.shiftKey && (e.code === 'Space' || 'ptfegm'.includes(k))))) return false;
  return true;
}
function activate(id) {
  active = id;
  for (const t of terms.values()) t.pane.classList.toggle('on', t.id === id);
  $('welcome').hidden = terms.size > 0;
  drawTermTabs();
  const t = terms.get(id);
  if (t) { t.fit.fit(); t.x.focus(); }
}
function drawTermTabs() {
  $('termTabs').replaceChildren(...[...terms.values()].map((t) => h('div', { class: `tab${t.id === active ? ' on' : ''}${isClaude(t) ? ' claude' : ''}` },
    h('button', { role: 'tab', 'aria-selected': String(t.id === active), title: 'Double-click to rename', onclick: () => activate(t.id), ondblclick: async () => { const n = await ask({ title: 'Rename terminal', yes: 'Rename', input: t.title }); if (n) { t.title = n; drawTermTabs(); } } }, h('span', { class: 'dot' }), t.title + (t.dead ? ' (ended)' : '')),
    h('button', { class: 'x', 'aria-label': `Close ${t.title}`, onclick: () => closeTerm(t.id) }, '×'))));
}
async function closeTerm(id) {
  const t = terms.get(id);
  if (!t) return;
  if (!t.dead && !(await ask({ title: `Close ${t.title}?`, text: 'Anything still running in this terminal will stop.', yes: 'Close terminal' }))) return;
  await attempt(() => call('term:kill', id));
  t.ro.disconnect(); t.x.dispose(); t.pane.remove(); terms.delete(id);
  if (active === id) activate([...terms.keys()].pop() ?? null); else drawTermTabs();
}
window.deck.on('term:data', ({ id, d }) => {
  const t = terms.get(id);
  if (t) t.x.write(d); else early.set(id, [...(early.get(id) || []), d]);
});
window.deck.on('term:exit', ({ id }) => { const t = terms.get(id); if (t) { t.dead = true; t.x.write('\r\n[This terminal has ended]\r\n'); drawTermTabs(); } });

// ---------- one-click commands
async function runCommand(c) {
  if (c.profile) return newTerm(c.profile);
  if (c.risky && !(await ask({ title: `Run "${c.label}"?`, text: `${c.cmd}${c.note ? `\n\n${c.note}` : ''}\n\nThis may delete data, change something online, use a lot of your plan, or be hard to undo.`, yes: 'Run it' }))) return;
  if (c.where === 'claude') {
    const cur = terms.get(active);
    const t = isClaude(cur) && !cur.dead ? cur : [...terms.values()].reverse().find((x) => isClaude(x) && !x.dead);
    if (!t) { if (await newTerm('claude')) toast('Claude is starting. Click the command again when you see its prompt.'); return; }
    activate(t.id);
    if (c.key) return window.deck.write(t.id, c.key);
    window.deck.write(t.id, c.cmd);
    // A short gap, so Claude reads this as typing and then Enter.
    if (!c.fill) setTimeout(() => window.deck.write(t.id, '\r'), 150);
    return;
  }
  if (c.where === 'tab' || c.cwd !== undefined) return newTerm('powershell', { title: c.label, cwd: c.cwd, run: c.cmd });
  const cur = terms.get(active);
  const shell = (t) => t && !isClaude(t) && !t.dead && !t.busyTab;
  let t = shell(cur) ? cur : [...terms.values()].reverse().find(shell);
  if (!t) t = await newTerm('powershell');
  if (!t) return;
  activate(t.id);
  window.deck.write(t.id, c.cmd + (c.fill ? '' : '\r'));
}
const allCommands = () => [
  ...(settings.commands.length ? [{ group: 'My commands', items: settings.commands }] : []),
  ...(projectCmds.length ? [{ group: 'This project', items: projectCmds }] : []),
  ...COMMANDS,
  { group: 'All Claude commands', items: CLAUDE_COMMANDS.filter((c) => !c.skill) },
  { group: 'Claude skills', items: [...CLAUDE_COMMANDS.filter((c) => c.skill), ...mySkills] },
];
// Skills and custom commands on this PC that the official list does not have.
let mySkills = [];
async function loadMySkills() {
  const a = await call('claude:access').catch(() => null);
  if (!a) return;
  const known = new Set(CLAUDE_COMMANDS.map((c) => c.cmd));
  const names = [...new Set([...(a.chat?.skills || []), ...a.config.skills, ...a.config.commands])].map((n) => `/${n}`).filter((n) => !known.has(n));
  mySkills = names.map((n) => ({ label: n, cmd: n, where: 'claude', note: 'Installed or connected on your account', args: '[text]' }));
}
function drawStrip() {
  const pick = ['/compact', '/model', '/usage', 'Switch mode', 'Stop Claude', 'Check your work', 'Status', 'Run app', 'Running containers'];
  const flat = COMMANDS.flatMap((g) => g.items.map((c) => ({ ...c, g: g.group })));
  const items = [...settings.commands, ...pick.map((l) => flat.find((c) => c.label === l))];
  $('strip').replaceChildren(...items.map((c) => h('button', { title: c.note || c.cmd, onclick: () => runCommand(c) }, c.g === 'Git' ? `Git ${c.label.toLowerCase()}` : c.label)));
}

// ---------- editor
let monacoReady;
const tabs = new Map();
let editor, openRel = null;
function loadMonaco() {
  monacoReady ||= new Promise((resolve, reject) => {
    window.require.config({ paths: { vs: '/node_modules/monaco-editor/min/vs' } });
    window.require(['vs/editor/editor.main'], () => {
      monaco.editor.defineTheme('deck', monacoTheme(theme));
      editor = monaco.editor.create($('editor'), { theme: 'deck', automaticLayout: true, fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: settings.fontSize, minimap: { enabled: false }, smoothScrolling: settings.motion, scrollBeyondLastLine: false });
      resolve();
    }, (e) => reject(new Error(`The editor could not load: ${e.message || e}`)));
  });
  return monacoReady;
}
async function openFile(rel, line) {
  await attempt(async () => {
    if (!tabs.has(rel)) {
      const f = await call('fs:read', rel);
      await loadMonaco();
      if (!tabs.has(rel)) {
        const model = monaco.editor.createModel(f.text, undefined, monaco.Uri.from({ scheme: 'file', path: '/' + rel.replace(/\\/g, '/') }));
        const tab = { model, mtime: f.mtime, saved: model.getAlternativeVersionId(), dirty: false };
        model.onDidChangeContent(() => { const d = model.getAlternativeVersionId() !== tab.saved; if (d !== tab.dirty) { tab.dirty = d; drawEditorTabs(); } });
        tabs.set(rel, tab);
      }
    }
    showTab(rel);
    if (line) { editor.revealLineInCenter(line); editor.setPosition({ lineNumber: line, column: 1 }); }
    editor.focus();
  });
}
async function openText(key, text, language) {
  await loadMonaco();
  tabs.get(key)?.model.dispose();
  tabs.set(key, { model: monaco.editor.createModel(text, language), readOnly: true, wrap: language === 'markdown' });
  showTab(key);
}
async function openDiff(p) {
  await attempt(async () => {
    const text = await call('git:diff', p);
    if (!text) { openFile(await call('git:open', p)); return; }
    await openText(`Changes: ${p}`, text, 'diff');
  });
}
function showTab(rel) {
  const cur = tabs.get(openRel);
  if (cur) cur.view = editor.saveViewState();
  openRel = rel;
  const t = tabs.get(rel);
  $('editorArea').hidden = $('gripEditor').hidden = !t;
  if (t) { editor.setModel(t.model); editor.updateOptions({ readOnly: !!t.readOnly, wordWrap: t.wrap ? 'on' : 'off' }); if (t.view) editor.restoreViewState(t.view); }
  drawEditorTabs();
}
function drawEditorTabs() {
  $('editorTabs').replaceChildren(...[...tabs].map(([rel, t]) => h('div', { class: `tab${rel === openRel ? ' on' : ''}` },
    h('button', { role: 'tab', 'aria-selected': String(rel === openRel), title: rel, onclick: () => showTab(rel) }, rel.split(/[\\/]/).pop() + (t.dirty ? ' (unsaved)' : '')),
    h('button', { class: 'x', 'aria-label': `Close ${rel}`, onclick: () => closeTab(rel) }, '×'))));
}
async function closeTab(rel) {
  const t = tabs.get(rel);
  if (t.dirty && !(await ask({ title: 'Close without saving?', text: `Your changes to ${rel} will be lost.`, yes: 'Close without saving' }))) return;
  tabs.delete(rel);
  if (openRel === rel) { openRel = null; showTab([...tabs.keys()].pop() ?? null); } else drawEditorTabs();
  t.model.dispose();
}
async function save() {
  const rel = openRel, t = tabs.get(rel);
  if (!t || t.readOnly) return;
  await attempt(async () => {
    const version = t.model.getAlternativeVersionId();
    const text = t.model.getValue();
    let r = await call('fs:write', rel, text, t.mtime);
    if (r.conflict) {
      if (!(await ask({ title: 'This file changed outside the editor', text: 'Claude or another program changed it after you opened it. Saving now replaces those changes.', yes: 'Replace with mine' }))) return;
      r = await call('fs:write', rel, text, 0);
    }
    t.mtime = r.mtime; t.saved = version; t.dirty = t.model.getAlternativeVersionId() !== version;
    drawEditorTabs();
  });
}
// Bring in Claude's edits to files you have open, unless you have unsaved changes.
async function refreshOpenFile() {
  const rel = openRel, t = tabs.get(rel);
  if (!t || t.readOnly || t.dirty) return;
  const f = await call('fs:read', rel).catch(() => null);
  if (!f || t.dirty || f.mtime === t.mtime) return;
  const v = editor.saveViewState();
  t.mtime = f.mtime;
  if (f.text !== t.model.getValue()) t.model.setValue(f.text);
  t.saved = t.model.getAlternativeVersionId(); t.dirty = false;
  if (openRel === rel) editor.restoreViewState(v);
  drawEditorTabs();
}

// ---------- side views
const ICONS = {
  files: ['Files', '<path d="M3 6h6l2 2h10v11H3z"/>'],
  search: ['Search in files', '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'],
  git: ['Source control', '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 5-12 2-12 7"/>'],
  memory: ['Memory', '<path d="M4 10h16v10H4zM6 6.5h12M8 3h8M9 15h6"/>'],
  commands: ['Commands', '<path d="m5 7 5 5-5 5M12 18h7"/>'],
  usage: ['Usage', '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>'],
  access: ['Connections and access', '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>'],
  themes: ['Themes and settings', '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'],
};
function drawActivity() {
  $('activity').replaceChildren(...Object.entries(ICONS).map(([k, [label, svg]]) => {
    const b = h('button', { title: label, 'aria-label': label, 'aria-pressed': String(k === view && !$('shell').classList.contains('no-side')), class: k === 'themes' ? 'last' : '', onclick: () => show(k, true) });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`; // fixed icons from this file only
    return b;
  }));
}
function show(k, toggle) {
  const s = $('shell').classList;
  if (toggle && view === k && !s.contains('no-side')) s.add('no-side'); else s.remove('no-side');
  view = k; drawActivity();
  $('sideTitle').textContent = ICONS[k][0];
  $('sideTools').replaceChildren(); $('sideBody').replaceChildren();
  VIEWS[k]($('sideBody'), $('sideTools'));
}
const needFolder = (body) => { if (folder) return false; body.append(h('p', { class: 'empty' }, 'Open a folder to start.'), h('button', { class: 'primary', onclick: pickFolder }, 'Open folder')); return true; };
const expanded = new Set();

async function drawDir(rel, into) {
  const items = await call('fs:list', rel);
  into.replaceChildren(...items.map((it) => {
    const menu = (e) => { e.preventDefault(); fileMenu(it); };
    if (!it.dir) return h('button', { class: 'item', title: `${it.name} (right-click for more)`, onclick: () => openFile(it.rel), oncontextmenu: menu }, h('span', {}, it.name));
    const kids = h('div', { class: 'kids', hidden: !expanded.has(it.rel) });
    if (expanded.has(it.rel)) attempt(() => drawDir(it.rel, kids));
    const b = h('button', { class: 'item dir', 'aria-expanded': String(expanded.has(it.rel)), oncontextmenu: menu, onclick: () => {
      kids.hidden = !kids.hidden; b.setAttribute('aria-expanded', String(!kids.hidden));
      if (kids.hidden) expanded.delete(it.rel); else { expanded.add(it.rel); attempt(() => drawDir(it.rel, kids)); }
    } }, h('span', {}, it.name));
    return h('div', {}, b, kids);
  }));
}
function fileMenu(it) {
  openPalette([
    { label: 'Ask Claude about it', run: () => runCommand({ label: 'Ask', cmd: `@${it.rel.replace(/\\/g, '/')} `, where: 'claude', fill: true }) },
    it.dir && { label: 'Open a terminal here', run: () => newTerm('powershell', { cwd: it.rel, title: it.name }) },
    it.dir && { label: 'New file here', run: () => create(false, it.rel) },
    { label: 'Show in File Explorer', run: () => attempt(() => call('fs:reveal', it.rel)) },
    { label: 'Move to Recycle Bin', run: async () => { if (await ask({ title: `Move ${it.name} to the Recycle Bin?`, yes: 'Move to Recycle Bin' })) { await attempt(() => call('fs:trash', it.rel)); show('files'); } } },
  ].filter(Boolean), it.name);
}
async function create(dir, base = '') {
  const n = await ask({ title: dir ? 'New folder' : 'New file', text: base ? `In ${base}` : 'In the main folder', yes: 'Create', input: '' });
  if (!n) return;
  const rel = base ? `${base}\\${n}` : n;
  await attempt(async () => { await call('fs:create', rel, dir); if (base) expanded.add(base); show('files'); if (!dir) openFile(rel); });
}

const VIEWS = {
  files(body, tools) {
    if (needFolder(body)) return;
    tools.append(h('button', { onclick: () => create(false) }, 'New file'), h('button', { onclick: () => create(true) }, 'New folder'), h('button', { title: 'Refresh', 'aria-label': 'Refresh', onclick: () => show('files') }, '↻'));
    attempt(() => drawDir('', body));
  },
  search(body) {
    if (needFolder(body)) return;
    const out = h('div');
    const input = h('input', { placeholder: 'Type, then press Enter', 'aria-label': 'Search in files', onkeydown: (e) => {
      if (e.key !== 'Enter' || !input.value.trim()) return;
      out.replaceChildren(h('p', { class: 'empty' }, 'Searching…'));
      attempt(async () => {
        const hits = await call('fs:search', input.value.trim());
        out.replaceChildren(h('p', { class: 'empty' }, hits.length ? `${hits.length}${hits.length >= 300 ? '+' : ''} matches` : 'No matches. Build folders and packages are skipped.'));
        let last;
        for (const x of hits) {
          if (x.rel !== last) out.append(h('div', { class: 'group' }, x.rel));
          last = x.rel;
          out.append(h('button', { class: 'item mono', onclick: () => openFile(x.rel, x.line) }, h('span', {}, x.text), h('span', { class: 'tag' }, String(x.line))));
        }
      });
    } });
    body.append(h('div', { class: 'stack' }, input), out);
    input.focus();
  },
  git(body, tools) {
    if (needFolder(body)) return;
    tools.append(h('button', { title: 'Refresh', 'aria-label': 'Refresh', onclick: () => show('git') }, '↻'));
    (async () => {
      let s;
      try { s = await call('git:status'); } catch (e) { body.append(h('p', { class: 'empty' }, /not a git repository/i.test(e.message) ? 'This folder does not use Git yet. Run "git init" in a terminal to start.' : e.message)); return; }
      const WORD = { M: 'changed', A: 'added', D: 'deleted', R: 'renamed', '?': 'new', U: 'conflict' };
      const msg = h('textarea', { rows: 3, placeholder: 'What did you change?', 'aria-label': 'Commit message' });
      const staged = s.files.filter((f) => f.x !== ' ' && f.x !== '?'), other = s.files.filter((f) => f.y !== ' ' || f.x === '?');
      const act = (ch, p) => attempt(async () => { await call(ch, p); show('git'); });
      const row = (f, st) => h('div', { class: 'row' },
        h('button', { class: 'item', title: f.path, onclick: () => openDiff(f.path) }, h('span', {}, f.path.split('/').pop()), h('span', { class: 'tag' }, WORD[st ? f.x : f.y] || (st ? f.x : f.y))),
        h('button', { class: 'plain', title: st ? 'Leave out of commit' : 'Include in commit', 'aria-label': `${st ? 'Leave out' : 'Include'} ${f.path}`, onclick: () => act(st ? 'git:unstage' : 'git:stage', f.path) }, st ? '−' : '+'));
      const group = (label, list, st) => list.length ? [h('div', { class: 'group' }, `${label} (${list.length})`), ...list.slice(0, 400).map((f) => row(f, st))] : [];
      body.append(h('div', { class: 'stack' }, msg, h('button', { class: 'primary', disabled: !staged.length, onclick: () => attempt(async () => { await call('git:commit', msg.value); toast('Committed'); show('git'); }) }, staged.length ? `Commit ${staged.length} file(s)` : 'Add files with + first')),
        ...group('In this commit', staged, true), ...group('Changes', other, false), ...(s.files.length ? [] : [h('p', { class: 'empty' }, 'No changes.')]));
    })();
  },
  commands(body, tools) {
    tools.append(h('button', { onclick: addCommand }, 'Add my own'));
    const list = h('div');
    const box = h('input', { placeholder: 'Filter commands', 'aria-label': 'Filter commands', oninput: () => draw() });
    const one = (g, c) => {
      const el = h('button', { class: 'cmd', onclick: () => runCommand(c) }, c.label, c.args && h('span', { class: 'muted mono' }, ` ${c.args}`), c.risky && h('span', { class: 'warn' }, '  asks first'),
        h('small', { class: c.note ? '' : 'mono' }, [c.cwd, c.note || c.cmd].filter(Boolean).join(': ')));
      if (g.group === 'My commands') return h('div', { class: 'row' }, el, h('button', { class: 'plain', 'aria-label': `Remove ${c.label}`, onclick: () => { settings.commands = settings.commands.filter((x) => x !== c); keep('commands'); drawStrip(); show('commands'); } }, '×'));
      if (c.args && !c.fill) return h('div', { class: 'row' }, el, h('button', { class: 'plain', title: 'Type it in the terminal so you can add more before pressing Enter', 'aria-label': `Add text to ${c.label}`, onclick: () => runCommand({ ...c, cmd: `${c.cmd} `, fill: true, risky: false }) }, '…'));
      return c.fill && c.args ? (el.onclick = null, h('button', { class: 'cmd', onclick: () => runCommand({ ...c, cmd: `${c.cmd} `, risky: false }) }, ...el.childNodes)) : el;
    };
    const draw = () => {
      const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
      const hit = (g, c) => { const s = `${g.group} ${c.label} ${c.note || ''} ${c.cmd || ''}`.toLowerCase(); return words.every((w) => s.includes(w)); };
      const groups = allCommands().map((g) => ({ ...g, items: g.items.filter((c) => hit(g, c)) })).filter((g) => g.items.length);
      list.replaceChildren(...groups.flatMap((g) => [h('div', { class: 'group' }, `${g.group} (${g.items.length})`), g.group === 'All Claude commands' && h('p', { class: 'note' }, 'Some only work on certain plans or versions.'), ...g.items.map((c) => one(g, c))].filter(Boolean)));
      if (!groups.length) list.replaceChildren(h('p', { class: 'empty' }, 'No command matches that.'));
    };
    body.append(h('div', { class: 'sticky' }, box), list);
    draw();
    loadMySkills().then(() => { if (list.isConnected && !box.value) { const y = body.scrollTop; draw(); body.scrollTop = y; } });
  },
  memory(body, tools) {
    tools.append(h('button', { title: 'Open the folder where the memory is stored', onclick: () => attempt(() => call('memory:folder')) }, 'Open folder'), h('button', { title: 'Refresh', 'aria-label': 'Refresh', onclick: () => loadMemory() }, '↻'));
    const box = h('input', { id: 'memFind', placeholder: 'Search all sessions', 'aria-label': 'Search all sessions', value: memText, oninput: () => { memText = box.value; paintMemory(); } });
    const pick = h('select', { id: 'memProject', 'aria-label': 'Project', onchange: () => { memProject = pick.value; paintMemory(); } });
    body.append(h('div', { class: 'sticky stack' }, box, pick), h('div', { id: 'memList' }));
    paintMemory(); loadMemory();
  },
  usage(body, tools) {
    tools.append(h('button', { title: 'Refresh', 'aria-label': 'Refresh', onclick: () => { loadLimits(true); drawUsage(); } }, '↻'));
    drawUsage(); loadLimits();
  },
  access(body, tools) {
    tools.append(h('button', { title: 'Refresh', 'aria-label': 'Refresh', onclick: () => show('access') }, '↻'));
    drawAccess(body);
  },
  themes(body) {
    for (const [k, t] of Object.entries(THEMES)) {
      const i = h('i', {}, [6, 8].map((n) => { const b = h('b'); b.style.background = t.ui[n]; return b; }), [2, 4, 5].map((n) => { const b = h('b'); b.style.background = t.ansi[n]; return b; }));
      i.style.background = t.ui[0];
      body.append(h('button', { class: 'swatch', 'aria-pressed': String(k === settings.theme), onclick: () => { setTheme(k); show('themes'); } }, i, t.name));
    }
    const motion = h('input', { type: 'checkbox', onchange: () => { settings.motion = motion.checked; keep('motion'); document.body.classList.toggle('motion', settings.motion); } });
    motion.checked = settings.motion;
    body.append(...termColorTools(() => { show('themes'); if (!$('colorPop').hidden) drawColorPop(); }), h('div', { class: 'group' }, 'Text size'), h('div', { class: 'row', style: 'justify-content:flex-start' }, h('button', { onclick: () => zoom(-1) }, 'Smaller'), h('button', { onclick: () => zoom(1) }, 'Larger')),
      h('div', { class: 'group' }, 'Characters'), h('div', { class: 'row', style: 'justify-content:flex-start;flex-wrap:wrap' }, [['famous', 'Tech leaders'], ['blocks', 'Claude and people'], ['creatures', 'All Claude'], ['people', 'All people']].map(([k, l]) => h('button', { 'aria-pressed': String(settings.characters === k), onclick: () => { settings.characters = k; keep('characters'); drawAgents(); show('themes'); } }, l))),
      h('div', { class: 'group' }, 'Movement'), h('label', { class: 'check' }, motion, 'Animate working agents'));
  },
};
// ---------- memory of every session
let memories = null, memText = '', memProject = '', memSig = '';
async function loadMemory(quiet) {
  const list = await call('memory:list').catch((e) => { if (!quiet) toast(e.message, true); });
  if (!list) return;
  memories = list;
  if (view === 'memory') paintMemory();
}
function paintMemory() {
  const out = $('memList'), pick = $('memProject');
  if (!out) return;
  if (!memories) { out.replaceChildren(h('p', { class: 'empty' }, 'Reading your sessions…')); return; }
  // Newest first, so the first one seen of each project is that project's newest.
  const first = new Map(), count = new Map();
  for (const m of memories) { if (!first.has(m.project)) first.set(m.project, m); count.set(m.project, (count.get(m.project) || 0) + 1); }
  const here = (m) => folder && m.cwd && same(m.cwd, folder.root);
  const sig = JSON.stringify([memories, memText, memProject, folder?.root, Math.floor(Date.now() / 60000)]);
  if (sig === memSig && out.childElementCount) return;
  memSig = sig;
  if (memProject && !first.has(memProject)) memProject = '';
  if (document.activeElement !== pick) {
    pick.replaceChildren(h('option', { value: '' }, `All projects (${memories.length})`), ...[...first.values()].map((m) => h('option', { value: m.project, title: m.cwd }, `${m.name} (${count.get(m.project)})${here(m) ? ', open now' : ''}`)));
    pick.value = memProject;
  }
  const words = memText.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = memories.filter((m) => (!memProject || m.project === memProject) && words.every((w) => `${m.title} ${m.name} ${m.left}`.toLowerCase().includes(w)));
  const card = (m) => h('div', { class: `mem${here(m) ? ' here' : ''}` },
    h('div', { class: 'memTop' }, h('span', { class: 'proj', title: m.cwd }, m.name), m === memories[0] ? h('span', { class: 'badge' }, 'Newest') : m === first.get(m.project) && h('span', { class: 'badge soft' }, 'Newest in project'), h('time', { title: new Date(m.updated).toLocaleString() }, ago(m.updated))),
    h('b', {}, m.title), m.left && h('p', { title: m.left }, m.left),
    h('small', { class: 'muted' }, `${m.asked} message${m.asked === 1 ? '' : 's'}, ${m.files} file${m.files === 1 ? '' : 's'} changed`),
    h('div', { class: 'memDo' }, h('button', { class: 'primary', title: m.log ? 'Open this chat again and carry on' : 'Claude no longer has the full chat, so a new one starts from this memory', onclick: () => resumeMemory(m) }, m.log ? 'Resume' : 'Start from memory'),
      h('button', { onclick: () => readMemory(m) }, 'Read'),
      h('button', { title: 'Point the Claude chat that is open now to this memory', onclick: () => runCommand({ label: 'Use memory', cmd: `Read the session memory file ${m.file} and use it for this: `, where: 'claude', fill: true }) }, 'Use here')));
  const notes = memProject && first.get(memProject).notes;
  out.replaceChildren(...[notes && h('button', { class: 'cmd', onclick: () => attempt(async () => openText(`Notes: ${first.get(memProject).name}`, await call('memory:notes', memProject), 'markdown')) }, "Claude's own notes for this project"),
    ...shown.map(card), !shown.length && h('p', { class: 'empty' }, memories.length ? 'No session matches that.' : 'No sessions yet. Start Claude and it will be remembered here.')].filter(Boolean));
}
const readMemory = (m) => attempt(async () => openText(`Memory: ${m.title.replace(/[\\/]/g, ' ')} (${m.id.slice(0, 8)})`, await call('memory:read', m.project, m.id), 'markdown'));
async function resumeMemory(m) {
  if (m.log && Date.now() - m.updated < LIVE_MS && !(await ask({ title: 'This chat may still be open', text: 'It was active in the last few minutes. If it is open in another terminal, close it there first, so the two do not mix.', yes: 'Resume anyway' }))) return;
  await newTerm('claude-session', { title: m.title.slice(0, 40), session: { project: m.project, id: m.id } });
}
let plan = null, tokens = null, usageAt = 0;
async function loadLimits(fresh) {
  plan = await call('usage:limits', !!fresh).catch(() => plan);
  drawStatus(); if (view === 'usage') paintUsage();
}
async function drawUsage() {
  usageAt = Date.now(); paintUsage();
  tokens = await attempt(() => call('usage:tokens')) || tokens;
  if (view === 'usage') paintUsage();
}
const level = (p) => (p >= 90 ? ['trouble', 'almost used up'] : p >= 75 ? ['attention', 'getting high'] : ['working', '']);
function bars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return h('div', { class: 'bars' }, rows.map((r) => { const i = h('i'); i.style.width = r.value ? `${(r.value / max) * 100}%` : '0'; if (!r.value) i.style.minWidth = '0'; return h('div', { title: r.tip }, h('span', {}, r.name), h('div', { class: 'bar', title: r.tip }, i), h('span', {}, num(r.value))); }));
}
function paintUsage() {
  const body = $('sideBody'), y = body.scrollTop, o = [];
  const tip = (n, t) => `${n}\nWritten: ${t.out.toLocaleString()}\nNew text read: ${t.in.toLocaleString()}\nRe-read from cache: ${t.cached.toLocaleString()}\nReplies: ${t.replies.toLocaleString()}`;
  o.push(h('div', { class: 'group' }, 'Your plan'));
  if (!plan) o.push(h('p', { class: 'note' }, 'Asking Claude…'));
  else if (plan.problem) o.push(h('p', { class: 'note' }, plan.problem));
  else for (const l of plan.limits) {
    const [st, word] = level(l.percent), i = h('i'); i.style.width = `${Math.min(100, l.percent)}%`;
    o.push(h('div', { class: `meter st-${st}` }, h('div', { class: 'row' }, h('span', {}, l.name), h('strong', {}, `${l.percent}%`)), h('div', { class: 'bar', role: 'meter', 'aria-label': l.name, 'aria-valuenow': l.percent, 'aria-valuemin': 0, 'aria-valuemax': 100 }, i), h('small', { class: 'muted' }, [word, l.resets && `Resets ${l.resets}`].filter(Boolean).join('. '))));
  }
  const agents = latest?.agents || [];
  if (agents.length) {
    o.push(h('div', { class: 'group' }, 'This chat: tokens written by each'));
    o.push(bars(agents.map((a) => { const t = a.tokens; return { name: who(a), value: t.output, tip: `${who(a)}\nWritten: ${t.output.toLocaleString()}\nNew text read: ${(t.input + t.cacheWrite).toLocaleString()}\nRe-read from cache: ${t.cacheRead.toLocaleString()}` }; })));
  }
  o.push(h('div', { class: 'group' }, 'Tokens written, last 7 days'));
  if (!tokens) o.push(h('p', { class: 'note' }, 'Counting…'));
  else {
    o.push(bars(tokens.days.map((d, i) => ({ name: i === tokens.days.length - 1 ? 'Today' : new Date(`${d.day}T12:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric' }), value: d.out, tip: tip(d.day, d) }))));
    const t = tokens.days[tokens.days.length - 1];
    o.push(h('p', { class: 'note' }, `Today: ${t.replies} replies, ${num(t.in)} new tokens read and ${num(t.cached)} re-read from cache.`));
    const models = Object.entries(tokens.models).sort((a, b) => b[1].out - a[1].out);
    if (models.length) o.push(h('div', { class: 'group' }, 'By model, last 7 days'), bars(models.map(([m, v]) => ({ name: m.replace(/^claude-/, ''), value: v.out, tip: tip(m, v) }))));
  }
  o.push(h('p', { class: 'note' }, 'Plan limits come from Claude and cover your whole account. Token counts cover Claude Code on this PC only. Hover over a bar for details.'));
  body.replaceChildren(...o); body.scrollTop = y;
}
const MODES = {
  default: ['Asks first', 'Claude asks before it changes files or runs most commands.'],
  acceptEdits: ['Edits without asking', 'Claude changes files by itself, and asks before most commands.'],
  plan: ['Plan only', 'Claude looks and plans. It changes nothing until you agree.'],
  auto: ['Automatic', 'Claude works without asking each time. A safety check reviews risky steps.'],
  dontAsk: ['Only what is allowed', 'Anything you have not already allowed is refused.'],
  bypassPermissions: ['No limits', 'Claude does everything without asking. Use this only where nothing can be harmed.'],
};
const CAN = [
  ['Run commands on this PC', /^(PowerShell|Bash|BashOutput|KillShell|Monitor)$/], ['Read and search your files', /^(Read|Glob|Grep|LS|NotebookRead)$/],
  ['Change and create files', /^(Edit|Write|NotebookEdit|MultiEdit)$/], ['Use the web', /^Web/],
  ['Start and talk to agents', /^(Agent|Task|TaskStop|TaskOutput|SendMessage|ListAgents|Workflow|SendToProject.*)$/], ['Schedule work', /^(Cron|ScheduleWakeup|RemoteTrigger)/], ['Other tools', /./],
];
const openFolds = new Set();
let accessSig = '', accessAt = 0;
function fold(id, title, tag, items, cls) {
  const d = h('details', { class: `fold ${cls || ''}`, open: openFolds.has(id) }, h('summary', {}, h('span', {}, title), h('span', { class: 'tag' }, tag)), h('ul', {}, items.map((x) => h('li', {}, x))));
  d.addEventListener('toggle', () => (d.open ? openFolds.add(id) : openFolds.delete(id)));
  return d;
}
async function drawAccess(body, quiet) {
  const a = await call('claude:access').catch((e) => { if (!quiet) toast(e.message, true); });
  if (!a || view !== 'access') return;
  const sig = JSON.stringify(a);
  if (quiet && sig === accessSig) return;
  accessSig = sig; accessAt = Date.now();
  const { chat, config: c } = a, out = [], y = body.scrollTop;
  const times = (n) => (n ? `used ${n} time${n === 1 ? '' : 's'}` : 'not used yet');
  const head = (t, note) => out.push(h('div', { class: 'group' }, t), note && h('p', { class: 'note' }, note));
  const mode = chat?.mode || c.defaultMode || 'default', [m, about] = MODES[mode] || [mode, ''];
  head('How much Claude may do alone');
  out.push(h('p', { class: 'note' }, h('b', {}, m), about && `: ${about}`));
  out.push(h('div', { class: 'row', style: 'justify-content:flex-start' }, h('button', { onclick: () => runCommand({ label: 'Permissions', cmd: '/permissions', where: 'claude' }) }, 'Change permissions')));

  head('Connected services', chat ? 'Seen in the chat you are watching.' : 'Start or choose a chat to see its connections.');
  const seen = new Set((chat?.servers || []).map((s) => s.id));
  const S = { ready: ['done', ''], signin: ['attention', 'needs sign-in'], connecting: ['working', 'connecting'], failed: ['trouble', 'not connected'] };
  for (const s of chat?.servers || []) out.push(fold(`s:${s.id}`, s.name, S[s.state][1] || times(s.used), s.tools.length ? s.tools.map((t) => (t.used ? [h('b', {}, t.name.replace(/_/g, ' ')), ` (${times(t.used)})`] : t.name.replace(/_/g, ' '))) : ['No tools listed'], `svc st-${S[s.state][0]}`));
  for (const s of c.servers.filter((x) => !seen.has(x.id))) out.push(fold(`c:${s.id}`, s.name, 'not in this chat', [`Connects to: ${s.where}`, `Set up for: ${s.from}`], 'svc st-stopped'));
  if (!seen.size && !c.servers.length && chat) out.push(h('p', { class: 'note' }, 'None.'));
  out.push(h('div', { class: 'row', style: 'justify-content:flex-start;margin-top:8px' }, h('button', { onclick: () => runCommand({ label: 'MCP', cmd: '/mcp', where: 'claude' }) }, 'Manage'), h('button', { onclick: () => runCommand({ label: 'Check connections', cmd: 'claude mcp list', where: 'shell' }) }, 'Test connections')));

  if (chat?.builtin.length) {
    head('What it can do');
    const left = [...chat.builtin];
    for (const [t, re] of CAN) {
      const mine = left.filter((x) => re.test(x.name));
      mine.forEach((x) => left.splice(left.indexOf(x), 1));
      if (mine.length) out.push(fold(`t:${t}`, t, times(mine.reduce((n, x) => n + x.used, 0)), mine.map((x) => [h('b', {}, x.name), ` (${times(x.used)})`])));
    }
  }
  head('Where and what rules');
  const dirs = [...new Set([...(chat?.folders || []), ...c.folders])];
  out.push(fold('dirs', 'Working folders', String(dirs.length), dirs.length ? dirs : ['None recorded']));
  for (const [k, t] of [['allow', 'Always allowed'], ['ask', 'Always asks'], ['deny', 'Never allowed']]) out.push(fold(`r:${k}`, t, String(c.rules[k].length), c.rules[k].length ? c.rules[k].map((r) => `${r.rule} (${r.from})`) : ['No rules saved']));
  head('Extras');
  const skills = [...new Set([...(chat?.skills || []), ...c.skills])], agents = [...new Set([...(chat?.agents || []), ...c.agents])];
  for (const [id, t, l] of [['skills', 'Skills', skills], ['types', 'Agent types', agents], ['plugins', 'Plugins', c.plugins], ['hooks', 'Automatic actions (hooks)', c.hooks.map((x) => `${x.event}: ${x.count} (${x.from})`)], ['memory', 'Instruction files', c.memory.map((x) => `${x.name} (${x.from})`)]]) out.push(fold(id, t, String(l.length), l.length ? l : ['None']));
  body.replaceChildren(...out.filter(Boolean));
  body.scrollTop = y;
}
async function addCommand() {
  const label = await ask({ title: 'Name for the button', yes: 'Next', input: '' });
  if (!label) return;
  const cmd = await ask({ title: `What should "${label}" run?`, text: 'Start with / to send it to Claude. Anything else runs in a normal terminal.', yes: 'Add', input: '' });
  if (!cmd) return;
  settings.commands = [...settings.commands, { label, cmd, where: cmd.startsWith('/') ? 'claude' : 'shell' }];
  keep('commands'); drawStrip(); show('commands');
}
const keep = (k) => attempt(() => call('settings:set', { [k]: settings[k] }));
// The theme's terminal colours, with the person's own background and text on top.
function termTheme() {
  const t = xtermTheme(theme), bg = settings.termBg || t.background, fg = settings.termText || t.foreground;
  return { ...t, background: bg, foreground: fg, cursorAccent: bg };
}
function paintTerms() {
  const t = termTheme();
  $('terms').style.setProperty('--term', t.background);
  for (const x of terms.values()) x.x.options.theme = t;
}
const saveTermColors = () => attempt(() => call('settings:set', { termBg: settings.termBg, termText: settings.termText }));
function termColorTools(redraw) {
  const now = termTheme();
  const note = h('p', { class: 'note' });
  const tell = () => { const t = termTheme(); note.textContent = contrastOf(t.background, t.foreground) < 4.5 ? 'These two colors are close, so the terminal adjusts the text to keep it readable.' : ''; };
  const pick = (label, key, value) => {
    const i = h('input', { type: 'color', value, 'aria-label': label, oninput: () => { settings[key] = i.value; paintTerms(); tell(); }, onchange: () => { saveTermColors(); redraw(); } });
    return h('label', { class: 'pick' }, i, label);
  };
  const ready = TERM_COLORS.map(([name, bg, fg]) => {
    const b = h('button', { class: 'chip', 'aria-pressed': String(settings.termBg === bg && settings.termText === fg), onclick: () => { settings.termBg = bg; settings.termText = fg; saveTermColors(); paintTerms(); redraw(); } }, name);
    b.style.background = bg; b.style.color = fg; return b;
  });
  tell();
  return [h('div', { class: 'group' }, 'Terminal and text color'), h('div', { class: 'chips' }, ready),
    h('div', { class: 'picks' }, pick('Terminal', 'termBg', now.background), pick('Text', 'termText', now.foreground),
      h('button', { disabled: !settings.termBg && !settings.termText, onclick: () => { settings.termBg = settings.termText = ''; saveTermColors(); paintTerms(); redraw(); } }, 'Use theme colors')), note];
}
function drawColorPop() {
  const themes = Object.entries(THEMES).map(([k, t]) => {
    const b = h('button', { class: 'chip', 'aria-pressed': String(k === settings.theme), onclick: () => { setTheme(k); drawColorPop(); if (view === 'themes') show('themes'); } }, t.name);
    b.style.background = t.ui[0]; b.style.color = t.ui[4]; b.style.borderBottomColor = t.ui[6]; return b;
  });
  $('colorPop').replaceChildren(h('div', { class: 'row', style: 'justify-content:space-between' }, h('h2', {}, 'Themes'), h('button', { class: 'plain', 'aria-label': 'Close colors', onclick: () => openColors(false) }, '×')), h('div', { class: 'chips' }, themes),
    ...termColorTools(() => { drawColorPop(); if (view === 'themes') show('themes'); }),
    h('div', { class: 'group' }, 'Text size'), h('div', { class: 'picks' }, h('button', { onclick: () => zoom(-1) }, 'Smaller'), h('button', { onclick: () => zoom(1) }, 'Larger')));
}
function openColors(on) {
  $('colorPop').hidden = !on; $('colorBtn').setAttribute('aria-expanded', String(on));
  if (on) { drawColorPop(); $('colorPop').querySelector('.chip').focus(); } else terms.get(active)?.x.focus();
}
function setTheme(k) {
  settings.theme = k; keep('theme'); theme = applyTheme(k);
  // A new theme brings its own terminal colours.
  settings.termBg = settings.termText = ''; saveTermColors(); paintTerms();
  if (window.monaco) { monaco.editor.defineTheme('deck', monacoTheme(theme)); monaco.editor.setTheme('deck'); }
  attempt(() => call('win:overlay', theme.ui[1], theme.ui[4]));
  drawStatus();
}
function zoom(n) {
  settings.fontSize = Math.min(28, Math.max(9, settings.fontSize + n)); keep('fontSize');
  for (const t of terms.values()) { t.x.options.fontSize = settings.fontSize; if (t.pane.offsetWidth) t.fit.fit(); }
  editor?.updateOptions({ fontSize: settings.fontSize });
}

// ---------- folders
const pickFolder = () => attempt(async () => { const f = await call('folder:pick'); if (f) switchFolder(f); });
async function switchFolder(f) {
  if ([...tabs.values()].some((t) => t.dirty) && !(await ask({ title: 'Leave unsaved edits?', text: 'Files with unsaved edits will be closed and those edits lost.', yes: 'Leave without saving' }))) { call('folder:recent', folder.root).catch(() => {}); return; }
  openRel = null;
  if (editor) editor.setModel(null);
  for (const t of tabs.values()) t.model.dispose();
  tabs.clear(); expanded.clear(); drawEditorTabs();
  $('editorArea').hidden = $('gripEditor').hidden = true;
  setFolder(f);
}
function setFolder(f) {
  folder = f; settings.recents = f.recents;
  $('folderBtn').textContent = f.name; $('folderBtn').title = f.root; document.title = `${f.name} - Agent Deck`;
  projectCmds = []; sessionKey = null; latest = null; $('follow').checked = true;
  drawWelcome(); drawAgents(); show(view); refreshSessions(); refreshStatus();
  attempt(async () => { projectCmds = await call('fs:commands'); if (view === 'commands') show('commands'); });
}
$('folderBtn').onclick = () => {
  if (!settings.recents.length) return pickFolder();
  openPalette([{ label: 'Open another folder…', run: pickFolder }, { label: 'New window', run: () => attempt(() => call('win:new')) }, ...settings.recents.map((r) => ({ label: r.split(/[\\/]/).pop(), tag: r, run: () => attempt(async () => switchFolder(await call('folder:recent', r))) }))], 'Open folder');
};
function drawWelcome() {
  $('welcome').replaceChildren(
    h('h1', {}, folder ? `Ready in ${folder.name}` : 'Your terminal for working with Claude'),
    h('p', {}, folder ? 'Start Claude, then watch each step it takes in the panel on the right.' : 'Open a project folder. You can then run Claude, edit files and watch every agent in one window.'),
    h('div', { class: 'row' }, ...(folder
      ? [h('button', { class: 'primary', onclick: () => newTerm('claude') }, 'Start Claude'), h('button', { onclick: () => newTerm('claude-continue') }, 'Continue last chat'), h('button', { onclick: () => show('memory') }, 'Past sessions'), h('button', { onclick: () => newTerm() }, 'Open terminal')]
      : [h('button', { class: 'primary', onclick: pickFolder }, 'Open folder')])),
    h('ul', {}, ...[['Ctrl P', 'Open a file'], ['Ctrl Shift P', 'All commands'], ['Ctrl Shift T', 'New terminal'], ['Ctrl S', 'Save'], ['Ctrl B', 'Side panel'], ['Ctrl J', 'Agents panel']].map(([k, v]) => h('li', {}, h('kbd', {}, k), h('span', {}, v)))));
}

// ---------- palette
let palItems = [], palShown = [], palSel = 0;
function openPalette(items, placeholder) {
  palItems = items; $('overlay').hidden = false;
  $('paletteInput').value = ''; $('paletteInput').placeholder = placeholder;
  filterPalette(); $('paletteInput').focus();
}
function closePalette() { $('overlay').hidden = true; terms.get(active)?.x.focus(); }
function filterPalette() {
  const words = $('paletteInput').value.toLowerCase().split(/\s+/).filter(Boolean);
  palShown = palItems.filter((i) => { const s = `${i.label} ${i.tag || ''}`.toLowerCase(); return words.every((w) => s.includes(w)); }).slice(0, 80);
  palSel = 0; drawPalette();
}
function drawPalette() {
  $('paletteList').replaceChildren(...(palShown.length ? palShown.map((i, n) => h('button', { class: 'item', role: 'option', tabindex: -1, 'aria-selected': String(n === palSel), onclick: () => choose(n) }, h('span', {}, i.label), i.tag && h('span', { class: 'tag' }, i.tag))) : [h('p', { class: 'empty' }, 'Nothing found')]));
  $('paletteList').children[palSel]?.scrollIntoView({ block: 'nearest' });
}
function choose(n) { const i = palShown[n]; if (!i) return; closePalette(); i.run(); }
$('paletteInput').oninput = filterPalette;
$('paletteInput').onkeydown = (e) => {
  if (e.key === 'Escape') closePalette();
  else if (e.key === 'Enter') choose(palSel);
  else if (e.key === 'ArrowDown') palSel = Math.min(palShown.length - 1, palSel + 1);
  else if (e.key === 'ArrowUp') palSel = Math.max(0, palSel - 1);
  else return;
  e.preventDefault(); e.stopPropagation();
  if (e.key.startsWith('Arrow')) drawPalette();
};
$('overlay').onmousedown = (e) => { if (e.target === $('overlay')) closePalette(); };
const commandItems = () => [
  ...allCommands().flatMap((g) => g.items.map((c) => ({ label: `${g.group}: ${c.label}`, tag: c.cwd || '', run: () => runCommand(c) }))),
  { label: 'Terminal: PowerShell', run: () => newTerm() }, { label: 'Terminal: Command Prompt', run: () => newTerm('cmd') },
  ...(hasGitBash ? [{ label: 'Terminal: Git Bash', run: () => newTerm('gitbash') }] : []),
  ...Object.entries(THEMES).map(([k, t]) => ({ label: `Theme: ${t.name}`, run: () => setTheme(k) })),
  { label: 'Memory: All past sessions', run: () => show('memory') },
  { label: 'Voice: Talk to Claude', run: () => window.toggleTalk() },
  { label: 'Folder: Open', run: pickFolder }, { label: 'Window: New', run: () => attempt(() => call('win:new')) },
];
const openCommands = () => openPalette(commandItems(), 'Run a command');
async function openFiles() {
  if (!folder) return openCommands();
  const files = await attempt(() => call('fs:files'));
  openPalette([...(files || []).map((f) => ({ label: f, run: () => openFile(f) })), ...commandItems()], 'Search files and commands');
}
$('paletteBtn').onclick = openFiles;

// ---------- live agents
let sessions = [], sessionKey = null, latest = null, selAgent = 'main', agentTab = 'activity';
const openEvents = new Set(), rows = new Map();
const same = (a, b) => a.toLowerCase().replace(/[\\/]+$/, '') === b.toLowerCase().replace(/[\\/]+$/, '');
const within = (dir, root) => same(dir, root) || dir.toLowerCase().startsWith(root.toLowerCase().replace(/[\\/]+$/, '') + '\\');
const LIVE_MS = 3 * 60 * 1000;
const leaf = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const keyOf = (s) => `${s.project}|${s.id}`;
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
async function refreshSessions() {
  try { sessions = await call('claude:sessions'); } catch { return; }
  const mine = folder ? sessions.filter((s) => s.cwd && within(s.cwd, folder.root)) : [];
  const others = sessions.filter((s) => !mine.includes(s));
  const opt = (s) => h('option', { value: keyOf(s) }, `${s.title.slice(0, 60)} (${ago(s.mtime)})`);
  const pick = $('sessionPick');
  if (document.activeElement !== pick) {
    pick.replaceChildren(...(sessions.length ? [mine.length && h('optgroup', { label: 'This folder' }, mine.map(opt)), others.length && h('optgroup', { label: 'Other folders' }, others.map(opt))].filter(Boolean) : [h('option', {}, 'No Claude chats yet')]));
  }
  // This folder's chat first. If it has none, show whichever chat is running now.
  const live = sessions.filter((s) => Date.now() - s.mtime < LIVE_MS);
  const newest = mine[0] || live[0] || (folder ? null : sessions[0]);
  if ($('follow').checked && newest && keyOf(newest) !== sessionKey) await selectSession(newest);
  drawLive(live);
  if (document.activeElement !== pick) {
    if (!sessionKey && sessions.length) pick.prepend(h('option', { value: '' }, 'No chat in this folder yet'));
    pick.value = sessionKey || '';
  }
}
function drawLive(live) {
  const cur = sessions.find((s) => keyOf(s) === sessionKey);
  const more = live.filter((s) => s !== cur).slice(0, 4);
  $('live').replaceChildren(...[
    cur && cur.cwd && folder && !within(cur.cwd, folder.root) && h('p', {}, `This chat is running in ${leaf(cur.cwd)}, not in ${folder.name}.`),
    more.length && h('p', {}, 'Also active now'),
    ...more.map((s) => h('button', { title: s.cwd, onclick: () => { $('follow').checked = false; attempt(async () => { await selectSession(s); await refreshSessions(); }); } }, `${leaf(s.cwd || s.project)}: ${s.title}`)),
  ].filter(Boolean));
}
// One line above the terminal: who is doing what, right now.
const DOING = { Read: 'Reading', Edit: 'Editing', Write: 'Writing', NotebookEdit: 'Editing', Bash: 'Running', PowerShell: 'Running', Grep: 'Searching for', Glob: 'Looking for files', WebSearch: 'Searching the web for', WebFetch: 'Reading web page', Agent: 'Starting agent', Task: 'Starting agent', Skill: 'Using skill' };
const clock = (from) => { const s = Math.max(0, Math.round((Date.now() - from) / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
function drawNow() {
  const agents = latest?.agents || [];
  $('now').hidden = !agents.length;
  const busy = agents.filter((a, i) => i === 0 || ['working', 'attention', 'trouble'].includes(a.health.state));
  $('now').replaceChildren(...busy.map((a) => {
    const { step, text: doing } = doingNow(a);
    const said = a.events.findLast((e) => e.kind === 'text');
    const state = a.health.state;
    let text = step ? doing : a.health.label;
    if (step && state === 'attention') text += ' (slow, or waiting for your approval)';
    if (!step && state === 'waiting' && said) text = `Waiting for you. Last message: ${said.text.split('\n')[0]}`;
    const since = step ? step.ts : state === 'working' ? a.lastTs : 0;
    return h('button', { class: `st-${state}`, title: text, onclick: () => { $('shell').classList.remove('no-agents'); agentTab = 'activity'; pickAgent(a.id); } },
      h('i'), h('b', {}, who(a)), h('span', {}, text), since ? h('time', { 'data-since': since }, clock(since)) : null);
  }));
}
setInterval(() => { for (const t of $('now').querySelectorAll('time')) t.textContent = clock(Number(t.dataset.since)); }, 1000);
async function selectSession(s) {
  sessionKey = keyOf(s); looks.clear(); selAgent = 'main'; latest = null;
  await attempt(() => call('claude:select', s.project, s.id));
}
$('sessionPick').onchange = () => { const s = sessions.find((x) => keyOf(x) === $('sessionPick').value); if (s) { $('follow').checked = false; selectSession(s); } $('sessionPick').blur(); };
$('follow').onchange = () => refreshSessions();
let lastTrouble = '';
window.deck.on('claude:update', (u) => {
  if (`${u.project}|${u.id}` !== sessionKey) return;
  latest = u;
  const bad = u.agents.filter((a) => a.health.state === 'trouble').map(who).join(', ');
  if (bad && bad !== lastTrouble) toast(`${bad}: several steps failed in a row. Have a look at the Activity list.`, true);
  lastTrouble = bad;
  drawAgents(); refreshOpenFile();
  if (view === 'usage' && Date.now() - usageAt > 5000) drawUsage();
  if (view === 'access' && Date.now() - accessAt > 4000) { accessAt = Date.now(); drawAccess($('sideBody'), true); }
});
const num = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const dur = (ms) => (ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
const looks = new Map();
const lookOf = (a) => { if (!looks.has(a.id)) looks.set(a.id, looks.size + 1); return looks.get(a.id); };
// "Elon: Run build" in the tech leaders style, otherwise just the agent's own name.
const famous = (a) => settings.characters === 'famous' && a.kind !== 'main';
const who = (a) => (famous(a) ? `${castName(lookOf(a))}: ${a.name}` : a.name);
// What someone is doing in a few words, for the desk label and the live bar.
function doingNow(a) {
  const step = a.events.findLast((e) => e.status === 'running');
  return { step, text: step ? `${DOING[step.name] || step.name.replace(/^mcp__(claude_ai_)?/, '').replace(/_+/g, ' ')} ${step.summary}` : '' };
}
function drawStage(agents) {
  // Everyone keeps the same look; those at work sit nearest the front.
  agents.slice(1).forEach(lookOf);
  const rank = { trouble: 0, attention: 1, working: 2 };
  const order = [...agents.slice(0, 1), ...agents.slice(1).sort((a, b) => (rank[a.health.state] ?? 3) - (rank[b.health.state] ?? 3) || looks.get(a.id) - looks.get(b.id))];
  drawOffice($('stage'), order.map((a) => ({ id: a.id, name: famous(a) ? castName(lookOf(a)) : a.name, task: famous(a) ? a.name : '', state: a.health.state, label: a.health.label, doing: a.health.state === 'working' ? doingNow(a).text || a.health.label : '', look: looks.get(a.id) })), selAgent, pickAgent, settings.characters);
}
function pickAgent(id) { selAgent = id; rows.clear(); $('agentBody').replaceChildren(); drawAgents(); $('agentBody').scrollTop = 0; }

function drawAgents() {
  const agents = latest?.agents || [];
  drawStage(agents); refreshAgentStatus(agents); drawNow();
  $('agentList').replaceChildren(...(agents.length > 1 ? agents.map((a) => h('button', { role: 'tab', class: `st-${a.health.state}`, title: `${who(a)}: ${a.health.label}`, 'aria-selected': String(a.id === selAgent), onclick: () => pickAgent(a.id) }, who(a))) : []));
  const a = agents.find((x) => x.id === selAgent) || agents[0];
  if (!a) {
    $('agentInfo').replaceChildren(); $('agentTabs').replaceChildren(); rows.clear();
    $('agentBody').replaceChildren(h('p', { class: 'empty' }, 'Each step Claude takes will appear here: what it reads, runs and changes, and whether each step worked.'));
    return;
  }
  $('agentInfo').className = `st-${a.health.state}`;
  $('agentInfo').replaceChildren(h('div', { class: 'state' }, a.health.label),
    h('div', { class: 'nums' }, [a.model, `${a.toolCount} steps`, `${a.errorCount} failed`, `${num(a.tokens.output)} tokens written`].filter(Boolean).join('  ·  ')));
  const T = { activity: 'Activity', files: `Files (${a.files.length})`, plan: 'Plan' };
  $('agentTabs').replaceChildren(...Object.entries(T).map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(k === agentTab), onclick: () => { agentTab = k; rows.clear(); $('agentBody').replaceChildren(); drawAgents(); } }, l)));
  const body = $('agentBody');
  if (agentTab === 'files') {
    body.replaceChildren(...(a.files.length ? a.files.map((f) => {
      const inside = folder && f.path.toLowerCase().startsWith(folder.root.toLowerCase() + '\\');
      return h('button', { class: 'item', title: f.path, onclick: () => (inside ? openFile(f.path.slice(folder.root.length + 1)) : toast('That file is outside the open folder.')) }, h('span', {}, f.path.split(/[\\/]/).pop()), h('span', { class: 'tag' }, `${f.edits} edit(s)`));
    }) : [h('p', { class: 'empty' }, 'No files changed with the edit tools. Changes made by terminal commands are not listed here.')]));
  } else if (agentTab === 'plan') {
    const W = { completed: 'Done', in_progress: 'Doing now', pending: 'To do' };
    body.replaceChildren(...(a.todos.length ? a.todos.map((t) => h('div', { class: 'item' }, h('span', {}, t.text), h('span', { class: 'tag' }, W[t.status] || t.status))) : [h('p', { class: 'empty' }, 'No to-do list in this chat.')]));
  } else drawActivityList(a, body);
}
function drawActivityList(a, body) {
  const want = [...a.events].reverse();
  const ids = new Set(want.map((e) => e.id));
  for (const [id, r] of rows) if (!ids.has(id)) { r.el.remove(); rows.delete(id); }
  if (!rows.size) body.replaceChildren();
  let prev = null;
  // Newest first. Only new or changed rows are rebuilt, so open ones stay open.
  for (const e of want) {
    const sig = `${e.status || ''}${e.ms || ''}`;
    let r = rows.get(e.id);
    if (!r || r.sig !== sig) { const el = eventRow(e); if (r) r.el.replaceWith(el); r = { el, sig }; rows.set(e.id, r); }
    const at = prev ? prev.nextSibling : body.firstChild;
    if (r.el !== at) body.insertBefore(r.el, at);
    prev = r.el;
  }
  if (!want.length) body.replaceChildren(h('p', { class: 'empty' }, 'Nothing yet.'));
}
function eventRow(e) {
  const time = new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const right = e.kind !== 'tool' ? '' : e.status === 'running' ? 'running' : e.status === 'error' ? 'failed' : e.status === 'stopped' ? 'stopped' : dur(e.ms);
  const who = { prompt: 'You: ', thinking: 'Thinking: ', text: '', notice: '' }[e.kind];
  const d = h('details', { class: `ev ${e.kind} ${e.status || ''}`, open: openEvents.has(e.id) },
    h('summary', {}, h('time', {}, time), h('span', { class: 'what' }, ...(e.kind === 'tool' ? [h('b', {}, e.name), ' ', e.summary] : [who + e.text.slice(0, 400)])), h('span', { class: 'ms' }, right)));
  const fill = () => {
    if (d.childElementCount > 1) return;
    if (e.kind === 'tool') { d.append(h('div', { class: 'muted' }, e.diff ? 'What it changed' : 'What it asked for'), h('pre', {}, ...(e.diff ? e.input.split('\n').map((l) => h('span', { class: l.startsWith('+ ') ? 'add' : l.startsWith('- ') ? 'del' : '' }, l + '\n')) : [e.input]))); if (e.status !== 'running') d.append(h('div', { class: 'muted' }, 'Result'), h('pre', {}, e.result || '(empty)')); } else d.append(h('pre', {}, e.text));
  };
  if (d.open) fill();
  d.addEventListener('toggle', () => { if (d.open) { openEvents.add(e.id); fill(); } else openEvents.delete(e.id); });
  return d;
}

// ---------- status bar
const stat = { branch: '', mem: '', agents: '' };
function drawStatus() { $('status').replaceChildren(h('span', {}, stat.branch || 'No Git branch'), h('span', {}, stat.agents), plan?.limits?.length ? h('button', { class: 'push', title: 'Open usage', onclick: () => show('usage') }, plan.limits.slice(0, 2).map((l) => `${l.name.replace(/^Current /, '').replace(/ \(all models\)/, '')} ${l.percent}%`).join(', ') + ' used') : h('span', { class: 'push' }), h('span', {}, stat.mem), h('span', {}, theme.name)); }
function refreshAgentStatus(agents) {
  const c = (s) => agents.filter((a) => a.health.state === s).length;
  stat.agents = agents.length ? [`${c('working')} working`, c('done') && `${c('done')} finished`, c('attention') && `${c('attention')} to check`, c('trouble') && `${c('trouble')} failing`].filter(Boolean).join(', ') : 'No Claude chat';
  drawStatus();
}
async function refreshStatus() {
  try { const m = await call('sys:stats'); stat.mem = `Memory ${Math.round(m.used * 100)}% of ${Math.round(m.total / 1073741824)} GB`; } catch { /* next time */ }
  try { stat.branch = folder ? (await call('git:status')).branch : ''; } catch { stat.branch = ''; }
  drawStatus();
}

// ---------- layout and keys
function grip(id, prop, size) {
  $(id).onpointerdown = (e) => {
    const g = $(id); g.setPointerCapture(e.pointerId); g.classList.add('on');
    g.onpointermove = (m) => document.documentElement.style.setProperty(prop, size(m));
    g.onpointerup = () => { g.onpointermove = null; g.classList.remove('on'); };
  };
}
grip('gripSide', '--side', (e) => `${Math.min(520, Math.max(170, e.clientX - 50))}px`);
grip('gripAgents', '--agents', (e) => `${Math.min(680, Math.max(270, innerWidth - e.clientX))}px`);
grip('gripEditor', '--editor', (e) => { const r = $('center').getBoundingClientRect(); return `${Math.min(82, Math.max(15, ((e.clientY - r.top) / r.height) * 100))}%`; });
$('allCmds').onclick = () => show('commands');
$('strip').addEventListener('wheel', (e) => { if (!e.deltaX) { $('strip').scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
$('newTerm').onclick = () => newTerm();
$('newClaude').onclick = () => newTerm('claude');
$('colorBtn').onclick = () => openColors($('colorPop').hidden);
$('colorPop').onkeydown = (e) => { if (e.key === 'Escape') { openColors(false); $('colorBtn').focus(); } };
document.addEventListener('mousedown', (e) => { if (!$('colorPop').hidden && !$('colorPop').contains(e.target) && e.target !== $('colorBtn')) openColors(false); });
$('tileBtn').onclick = () => { const on = $('terms').classList.toggle('tile'); $('tileBtn').setAttribute('aria-pressed', String(on)); };
const toggleAgents = () => $('shell').classList.toggle('no-agents');
$('agentsToggle').onclick = toggleAgents;
const find = (dir) => { const t = terms.get(active), q = $('findInput').value; if (t && q) (dir < 0 ? t.search.findPrevious(q) : t.search.findNext(q)); };
const closeFind = () => { $('findBar').hidden = true; terms.get(active)?.x.focus(); };
$('findNext').onclick = () => find(1); $('findPrev').onclick = () => find(-1); $('findClose').onclick = closeFind;
$('findInput').onkeydown = (e) => { if (e.key === 'Enter') find(e.shiftKey ? -1 : 1); if (e.key === 'Escape') closeFind(); };

window.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.altKey || $('ask').open) return;
  const k = e.key.toLowerCase(), inEditor = $('editor').contains(document.activeElement);
  let hit = true;
  if (e.shiftKey && e.code === 'Space') window.toggleTalk();
  else if (e.shiftKey && k === 'p') openCommands();
  else if (k === 'p') openFiles();
  else if (e.shiftKey && k === 't') newTerm();
  else if (e.shiftKey && k === 'e') show('files');
  else if (e.shiftKey && k === 'f') show('search');
  else if (e.shiftKey && k === 'g') show('git');
  else if (e.shiftKey && k === 'm') show('memory');
  else if (k === 's') save();
  else if (k === 'b') { $('shell').classList.toggle('no-side'); drawActivity(); }
  else if (k === 'j') toggleAgents();
  else if (k === '`') { if (terms.size) terms.get(active)?.x.focus(); else newTerm(); }
  else if (k === '=' || k === '+') zoom(1);
  else if (k === '-') zoom(-1);
  else if (k === 'f' && !inEditor && terms.size) { $('findBar').hidden = false; $('findInput').select(); }
  else hit = false;
  if (hit) { e.preventDefault(); e.stopPropagation(); }
}, true);

(async () => {
  const init = await call('app:init');
  settings = init.settings; hasGitBash = init.gitbash;
  theme = applyTheme(settings.theme); paintTerms();
  document.body.classList.toggle('motion', settings.motion);
  attempt(() => call('win:overlay', theme.ui[1], theme.ui[4]));
  drawStrip(); drawWelcome(); drawAgents();
  if (init.folder) setFolder(init.folder); else { show('files'); refreshSessions(); refreshStatus(); }
  if (init.problem) toast(init.problem, true);
  loadLimits(); setInterval(() => loadLimits(), 5 * 60 * 1000 + 2000);
  setInterval(refreshSessions, 4000);
  setInterval(refreshStatus, 10000);
  setInterval(() => { if (view === 'memory') loadMemory(true); }, 20000);
  document.body.dataset.ready = '1';
})().catch((e) => toast(e.message, true));
