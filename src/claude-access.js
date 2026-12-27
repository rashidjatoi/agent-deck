'use strict';
// What Claude is connected to and allowed to do. Read-only.
// Addresses are cut down to the site name, and keys, headers and variables are never read out.
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');

const label = (x) => (typeof x === 'string' ? x : (x && (x.name || x.id)) || '');

// Collected from one chat's log.
class AccessLog {
  constructor() { this.tools = new Set(); this.skills = new Set(); this.agents = new Set(); this.named = new Set(); this.failed = []; this.pending = []; this.mode = ''; this.folders = []; }
  add(rec) {
    if (rec.type === 'permission-mode' && rec.permissionMode) this.mode = rec.permissionMode;
    if (rec.type === 'api-request-shape') for (const t of rec.shape?.tools || []) if (t.name) this.tools.add(t.name);
    if (rec.type !== 'attachment' || !rec.attachment) return;
    const a = rec.attachment, list = (v) => (Array.isArray(v) ? v : []);
    if (a.type === 'deferred_tools_delta') {
      list(a.addedNames).forEach((n) => this.tools.add(n));
      list(a.removedNames).forEach((n) => this.tools.delete(n));
      this.failed = list(a.failedMcpServers).map(label); this.pending = list(a.pendingMcpServers).map(label);
    } else if (a.type === 'mcp_instructions_delta') {
      list(a.addedNames).forEach((n) => this.named.add(n)); list(a.removedNames).forEach((n) => this.named.delete(n));
    } else if (a.type === 'skill_listing') list(a.names).forEach((n) => this.skills.add(n));
    else if (a.type === 'agent_listing_delta') {
      list(a.addedTypes).forEach((n) => this.agents.add(n)); list(a.removedTypes).forEach((n) => this.agents.delete(n));
    } else if (a.type === 'environment' && a.snapshot) this.folders = [a.snapshot.workingDirectory, ...list(a.snapshot.additionalWorkingDirectories)].filter((x) => typeof x === 'string');
  }

  // used: Map of tool name to how often this chat used it
  summary(used = new Map()) {
    const servers = new Map(), builtin = [];
    const get = (id) => { if (!servers.has(id)) servers.set(id, { id, name: friendly(id), tools: [], used: 0, state: 'ready' }); return servers.get(id); };
    for (const t of new Set([...this.tools, ...used.keys()])) {
      const m = /^mcp__(.+?)__(.+)$/.exec(t);
      if (!m) { if (t !== 'DeferredToolPlaceholder') builtin.push({ name: t, used: used.get(t) || 0 }); continue; }
      const s = get(m[1]);
      s.tools.push({ name: m[2], used: used.get(t) || 0 }); s.used += used.get(t) || 0;
    }
    for (const n of this.named) get(key(n));
    for (const s of servers.values()) if (s.tools.length && s.tools.every((t) => /authenticat/i.test(t.name))) s.state = 'signin';
    for (const n of this.pending) if (n) get(key(n)).state = 'connecting';
    for (const n of this.failed) if (n) get(key(n)).state = 'failed';
    const byName = (a, b) => a.name.localeCompare(b.name);
    return { servers: [...servers.values()].sort((a, b) => b.used - a.used || byName(a, b)), builtin: builtin.sort((a, b) => b.used - a.used || byName(a, b)), skills: [...this.skills].sort(), agents: [...this.agents].sort(), mode: this.mode, folders: this.folders };
  }
}
const key = (n) => n.replace(/[^\w-]/g, '_');
const friendly = (id) => id.replace(/^(claude_ai_|plugin_)/, '').replace(/_/g, ' ').trim();

const json = async (p) => { try { return JSON.parse(await fsp.readFile(p, 'utf8')); } catch { return null; } };
const names = async (dir, md) => (await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])).filter((d) => (md ? d.name.endsWith('.md') : d.isDirectory() || d.isSymbolicLink())).map((d) => d.name.replace(/\.md$/, ''));
function server(name, c, from) {
  let where = 'program on this PC';
  if (c && c.url) { try { where = new URL(c.url).hostname; } catch { where = 'web service'; } }
  return { id: key(name), name, where, from };
}

// Collected from Claude's settings files for this folder.
async function readConfig(root, home = os.homedir()) {
  const cl = path.join(home, '.claude');
  const main = (await json(path.join(home, '.claude.json'))) || {};
  const out = { servers: [], rules: { allow: [], ask: [], deny: [] }, folders: [], defaultMode: '', hooks: [], plugins: [], memory: [], agents: [], skills: [], commands: [] };
  const addServers = (o, from) => { for (const [n, c] of Object.entries(o || {})) out.servers.push(server(n, c, from)); };
  addServers(main.mcpServers, 'all folders');
  const norm = (p) => path.resolve(p).toLowerCase();
  if (root) {
    for (const [p, v] of Object.entries(main.projects || {})) if (norm(p) === norm(root)) addServers(v.mcpServers, 'this folder');
    addServers((await json(path.join(root, '.mcp.json')))?.mcpServers, 'shared with this project');
  }
  const files = [[path.join(cl, 'settings.json'), 'all folders']];
  if (root && norm(root) !== norm(home)) files.push([path.join(root, '.claude', 'settings.json'), 'this project'], [path.join(root, '.claude', 'settings.local.json'), 'this project, only you']);
  for (const [f, from] of files) {
    const s = await json(f);
    if (!s) continue;
    for (const k of ['allow', 'ask', 'deny']) for (const rule of Array.isArray(s.permissions?.[k]) ? s.permissions[k] : []) out.rules[k].push({ rule: String(rule), from });
    if (Array.isArray(s.permissions?.additionalDirectories)) out.folders.push(...s.permissions.additionalDirectories.map(String));
    if (s.permissions?.defaultMode) out.defaultMode = String(s.permissions.defaultMode);
    for (const [ev, h] of Object.entries(s.hooks || {})) out.hooks.push({ event: ev, count: Array.isArray(h) ? h.length : 1, from });
    for (const [p, on] of Object.entries(s.enabledPlugins || {})) if (on) out.plugins.push(p);
  }
  for (const [f, from] of [[path.join(cl, 'CLAUDE.md'), 'all folders'], ...(root ? [[path.join(root, 'CLAUDE.md'), 'this project'], [path.join(root, 'CLAUDE.local.md'), 'this project, only you']] : [])]) {
    if (await fsp.stat(f).then((s) => s.isFile(), () => false)) out.memory.push({ name: path.basename(f), from });
  }
  for (const d of [cl, ...(root && norm(root) !== norm(home) ? [path.join(root, '.claude')] : [])]) {
    out.agents.push(...await names(path.join(d, 'agents'), true));
    out.skills.push(...await names(path.join(d, 'skills'), false));
    out.commands.push(...await names(path.join(d, 'commands'), true));
  }
  return out;
}

module.exports = { AccessLog, readConfig };
