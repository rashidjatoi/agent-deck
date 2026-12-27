'use strict';
// Drives the real window with made-up chat data. Run with: npm run smoke
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-smoke-'));
const proj = path.join(base, 'sample project', 'shop-app');
const logs = path.join(base, 'claude');

function fixture() {
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'cart.js'), '// Adds up the cart\nexport function total(items) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0);\n}\n');
  fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ scripts: { dev: 'node src/cart.js', 'db:reset': 'node reset.js' } }, null, 2));
  try { execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: proj }); } catch { /* git optional */ }
  const now = Date.now(); let n = 0;
  const line = (o) => JSON.stringify(o) + '\n';
  const ts = (ago) => new Date(now - ago * 1000).toISOString();
  const step = (ago, name, input, res, side) => {
    const id = `t${n++}`;
    let s = line({ type: 'assistant', isSidechain: side, timestamp: ts(ago), message: { id: `m${id}`, model: 'sample-model', stop_reason: 'tool_use', usage: { output_tokens: 420 }, content: [{ type: 'tool_use', id, name, input }] } });
    if (res) s += line({ type: 'user', isSidechain: side, timestamp: ts(ago - 2), message: { content: [{ type: 'tool_result', tool_use_id: id, content: res, is_error: res.startsWith('Error') }] } });
    return s;
  };
  const dir = path.join(logs, 'shop'), sub = path.join(dir, 'chat1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(dir, 'chat1.jsonl'),
    line({ type: 'user', cwd: proj, timestamp: ts(90), message: { content: 'Fix the cart total and check it with separate agents' } }) + line({ type: 'ai-title', aiTitle: 'Fix cart total' }) + line({ type: 'permission-mode', permissionMode: 'plan' }) + line({ type: 'attachment', attachment: { type: 'deferred_tools_delta', addedNames: ['Read', 'Edit', 'Agent', 'mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Upwork__authenticate'] } }) + line({ type: 'attachment', attachment: { type: 'skill_listing', names: ['my-skill'] } })
    + step(80, 'Read', { file_path: path.join(proj, 'src', 'cart.js') }, 'export function total…') + step(60, 'Edit', { file_path: path.join(proj, 'src', 'cart.js'), old_string: 'i.price', new_string: 'i.price * i.qty' }, 'Updated')
    + step(30, 'Agent', { description: 'Check the checkout page' }));
  const agent = (id, description, body) => { fs.writeFileSync(path.join(sub, `agent-${id}.jsonl`), body); fs.writeFileSync(path.join(sub, `agent-${id}.meta.json`), JSON.stringify({ description })); };
  agent('a1', 'Check checkout', step(20, 'Grep', { pattern: 'total(' }, 'src/cart.js', true) + step(5, 'Bash', { command: 'npm test' }, null, true));
  agent('a2', 'Write tests', step(40, 'Write', { file_path: 'cart.test.js' }, 'Created', true) + line({ type: 'assistant', timestamp: ts(20), message: { id: 'e', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Added 4 tests.' }] } }));
  agent('a3', 'Run build', [1, 2, 3].map((i) => step(30 - i * 4, 'Bash', { command: 'npm run build' }, 'Error: missing file', true)).join(''));
}
exports.prepare = () => {
  fixture(); process.env.DECK_SMOKE_CLAUDE = logs; process.env.DECK_SMOKE_MEMORY = path.join(base, 'memory');
  // A stand-in for Claude that only prints what it was started with.
  const bin = path.join(base, 'bin'), key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') || 'Path';
  fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'claude.cmd'), '@echo FAKE-CLAUDE in "%CD%" with %*\r\n');
  process.env[key] = `${bin};${process.env[key]}`;
};
// npm run smoke runs these parts side by side. Without DECK_SMOKE_PART, one window does them all.
const part = (name) => !process.env.DECK_SMOKE_PART || process.env.DECK_SMOKE_PART === name;

if (process.env.DECK_SHOTS) process.on('exit', () => { try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* still in use */ } });

