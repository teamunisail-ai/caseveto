import {canonical} from './core.mjs';

// Include the author's journeys first, then enumerate shorter sequences before
// longer ones. A cap may truncate the last level. State resets per journey.
export function buildPlan(spec) {
  const {initial, actions, journeys = [], limit = 500, depth = 6} = spec;
  if (!Array.isArray(actions) || actions.length < 1 || actions.length > 24)
    throw Error('Supply 1–24 available actions.');
  if (!Number.isInteger(limit) || limit < 1 || limit > 2000 ||
      !Number.isInteger(depth) || depth < 1 || depth > 12)
    throw Error('Choose 1–2,000 journeys and a generated depth of 1–12.');
  if (!Array.isArray(journeys) || journeys.length > limit) throw Error('Too many named journeys.');
  if (canonical(initial).length > 10000 || canonical(actions).length > 32000)
    throw Error('Reduce the starting state or action list.');
  const paths = [], seen = new Set();
  let size = 0;
  function add(name, steps) {
    if (typeof name !== 'string' || !name.trim() || name.length > 96 ||
        !Array.isArray(steps) || !steps.length || steps.length > 30)
      throw Error('Each named journey needs a name and 1–30 actions.');
    const key = canonical(steps);
    if (seen.has(key)) return;
    seen.add(key);
    size += key.length;
    if (size > 2000000) throw Error('Journey data exceeds 2 million characters. Lower the limit.');
    paths.push({name, steps:JSON.parse(key)});
  }
  for (const j of journeys) add(j.name, j.steps);
  const pool = [...new Set(actions.map(x => canonical(x)))].map(s => JSON.parse(s));
  for (let n = 1; n <= depth && paths.length < limit; n++) {
    for (let i = 0; i < pool.length ** n && paths.length < limit; i++) {
      let remainder = i;
      const steps = Array(n);
      for (let p = n-1; p >= 0; p--) {
        steps[p] = pool[remainder % pool.length];
        remainder = Math.floor(remainder / pool.length);
      }
      add('Generated ' + (paths.length + 1), steps);
    }
  }
  return {initial:JSON.parse(canonical(initial)), paths};
}

// Self-contained so the HTML runner and the CLI execute the same transition loop.
// Snapshots are independent even when a function mutates and returns its input.
export async function walk(step, plan) {
  if (typeof step !== 'function') throw Error('Expected a function of (state, action).');
  const traces = [];
  const initial = canonical(plan.initial);
  let chars = 0, calls = 0, elapsed = 0;
  for (const path of plan.paths) {
    let state = JSON.parse(initial);
    const frames = [];
    for (const item of path.steps) {
      const action = JSON.parse(canonical(item));
      let frame;
      calls++;
      try {
        const start = performance.now();
        try { state = await step(state, action); }
        finally { elapsed += performance.now() - start; }
        const snapshot = canonical(state);
        frame = {state:JSON.parse(snapshot)};
        state = JSON.parse(snapshot);
        chars += snapshot.length;
      } catch (e) {
        frame = {error:String(e?.message ?? e).slice(0,240) || 'Exception'};
        chars += frame.error.length;
      }
      if (chars > 4500000) throw Error('State history too large. Reduce the number of journeys.');
      frames.push(frame);
      if ('error' in frame) break;
    }
    traces.push(frames);
  }
  return {traces, calls, elapsed};
}

export function firstField(a, b, path = '$') {
  if (canonical(a) === canonical(b)) return null;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return path;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const child = path + (Array.isArray(a) ? '[' + key + ']' :
      /^[A-Za-z_]\w*$/.test(key) ? '.' + key : '[' + JSON.stringify(key) + ']');
    if (!Object.hasOwn(a,key) || !Object.hasOwn(b,key)) return child;
    const diff = firstField(a[key],b[key],child);
    if (diff) return diff;
  }
  return path;
}

