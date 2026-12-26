#!/usr/bin/env node
// Run from the repository under test. Only execute code and adapters you trust.
import {execFileSync,fork} from 'node:child_process';
import {mkdtemp, mkdir, realpath, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {relative,join,isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildPlan,impact,diagnose,journeyTest} from './src/time.mjs';

const usage = `Usage: node time-machine.mjs BASE HEAD [caseveto.time.json] [new-report-directory]
Example: node time-machine.mjs HEAD~1 HEAD
Run inside a trusted Git repository with Node 20+, Git and tar.
Exit codes: 0 = same, 1 = changed behavior or shared errors, 2 = could not compare.`;

const git = args => execFileSync('git',args,{encoding:'utf8'}).trim();
const revision = ref => git(['rev-parse','--verify','--end-of-options',ref+'^{commit}']);
async function unpack(sha, folder) {
  await mkdir(folder);
  const tar = execFileSync('git',['archive','--format=tar',sha],{maxBuffer:128*1024*1024});
  execFileSync('tar',['-xf','-','-C',folder],{input:tar});
}
async function within(folder, name) {
  if (!name || typeof name !== 'string' || isAbsolute(name) || !/\.m?js$/.test(name))
    throw Error('Use a repository-relative .mjs or .js path');
  const base = await realpath(folder);
  const file = await realpath(resolve(base,name));
  const rel = relative(base,file);
  if (rel.startsWith('..') || isAbsolute(rel)) throw Error('Module is outside the repository');
  return file;
}

// Each run gets a new child process and an independent checkout. No package
// installation, inherited Node flags or application credentials are required.
function measure(folder, target, adapter, plans) {
  return new Promise((resolve,reject) => {
    const child = fork(fileURLToPath(new URL('./src/revision.mjs',import.meta.url)), [], {
      cwd:folder, silent:true, execArgv:[], env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}
    });
    let done = false;
    const timer = setTimeout(() => finish('Revision exceeded the 20-second limit.'),20000);
    function finish(error,runs) {
      if (done) return;
      done=true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(new Error(error));
      else resolve(runs);
    }
    child.stdout.resume();
    child.stderr.resume();
    child.once('message', m => finish(m.error,m.runs));
    child.once('error', e => finish(e.message));
    child.once('exit', () => finish('Revision process stopped before it returned results.'));
    child.send({target,adapter,plans});
  });
}

function compare(plans,base,head) {
  const groups = plans.map((p,i) => impact(p,base[i],head[i]));
  const cases = groups.flatMap(g => g.cases);
  return {groups,cases,changed:cases.filter(c => c.first>=0).length,newErrors:groups.reduce((s,g)=>s+g.newErrors,0)};
}

const safeLabel = name => name.replace(/[^\p{L}\p{N} ._-]/gu,' ').slice(0,90);
function markdown(report) {
  const lines = ['# CaseVeto Time Machine','',
    'Compared `'+report.base.slice(0,10)+'` with `'+report.head.slice(0,10)+'`.',
    '', '| Feature | Journeys | Changed | New errors | Shared errors | Before / after (ms) |',
    '| --- | ---: | ---: | ---: | ---: | ---: |'];
  for (const f of report.features) {
    lines.push('| '+[safeLabel(f.name),f.total,f.changed,f.newErrors,f.sharedErrors,
      f.timing.before.milliseconds+' / '+f.timing.after.milliseconds].join(' | ')+' |');
  }
  lines.push('','Times sum the measured action calls. They can vary and do not affect the verdict.','');
  for (const f of report.features) {
    if (f.shortest<0) continue;
    const example = f.cases[f.shortest];
    lines.push('**'+safeLabel(f.name)+'** first differs at step '+(example.first+1)+' of '+safeLabel(example.name)+'.',
      '', '    '+JSON.stringify(example.steps.slice(0,example.first+1)).slice(0,380),
      '', '    Field '+JSON.stringify(example.field).slice(0,180),'');
  }
  const patch = report.diagnosis?.best;
  if (patch) lines.push('Reversing the block at line '+patch.line+' in the target module restored '+patch.restored+
    ' changed journeys. '+patch.remaining+' still differ. '+(patch.fullRevert?'This undoes the whole module change.':''),
    '','The candidate is provided for review only. No change was applied.','');
  else if (report.changed) lines.push('No isolated rollback was verified in the target module. Inspect dependent files as well.','');
  lines.push('Review intended behavior before accepting either version. Only configured journeys were exercised.');
  return lines.join('\n')+'\n';
}

async function main() {
  const [oldRef,newRef,config='caseveto.time.json',out='caseveto-impact'] = process.argv.slice(2);
  if (oldRef==='--help') return console.log(usage);
  if (!oldRef || !newRef || process.argv.length>6) throw Error(usage);
  const root = git(['rev-parse','--show-toplevel']);
  if (await realpath('.') !== await realpath(root)) throw Error('Run in the Git repository root.');
  const base = revision(oldRef), head = revision(newRef);
  const {target,adapter=null,features} = JSON.parse(await readFile(config,'utf8'));
  if (!Array.isArray(features) || !features.length || features.length > 8 ||
      features.some(f => typeof f?.name!=='string'||!f.name.trim()||f.name.length>80))
    throw Error('Supply 1–8 named feature plans.');
  const plans = features.map(buildPlan);
  if (plans.reduce((s,p) => s+p.paths.length,0) > 4000) throw Error('Limit the whole run to 4,000 journeys.');
  const adapterPath = adapter === null ? null : await within(root,adapter);
  const temp = await mkdtemp(join(tmpdir(),'caseveto-time-'));
  try {
    const oldDir = join(temp,'before'), newDir = join(temp,'after');
    await unpack(base,oldDir);
    await unpack(head,newDir);
    const prevFile = await within(oldDir,target), nextFile = await within(newDir,target);
    const older = await measure(oldDir,prevFile,adapterPath,plans);
    const newer = await measure(newDir,nextFile,adapterPath,plans);
    const result = compare(plans,older,newer);
    const groups = result.groups.map((g,i)=>({...g,name:features[i].name}));
    const report = {format:'caseveto-time-1',base,head,target,features:groups,changed:result.changed};
    if (result.changed) {
      const before = await readFile(prevFile,'utf8'), after = await readFile(nextFile,'utf8');
      report.diagnosis = await diagnose(before,after,result, async source => {
        const trial = await mkdtemp(join(temp,'trial-'));
        const copy = join(trial,'project');
        await unpack(head,copy);
        const file = await within(copy,target);
        await writeFile(file,source);
        return compare(plans,older,await measure(copy,file,adapterPath,plans));
      });
    }
    // A new directory avoids overwriting previously reviewed evidence.
    await mkdir(out);
    const save = (file,body) => writeFile(join(out,file),body,{flag:'wx'});
    const summary = markdown(report);
    await save('report.md',summary);
    await save('report.json',JSON.stringify(report)+'\n');
    if (report.diagnosis?.best) await save('suggested-module.txt',report.diagnosis.best.candidate);
    for (const [i,g] of groups.entries()) {
      const pick = g.shortest>=0 ? g.shortest : 0;
      await save('feature-'+(i+1)+'.test.mjs',journeyTest(g,pick,'before',target,adapter));
    }
    console.log(summary);
    if (result.changed || groups.some(g => g.sharedErrors)) process.exitCode=1;
  } finally { await rm(temp,{recursive:true,force:true}); }
}
main().catch(e => {console.error('CaseVeto:', e.message); process.exitCode=2;});
