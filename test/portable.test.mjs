import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load, pack} from '../src/load.mjs';
import {tests} from '../src/export.mjs';
import {readFile} from 'node:fs/promises';

// Minimal DOM test double. Exercise the exact embedded script, including the
// download path, without making a browser a runtime dependency.
async function openReview() {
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
        for (const attr of ['choice','edit','row']) {
          if (html.includes('data-' + attr) || this.attr === attr) {
            this.attr = attr;
            lists.set('[data-'+attr+']', [...html.matchAll(new RegExp('data-'+attr+'="(\\d+)"','g'))].map(element));
          }
        }
      },
      get innerHTML(){ return this.html; },
      showModal(){ this.open = true; },
      close(){ this.open = false; },
      focus(){}, click(){ if (!this.disabled) this.onclick?.(); },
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
  const url = {createObjectURL(b){ blob = b; return 'blob:review'; }};
  const start = new Function('document','URL','setTimeout','"use strict";\n' + js);
  start(document,url,() => {});
  return { $, key:key => events.keydown({key, target:{tagName:'BODY'}}),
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