exports.limits = { limits: [{ name: 'Current session', percent: 11, resets: '9:40pm' }, { name: 'Current week (all models)', percent: 82, resets: 'Saturday' }], at: 0, problem: '' };

exports.run = async ({ app, win, settings, windows, openTarget }) => {
  win.setIgnoreMouseEvents(true); // so a stray click cannot change the test
  const shots = process.env.DECK_SHOTS || base;
  const results = []; const consoleErrors = [];
  const js = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`, true);
  const wait = async (code, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(`return !!(${code})`).catch(() => false)) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
  const check = (name, ok) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
  const shot = async (name) => { await new Promise((r) => setTimeout(r, 500)); for (let i = 0; i < 3; i++) { try { fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); return; } catch (e) { console.log('  screenshot retry:', e.message); await new Promise((r) => setTimeout(r, 500)); } } };
  const key = (keyCode, modifiers) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); };
  win.webContents.on('console-message', (e) => { if (e.level === 'error') consoleErrors.push(e.message); });
  const timer = setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, process.env.DECK_SMOKE_PART ? 150000 : 300000);
  try {
    win.showInactive();
    settings.recents = [proj];
    check('window loads', await wait("document.body.dataset.ready==='1'"));
    await shot('1-welcome');
    await js(`switchFolder(await call('folder:recent', ${JSON.stringify(proj)}))`);
    check('chat loaded', await wait("latest"));
    // Pictures of every theme for the README. Runs only when asked for by name.
    if (process.env.DECK_SMOKE_PART === 'gallery') {
      await wait("document.querySelector('#sideBody .item.dir')");
      await js("[...document.querySelectorAll('#sideBody .item.dir')].find(b=>b.textContent==='src').click(); await openFile('src\\\\cart.js')");
      check('editor is drawn', await wait("document.querySelector('.monaco-editor .view-lines')?.textContent.includes('total')", 25000));
      for (const t of await js('return Object.keys(THEMES)')) {
        await js(`setTheme('${t}'); document.getElementById('toasts').replaceChildren(); document.activeElement.blur()`);
        await shot(`theme-${t}`);
      }
      check('every theme has a picture', (await js('return Object.keys(THEMES)')).every((t) => fs.existsSync(path.join(shots, `theme-${t}.png`))));
    }
    if (part('views')) {
    check('files listed', await wait("[...document.querySelectorAll('#sideBody .item')].some(b=>b.textContent==='package.json')"));
    check('all 4 agents drawn', await wait("document.querySelectorAll('#stage .node').length===4"));
    check('failing agent flagged', await wait("document.querySelector('#stage .st-trouble')"));
    check('steps listed', await wait("document.querySelectorAll('.ev.tool').length===3"));
    check('agents are drawn as people at desks', await js("return document.querySelectorAll('#stage .node .head').length===4 && document.querySelectorAll('#stage .node .code').length===8"));
    check('agents are tech leaders with their real task shown', await js("const t=[...document.querySelectorAll('#stage .name')].map(e=>e.textContent), k=[...document.querySelectorAll('#stage .task')].map(e=>e.textContent); return t[0]==='Claude' && ['Mark','Elon','Bill'].every(n=>t.includes(n)) && ['Run build','Write tests','Check checkout'].every(n=>k.includes(n))"));
    await js("drawOffice(document.getElementById('stage'), [{id:'main',name:'Claude',state:'working',label:''}, ...[...Array(12).keys()].map(i=>({id:'x'+i,name:castName(i+1),task:'Sample task',state:['working','done','waiting','attention','trouble','working'][i%6],label:'',look:i+1}))], 'main', ()=>{}, 'famous'); document.getElementById('stageWrap').style.maxHeight='none'; document.getElementById('stageWrap').style.flex='none'");
    await shot('12-cast');
    await js("document.getElementById('stageWrap').removeAttribute('style'); drawAgents()");
    await js("show('commands')");
    check('every Claude command is listed', await wait("CLAUDE_COMMANDS.length>=120 && ['/context','/plugin','/rewind','/my-skill'].every(c=>[...document.querySelectorAll('.cmd')].some(b=>b.firstChild.textContent===c))"));
    check('command list scrolls to the end', await js("const b=document.getElementById('sideBody'); b.scrollTop=1e9; const r=[...b.querySelectorAll('.cmd')].pop().getBoundingClientRect(); return b.scrollTop>1000 && r.bottom<=document.getElementById('status').getBoundingClientRect().top"));
    await js("document.getElementById('sideBody').scrollTop=2600"); await shot('8-commands');
    check('button row scrolls with the mouse wheel', await js("const s=document.getElementById('strip'); s.dispatchEvent(new WheelEvent('wheel',{deltaY:60,cancelable:true})); return s.scrollLeft>0"));
    await js("show('access')");
    check('connections and access are shown', await wait("['Plan only','Gmail','Upwork','needs sign-in','Change and create files'].every(t=>document.getElementById('sideBody').textContent.includes(t))"));
    await shot('9-access');
    await js("show('usage')");
    check('usage shows limits, agents and days', await wait("document.querySelectorAll('.meter').length===2 && document.querySelector('.meter.st-attention') && document.querySelectorAll('.bars').length===3 && document.getElementById('sideBody').textContent.includes('Check checkout')"));
    check('usage is in the bottom bar', await js("return document.getElementById('status').textContent.includes('session 11%, week 82% used')"));
    await shot('10-usage');
    await js("show('files')");
    check('live bar shows Claude and busy agents', await js("return document.querySelectorAll('#now button').length===3 && document.getElementById('now').textContent.includes('Starting agent Check the checkout page') && document.getElementById('now').textContent.includes('Running npm test') && document.getElementById('now').textContent.endsWith('in a row')"));
    await js("document.querySelectorAll('.ev.tool')[1].open=true");
    check('an edit shows its changed lines', await wait("document.querySelector('.ev pre .add')?.textContent.includes('i.price * i.qty')"));
    }
    if (part('memory')) {
      const old = path.join(logs, 'blog'), oldLog = path.join(old, 'old1.jsonl'), blog = path.join(base, 'my blog');
      fs.mkdirSync(old); fs.mkdirSync(blog);
      fs.writeFileSync(oldLog, JSON.stringify({ type: 'user', cwd: blog, timestamp: '2026-01-02T10:00:00Z', message: { content: 'Write the first post' } }) + '\n' + JSON.stringify({ type: 'assistant', timestamp: '2026-01-02T10:05:00Z', message: { id: 'o', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Post drafted. Next: pictures.' }] } }) + '\n');
      await js("document.querySelector('#activity button[title=Memory]').click()");
      check('memory lists every session, newest first', await wait("document.querySelectorAll('.mem').length===2 && [...document.querySelectorAll('.mem > b')].map(b=>b.textContent).join('|')==='Fix cart total|Write the first post'"));
      check('newest and project are marked', await js("const c=[...document.querySelectorAll('.mem')].map(m=>m.querySelector('.memTop').textContent); return c[0].startsWith('shop-appNewest') && !c[0].includes('in project') && c[1].startsWith('my blogNewest in project') && document.querySelector('.mem').classList.contains('here')"));
      await shot('16-memory');
      await js("const s=document.getElementById('memProject'); s.value='blog'; s.dispatchEvent(new Event('change'))");
      check('one project can be shown alone', await js("return document.querySelectorAll('.mem').length===1"));
      await js("const s=document.getElementById('memProject'); s.value=''; s.dispatchEvent(new Event('change')); const i=document.getElementById('memFind'); i.value='pictures'; i.dispatchEvent(new Event('input'))");
      check('sessions can be searched', await js("return document.querySelector('.mem > b').textContent==='Write the first post' && document.querySelectorAll('.mem').length===1"));
      await js("[...document.querySelectorAll('.memDo button')].find(b=>b.textContent==='Read').click()");
      check('a memory opens to read', await wait("openRel?.startsWith('Memory: Write the first post') && editor.getValue().includes('Where we left off') && editor.getOption(monaco.editor.EditorOption.readOnly)", 25000));
      await shot('17-memory-read');
      const screen = "[...terms.values()].map(t=>[...Array(t.x.buffer.active.length).keys()].map(i=>t.x.buffer.active.getLine(i).translateToString()).join('')).join('').replace(/\\s+/g,' ')";
      js("document.querySelector('.memDo .primary').click()");
      check('Resume reopens that chat in its own folder', await wait(`${screen}.includes('--resume old1 --append-system-prompt') && /FAKE-CLAUDE in "[^"]*my blog"/.test(${screen})`, 45000));
      if (!results.at(-1)) console.log('  screen:', (await js(`return ${screen}`)).slice(0, 900));
      fs.rmSync(oldLog); await js('await loadMemory()');
      check('memory stays after Claude deletes the chat', await js("return document.querySelector('.memDo .primary').textContent==='Start from memory'"));
      js("document.querySelector('.memDo .primary').click()");
      check('a deleted chat starts again from its memory', await wait(`${screen}.includes('with "Read the session memory file')`, 45000));
      check('Claude is told where the memory is', await js(`return ${screen}.includes('--add-dir')`) && fs.readFileSync(path.join(base, 'memory', 'INDEX.md'), 'utf8').includes('1. **Fix cart total**'));
    }
    const text = "[...Array(terms.get(active).x.buffer.active.length).keys()].map(i=>terms.get(active).x.buffer.active.getLine(i).translateToString()).join('\\n')";
    if (part('terminal')) {
    await js("if (!terms.size) await newTerm('powershell')");
    await js("window.deck.write(active, 'Write-Output (\"deck\" + 6*7)\\r')");
    check('terminal runs a command', await wait(`${text}.includes('deck42')`, 45000));
    await js("window.deck.write(active, 'node --version; git --version\\r')");
    check('node and git found in terminal', await wait(`/v\\d+\\.\\d+\\.\\d+/.test(${text}) && ${text}.includes('git version')`, 25000));
    await js(`window.deck.write(active, ${JSON.stringify(`powershell -NoProfile -ExecutionPolicy Bypass -File "${path.join(__dirname, 'wheel.ps1')}"\r`)})`);
    check('full-screen programs like Claude open properly', await wait(`terms.get(active).x.buffer.active.type==='alternate' && ${text}.includes('WHEEL-READY')`, 45000));
    const at = await js("const r=document.querySelector('.pane.on').getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}");
    win.webContents.sendInputEvent({ type: 'mouseWheel', ...at, deltaX: 0, deltaY: 120, canScroll: true });
    check('mouse wheel reaches them', await wait(`${text}.includes('WHEEL-RECEIVED')`, 6000));
    await js("window.deck.write(active, '1..200\\r')"); await wait(`${text}.includes('\\n200')`, 6000);
    const view = () => js('const b=terms.get(active).x.buffer.active; return b.viewportY-b.baseY');
    await new Promise((r) => setTimeout(r, 500));
    const seen = [];
    for (const deltaY of [240, -480]) { win.webContents.sendInputEvent({ type: 'mouseWheel', ...at, deltaX: 0, deltaY, wheelTicksY: deltaY / 120, canScroll: true }); await new Promise((r) => setTimeout(r, 500)); seen.push(await view()); }
    console.log('  lines from the end after wheel up, then down:', seen.join(', '));
    check('mouse wheel scrolls a normal terminal up and back', seen[0] < 0 && seen[1] === 0);
    check('activity list scrolls', await js("const b=document.getElementById('agentBody'), d=document.createElement('div'); d.style.height='3000px'; b.append(d); b.scrollTop=500; const ok=b.scrollTop===500; d.remove(); b.scrollTop=0; return ok"));
    await js("window.deck.write(active, 'cls\\r')");
    }
    if (part('editor')) {
    await js("if (!terms.size) await newTerm('powershell')");
    await js("openFile('src\\\\cart.js')");
    check('editor opens a file', await wait("document.querySelector('.monaco-editor .view-lines')?.textContent.includes('total')", 25000));
    await js("tabs.get('src\\\\cart.js').model.setValue('// saved\\n'); await save()");
    check('editor saves', fs.readFileSync(path.join(proj, 'src', 'cart.js'), 'utf8') === '// saved\n');
    fs.writeFileSync(path.join(proj, 'src', 'cart.js'), '// Adds up the cart\nexport function total(items) {\n  return items.reduce((sum, i) => sum + i.price * i.qty, 0);\n}\n');
    await js('await new Promise(r=>setTimeout(r,50)); await refreshOpenFile()');
    check('editor picks up outside changes', await js("return editor.getValue().includes('reduce')"));
    await shot('2-work-ember');
    win.webContents.focus(); await js('terms.get(active).x.focus()');
    key('P', ['control', 'shift']);
    check('Ctrl+Shift+P works from the terminal', await wait("!document.getElementById('overlay').hidden", 4000));
    await shot('3-palette');
    await js('closePalette()');
    js("runCommand(projectCmds.find(c=>c.cmd.includes('db:reset')))").catch(() => {});
    check('risky command asks first', await wait("document.getElementById('ask').open", 4000));
    await js("document.getElementById('ask').close('no')");
    check('cancelled command did not run', await js('await new Promise(r=>setTimeout(r,300)); return terms.size===1'));
    const mainTerm = await js('return active');
    await js("const t=await newTerm('powershell'); t.profile='claude'; t.title='Voice test'");
    await js(`window.deck.write(active, ${JSON.stringify(`node "${path.join(__dirname, 'fake-voice.js')}"\r`)})`);
    await wait(`${text}.includes('FAKE READY')`, 45000);
    await js("document.getElementById('talkBtn').click()");
    check('Talk explains voice and asks before turning it on', await wait("document.getElementById('ask').open && document.getElementById('askText').textContent.includes('Anthropic')", 4000));
    await js("document.getElementById('askYes').click()");
    check('Talk starts listening', await wait("document.getElementById('talkBtn').textContent==='Stop and send'", 9000));
    await shot('14-talk');
    await js("document.getElementById('talkBtn').click()");
    check('second click sends', await wait(`${text}.includes('SENT your words') && document.getElementById('talkBtn').textContent==='Talk'`, 5000));
    check('microphone allowed, camera refused', await js("const s=await navigator.mediaDevices.getUserMedia({audio:true}); s.getTracks().forEach(t=>t.stop()); return navigator.mediaDevices.getUserMedia({video:true}).then(()=>false,()=>true)"));
    check('Windows voices are available', await wait('speechSynthesis.getVoices().length>0', 6000));
    await js("window.said=[]; speechSynthesis.speak=(u)=>{said.push(u.text); setTimeout(()=>u.onend?.(),50)}; document.getElementById('voiceBtn').click(); document.querySelector('#voicePop input').click()");
    await shot('15-voice');
    await js("document.getElementById('voiceBtn').click()"); await new Promise((r) => setTimeout(r, 100));
    fs.appendFileSync(path.join(logs, 'shop', 'chat1.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: await js("return latest && 't2'"), content: 'ok' }] } }) + '\n' + JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { id: 'spoken', stop_reason: 'end_turn', content: [{ type: 'text', text: 'The **cart** is fixed.' }] } }) + '\n');
    check('a finished reply is read aloud once', await wait("said.join('')==='The cart is fixed.'", 6000) && (await new Promise((r) => setTimeout(r, 1500)), await js('return said.length===1')));
    await js(`settings.speak=false; const id=active; await call('term:kill',id); const t=terms.get(id); t.ro.disconnect(); t.x.dispose(); t.pane.remove(); terms.delete(id); activate(${mainTerm})`);
    }
    if (part('windows')) {
    await js("if (!terms.size) await newTerm('powershell')");
    await js("document.getElementById('colorBtn').click()");
    check('Colors button lists every theme', await js("const t=[...document.querySelectorAll('#colorPop .chip')].map(b=>b.textContent); return Object.values(THEMES).every(x=>t.includes(x.name)) && t.includes('Ocean')"));
    await js("[...document.querySelectorAll('#colorPop .chip')].find(b=>b.textContent==='Ocean').click()");
    check('ready-made terminal color works', await js("const t=terms.get(active).x.options.theme; return t.background==='#0f4c5c' && t.foreground==='#eafcff' && getComputedStyle(document.querySelector('.pane.on')).backgroundColor==='rgb(15, 76, 92)'"));
    await js("const i=document.querySelectorAll('#colorPop input[type=color]')[1]; i.value='#ffe08a'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change'))"); await new Promise((r) => setTimeout(r, 300));
    check('own text color works and is saved', await js("return terms.get(active).x.options.theme.foreground==='#ffe08a'") && settings.termText === '#ffe08a' && settings.termBg === '#0f4c5c');
    await shot('13-colors');
    await js("await call('settings:set',{termBg:'url(x)'})"); check('only real colors are saved', settings.termBg === '#0f4c5c');
    await js("[...document.querySelectorAll('#colorPop button')].find(b=>b.textContent==='Use theme colors').click(); openColors(false)");
    check('back to the theme colors', await js("return terms.get(active).x.options.theme.background===theme.ui[0]"));
    await js("show('git')");
    check('Git view shows changes', await wait("document.querySelector('#sideBody .tag')"));
    await js("pickAgent('a3'); show('themes')");
    let n = 4;
    for (const t of await js('return Object.keys(THEMES)')) { if (t !== 'twilight') { await js(`setTheme('${t}'); show('themes')`); if (['paper', 'ember', 'tide'].includes(t)) await shot(`${n++}-${t}`); } }
    await js("setTheme('twilight'); pickAgent('main'); settings.characters='creatures'; drawAgents()");
    check('all-Claude characters work', await js("return document.querySelectorAll('#stage .node .head').length===4 && !document.querySelector('#stage [shape-rendering]')"));
    await shot('11-creatures'); await js("settings.characters='blocks'; drawAgents()");
    const other = path.join(base, 'other'); fs.mkdirSync(other);
    const two = openTarget(other); two.win.setIgnoreMouseEvents(true); two.win.showInactive();
    const js2 = (code) => two.win.webContents.executeJavaScript(`(async()=>{${code}})()`, true);
    const wait2 = async (code) => { for (let i = 0; i < 60; i++) { if (await js2(`return !!(${code})`).catch(() => false)) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
    check('another folder opens in its own window', two.win !== win && await wait2("folder?.name==='other'") && await js("return folder.name==='shop-app'"));
    check('a chat running elsewhere shows there too', await wait2("document.querySelectorAll('#stage .node').length===4 && document.getElementById('live').textContent.includes('running in shop-app')"));
    fs.writeFileSync(path.join(shots, '7-other-folder.png'), (await two.win.webContents.capturePage()).toPNG());
    check('opening the same folder again reuses its window', openTarget(other + '\\.') === two && windows.size === 2);
    await js2("await newTerm('powershell')");
    check('terminals stay separate per window', [...windows.values()].map((c) => c.terms.size).join() === '1,1');
    two.win.close(); await new Promise((r) => setTimeout(r, 400));
    check('closing one window keeps the other working', windows.size === 1 && await js('return !terms.get(active).dead'));
    }
    check('no text cut off at the side', await js('return document.documentElement.scrollWidth<=innerWidth'));
    check('no errors in the window', consoleErrors.length === 0);
    consoleErrors.forEach((m) => console.log('  console:', m.slice(0, 300)));
  } catch (e) { check(`unexpected error: ${e.stack}`, false); }
  clearTimeout(timer);
  const failed = results.filter((r) => !r).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  process.exitCode = failed ? 1 : 0;
  app.quit(); // the same way the real app closes
};
