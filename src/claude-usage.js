'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

// "Current session: 11% used · 3h 13m of 5h · resets Dec 25, 9:40pm (Europe/Berlin)"
function parseLimits(text) {
  return String(text).split('\n').map((l) => /^(.+?):\s*(\d+(?:\.\d+)?)% used\b(.*)$/.exec(l.trim())).filter(Boolean)
    .map((m) => ({ name: m[1], percent: Number(m[2]), resets: (/resets\s+(.+)$/.exec(m[3]) || [])[1] || '' }));
}

// Asks Claude Code itself, through its own /usage command. That command sends nothing to a model.
function planLimits(env, exe = path.join(os.homedir(), '.local', 'bin', 'claude.exe')) {
  return new Promise((resolve) => {
    const args = ['-p', '/usage', '--model', 'haiku', '--no-session-persistence', '--output-format', 'json'];
    const child = execFile(fs.existsSync(exe) ? exe : 'claude.exe', args, { cwd: os.tmpdir(), env, windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (_err, out) => {
      let r = null;
      try { r = JSON.parse(out); } catch { /* not signed in, offline or an older version */ }
      const limits = r && r.local_command === 'usage' ? parseLimits(r.result) : [];
      resolve({ limits, at: Date.now(), problem: limits.length ? '' : 'Claude did not report any plan limits. Type /usage in Claude to check.' });
    });
    child.stdin?.end();
  });
}

const dayOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Adds up the tokens in every chat log on this PC, including agents.
class TokenHistory {
  constructor(root = path.join(os.homedir(), '.claude', 'projects')) { this.root = root; this.files = new Map(); }

  async scan(file, st) {
    const old = this.files.get(file);
    if (old && old.size === st.size && old.mtime === st.mtimeMs) return;
    // Logs only grow, so carry on from the last full line.
    const from = old && st.size > old.size ? old.pos : 0;
    const rec = { size: st.size, mtime: st.mtimeMs, pos: from, msgs: from ? old.msgs : new Map() };
    let rest = Buffer.alloc(0);
    if (st.size > from) {
      for await (const chunk of fs.createReadStream(file, { start: from, end: st.size - 1 })) {
        const buf = rest.length ? Buffer.concat([rest, chunk]) : chunk;
        const end = buf.lastIndexOf(10);
        if (end < 0) { rest = buf; continue; }
        for (const line of buf.toString('utf8', 0, end).split('\n')) {
          if (!line.includes('"usage"')) continue;
          let r; try { r = JSON.parse(line); } catch { continue; }
          const u = r.type === 'assistant' && r.message?.usage, model = r.message?.model;
          if (!u || !r.message.id || !model || model.startsWith('<')) continue;
          rec.msgs.set(r.message.id, { ts: Date.parse(r.timestamp) || 0, model, out: u.output_tokens || 0, in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0 });
        }
        rec.pos += end + 1;
        rest = Buffer.from(buf.subarray(end + 1));
      }
    }
    this.files.set(file, rec);
  }

  async read(days = 7, now = Date.now()) {
    const list = await fs.promises.readdir(this.root, { recursive: true }).catch(() => []);
    const first = new Date(now); first.setHours(0, 0, 0, 0); first.setDate(first.getDate() - days + 1);
    const live = new Set();
    for (const rel of list) {
      if (!rel.endsWith('.jsonl')) continue;
      const file = path.join(this.root, rel);
      try { const st = await fs.promises.stat(file); if (st.mtimeMs < first.getTime()) continue; live.add(file); await this.scan(file, st); } catch { /* removed */ }
    }
    // A continued chat can repeat old replies in a new file, so count each reply once.
    const all = new Map();
    for (const [f, r] of this.files) if (live.has(f)) for (const [id, m] of r.msgs) all.set(id, m); else this.files.delete(f);
    const out = { days: [], models: {} };
    const index = new Map();
    for (let i = 0; i < days; i++) { const d = new Date(first); d.setDate(d.getDate() + i); const row = { day: dayOf(d), out: 0, in: 0, cached: 0, replies: 0 }; index.set(row.day, row); out.days.push(row); }
    for (const m of all.values()) {
      const row = index.get(dayOf(m.ts));
      if (!row) continue;
      row.out += m.out; row.in += m.in; row.cached += m.cached; row.replies++;
      const t = (out.models[m.model] ||= { out: 0, in: 0, cached: 0, replies: 0 });
      t.out += m.out; t.in += m.in; t.cached += m.cached; t.replies++;
    }
    return out;
  }
}

module.exports = { parseLimits, planLimits, TokenHistory, dayOf };
