'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { AgentTrack, LineBuffer, contentText } = require('./session-model');
const { AccessLog } = require('./claude-access');

const MAX_INITIAL = 40 * 1024 * 1024;

async function readRange(file, start, end) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(end - start);
    let got = 0;
    while (got < buf.length) {
      const { bytesRead } = await fh.read(buf, got, buf.length - got, start + got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    return buf.subarray(0, got);
  } finally { await fh.close(); }
}

class Tail {
  constructor(file, onRecord) { this.file = file; this.onRecord = onRecord; this.pos = -1; this.lines = new LineBuffer(); }
  async poll() {
    const { size } = await fsp.stat(this.file);
    if (this.pos < 0) this.pos = Math.max(0, size - MAX_INITIAL);
    if (size < this.pos) { this.pos = 0; this.lines = new LineBuffer(); }
    if (size === this.pos) return false;
    const chunk = await readRange(this.file, this.pos, size);
    this.pos += chunk.length;
    for (const line of this.lines.feed(chunk)) {
      try { this.onRecord(JSON.parse(line)); } catch { /* partial or unknown line */ }
    }
    return true;
  }
}

class ClaudeWatcher {
  constructor(onUpdate, root = path.join(os.homedir(), '.claude', 'projects')) {
    this.root = root;
    this.onUpdate = onUpdate;
    this.heads = new Map();
    this.session = null;
    this.timer = null;
    this.busy = false;
    this.lastSent = 0;
  }

  // cwd and title sit near the start / end of a log, so only read those parts.
  async describe(file, st) {
    const cached = this.heads.get(file);
    if (cached && cached.mtime === st.mtimeMs) return cached;
    const info = { mtime: st.mtimeMs, cwd: cached?.cwd || '', title: cached?.title || '', first: cached?.first || '' };
    const scan = (buf) => {
      for (const line of buf.toString('utf8').split('\n')) {
        let r; try { r = JSON.parse(line); } catch { continue; }
        if (!info.cwd && r.cwd) info.cwd = r.cwd;
        if (r.type === 'ai-title' && r.aiTitle) info.title = r.aiTitle;
        if (!info.first && r.type === 'user' && !r.isMeta) info.first = contentText(r.message?.content).trim().slice(0, 90);
      }
    };
    if (!info.cwd || !info.first) scan(await readRange(file, 0, Math.min(st.size, 512 * 1024)));
    scan(await readRange(file, Math.max(0, st.size - 128 * 1024), st.size));
    this.heads.set(file, info);
    return info;
  }

  async sessions(limit = 60) {
    let dirs;
    try { dirs = await fsp.readdir(this.root, { withFileTypes: true }); } catch { return []; }
    const found = [];
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const dir = path.join(this.root, d.name);
      for (const f of await fsp.readdir(dir).catch(() => [])) {
        if (!f.endsWith('.jsonl') || f.startsWith('agent-')) continue;
        const file = path.join(dir, f);
        try { found.push({ file, st: await fsp.stat(file) }); } catch { /* removed */ }
      }
    }
    found.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
    const out = [];
    for (const { file, st } of found.slice(0, limit)) {
      try {
        const i = await this.describe(file, st);
        out.push({ id: path.basename(file, '.jsonl'), project: path.basename(path.dirname(file)), cwd: i.cwd, title: i.title || i.first || 'New session', mtime: st.mtimeMs });
      } catch { /* removed */ }
    }
    return out;
  }

  async select(project, id) {
    clearInterval(this.timer);
    this.timer = null;
    // Names come from the window, so make sure they stay inside Claude's folder.
    if (!/^[\w.-]+$/.test(id) || !/^[^\\/:]+$/.test(project) || project.startsWith('..')) throw new Error('Bad session id');
    const dir = path.join(this.root, project);
    const s = { id, project, dir, tracks: new Map(), tails: new Map(), access: new AccessLog() };
    const main = new AgentTrack('main', 'Claude', true);
    s.tracks.set('main', main);
    s.tails.set('main', new Tail(path.join(dir, `${id}.jsonl`), (rec) => {
      s.access.add(rec);
      if (rec.isSidechain) {
        const key = rec.agentId || 'inline';
        if (!s.tails.has(key)) this.track(s, key).add(rec);
      } else main.add(rec);
    }));
    this.session = s;
    await this.tick(true);
    this.timer = setInterval(() => this.tick(false), 1000);
  }

  access() {
    if (!this.session) return null;
    const used = new Map();
    for (const t of this.session.tracks.values()) for (const [n, c] of t.used) used.set(n, (used.get(n) || 0) + c);
    return this.session.access.summary(used);
  }

  track(s, key, name) {
    if (!s.tracks.has(key)) s.tracks.set(key, new AgentTrack(key, name || `Agent ${s.tracks.size}`, false));
    return s.tracks.get(key);
  }

  async findAgents(s) {
    const dir = path.join(s.dir, s.id, 'subagents');
    for (const f of await fsp.readdir(dir, { recursive: true }).catch(() => [])) {
      const m = /(?:^|[\\/])agent-([^\\/]+)\.jsonl$/.exec(f);
      if (!m || s.tails.has(m[1])) continue;
      const file = path.join(dir, f);
      let name = '';
      try {
        const meta = JSON.parse(await fsp.readFile(file.replace(/\.jsonl$/, '.meta.json'), 'utf8'));
        name = meta.description || meta.name || meta.agentType || '';
      } catch { /* no details file */ }
      s.tracks.delete(m[1]);
      const t = this.track(s, m[1], name);
      s.tails.set(m[1], new Tail(file, (rec) => t.add(rec)));
    }
  }

  async tick(force) {
    if (this.busy && !force) return;
    this.busy = true;
    const s = this.session;
    try {
      await this.findAgents(s);
      let changed = false;
      for (const tail of s.tails.values()) {
        try { changed = (await tail.poll()) || changed; } catch { /* not written yet */ }
      }
      if (s !== this.session) return;
      const now = Date.now();
      // Resend sometimes even when quiet, so time-based health stays right.
      if (changed || force || now - this.lastSent > 10000) {
        this.lastSent = now;
        this.onUpdate({ id: s.id, project: s.project, agents: [...s.tracks.values()].map((t) => t.snapshot(now)) });
      }
    } finally { this.busy = false; }
  }

  stop() { clearInterval(this.timer); }
}

module.exports = { ClaudeWatcher, Tail };
