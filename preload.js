'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const calls = ['app:init', 'settings:set', 'folder:pick', 'folder:recent', 'fs:list', 'fs:read', 'fs:write', 'fs:create', 'fs:trash', 'fs:reveal', 'fs:files', 'fs:search', 'fs:commands', 'git:status', 'git:diff', 'git:open', 'git:stage', 'git:unstage', 'git:commit', 'term:create', 'term:kill', 'claude:sessions', 'claude:select', 'claude:access', 'memory:list', 'memory:read', 'memory:notes', 'memory:folder', 'sys:stats', 'usage:limits', 'usage:tokens', 'link:open', 'win:overlay', 'win:new'];
const events = ['term:data', 'term:exit', 'claude:update'];

contextBridge.exposeInMainWorld('deck', {
  call: async (name, ...args) => {
    if (!calls.includes(name)) throw new Error('Unknown call');
    const r = await ipcRenderer.invoke(name, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  },
  on: (name, fn) => { if (events.includes(name)) ipcRenderer.on(name, (_e, data) => fn(data)); },
  write: (id, d) => ipcRenderer.send('term:write', id, d),
  resize: (id, c, r) => ipcRenderer.send('term:resize', id, c, r),
});
