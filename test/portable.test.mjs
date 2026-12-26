import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load, pack} from '../src/load.mjs';
import {tests} from '../src/export.mjs';
import {readFile} from 'node:fs/promises';

// Minimal DOM test double. Exercise the exact embedded script, including the
// download path, without making a browser a runtime dependency.
async function openReview(embedded = true) {
  const html = process.env.CASEVETO_HTML
    ? await readFile(process.env.CASEVETO_HTML, 'utf8')
    : await pack(await load('examples/slug.mjs'));
  const payload = html.match(/type="application\/json">(.+?)<\/script>/s)[1];
  const js = html.match(/<script type="module">(.+?)<\/script>/s)[1];
  const nodes = new Map(), lists = new Map(), events = {};
  function element() {
    return {
      open:false, value:'', textContent:'',
      set innerHTML(html) {
        this.html = html;
        for (const m of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(m[1],element());
        for (const attr of ['choice','edit','row','pick','moment']) {
          if (html.includes('data-' + attr) || this.attr === attr) {
            this.attr = attr;
            lists.set('[data-'+attr+']', [...html.matchAll(new RegExp('data-'+attr+'="(\\d+)"','g'))].map(element));
          }
        }
      },
      get innerHTML(){ return this.html; },
      showModal(){ this.open = true; },
      close(){ this.open = false; },
      setAttribute(name,value){ this[name]=value; }, scrollIntoView(){},
      focus(){}, click(){ if (!this.disabled) return this.onclick?.(); },
      getBoundingClientRect(){ return {top:12}; }
    };
  }
  const root = element();
  root.innerHTML = html.slice(0, html.indexOf('type="application/json"'));
  const $ = id => nodes.get(id);
  $('matrix').textContent = payload;
  let blob;
  const document = {
    getElementById:$, createElement:element, querySelectorAll:key => lists.get(key) || [],
    addEventListener:(key, fn) => {events[key]=fn;}
  };
  const url = {
    createObjectURL(b) {
      if (b.type === 'text/javascript') return URL.createObjectURL(b);
      blob = b;
      return 'blob:review';
    },
    revokeObjectURL: url => URL.revokeObjectURL(url)
  };
  const start = new Function('document','URL','Worker','setTimeout','"use strict";\n' + js);
  start(document,url,TestWorker,(fn,ms) => ms===3000 ? setTimeout(fn,ms) : undefined);
  await new Promise(resolve => setImmediate(resolve));
  if (!embedded) $('labTab').click();
  if (embedded) {
    $('helpBtn').click();
    $('original').click();
  }
  const readBlob = () => blob.text();
  return { $, readBlob, key:key => events.keydown({key, target:{tagName:'BODY'}}),
    list:name => lists.get('[data-'+name+']'),
    async download(format) {
      $('format').value = format;
      $('download').click();
      return blob.text();
    }
  };
}

test('packed demo responds to keys, exposes a winner and emits identical test files', async () => {
  const { $, key, download } = await openReview();
  assert.equal($('download').disabled,true);
  assert.match($('question').innerHTML,/Hello World/);
  key('b'); key('b');
  assert.match($('question').innerHTML,/kebab-unicode/);
  const contract = JSON.parse(await download('json'));
  assert.deepEqual(contract.cases, [
    {args:['Hello World'],expected:'hello-world'},
    {args:['café'],expected:'café'}
  ]);
  for (const f of ['node','python']) assert.equal(await download(f), tests(contract,f));
  $('undo').click();
  assert.match($('question').innerHTML,/café/);
  $('reset').click();
  assert.equal($('download').disabled,true);
});

test('manual challenge produces a two-case conflict, undo restores the winner', async () => {
  const { $, key, list } = await openReview();
  key('b'); key('b');
  $('browse').click();
  list('row')[2].click();
  list('choice')[0].click();
  assert.equal($('title').textContent,'No candidate fits.');
  assert.match($('question').innerHTML,/Smallest conflict/);
  assert.doesNotMatch($('question').innerHTML,/café/);
  $('undo').click();
  assert.match($('question').innerHTML,/kebab-unicode/);
  list('edit')[0].click();
  $('remove').click();
  assert.equal($('n').textContent,1);
});

test('custom values, malformed data, escaping and replacement matrix', async () => {
  const { $, key } = await openReview();
  $('other').click();
  $('value').value = 'bad json';
  $('apply').click();
  assert.ok($('error').textContent);
  $('value').value = '"<b>text</b>"';
  $('apply').click();
  assert.match($('question').innerHTML,/&lt;b&gt;text/);
  $('loadBtn').click();
  $('raw').value = 'null';
  $('apply').click();
  assert.ok($('error').textContent);
  $('sample').click();
  $('apply').click();
  assert.match($('question').innerHTML,/double/);
  key('a');
  assert.equal($('title').textContent,'One candidate fits.');
});

// Run the exact worker body against real Node threads. The shim provides the
// browser's message names and structured cloning without a browser dependency.
import {Worker as Thread} from 'node:worker_threads';
import {resolveObjectURL} from 'node:buffer';
import {execute, presets, parseCases, matrixFromColumns, edgeCases} from '../src/playground.mjs';
import {createReview as analyze} from '../src/core.mjs';

class TestWorker {
  constructor(url) {
    const blob = resolveObjectURL(url);
    this.ready = blob.text().then(code => {
      if (this.stopped) return;
      const bridge = `const {parentPort} = require('node:worker_threads');
        const self = { postMessage: x => parentPort.postMessage(x) };
        parentPort.on('message', data => self.onmessage({data}));\n`;
      this.thread = new Thread(bridge + code, {eval:true});
      this.thread.on('error', e => this.onerror({message:e.message,preventDefault(){}}));
      this.thread.on('message', data => this.onmessage({data}));
    });
  }
  postMessage(args) { this.ready.then(() => this.thread?.postMessage(args)); }
  terminate() { this.stopped = true; this.thread?.terminate(); }
}

test('playground starts with a real sorting difference and supports per-input tests', async () => {
  const {$, key, list, download} = await openReview(false);
  assert.equal($('lab').hidden,false);
  assert.equal($('reviewPane').hidden,true);
  assert.match($('table').innerHTML,/\[1,10,2\]/);
  assert.match($('table').innerHTML,/\[1,2,10\]/);
  key('b');
  assert.equal($('n').textContent,0);
  $('diffOnly').checked = true;
  $('diffOnly').onchange();
  assert.doesNotMatch($('table').innerHTML,/>Same</);
  list('pick')[0].click();
  assert.equal($('lab').hidden,true);
  key('b');
  assert.deepEqual(JSON.parse(await download('json')).cases, [{args:[[10,2,1]],expected:[1,2,10]}]);
  $('labTab').click();
  $('preset').value = '1';
  $('preset').onchange();
  assert.match($('code2').value,/sort/);
  $('edge').click();
  assert.match($('runNotice').textContent,/Added/);
  $('blank').click();
  $('replace').click();
  assert.equal($('code0').value,'');
  $('addVersion').click();
  assert.equal($('code2').value,'');
  $('drop2').click();
  assert.equal($('comparison').hidden,true);
});

test('input parsing preserves arrays, accepts arguments, and rejects bad lines', () => {
  assert.deepEqual(parseCases('[2,3]\n[2,3]\n\n[4,5]',false),[[[2,3]],[[4,5]]]);
  assert.deepEqual(parseCases('[1,2]\n[null,3]',true),[[1,2],[null,3]]);
  assert.throws(() => parseCases('3\nabc',false),/Line 2/);
  assert.throws(() => parseCases('3',true),/multiple arguments/);
  assert.ok(edgeCases([[[7,8]]]).some(a => a[0].length===0));
  assert.ok(edgeCases([['code']]).some(a => a[0]===''));
  assert.ok(edgeCases([[3]]).some(a => a[0]===0));
});

test('worker execution reproduces every built-in preview, including generated edge cases', async t => {
  const old = globalThis.Worker;
  globalThis.Worker = TestWorker;
  t.after(() => { globalThis.Worker = old; });
  for (const p of presets) {
    const base = p.values.map(v => p.many ? v : [v]);
    const inputs = base.concat(edgeCases(base));
    const columns = [];
    for (const fn of p.versions) {
      const results = await execute(fn.toString(),inputs,new AbortController().signal);
      const want = JSON.parse(JSON.stringify(inputs.map(a => fn(...a))));
      assert.deepEqual(results,want);
      columns.push(results);
    }
    const data = matrixFromColumns(p.name,inputs,columns);
    assert.ok(analyze(data).inspect([]).depth>0);
  }
});

test('workers support custom functions, isolate mutation, report exceptions and cancel stalled code', async t => {
  const old = globalThis.Worker;
  globalThis.Worker = TestWorker;
  t.after(() => { globalThis.Worker = old; });
  const run = (code,args=[[1]]) => execute(code,args,new AbortController().signal);
  const list = [[[3,2,1]]];
  assert.deepEqual(await run('const sort = a => a.sort();',list),[[1,2,3]]);
  assert.deepEqual(list,[[[3,2,1]]]);
  assert.deepEqual(await run('export default async function add(a,b){ return a+b }',[[3,4]]),[7]);
  await assert.rejects(run('x => {throw Error("broken")}'),/Input 1 · broken/);
  await assert.rejects(run('x => undefined'),/Expected plain JSON/);
  await assert.rejects(run('x => )'),/Unexpected|Syntax|token/i);
  const controller = new AbortController();
  const stopped = execute('x => new Promise(() => {})',[[1]],controller.signal);
  controller.abort();
  await assert.rejects(stopped,/Stopped/);
  await assert.rejects(run('x => new Promise(() => {})'),/Stopped after 3 seconds/);
});

test('packed playground takes edited functions through comparison, review and export', async () => {
  const {$, key, download} = await openReview(false);
  $('blank').click();
  $('code0').value = 'x => x + 1';
  $('code1').value = 'function twice(x) { return x * 2; }';
  $('inputs').value = '1\n5';
  $('inputs').oninput();
  await $('run').click();
  assert.equal($('runNotice').textContent,'');
  assert.equal($('summary').textContent,'1 of 2 inputs differ');
  assert.match($('table').innerHTML,/>10</);
  await $('blind').click();
  assert.equal($('reviewPane').hidden,false);
  assert.doesNotMatch($('question').innerHTML,/Version A/);
  key('a');
  assert.match($('question').innerHTML,/Version B/);
  assert.deepEqual(JSON.parse(await download('json')).cases,[{args:[5],expected:10}]);
  $('labTab').click();
  $('code0').value = 'x => { throw Error("broken"); }';
  $('code0').oninput();
  await $('run').click();
  assert.match($('runNotice').textContent,/Version A .*broken/);
  assert.equal($('run').disabled,false);
  assert.equal($('comparison').hidden,true);
});

test('Time Machine replays saved code snippets, locates a changed block and exports a tested version', async () => {
  const {$,readBlob,list} = await openReview(false);
  $('timeTab').click();
  assert.equal($('timePane').hidden,false);
  assert.deepEqual(JSON.parse($('sequence').value),['Save debounce.js','Filter JavaScript','Clear filters','Save retry.py']);
  assert.match($('metrics').innerHTML,/500/);
  assert.match($('traceInfo').innerHTML,/step 3/);
  assert.match($('traceInfo').innerHTML,/saved/);
  list('moment')[1].click();
  assert.doesNotMatch($('states').innerHTML,/altered/);
  $('shortPath').click();
  assert.match($('traceInfo').innerHTML,/step 2/);
  await $('runTime').click();
  assert.equal($('timeNotice').textContent,'');
  $('saveReport').click();
  const report = JSON.parse(await readBlob());
  assert.ok(report.changed>0 && report.changed<500);
  $('saveJourney').click();
  assert.match(await readBlob(),/solution.mjs/);
  await $('locate').click();
  assert.match($('diagnosis').textContent,/0 still differ/);
  $('saveCandidate').click();
  const fixed = await readBlob();
  assert.match(fixed,/state.saved.includes/);
  assert.doesNotMatch(fixed,/saved:\[\]/);
  $('journeyPreset').value='2';
  await $('journeyPreset').onchange();
  $('saveReport').click();
  assert.ok(JSON.parse(await readBlob()).newErrors>0);
  $('journeyLimit').value='1';
  $('sequence').value='["X","Undo"]';
  $('oldStep').value='(s, a) => a';
  $('newStep').value='(s, a) => a';
  await $('runTime').click();
  $('saveReport').click();
  const identical=JSON.parse(await readBlob());
  assert.equal(identical.total,1);
  assert.equal(identical.changed,0);
});

test('Time Machine reloads data-only Git reports, recomputes results and does not trust markup', async () => {
  const {$, readBlob} = await openReview(false);
  $('timeTab').click();
  $('saveReport').click();
  const feature = JSON.parse(await readBlob());
  const expected = feature.changed;
  feature.name = '<b>Unsafe</b>';
  feature.changed = 0;
  const report = {format:'caseveto-time-1',features:[feature]};
  $('impactFile').files = [{size:2000,text:async()=>JSON.stringify(report)}];
  await $('impactFile').onchange();
  assert.equal($('fixPanel').hidden,true);
  assert.match($('metrics').innerHTML,new RegExp('>'+expected+'<'));
  assert.match($('featureSelect').innerHTML,/&lt;b&gt;/);
  assert.match($('traceInfo').innerHTML,/step 2/);
  $('impactFile').files = [{size:10,text:async()=>'{"cases":[]}'}];
  await $('impactFile').onchange();
  assert.match($('timeNotice').textContent,/Could not open/);
});
