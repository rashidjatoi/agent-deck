'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AccessLog, readConfig } = require('../src/claude-access');

test('services, sign-in state and use are read from the chat log', () => {
  const a = new AccessLog();
  a.add({ type: 'permission-mode', permissionMode: 'auto' });
  a.add({ type: 'attachment', attachment: { type: 'deferred_tools_delta', addedNames: ['Read', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__get', 'mcp__cal__authenticate', 'mcp__cal__complete_authentication'], failedMcpServers: ['db'] } });
  a.add({ type: 'attachment', attachment: { type: 'mcp_instructions_delta', addedNames: ['claude.ai Gmail'] } });
  const s = a.summary(new Map([['mcp__claude_ai_Gmail__reply', 2], ['Read', 3]]));
  assert.deepEqual(s.servers.map((x) => [x.name, x.state, x.tools.length, x.used]), [['Gmail', 'ready', 2, 2], ['cal', 'signin', 2, 0], ['db', 'failed', 0, 0]]);
  assert.deepEqual(s.builtin, [{ name: 'Read', used: 3 }]);
  assert.equal(s.mode, 'auto');
});

test('settings are summed up without giving away keys', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-acc-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'proj'); fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  const w = (p, o) => fs.writeFileSync(path.join(home, p), JSON.stringify(o));
  w('.claude.json', { mcpServers: { web: { url: 'https://u:SECRET@api.example.com/x?key=SECRET', headers: { a: 'SECRET' } }, local: { command: 'x', args: ['SECRET'], env: { K: 'SECRET' } } } });
  w('proj/.claude/settings.json', { permissions: { allow: ['Bash(ls)'], defaultMode: 'plan' }, hooks: { Stop: [{ hooks: [{ command: 'SECRET' }] }] } });
  const c = await readConfig(root, home);
  assert.deepEqual(c.servers.map((s) => s.where), ['api.example.com', 'program on this PC']);
  assert.equal(c.rules.allow[0].rule, 'Bash(ls)'); assert.equal(c.defaultMode, 'plan'); assert.equal(c.hooks[0].event, 'Stop');
  assert.ok(!JSON.stringify(c).includes('SECRET'));
});
