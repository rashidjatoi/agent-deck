'use strict';
const fsp = require('fs').promises;
const path = require('path');
const { execFile } = require('child_process');

const SKIP = new Set(['node_modules', '.git', '.dart_tool', 'build', 'dist', '.gradle', '.next', 'Pods', '.venv', '__pycache__', 'coverage']);
const MAX_FILE = 5 * 1024 * 1024;
const RISKY = /reset|seed|drop|delete|destroy|force|clean|prune|deploy|publish|migrate|down\b/i;

class Workspace {
  constructor(root) { this.root = path.resolve(root); }

  // Every path from the window must stay inside the open folder, links included.
  async safe(rel) {
    const full = path.resolve(this.root, rel || '.');
    const within = (base, p) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r)); };
    if (!within(this.root, full)) throw new Error('That path is outside the open folder');
    const realRoot = await fsp.realpath(this.root);
    let probe = full;
    for (;;) {
      try { if (!within(realRoot, await fsp.realpath(probe))) throw new Error('That path links outside the open folder'); break; }
      catch (e) { if (e.code !== 'ENOENT') throw e; const up = path.dirname(probe); if (up === probe) throw e; probe = up; }
    }
    return full;
  }

  async list(rel) {
    const dir = await this.safe(rel);
    const items = await fsp.readdir(dir, { withFileTypes: true });
    return items
      .map((d) => ({ name: d.name, dir: d.isDirectory(), rel: path.relative(this.root, path.join(dir, d.name)) }))
      .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
  }

  async read(rel) {
    const file = await this.safe(rel);
    const st = await fsp.stat(file);
    if (st.size > MAX_FILE) throw new Error('This file is over 5 MB, too large for the editor');
    const buf = await fsp.readFile(file);
    if (buf.subarray(0, 8000).includes(0)) throw new Error('This is a binary file, so it cannot be edited as text');
    return { text: buf.toString('utf8'), mtime: st.mtimeMs };
  }

  async write(rel, text, mtime) {
    const file = await this.safe(rel);
    if (mtime) {
      const st = await fsp.stat(file).catch(() => null);
      if (st && Math.abs(st.mtimeMs - mtime) > 1) return { conflict: true };
    }
    await fsp.writeFile(file, text, 'utf8');
    return { mtime: (await fsp.stat(file)).mtimeMs };
  }

  async create(rel, dir) {
    const p = await this.safe(rel);
    if (dir) await fsp.mkdir(p);
    else { await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, '', { flag: 'wx' }); }
  }

  async files(limit = 20000) {
    const out = [];
    const stack = [this.root];
    while (stack.length && out.length < limit) {
      const dir = stack.pop();
      for (const d of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(dir, d.name);
        if (d.isDirectory()) { if (!SKIP.has(d.name)) stack.push(full); } else if (d.isFile()) out.push(path.relative(this.root, full));
      }
    }
    return out;
  }

  async search(query, limit = 300) {
    const q = query.toLowerCase();
    const hits = [];
    if (!q) return hits;
    const files = (await this.files()).filter((f) => !/\.(png|jpe?g|gif|webp|ico|pdf|zip|mp4|mov|woff2?|ttf|exe|dll|jar|lock)$/i.test(f));
    let next = 0;
    const work = async () => {
      while (next < files.length && hits.length < limit) {
        const rel = files[next++];
        try {
          const full = path.join(this.root, rel);
          if ((await fsp.stat(full)).size > 1024 * 1024) continue;
          const text = await fsp.readFile(full, 'utf8');
          if (!text.toLowerCase().includes(q)) continue;
          const lines = text.split('\n');
          for (let i = 0; i < lines.length && hits.length < limit; i++) {
            const col = lines[i].toLowerCase().indexOf(q);
            if (col >= 0) hits.push({ rel, line: i + 1, col: col + 1, text: lines[i].trim().slice(0, 200) });
          }
        } catch { /* unreadable */ }
      }
    };
    await Promise.all(Array.from({ length: 8 }, work));
    return hits.sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line);
  }

  git(args, env) {
    const odd = this.root.split(path.sep).find((p) => /[ .]$/.test(p));
    if (odd) return Promise.reject(new Error(`Git cannot work here: the folder name "${odd}" ends with a space or a dot. Rename that folder without it, then open this folder again.`));
    return new Promise((resolve, reject) => {
      execFile('git', args, { cwd: this.root, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out, stderr) => {
        if (err) reject(new Error(String(stderr || err.message).trim())); else resolve(out);
      });
    });
  }

  async gitStatus(env) {
    const out = await this.git(['status', '--porcelain=v1', '-z', '--branch'], env);
    const parts = out.split('\0');
    const res = { branch: '', files: [] };
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p) continue;
      if (p.startsWith('## ')) { res.branch = p.slice(3).replace(/^No commits yet on /, '').split('...')[0]; continue; }
      const x = p[0], y = p[1];
      res.files.push({ x, y, path: p.slice(3) });
      if (x === 'R' || x === 'C') i++;
    }
    return res;
  }

  // The git top folder can sit above the open one; status paths are relative to it.
  async gitTop(env) { return path.resolve((await this.git(['rev-parse', '--show-toplevel'], env)).replace(/\r?\n$/, '')); }

  async gitDiff(p, env) {
    const spec = `:(top,literal)${p}`;
    const cached = await this.git(['diff', '--no-ext-diff', '--cached', '--', spec], env);
    const work = await this.git(['diff', '--no-ext-diff', '--', spec], env);
    return (cached ? `# Staged\n${cached}\n` : '') + (work ? `# Not staged\n${work}` : '');
  }

  stage(p, env) { return this.git(['add', '--', `:(top,literal)${p}`], env); }
  async unstage(p, env) {
    const hasHead = await this.git(['rev-parse', '--verify', 'HEAD'], env).then(() => true, () => false);
    return hasHead ? this.git(['reset', '-q', 'HEAD', '--', `:(top,literal)${p}`], env) : this.git(['rm', '--cached', '-q', '--', `:(top,literal)${p}`], env);
  }

  // One-click commands found in this project: npm scripts, Flutter apps, compose files.
  async projectCommands() {
    const dirs = ['.'];
    for (const d of await fsp.readdir(this.root, { withFileTypes: true }).catch(() => [])) {
      if (d.isDirectory() && !SKIP.has(d.name) && !d.name.startsWith('.')) dirs.push(d.name);
    }
    const out = [];
    for (const dir of dirs) {
      const where = dir === '.' ? '' : dir;
      const names = await fsp.readdir(path.join(this.root, dir)).catch(() => []);
      if (names.includes('package.json')) {
        try {
          const pkg = JSON.parse(await fsp.readFile(path.join(this.root, dir, 'package.json'), 'utf8'));
          for (const [name, body] of Object.entries(pkg.scripts || {})) {
            if (!/^[\w:.-]+$/.test(name)) continue;
            out.push({ label: `npm run ${name}`, cmd: `npm run ${name}`, note: String(body), cwd: where, risky: RISKY.test(name) || RISKY.test(String(body)) });
          }
        } catch { /* invalid package.json */ }
      }
      if (names.includes('pubspec.yaml')) out.push({ label: 'flutter run', cmd: 'flutter run', note: 'Start this Flutter app', cwd: where });
      for (const n of names) {
        if (/^(docker-)?compose[\w.-]*\.ya?ml$/.test(n)) out.push({ label: `Start ${n}`, cmd: `docker compose -f ${n} up -d`, note: 'Start these containers', cwd: where });
      }
    }
    return out;
  }
}

module.exports = { Workspace, RISKY };
