'use strict';
// Draws Claude and its agents as block characters at their desks. What each one does
// follows the real state from the log: typing, waiting, asking for help, finished or stuck.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...kids.filter(Boolean));
    return e;
  };
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

  // A solid block: front, lit top and shaded side.
  function block(x, y, w, h, d, color) {
    const u = d * 0.6, face = (p, shade) => [el('path', { d: p, style: `fill:${color}` }), el('path', { d: p, class: shade })];
    return el('g', {},
      ...face(`M${x} ${y}l${d} ${-u}h${w}l${-d} ${u}z`, 'lit'),
      ...face(`M${x + w} ${y}l${d} ${-u}v${h}l${-d} ${u}z`, 'dim'),
      el('path', { d: `M${x} ${y}h${w}v${h}h${-w}z`, style: `fill:${color}` }));
  }

  // Faces are 8 by 8 pixels. H hair, S skin, W eye, E pupil, N nose, M mouth, B beard, C cap, G glasses
  const LOOKS = [
    { skin: '#e8b48c', hair: '#5a3825', face: 'HHHHHHHH HHHHHHHH HSSSSSSH SSSSSSSS SWESSWES SSSNNSSS SSMMMMSS SSSSSSSS' },
    { skin: '#8a5636', hair: '#1d1512', face: 'HHHHHHHH HHHHHHHH HHSSSSHH HSSSSSSH HWESSWEH HSSNNSSH HSSMMSSH HSSSSSSH' },
    { skin: '#f3cfae', hair: '#c9772f', face: 'HHHHHHHH HHHHHHSS HSSSSSSS SSSSSSSS SWESSWES SBBNNBBS BBBMMBBB BBBBBBBB' },
    { skin: '#c68a5c', hair: '#2b2350', cap: '#d8493f', face: 'CCCCCCCC CCCCCCCC CCCCCCCC HSSSSSSH SWESSWES SSSNNSSS SSSMMMSS SSSSSSSS' },
    { skin: '#f0c39c', hair: '#e2bd55', face: 'HHHHHHHH HHHHHHHH HHHSSSHH HSSSSSSH GWEGGWEG HSSNNSSH HSSMMSSH HHSSSSHH' },
    { skin: '#5e3a28', hair: '#e9e4da', face: 'SHHHHHHS HHHHHHHH HSSSSSSH SSSSSSSS SWESSWES SSSNNSSS SBMMMMBS SBBBBBBS' },
  ];
  const SHIRTS = ['#2f8f9d', '#7b4bb3', '#4d9a45', '#3f62b8', '#c2517f', '#b5892f'];
  const PANTS = ['#36408a', '#3b3b46', '#5b4330', '#2f4d63', '#4a3569', '#3a4a35'];
  // Friendly cartoon versions of well-known tech leaders. T is the beard and eyebrow colour.
  const CAST = [
    { name: 'Mark', skin: '#f1c9a5', hair: '#6b4024', shirt: '#8d9299', pants: '#3f5478', face: 'HHHHHHHH HHHHHHHH HSHSHSHH SSSSSSSS SWESSWES SSSNNSSS SSMMMMSS SSSSSSSS' },
    { name: 'Elon', skin: '#ecc19c', hair: '#3b2a20', shirt: '#40434c', pants: '#2f323a', face: 'HHHHHHHH HHHHHHHS HHSSSSSS STTSSTTS SWESSWES SSSNNSSS SSSMMMMS SSSSSSSS' },
    { name: 'Bill', skin: '#f3cfb0', hair: '#aaa39a', shirt: '#4a74b4', pants: '#6d6250', face: 'HHHHHHHH HHHHHHHH HHSSSSSH SSSSSSSS GWEGGWEG SSSNNSSS SSMMMMSS SSSSSSSS' },
    { name: 'Jeff', skin: '#e9b892', hair: '#e9b892', beard: '#6b4a35', shirt: '#2f5d8c', pants: '#33363f', face: 'SSSSSSSS SSSSSSSS SSSSSSSS STTSSTTS SWESSWES SSSNNSSS SMMMMMMS SSSSSSSS' },
    { name: 'Jensen', skin: '#e0ae80', hair: '#dcdce0', beard: '#8b8b92', shirt: '#33353d', pants: '#25272d', face: 'HHHHHHHH HHHHHHHH HHSSSSHH SSSSSSSS GWEGGWEG SSSNNSSS SSMMMMSS SSSSSSSS' },
    { name: 'Steve', skin: '#eec4a0', hair: '#77726c', beard: '#8e8982', shirt: '#2b2d33', pants: '#4a6690', face: 'SHHHHHHS HHSSSSHH HSSSSSSH SSSSSSSS GWEGGWEG SSSNNSSS TTMMMMTT STTTTTTS' },
    { name: 'Sheryl', skin: '#efc3a0', hair: '#3a231a', shirt: '#b8394a', pants: '#2f323a', face: 'HHHHHHHH HHHHSSHH HHSSSSSH HSSSSSSH HWESSWEH HSSNNSSH HSMMMMSH HSSSSSSH' },
    { name: 'Sundar', skin: '#b77e52', hair: '#26201d', beard: '#4a4440', shirt: '#3f7a62', pants: '#33415c', face: 'HHHHHHHH HHHHHHHH HSSSSSSH SSSSSSSS GWEGGWEG SSSNNSSS TTMMMMTT TTTTTTTT' },
    { name: 'Larry', skin: '#d9a47c', hair: '#5a3a26', beard: '#6b4a35', shirt: '#7a3344', pants: '#2b2d33', face: 'HHHHHHHH HHHHHHHH HHSSSSHH STTSSTTS SWESSWES SSTNNTSS SSTMMTSS SSTTTTSS' },
    { name: 'Melinda', skin: '#f2caa8', hair: '#8a5230', shirt: '#7b4bb3', pants: '#38405c', face: 'HHHHHHHH HHHHHHHH HHHSSSSH HSSSSSSH HWESSWEH HSSNNSSH HSSMMSSH HHSSSSHH' },
    { name: 'Satya', skin: '#b27a50', hair: '#b27a50', beard: '#8b8580', shirt: '#3a6ea5', pants: '#2f323a', face: 'SSSSSSSS SSSSSSSS SSSSSSSS SSSSSSSS GWEGGWEG SSSNNSSS STMMMMTS SSTTTTSS' },
    { name: 'Jack', skin: '#e8bd98', hair: '#4a3426', cap: '#4b5563', shirt: '#6b7280', pants: '#2b2d33', face: 'CCCCCCCC CCCCCCCC CCCCCCCC SSSSSSSS SWESSWES SSSNNSSS TTMMMMTT TTTTTTTT' },
  ];
  // look: 1 for the first agent, 2 for the next. After everyone is used: "Mark 2".
  window.castName = (look) => { const i = look - 1, round = Math.floor(i / CAST.length); return CAST[i % CAST.length].name + (round ? ` ${round + 1}` : ''); };
  const WOOD = '#a9774a', DARKWOOD = '#7f5633', CLAY = '#d97757';

  function face(look, x, y, size, asleep) {
    const c = size / 8, g = el('g', { 'shape-rendering': 'crispEdges' });
    const colors = { H: look.hair, S: look.skin, W: '#ffffff', E: '#2c3566', B: look.hair, T: look.beard || look.hair, C: look.cap, G: '#22262e', M: '#7c3a35' };
    look.face.split(' ').forEach((row, r) => [...row].forEach((p, k) => {
      const eye = p === 'W' || p === 'E', px = { x: x + k * c, y: y + r * c, width: c + 0.05, height: c + 0.05 };
      g.append(el('rect', { ...px, fill: colors[p] || look.skin }));
      if (p === 'N') g.append(el('rect', { ...px, class: 'dim' }));
      if (eye && asleep) g.append(el('rect', { ...px, fill: look.skin }), el('rect', { ...px, y: px.y + c * 0.6, height: c * 0.4, fill: '#2a2020' }));
    }));
    return g;
  }

  // Where the near arm goes: on the keyboard, up in the air, or at rest.
  const pose = (state) => (state === 'working' || state === 'trouble' ? 'keys' : state === 'attention' || state === 'done' ? 'up' : 'rest');

  function person(state, n, style) {
    const look = style === 'famous' && n ? CAST[(n - 1) % CAST.length] : LOOKS[n % LOOKS.length], p = pose(state);
    const shirt = look.shirt || SHIRTS[n % SHIRTS.length], pants = look.pants || PANTS[n % PANTS.length];
    const arm = p === 'keys' ? [block(38, 42, 15, 6, 3, shirt), block(53, 42, 5.5, 6, 3, look.skin)] : p === 'up' ? [block(41, 27, 6, 14, 3, shirt), block(41, 21, 6, 6, 3, look.skin)] : [block(39, 40, 6, 12, 3, shirt), block(39, 52, 6, 6, 3, look.skin)];
    return [
      block(14, 40, 6, 12, 3, shirt), block(14, 52, 6, 6, 3, look.skin),
      block(21, 58, 8, 13, 3, pants), block(30, 58, 8, 13, 3, pants), block(21, 71, 8, 4, 3, '#2c2c30'), block(30, 71, 8, 4, 3, '#2c2c30'),
      block(20.5, 39, 18, 19, 4, shirt),
      el('g', { class: 'head' }, block(17, 13, 25, 25, 5, look.cap || look.hair), face(look, 17, 13, 25, state === 'stopped')),
      el('g', { class: 'arm' }, ...arm)];
  }

  function creature(state, color) {
    const p = pose(state), out = [];
    for (const x of [15, 22, 33, 40]) out.push(block(x, 61, 4.5, 14, 2.5, color));
    out.push(block(8, 44, 6, 8, 3, color));
    const eyes = [22, 35].map((x) => (state === 'done' ? el('path', { d: `M${x - 1} 45l3-4 3 4`, class: 'smile' }) : state === 'stopped' ? el('rect', { x: x - 0.5, y: 45, width: 5, height: 1.8, fill: '#231815' }) : el('rect', { x: x + 0.5, y: 40, width: 4, height: 8, fill: '#231815' })));
    out.push(el('g', { class: 'head' }, block(13, 32, 34, 29, 6, color), ...eyes));
    out.push(el('g', { class: 'arm' }, p === 'keys' ? block(47, 43, 11.5, 6.5, 3, color) : p === 'up' ? block(48, 26, 6.5, 13, 3, color) : block(48, 46, 6, 8, 3, color)));
    return out;
  }

  function desk(state, n, kind, style) {
    const g = el('g', { class: `desk ${state}` });
    g.append(block(3, 75, 110, 6, 7, '#6a9a4f'), el('path', { d: 'M3 77h110v4H3z', class: 'earth' }));
    if (state !== 'empty') g.append(...(kind === 'creature' ? creature(state, n === 0 ? CLAY : SHIRTS[(n - 1) % SHIRTS.length]) : person(state, n, style)));
    g.append(block(62, 55, 5, 20, 3, DARKWOOD), block(103, 55, 5, 20, 3, DARKWOOD), block(58, 51, 52, 5, 6, WOOD));
    g.append(block(60, 48.4, 15, 2.6, 3, '#59606b'));
    g.append(block(90, 41, 5, 9, 2, '#474d57'), block(77, 17, 31, 24, 4, '#474d57'), el('rect', { x: 79.5, y: 19.5, width: 26, height: 19, class: `glass ${state}` }));
    if (state === 'done') g.append(el('path', { d: 'M86 29h3v3h3v-3h3v-3h3v-3h3v3h-3v3h-3v3h-3v3h-3v-3h-3z', class: 'tick' }));
    else if (state === 'trouble') g.append(el('path', { d: 'M87 23h3v3h3v3h-3v-3h-3zM98 23h-3v3h-3v3h3v-3h3zM91 27.5h3.4v3.4H91zM87 35.4h3v-3h3v-3h-3v3h-3zM98 35.4h-3v-3h-3v-3h3v3h3z', class: 'tick' }));
    else if (state !== 'stopped' && state !== 'empty') [[14, 82], [18, 85], [10, 85], [16, 82]].forEach(([w, x], i) => g.append(el('rect', { x, y: 22 + i * 4, width: w, height: 2, class: 'code', style: `animation-delay:${i * -0.45}s` })));
    if (state === 'waiting') g.append(block(68, 44, 5, 6, 2, '#f1ede4'));
    const mark = { attention: '?', trouble: '!', stopped: 'z' }[state];
    if (mark) g.append(el('path', { d: 'M54 2h14v13h-8l-4 4v-4h-2z', class: 'bubble' }), el('text', { x: 61, y: 12.5, class: 'sign' }, mark));
    return g;
  }

  const WORDS = { working: 'working', done: 'finished', waiting: 'waiting for you', attention: 'needs a look', trouble: 'failing', stopped: 'stopped' };
  let last = '';
  // agents: [{ id, name, task, state, label, doing, look }], the first one is Claude itself
  window.drawOffice = (svg, agents, selected, onPick, style = 'blocks') => {
    const sig = JSON.stringify([agents, selected, style]);
    if (sig === last) return;
    last = sig;
    const out = [], big = 1.3, top = 126 * big;
    const rowH = style === 'famous' ? 133 : 121;
    const place = (a, n, x, y, scale) => {
      const extra = a.task ? 12 : 0;
      const w = 126 * scale, mid = x + w / 2, base = y + 86 * scale;
      const kind = style === 'creatures' || (n === 0 && style !== 'people') ? 'creature' : 'person';
      const g = el('g', { class: `node st-${a.state}${a.id === selected ? ' sel' : ''}`, tabindex: 0, role: 'button', 'aria-label': `${a.name}${a.task ? `, ${a.task}` : ''}: ${a.label}` },
        el('title', {}, `${a.name}${a.task ? `, ${a.task}` : ''}: ${a.doing || a.label}`),
        el('rect', { x: x + 1, y: y - 1, width: w - 2, height: 86 * scale + 29 + extra, rx: 6, class: 'spot' }),
        el('g', { transform: `translate(${x + 2} ${y + 3}) scale(${scale})` }, desk(a.state, n, kind, style)),
        el('text', { x: mid, y: base + 11, class: 'name' }, cut(a.name, 20)),
        a.task && el('text', { x: mid, y: base + 23, class: 'task' }, cut(a.task, 21)),
        el('text', { x: mid, y: base + 23 + extra, class: 'sub' }, cut(a.doing || WORDS[a.state], (22 * scale) | 0)));
      g.onclick = () => onPick(a.id);
      g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(a.id); } };
      return g;
    };
    const subs = agents.slice(1);
    if (!agents.length) out.push(el('g', { transform: `translate(${(380 - top) / 2} 8) scale(${big})` }, desk('empty', 0)), el('text', { x: 190, y: 134, class: 'name' }, 'Start Claude to see it at work'));
    else out.push(place(agents[0], 0, (380 - top) / 2, 5, big));
    subs.forEach((a, i) => {
      const row = Math.floor(i / 3), inRow = Math.min(3, subs.length - row * 3);
      out.push(place(a, a.look, (380 - inRow * 126) / 2 + (i % 3) * 126, 152 + row * rowH, 1));
    });
    svg.setAttribute('viewBox', `0 0 380 ${150 + Math.ceil(subs.length / 3) * rowH}`);
    svg.replaceChildren(...out);
  };
})();
