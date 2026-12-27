'use strict';
// where: 'claude' types into the Claude terminal; 'shell' types into a normal one;
//        'tab' opens its own terminal (for things that keep running).
// fill: put it on the line but let the person finish it and press Enter.
window.COMMANDS = [
  { group: 'Claude basics', items: [
    { label: 'Start Claude', profile: 'claude', note: 'New conversation in this folder' },
    { label: 'Continue last chat', profile: 'claude-continue', note: 'claude --continue' },
    { label: 'Pick an old chat', profile: 'claude-resume', note: 'claude --resume' },
    { label: 'Start in plan mode', profile: 'claude-plan', note: 'Claude plans first and changes nothing until you agree' },
    { label: '/help', cmd: '/help', where: 'claude', note: 'All Claude commands' },
    { label: '/model', cmd: '/model', where: 'claude', note: 'Change the model' },
    { label: '/compact', cmd: '/compact', where: 'claude', note: 'Shorten a long chat to free up space' },
    { label: '/clear', cmd: '/clear', where: 'claude', note: 'Start fresh in the same window', risky: true },
    { label: '/context', cmd: '/context', where: 'claude', note: 'See how full the chat is' },
    { label: '/usage', cmd: '/usage', where: 'claude', note: 'See your plan limits' },
    { label: '/mcp', cmd: '/mcp', where: 'claude', note: 'Manage connected tools' },
    { label: '/memory', cmd: '/memory', where: 'claude', note: 'Edit what Claude remembers' },
    { label: '/permissions', cmd: '/permissions', where: 'claude', note: 'Choose what Claude may do' },
    { label: '/init', cmd: '/init', where: 'claude', note: 'Create a CLAUDE.md guide for this project' },
    { label: '/code-review', cmd: '/code-review', where: 'claude', note: 'Look for bugs in your changes' },
    { label: 'Stop Claude', key: '\x1b', where: 'claude', note: 'Sends Esc' },
    { label: 'Switch mode', key: '\x1b[Z', where: 'claude', note: 'Sends Shift+Tab: normal, accept edits, plan' },
  ] },
  { group: 'Ask Claude', items: [
    { label: 'Explain this project', cmd: 'Explain what this project does and how its parts fit together, in simple words.', where: 'claude' },
    { label: 'Fix the last error', cmd: 'Find the cause of the last error and fix it. Then run it again to check that it works.', where: 'claude' },
    { label: 'Use agents together', cmd: 'Use separate subagents working in parallel for this task: ', where: 'claude', fill: true, note: 'Finish the sentence, then press Enter. Uses more of your plan.' },
    { label: 'Check your work', cmd: 'Check the work you just did: run the tests or the app, and tell me honestly what works and what does not.', where: 'claude' },
  ] },
  { group: 'Git', items: [
    { label: 'Status', cmd: 'git status', where: 'shell' },
    { label: 'History', cmd: 'git --no-pager log --oneline --graph -20', where: 'shell' },
    { label: 'Branches', cmd: 'git --no-pager branch -a', where: 'shell' },
    { label: 'Pull', cmd: 'git pull', where: 'shell' },
    { label: 'Push', cmd: 'git push', where: 'shell', risky: true, note: 'Sends your commits online' },
    { label: 'New branch', cmd: 'git switch -c ', where: 'shell', fill: true, note: 'Type a name, then press Enter' },
  ] },
  { group: 'Flutter and Android', items: [
    { label: 'Check setup', cmd: 'flutter doctor', where: 'shell' },
    { label: 'Get packages', cmd: 'flutter pub get', where: 'shell' },
    { label: 'List devices', cmd: 'flutter devices', where: 'shell' },
    { label: 'List emulators', cmd: 'flutter emulators', where: 'shell' },
    { label: 'Start an emulator', cmd: 'flutter emulators --launch ', where: 'shell', fill: true, note: 'Type the emulator name, then press Enter' },
    { label: 'Run app', cmd: 'flutter run', where: 'tab' },
    { label: 'Run tests', cmd: 'flutter test', where: 'shell' },
    { label: 'Find problems', cmd: 'flutter analyze', where: 'shell' },
    { label: 'Build APK', cmd: 'flutter build apk', where: 'tab' },
  ] },
  { group: 'Node and Docker', items: [
    { label: 'Install packages', cmd: 'npm install', where: 'shell' },
    { label: 'Running containers', cmd: 'docker ps', where: 'shell' },
    { label: 'All containers', cmd: 'docker ps -a', where: 'shell' },
    { label: 'Docker disk use', cmd: 'docker system df', where: 'shell' },
  ] },
];
