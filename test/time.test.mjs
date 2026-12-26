import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm, copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {buildPlan,walk,impact,edits,diagnose} from '../src/time.mjs';

test('generator covers shorter paths first and deduplicates repeated actions', () => {
  const p = buildPlan({initial:0, actions:[1,2,1], journeys:[{name:'Manual',steps:[1,2]}], depth:2});
  assert.deepEqual(p.paths.map(x => x.steps), [[1,2],[1],[2],[1,1],[2,1],[2,2]]);
  assert.equal(buildPlan({initial:0,actions:[0,1,2],limit:2000,depth:8}).paths.length,2000);
  assert.throws(() => buildPlan({initial:0,actions:[1],limit:2001}));
  assert.throws(() => buildPlan({initial:0,actions:[]}));
});

test('temporary divergence is visible even when the final state matches', async () => {
  const p = buildPlan({initial:{list:[]},actions:['add','reset'],journeys:[{name:'Both',steps:['add','reset']}],depth:2});
  const a = await walk((s,x)=>{ if(x==='add') s.list.push(1); else s.list=[]; return s; },p);
  const b = await walk(async (s,x)=>{ if(x==='add') s.list.push(2); else s.list=[]; return s; },p);
  const r = impact(p,a,b);
  assert.equal(r.cases[0].first,0);
  assert.equal(r.cases[0].field,'$.list[0]');
  assert.deepEqual(r.cases[0].before.at(-1),r.cases[0].after.at(-1));
  assert.equal(r.cases[r.shortest].steps.length,1);
  assert.deepEqual(p.initial,{list:[]});
  assert.deepEqual(r.cases[1].before[0].state.list,[1]);
});

test('new crashes, recovered crashes and shared errors stay distinct', async () => {
  const p = buildPlan({initial:0,actions:['old','new','both'],depth:1});
  const crash = label => (s,a) => {
    if (a === label || a === 'both') throw Error('bad action');
    return s;
  };
  const r = impact(p,await walk(crash('old'),p),await walk(crash('new'),p));
  assert.deepEqual(r.cases.map(c => c.status),['Error cleared','New error','Shared error']);
  assert.equal(r.sharedErrors,1);
  assert.equal(r.newErrors,1);
});

test('trial rollbacks handle insertions and deletions without accepting new damage', async () => {
  assert.equal(edits('a\nb','b')[0].candidate,'a\nb');
  assert.equal(edits('a','a\nb')[0].candidate,'a');
  const r = {cases:[{first:1},{first:-1}],newErrors:0};
  const check = await diagnose('x','y',r,async () => ({cases:[{first:-1},{first:0}],changed:1,newErrors:0}));
  assert.equal(check.best,null);
  assert.equal(check.trials[0].introduced,1);
});

test('real Git comparison reports a changed step and verifies a focused fix without editing the checkout', async t => {
  const dir = await mkdtemp(join(tmpdir(),'caseveto-revisions-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;
  function run(bin,args,status=0) {
    const p = spawnSync(bin,args,{cwd:dir,env,encoding:'utf8'});
    assert.equal(p.status,status,String(p.error||'')+p.stderr+p.stdout);
    return p.stdout;
  }
  const git = (...args) => run('git',['-c','user.email=tests@local.invalid','-c','user.name=Tests','-c','commit.gpgsign=false',...args]);
  const cli = resolve('time-machine.mjs');
  const file = join(dir,'counter.mjs');
  git('init','-q');
  const before = 'export default (s,x) => {\n  if (x === "reset") return 0;\n  const delta = 1;\n  return s + delta;\n}\n';
  const after = before.replace('return 0','return -1').replace('s + delta','delta + s');
  await writeFile(file,before);
  git('add','counter.mjs'); git('commit','-qm','first');
  await writeFile(file,after);
  git('commit','-qam','second');
  const config = {target:'counter.mjs',features:[{name:'Counter',initial:0,actions:['add','reset'],depth:3}]};
  await writeFile(join(dir,'caseveto.time.json'),JSON.stringify(config));
  const invoke = [cli,'HEAD~1','HEAD'];
  run(process.execPath,invoke,1);
  const reportPath = join(dir,'caseveto-impact');
  const r = JSON.parse(await readFile(join(reportPath,'report.json'),'utf8'));
  assert.equal(r.features[0].total,14);
  assert.equal(r.diagnosis.best.line,2);
  assert.equal(r.diagnosis.best.remaining,0);
  assert.equal(r.diagnosis.best.fullRevert,false);
  assert.equal(await readFile(file,'utf8'),after);
  const testArgs = ['--test',join(reportPath,'feature-1.test.mjs')];
  run(process.execPath,testArgs,1);
  await copyFile(join(reportPath,'suggested-module.txt'),file);
  assert.match(await readFile(file,'utf8'),/delta \+ s/);
  run(process.execPath,testArgs);
  run(process.execPath,[cli,'HEAD','HEAD','caseveto.time.json','same']);
  run(process.execPath,invoke,2);
  run(process.execPath,[cli,'no-such-ref','HEAD'],2);
});
