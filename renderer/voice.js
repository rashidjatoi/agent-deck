'use strict';
// Talking with Claude. Listening uses Claude Code's own dictation (/voice, tap mode): this
// only presses its key and watches its screen. Replies are read out by Windows voices.

// Turns a written reply into something pleasant to hear.
function speakable(md, max = 1400) {
  let t = String(md)
    .replace(/```[\s\S]*?(```|$)/g, ' There is some code on the screen. ')
    .replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/^\s*\|.*\|\s*$/gm, '\u0000').replace(/(\u0000\s*)+/g, ' There is a table on the screen. ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'a link')
    .replace(/[*_`~]{1,3}/g, '')
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, '')
    .replace(/([^\s.!?:;,])\s*\n+/g, '$1. ').replace(/\s+/g, ' ').trim();
  if (t.length > max) { const end = t.lastIndexOf('. ', max); t = `${t.slice(0, end > max / 2 ? end + 1 : max)} The rest is on the screen.`; }
  return t;
}

// Says true once, when someone has spoken and then been quiet for a while.
class SilenceDetector {
  constructor(quietMs = 2200, speechMs = 300) { this.quietMs = quietMs; this.speechMs = speechMs; this.floor = 0.01; this.spoken = 0; this.lastLoud = 0; this.last = 0; this.done = false; }
  feed(level, now) {
    const gap = this.last ? Math.min(now - this.last, 250) : 0;
    this.last = now;
    const loud = level > Math.max(0.012, this.floor * 2.5);
    if (loud) { this.spoken += gap; this.lastLoud = now; } else this.floor = this.floor * 0.95 + level * 0.05;
    if (this.done || this.spoken < this.speechMs || now - this.lastLoud < this.quietMs) return false;
    return (this.done = true);
  }
}
window.speakable = speakable;
window.SilenceDetector = SilenceDetector;

if (typeof document !== 'undefined') (() => {
  const REC = /REC\s*·\s*tap to send/i;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let recording = false, busy = false, speaking = false, talkTerm = null, stopMic = null;
  let since = Date.now(), lastSaid = '';

  const claudeTerm = () => { const c = terms.get(active); return isClaude(c) && !c.dead ? c : [...terms.values()].reverse().find((t) => isClaude(t) && !t.dead); };
  // Claude shows its recording sign in the footer, so only look at the last few lines.
  function footer(t) {
    const b = t.x.buffer.active, lines = [];
    for (let i = b.baseY + t.x.rows - 1; i >= b.baseY && lines.length < 6; i--) { const s = b.getLine(i)?.translateToString(true).trim(); if (s) lines.push(s); }
    return lines.join('\n');
  }
  const listening = (t) => !!t && !t.dead && REC.test(footer(t));
  const until = async (test, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await wait(100); } return false; };

  function draw() {
    const b = $('talkBtn');
    b.textContent = recording ? 'Stop and send' : speaking ? 'Stop reading' : 'Talk';
    b.classList.toggle('rec', recording);
    b.setAttribute('aria-pressed', String(recording));
  }
  function hush() { speechSynthesis.cancel(); speaking = false; draw(); }

  // Listens to the loudness only, on this PC, to notice when you stop talking.
  async function watchMic(t) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext(), node = ctx.createAnalyser(), data = new Float32Array(node.fftSize), quiet = new SilenceDetector();
    ctx.createMediaStreamSource(stream).connect(node);
    const timer = setInterval(() => {
      node.getFloatTimeDomainData(data);
      const level = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
      if (quiet.feed(level, Date.now()) && listening(t)) window.deck.write(t.id, ' ');
    }, 100);
    return () => { clearInterval(timer); stream.getTracks().forEach((k) => k.stop()); ctx.close(); };
  }
  const endMic = () => { stopMic?.(); stopMic = null; };

  async function start() {
    const t = claudeTerm();
    if (!t) { if (await newTerm('claude')) toast('Claude is starting. Click Talk when you see its message box.'); return; }
    if (!settings.voiceReady) {
      if (!(await ask({ title: 'Turn on voice?', text: 'This runs "/voice tap" in Claude. While you record, Claude Code sends your voice to Anthropic to turn it into text. It needs a claude.ai sign-in and does not use up your plan.', yes: 'Turn on voice' }))) return;
      activate(t.id);
      window.deck.write(t.id, '/voice tap'); await wait(200); window.deck.write(t.id, '\r'); await wait(1800);
    }
    activate(t.id);
    if (!listening(t)) window.deck.write(t.id, ' ');
    if (!(await until(() => listening(t), 5000))) {
      settings.voiceReady = false; keep('voiceReady');
      toast('Claude did not start listening. Its message box must be empty. If Claude shows a message about voice, follow that first, then click Talk again.', true);
      return;
    }
    if (!settings.voiceReady) { settings.voiceReady = true; keep('voiceReady'); }
    talkTerm = t; recording = true; draw();
    if (settings.handsFree) {
      try { const stop = await watchMic(t); if (recording) stopMic = stop; else stop(); } catch { toast('Agent Deck cannot use the microphone, so click "Stop and send" when you finish.', true); }
    }
  }
  async function talk() {
    if (busy) return;
    if (speaking) return hush();
    if (recording && listening(talkTerm)) { endMic(); window.deck.write(talkTerm.id, ' '); return; }
    busy = true;
    try { await start(); } finally { busy = false; }
  }
  // Follow what Claude's screen really says, however the recording ended.
  setInterval(() => { if (recording && !listening(talkTerm)) { recording = false; endMic(); draw(); } }, 250);

  function say(text) {
    const words = speakable(text);
    if (!words) return;
    speechSynthesis.cancel();
    const parts = words.match(/[^.!?]+[.!?]*\s*/g) || [words];
    const voice = speechSynthesis.getVoices().find((v) => v.name === settings.voiceName);
    speaking = true; draw();
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      if (voice) u.voice = voice;
      if (i === parts.length - 1) u.onend = () => { if (!speaking) return; speaking = false; draw(); if (settings.handsFree && claudeTerm() && !recording) talk(); };
      u.onerror = (e) => { if (!/interrupted|canceled/.test(e.error)) { speaking = false; draw(); } };
      speechSynthesis.speak(u);
    });
  }
  window.deck.on('claude:update', (u) => {
    if (!settings?.speak || `${u.project}|${u.id}` !== sessionKey) return;
    const a = u.agents[0];
    if (!a || a.health.state !== 'waiting') return;
    const reply = a.events.findLast((e) => e.kind === 'text');
    if (!reply || reply.ts < since || lastSaid === `${sessionKey}${reply.id}`) return;
    lastSaid = `${sessionKey}${reply.id}`;
    if (!recording) say(reply.text);
  });

  function drawPop() {
    const box = (key, label, note, after) => {
      const i = h('input', { type: 'checkbox', onchange: () => { settings[key] = i.checked; keep(key); after?.(i.checked); drawPop(); } });
      i.checked = !!settings[key];
      return h('div', {}, h('label', { class: 'check strong' }, i, label), h('p', { class: 'note' }, note));
    };
    const voices = speechSynthesis.getVoices().filter((v) => v.localService);
    const pick = h('select', { 'aria-label': 'Voice', onchange: () => { settings.voiceName = pick.value; keep('voiceName'); say('This is how I will sound.'); } }, voices.map((v) => h('option', { value: v.name }, `${v.name} (${v.lang})`)));
    if (settings.voiceName) pick.value = settings.voiceName;
    $('voicePop').replaceChildren(h('h2', {}, 'Talk with Claude'),
      h('p', { class: 'note' }, 'Click Talk and speak. Your words appear in Claude as you talk. Click again to send. Fewer than three words are typed but not sent.'),
      box('speak', 'Read replies aloud', 'Reads each finished reply in the chat you are watching.', (on) => { since = Date.now(); if (!on) hush(); }),
      box('handsFree', 'Hands-free', 'Sends when you stop talking for about 2 seconds, reads the reply, then listens again.', (on) => { if (on && !settings.speak) { settings.speak = true; since = Date.now(); keep('speak'); } if (!on) endMic(); }),
      ...(voices.length ? [h('div', { class: 'group' }, 'Voice'), pick] : [h('p', { class: 'note' }, 'Windows has no voices installed for reading aloud.')]),
      h('div', { class: 'picks' }, h('button', { onclick: () => runCommand({ label: 'Language', cmd: '/config', where: 'claude' }) }, 'Change speaking language'), h('button', { onclick: () => { settings.voiceReady = false; keep('voiceReady'); runCommand({ label: 'Voice off', cmd: '/voice off', where: 'claude' }); } }, 'Turn voice off')));
  }
  const open = (on) => { $('voicePop').hidden = !on; $('voiceBtn').setAttribute('aria-expanded', String(on)); if (on) drawPop(); };
  $('talkBtn').onclick = talk;
  $('voiceBtn').onclick = () => open($('voicePop').hidden);
  $('voicePop').onkeydown = (e) => { if (e.key === 'Escape') { open(false); $('voiceBtn').focus(); } };
  document.addEventListener('mousedown', (e) => { if (!$('voicePop').hidden && !$('voicePop').contains(e.target) && e.target !== $('voiceBtn')) open(false); });
  speechSynthesis.getVoices(); // Windows loads its list on the first ask
  window.toggleTalk = talk;
  draw();
})();
