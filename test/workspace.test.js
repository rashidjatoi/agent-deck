'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Workspace } = require('../src/workspace');

function temp(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-ws-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

test('paths and links outside the folder are refused', async (t) => {
  const d = temp(t); const outside = temp(t);
  const w = new Workspace(d);
  await assert.rejects(w.read('../x.txt'));
  await assert.rejects(w.write('C:\\Windows\\deck.txt', 'x'));
  fs.symlinkSync(outside, path.join(d, 'link'), 'junction');
  await assert.rejects(w.write('link\\x.txt', 'x'));
  assert.equal(fs.existsSync(path.join(outside, 'x.txt')), false);
});

test('saving over a file changed elsewhere reports a conflict', async (t) => {
  const w = new Workspace(temp(t));
  await w.create('a.txt');
  const f = await w.read('a.txt');
  fs.writeFileSync(path.join(w.root, 'a.txt'), 'other');
  fs.utimesSync(path.join(w.root, 'a.txt'), new Date(), new Date(Date.now() + 5000));
  assert.deepEqual(await w.write('a.txt', 'mine', f.mtime), { conflict: true });
  assert.equal((await w.read('a.txt')).text, 'other');
  await assert.rejects(w.create('a.txt'));
});

test('search finds text and skips packages', async (t) => {
  const w = new Workspace(temp(t));
  await w.create('src/a.js'); await w.write('src/a.js', 'one\nNeedle here\n');
  await w.create('node_modules/b.js'); await w.write('node_modules/b.js', 'needle');
  assert.deepEqual((await w.search('needle')).map((h) => [h.rel, h.line]), [['src\\a.js', 2]]);
});

test('project commands are found, and data-wiping ones ask first', async (t) => {
  const w = new Workspace(temp(t));
  await w.create('backend/package.json');
  await w.write('backend/package.json', JSON.stringify({ scripts: { dev: 'node s.js', 'seed:force': 'node seed.js', 'x & calc': 'bad' } }));
  const c = await w.projectCommands();
  assert.deepEqual(c.map((x) => [x.cmd, x.risky, x.cwd]), [['npm run dev', false, 'backend'], ['npm run seed:force', true, 'backend']]);
});

test('a folder name ending in a space gets a clear Git message', async () => {
  await assert.rejects(new Workspace('C:\\new projects \\app').gitStatus(), /ends with a space/);
});

test('git: stage, unstage and commit, before and after the first commit', async (t) => {
  const d = temp(t); const w = new Workspace(d);
  const git = (...a) => execFileSync('git', a, { cwd: d });
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.com');
  await w.create('a b.txt'); await w.write('a b.txt', 'one\n');
  assert.equal((await w.gitStatus()).files[0].path, 'a b.txt');
  await w.stage('a b.txt'); assert.equal((await w.gitStatus()).files[0].x, 'A');
  await w.unstage('a b.txt'); assert.equal((await w.gitStatus()).files[0].x, '?');
  await w.stage('a b.txt'); await w.git(['commit', '-qm', 'first']);
  await w.write('a b.txt', 'two\n');
  assert.match(await w.gitDiff('a b.txt'), /\+two/);
  await w.stage('a b.txt'); await w.unstage('a b.txt');
  const s = await w.gitStatus();
  assert.equal(s.branch, 'main'); assert.equal(s.files[0].y, 'M');
});
