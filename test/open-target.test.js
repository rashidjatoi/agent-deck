'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { folderFromArgs, sameFolder } = require('../src/open-target');

const f = (arg, cwd = 'C:\\Users') => folderFromArgs(['electron.exe', 'app', arg], cwd);
test('folders from Explorer and the deck command are understood', () => {
  assert.equal(folderFromArgs(['electron.exe', 'app'], 'C:\\'), null);
  assert.equal(f('D:\\\\.'), 'D:\\');
  assert.equal(f('D:\\new projects \\.'), 'D:\\new projects ');
  assert.equal(f('.\\.'), 'C:\\Users');
  assert.equal(f(__filename), __dirname);
  assert.ok(sameFolder('C:\\Users\\', 'c:\\users'));
});
