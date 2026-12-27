'use strict';
// Turns Claude Code's own session log (JSON lines) into something we can draw.
// Read-only: nothing here ever writes to Claude's files.

const MAX_EVENTS = 1200;
const MAX_TEXT = 6000;
const SLOW_TOOL_MS = 3 * 60 * 1000;
const QUIET_MS = 5 * 60 * 1000;

const clip = (s, n = MAX_TEXT) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters)` : s;
};

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (b && b.type === 'text' ? b.text : b && b.type === 'image' ? '[image]' : ''))
    .filter(Boolean)
    .join('\n');
}

function summarizeTool(name, input = {}) {
  const base = (p) => String(p || '').split(/[\\/]/).pop();
  if (input.description && (name === 'Bash' || name === 'PowerShell' || name === 'Agent' || name === 'Task')) return input.description;
  if (input.file_path) return base(input.file_path);
  if (input.command) return String(input.command).split('\n')[0];
  if (input.pattern) return input.pattern;
  if (input.query) return input.query;
  if (input.url) return input.url;
  if (input.skill) return input.skill;
  const first = Object.values(input).find((v) => typeof v === 'string');
  return first ? first.split('\n')[0].slice(0, 160) : '';
}

// Shows a step the way a person would read it: the command, or the lines changed.
function readableInput(name, input) {
  const mark = (s, sign) => String(s ?? '').split('\n').map((l) => sign + l).join('\n');
  if (name === 'Edit' && input.old_string !== undefined) return { text: `${input.file_path}\n${mark(input.old_string, '- ')}\n${mark(input.new_string, '+ ')}`, diff: true };
  if (name === 'Write' && input.content !== undefined) return { text: `${input.file_path}\n${mark(input.content, '+ ')}`, diff: true };
  if (typeof input.command === 'string') return { text: input.command, diff: false };
  if (typeof input.prompt === 'string') return { text: input.prompt, diff: false };
  return { text: JSON.stringify(input, null, 2), diff: false };
}

class AgentTrack {
  constructor(id, name, isMain) {
    this.id = id;
    this.name = name;
    this.isMain = isMain;
    this.kind = isMain ? 'main' : 'agent';
    this.events = [];
    this.open = new Map();
    this.usage = new Map();
    this.toolCount = 0;
    this.used = new Map();
    this.errorCount = 0;
    this.failStreak = 0;
    this.model = '';
    this.firstTs = 0;
    this.lastTs = 0;
    this.ended = false;
    this.interrupted = false;
    this.files = new Map();
    this.todos = [];
    this.seq = 0;
  }

  push(ev) {
    ev.id = `${this.id}:${this.seq++}`;
    this.events.push(ev);
    if (this.events.length > MAX_EVENTS) this.events.shift();
    return ev;
  }

  add(rec) {
    if (rec.type !== 'assistant' && rec.type !== 'user') return;
    const msg = rec.message;
    if (!msg) return;
    const ts = Date.parse(rec.timestamp) || this.lastTs;
    if (!this.firstTs) this.firstTs = ts;
    this.lastTs = Math.max(this.lastTs, ts);

    if (rec.type === 'assistant') this.addAssistant(msg, ts);
    else this.addUser(rec, msg, ts);
  }

  addAssistant(msg, ts) {
    if (msg.model && !msg.model.startsWith('<')) this.model = msg.model;
    // One reply is logged as several lines that repeat the same usage: keep one per id.
    if (msg.id && msg.usage) this.usage.set(msg.id, msg.usage);
    this.interrupted = false;
    for (const b of Array.isArray(msg.content) ? msg.content : []) {
      if (b.type === 'text' && b.text && b.text.trim()) {
        this.push({ kind: 'text', ts, text: clip(b.text) });
      } else if (b.type === 'thinking' && b.thinking && b.thinking.trim()) {
        this.push({ kind: 'thinking', ts, text: clip(b.thinking) });
      } else if (b.type === 'tool_use') {
        const input = b.input || {};
        this.toolCount++;
        this.used.set(b.name, (this.used.get(b.name) || 0) + 1);
        const shown = readableInput(b.name, input);
        const ev = this.push({
          kind: 'tool', ts, name: b.name, summary: clip(summarizeTool(b.name, input), 200),
          input: clip(shown.text), diff: shown.diff, status: 'running', result: '', ms: 0,
        });
        this.open.set(b.id, ev);
        if (/^(Edit|Write|NotebookEdit|MultiEdit)$/.test(b.name)) {
          ev.file = input.file_path || input.notebook_path || '';
        }
        if (b.name === 'TodoWrite' && Array.isArray(input.todos)) {
          this.todos = input.todos.map((t) => ({ text: String(t.content || ''), status: String(t.status || 'pending') }));
        }
      }
    }
    this.ended = msg.stop_reason === 'end_turn' || msg.stop_reason === 'stop_sequence';
  }

  addUser(rec, msg, ts) {
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    let sawResult = false;
    for (const b of blocks) {
      if (b.type !== 'tool_result') continue;
      sawResult = true;
      const ev = this.open.get(b.tool_use_id);
      if (!ev) continue;
      this.open.delete(b.tool_use_id);
      ev.ms = Math.max(0, ts - ev.ts);
      ev.result = clip(contentText(b.content));
      ev.status = b.is_error ? 'error' : 'ok';
      if (b.is_error) { this.errorCount++; this.failStreak++; } else {
        this.failStreak = 0;
        if (ev.file) this.files.set(ev.file, (this.files.get(ev.file) || 0) + 1);
      }
    }
    if (sawResult) { this.ended = false; return; }
    if (rec.isMeta) return;
    const text = contentText(msg.content).trim();
    if (!text) return;
    if (text.startsWith('[Request interrupted')) {
      this.interrupted = true;
      this.ended = true;
      for (const ev of this.open.values()) ev.status = 'stopped';
      this.open.clear();
      this.push({ kind: 'notice', ts, text: 'Stopped by you' });
      return;
    }
    const notice = /^(<task-notification|\[SYSTEM NOTIFICATION|<local-command|<command-)/.test(text);
    this.push({ kind: notice ? 'notice' : 'prompt', ts, text: clip(text) });
    if (!/^<(local-command|command-)/.test(text)) this.ended = false;
  }

  tokens() {
    const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    for (const u of this.usage.values()) {
      t.input += u.input_tokens || 0;
      t.output += u.output_tokens || 0;
      t.cacheRead += u.cache_read_input_tokens || 0;
      t.cacheWrite += u.cache_creation_input_tokens || 0;
    }
    return t;
  }

  // Plain-language health. These are signs from the log, not proof the work is right.
  health(now = Date.now()) {
    const running = [...this.open.values()];
    const oldest = running.length ? Math.min(...running.map((e) => e.ts)) : 0;
    if (this.interrupted) return { state: 'stopped', label: 'Stopped by you' };
    if (this.failStreak >= 3) return { state: 'trouble', label: `${this.failStreak} steps failed in a row` };
    if (running.length) {
      if (now - oldest > SLOW_TOOL_MS) return { state: 'attention', label: 'No result for over 3 minutes: slow, or waiting for your approval' };
      return { state: 'working', label: `Using ${running[running.length - 1].name}` };
    }
    if (this.ended) return this.isMain ? { state: 'waiting', label: 'Waiting for you' } : { state: 'done', label: 'Finished' };
    if (!this.lastTs) return { state: 'waiting', label: 'Not started' };
    if (now - this.lastTs > QUIET_MS) return { state: 'stopped', label: 'No activity for over 5 minutes' };
    return { state: 'working', label: 'Thinking' };
  }

  snapshot(now) {
    return {
      id: this.id, name: this.name, kind: this.kind, model: this.model,
      health: this.health(now), toolCount: this.toolCount, errorCount: this.errorCount,
      tokens: this.tokens(), firstTs: this.firstTs, lastTs: this.lastTs,
      files: [...this.files].map(([path, edits]) => ({ path, edits })), todos: this.todos,
      events: this.events.slice(-300),
    };
  }
}

// Splits a growing byte stream into complete lines, safe across UTF-8 boundaries.
class LineBuffer {
  constructor() { this.rest = Buffer.alloc(0); }
  feed(chunk) {
    const buf = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    const end = buf.lastIndexOf(10);
    if (end < 0) { this.rest = buf; return []; }
    this.rest = Buffer.from(buf.subarray(end + 1));
    return buf.subarray(0, end).toString('utf8').split('\n').filter((l) => l.trim());
  }
}

module.exports = { AgentTrack, LineBuffer, summarizeTool, contentText };
