import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile, writeFile, copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {contract} from '../src/core.mjs';
import {tests} from '../src/export.mjs';
import {load, pack} from '../src/load.mjs';

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const cli = resolve('cli.mjs');
const demo = resolve('examples/slug.mjs');
async function temp(t) {
  const path = await mkdtemp(join(tmpdir(),'caseveto-'));
  t.after(() => rm(path,{recursive:true,force:true}));
  return path;
}
function run(cwd, bin, args, status=0) {
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;
  const p = spawnSync(bin,args,{cwd,encoding:'utf8',env});
  assert.equal(p.status,status,p.stdout + p.stderr + (p.error || ''));
  return p.stdout;
}
test('the Python adapter collects real results', async () => {
  const d = await load('examples/rounding.py');
  assert.deepEqual(d.rows[0].outputs,[2,2,3,2,3]);
});
test('CLI creates reusable matrices and refuses an accidental overwrite', async t => {
  const cwd = await temp(t);
  run(cwd,process.execPath,[cli,'matrix',demo]);
  run(cwd,process.execPath,[cli,'matrix',demo],2);
  run(cwd,process.execPath,[cli,'pack','matrix.json']);
  const content = await readFile(join(cwd,'review.html'),'utf8');
  assert.equal(content, await pack(await load(demo)));
  assert.doesNotMatch(content,/@@(styles|payload|js)@@|<script src=|^import .+ from '\.\/(core|export)\.mjs'/m);
});
test('portable HTML treats supplied markup and replacement strings as data', async () => {
  const text = '</script><b>$&</b>';
  const html = await pack({name:'f',names:[text,'ok'],rows:[{args:[text],outputs:[text,null]}]});
  assert.equal(html.includes(text),false);
  const payload = html.match(/type="application\/json">(.+?)<\/script>/s)[1];
  assert.equal(JSON.parse(payload).rows[0].outputs[0],text);
});
test('contract replay detects a mismatch and reports the smallest conflict', async t => {
  const cwd = await temp(t);
  const data = await load(demo);
  const spec = contract(data,[{row:0,value:'hello-world'},{row:1,value:'café'}]);
  const path = join(cwd,'contract.json');
  await writeFile(path,tests(spec,'json'));
  const args = [cli,'check',demo,path];
  assert.match(run(cwd,process.execPath,args),/kebab-unicode/);
  spec.cases.push({args:['Hello'],expected:'Hello'});
  await writeFile(path,tests(spec,'json'));
  assert.match(run(cwd,process.execPath,args,1),/same matches: 2/);
  spec.cases.push({args:['new input'],expected:null});
  await writeFile(path,tests(spec,'json'));
  run(cwd,process.execPath,args,2);
});
for (const fmt of ['node','python']) {
  test(fmt + ' emits executable tests which reject a wrong implementation', async t => {
    const cwd = await temp(t);
    const js = fmt === 'node';
    const ext = js ? 'mjs' : 'py';
    const filename = js ? 'caseveto.test.mjs' : 'test_caseveto.py';
    const cmd = js ? process.execPath : python;
    const args = js ? ['--test',filename] : ['-m','unittest','test_caseveto'];
    const data = await load(demo);
    const spec = contract(data,[{row:0,value:'hello-world'},{row:1,value:'café'}]);
    await writeFile(join(cwd,'contract.json'),tests(spec,'json'));
    run(cwd,process.execPath,[cli,'emit','contract.json',filename]);
    const target = join(cwd,'solution.' + ext);
    await copyFile(resolve('examples/solution.' + ext),target);
    run(cwd, cmd, args);
    await writeFile(target, js ? 'export default s => s' : 'def solve(s): return s');
    run(cwd, cmd, args,1);
    const text = '"\\\\\\n😀</script> \${example}';
    const tricky = JSON.parse('{"__proto__": 4, "constructor": true}');
    const value = [text, tricky, 0.5, [true, null]];
    const cases = [{args:[value],expected:value}];
    await writeFile(join(cwd,filename),tests({name:'echo',cases},fmt));
    run(cwd,cmd,args);
    await writeFile(join(cwd,filename),tests({name:'f',cases:[{args:[1],expected:true}]},fmt));
    run(cwd,cmd,args,1);
  });
}

test('CLI consumes sequential replies, including undo, and saves the selected cases', async t => {
  const cwd = await temp(t);
  const p = spawnSync(process.execPath,[cli,'review',demo],{cwd, input:'1\nundo\n2\n2\n', encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  assert.match(p.stdout,/kebab-unicode/);
  const saved = JSON.parse(await readFile(join(cwd,'contract.json'),'utf8'));
  assert.deepEqual(saved.cases.map(c => c.expected),['hello-world','café']);
});