export function impact(plan, oldRun, newRun) {
  const cases = plan.paths.map(({name,steps},i) => {
    const before = oldRun.traces[i], after = newRun.traces[i];
    let first = -1, field = null;
    for (let j = 0; j < Math.min(before.length,after.length); j++) {
      if (canonical(before[j]) === canonical(after[j])) continue;
      first = j;
      field = 'error' in before[j] || 'error' in after[j] ? 'exception' :
        firstField(before[j].state, after[j].state);
      break;
    }
    const oldError = 'error' in before.at(-1), newError = 'error' in after.at(-1);
    const status = newError && !oldError ? 'New error' : oldError && !newError ? 'Error cleared' :
      first >= 0 ? 'Changed' : oldError ? 'Shared error' : 'Same';
    return {name,steps,before,after,first,field,status};
  });
  const changed = cases.filter(c => c.first >= 0);
  const shortest = changed.reduce((a,c) => !a || c.first < a.first || (c.first === a.first && c.steps.length < a.steps.length) ? c : a, null);
  const timing = ({elapsed,calls}) => ({calls, milliseconds:Number(elapsed.toFixed(3))});
  return {
    total:cases.length, changed:changed.length,
    newErrors:cases.filter(c => c.status === 'New error').length,
    sharedErrors:cases.filter(c => c.status === 'Shared error').length,
    timing:{before:timing(oldRun),after:timing(newRun)},
    shortest:shortest ? cases.indexOf(shortest) : -1, initial:plan.initial, cases
  };
}

// Longest common subsequence of lines, then one candidate rollback per edit.
// Only isolated edits are tested. No files in the developer's checkout change.
export function edits(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  if (a.length > 600 || b.length > 600) return [];
  const lengths = Array.from({length:a.length+1}, () => new Uint16Array(b.length+1));
  for (let i=a.length-1; i>=0; i--)
    for (let j=b.length-1; j>=0; j--)
      lengths[i][j] = a[i] === b[j] ? 1 + lengths[i+1][j+1] : Math.max(lengths[i+1][j],lengths[i][j+1]);
  const result = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue; }
    const x = i, y = j;
    while ((i < a.length || j < b.length) && a[i] !== b[j]) {
      if (j === b.length || (i < a.length && lengths[i+1][j] >= lengths[i][j+1])) i++;
      else j++;
    }
    const restore = a.slice(x,i);
    result.push({
      line:y+1, removed:b.slice(y,j).join('\n'), restore:restore.join('\n'),
      candidate:[...b.slice(0,y),...restore,...b.slice(j)].join('\n')
    });
  }
  return result;
}

export async function diagnose(before, after, report, measure, signal) {
  const changes = edits(before,after);
  const trials = [];
  let best = null;
  for (const {candidate,...edit} of changes.slice(0,5)) {
    if (signal?.aborted) throw Error('Stopped.');
    try {
      const run = await measure(candidate);
      if (signal?.aborted) throw Error('Stopped.');
      const restored = run.cases.filter((c,i) => c.first < 0 && report.cases[i].first >= 0).length;
      const introduced = run.cases.filter((c,i) => c.first >= 0 && report.cases[i].first < 0).length;
      const trial = {...edit, restored, introduced, remaining:run.changed, fullRevert:candidate===before};
      trials.push(trial);
      if (!introduced && restored && run.newErrors <= report.newErrors &&
          (!best || best.remaining > run.changed)) best = {...trial,candidate};
      if (best?.remaining === 0) break;
    } catch (e) {
      if (signal?.aborted) throw Error('Stopped.');
      trials.push({...edit,error:String(e.message).slice(0,240)});
    }
  }
  return {edits:changes.length,trials,best};
}

// Generate a portable Node test for an explicit path. Each step is checked, so
// even a transient difference that disappears at the end is reproducible.
export function journeyTest(report, index, side='before', target='solution.mjs', adapter=null) {
  const item = report.cases[index];
  if (!item || !['before','after'].includes(side)) throw Error('Choose a journey and an expected version.');
  const spec = {initial:report.initial, paths:[{name:item.name,steps:item.steps}]};
  const packed = value => JSON.stringify(canonical(value));
  return `// Run from the project root with node --test. Check every recorded step.
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load = file => import(pathToFileURL(resolve(file)).href);
const target = await load(${JSON.stringify(target)});
const step = ${adapter ? `(await load(${JSON.stringify(adapter)})).default(target)` : 'target.default'};

${canonical.toString()}
${walk.toString()}

const plan = JSON.parse(${packed(spec)});
const expected = JSON.parse(${packed(item[side])});
test(plan.paths[0].name, async () => {
  const actual = (await walk(step, plan)).traces[0];
  assert.deepStrictEqual(actual, expected);
});
`;
}
