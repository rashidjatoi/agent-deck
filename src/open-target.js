'use strict';
const fs = require('fs');
const path = require('path');

// The folder passed on the command line, or null. argv: [electron, app, folder?]
function folderFromArgs(argv, cwd) {
  const arg = argv.slice(2).find((a) => a && !a.startsWith('--'));
  if (!arg) return null;
  let full = path.resolve(cwd, arg.replace(/"$/, ''));
  try { if (fs.statSync(full).isFile()) full = path.dirname(full); } catch { /* reported when it is opened */ }
  return full;
}

const sameFolder = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

module.exports = { folderFromArgs, sameFolder };
