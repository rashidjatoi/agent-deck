'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AgentTrack, LineBuffer } = require('../src/session-model');
const { ClaudeWatcher } = require('../src/claude-watcher');

const T0 = Date.parse('2026-01-01T00:00:00Z');
const at = (s) => new Date(T0 + s * 1000).toISOString();
const use = (s, id, name, input = {}, mid = id) => ({ type: 'assistant', timestamp: at(s), message: { id: mid, model: 'claude-x', stop_reason: 'tool_use', usage: { output_tokens: 10 }, content: [{ type: 'tool_use', id, name, input }] } });
const result = (s, id, err = false) => ({ type: 'user', timestamp: at(s), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'out', is_error: err }] } });
const say = (s, text) => ({ type: 'assistant', timestamp: at(s), message: { id: `m${s}`, model: 'claude-x', stop_reason: 'end_turn', content: [{ type: 'text', text }] } });

test('a tool step goes from running to finished with its time', () => {
  const t = new AgentTrack('main', 'Claude', true);
  t.add(use(0, 'a', 'Bash', { command: 'ls' }));
  assert.equal(t.health(T0 + 1000).state, 'working');
  t.add(result(2, 'a'));
  assert.equal(t.events[0].status, 'ok');
  assert.equal(t.events[0].ms, 2000);
  t.add(say(3, 'Done'));
  assert.equal(t.health(T0 + 4000).state, 'waiting');
});

test('repeated failures are flagged, one success clears it', () => {
  const t = new AgentTrack('x', 'A', false);
  for (let i = 0; i < 3; i++) { t.add(use(i * 2, `t${i}`, 'Bash')); t.add(result(i * 2 + 1, `t${i}`, true)); }
  assert.equal(t.health(T0 + 6000).state, 'trouble');
  t.add(use(7, 'ok', 'Bash')); t.add(result(8, 'ok'));
  assert.equal(t.health(T0 + 9000).state, 'working');
  assert.equal(t.errorCount, 3);
});

test('a step with no result is flagged after 3 minutes', () => {
  const t = new AgentTrack('x', 'A', false);
  t.add(use(0, 'a', 'Bash'));
  assert.equal(t.health(T0 + 200000).state, 'attention');
});

test('tokens repeated across lines of one reply count once', () => {
  const t = new AgentTrack('x', 'A', false);
  t.add(use(0, 'a', 'Read', {}, 'same')); t.add(use(0, 'b', 'Read', {}, 'same'));
  assert.equal(t.tokens().output, 10);
});

test('an edit is listed only if it worked', () => {
  const t = new AgentTrack('x', 'A', false);
  t.add(use(0, 'a', 'Edit', { file_path: 'good.js' })); t.add(result(1, 'a'));
  t.add(use(2, 'b', 'Edit', { file_path: 'bad.js' })); t.add(result(3, 'b', true));
  assert.deepEqual([...t.files.keys()], ['good.js']);
});

test('lines split in the middle of a character are joined correctly', () => {
  const b = new LineBuffer(); const raw = Buffer.from('{"a":"é😀"}\n{"b":1}\n');
  const got = [];
  for (const byte of raw) got.push(...b.feed(Buffer.from([byte])));
  assert.deepEqual(got.map((l) => JSON.parse(l)), [{ a: 'é😀' }, { b: 1 }]);
});

test('the watcher finds chats, agents and new steps', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-'));
  const dir = path.join(root, 'proj'), sub = path.join(dir, 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const file = path.join(dir, 's1.jsonl');
  const line = (o) => JSON.stringify(o) + '\n';
  fs.writeFileSync(file, line({ type: 'user', cwd: 'C:\\x', timestamp: at(0), message: { content: 'Hello' } }) + line({ type: 'ai-title', aiTitle: 'My chat' }));
  fs.writeFileSync(path.join(sub, 'agent-q1.jsonl'), line({ ...use(1, 'z', 'Grep'), isSidechain: true }));
  fs.writeFileSync(path.join(sub, 'agent-q1.meta.json'), JSON.stringify({ description: 'Find bugs' }));
  let last;
  const w = new ClaudeWatcher((u) => { last = u; }, root);
  t.after(() => { w.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  const [s] = await w.sessions();
  assert.equal(s.title, 'My chat'); assert.equal(s.cwd, 'C:\\x');
  await w.select('proj', 's1');
  assert.deepEqual(last.agents.map((a) => a.name), ['Claude', 'Find bugs']);
  fs.appendFileSync(file, line(use(2, 'n', 'Read')));
  await w.tick(true);
  assert.equal(last.agents[0].toolCount, 1);
  await assert.rejects(w.select('..', 's1'));
  await assert.rejects(w.select('proj', '../s1'));
});
