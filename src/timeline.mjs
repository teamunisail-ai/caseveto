import {buildPlan,walk,impact,diagnose,journeyTest} from './time.mjs';
import {execute,expression} from './playground.mjs';

const timeExamples = [
  {
    initial:{filter:'All', saved:[]}, steps:['Save debounce.js','Filter JavaScript','Clear filters','Save retry.py'],
    before:(state, action) => {
      if (action === 'Filter JavaScript') return {...state, filter:'JavaScript'};
      if (action === 'Clear filters') return {...state, filter:'All'};
      if (action.startsWith('Save ')) {
        const name = action.slice(5);
        return {...state, saved:[...new Set([...state.saved,name])]};
      }
      return state;
    },
    after:(state, action) => {
      if (action === 'Filter JavaScript') return {...state, filter:'JavaScript'};
      if (action === 'Clear filters') return {filter:'All', saved:[]};
      if (action.startsWith('Save ')) {
        const name = action.slice(5);
        if (state.saved.includes(name)) return state;
        return {...state, saved:[...state.saved,name]};
      }
      return state;
    }
  },
  {
    initial:{items:0}, steps:['Add','Add','Remove','Remove','Remove'],
    before:(state, action) => {
      const delta = action === 'Add' ? 1 : -1;
      return {items:Math.max(0, state.items + delta)};
    },
    after:(state, action) => {
      const delta = action === 'Add' ? 1 : -1;
      return {items:state.items + delta};
    }
  },
  {
    initial:{text:'',history:[]}, steps:['A','B','Undo','Undo'],
    before:(state, action) => {
      if (action === 'Undo') {
        if (!state.history.length) return state;
        return {text:state.history.at(-1), history:state.history.slice(0,-1)};
      }
      return {text:state.text+action, history:[...state.history,state.text]};
    },
    after:(state, action) => {
      if (action === 'Undo') {
        if (!state.history.length) throw Error('Nothing to undo');
        return {text:state.history.at(-1), history:[]};
      }
      return {text:state.text+action, history:[...state.history,state.text]};
    }
  },
  {
    initial:0, steps:[1,2,-1],
    before:(state, action) => state + action,
    after:(state, action) => state + action
  }
];

function timeDownload(body, filename) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'}));
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
}
function shortAction(value) {
  const str = typeof value === 'string' ? value : canonical(value);
  return str.length > 35 ? str.slice(0,32) + '…' : str;
}
async function measureTime(code,plan,signal) {
  const job = `async plan => {
    ${walk.toString()}
    const step = (
    ${expression(code)}
    );
    return walk(step, plan);
  }`;
  const [result] = await execute(job,[[plan]],signal,6000000);
  return result;
}

let timeData = null, timeBusy = null, activePath = 0, position = 0, playing = null;
let timeEdited = false, exampleId = 0;
const timeInputs = ['oldStep','newStep','initialState','sequence'];
function stopPlay() {
  clearInterval(playing);
  playing = null;
  $('replay').textContent = 'Replay';
}
function timeMessage(message, error=false) {
  $('timeNotice').textContent = message;
  $('timeNotice').className = error ? 'error' : '';
}
function timeLock(controller) {
  timeBusy = controller;
  for (const id of [...timeInputs,'runTime','locate','journeyPreset','journeyLimit']) $(id).disabled = !!controller;
  $('stopTime').hidden = !controller;
  $('openImpact').disabled = !!controller;
  $('featureSelect').disabled = !!controller;
  if (!controller && timeData) $('locate').disabled = !timeData.report.changed;
}
function importedMode(on) {
  $('featureSelect').hidden = !on;
  $('timeExport').hidden = on;
  $('fixPanel').hidden = on;
  $('readOnlyHint').textContent = on ? 'Read-only replay. Run comparison to return to the editor data.' :
    'Load report.json from GitHub Actions to replay a pull request.';
}
function invalidateTime() {
  importedMode(false);
  stopPlay();
  timeData = null;
  $('impact').hidden = true;
  timeMessage('Run the comparison to refresh the report.');
}
timeInputs.forEach(id => { $(id).oninput = () => { timeEdited = true; invalidateTime(); }; });
$('journeyLimit').onchange = invalidateTime;
$('stopTime').onclick = () => timeBusy?.abort();
function setTimeExample(index) {
  const item = timeExamples[index];
  exampleId = index;
  timeEdited = false;
  $('journeyPreset').value = String(index);
  $('initialState').value = JSON.stringify(item.initial);
  $('sequence').value = JSON.stringify(item.steps);
  $('oldStep').value = item.before.toString();
  $('newStep').value = item.after.toString();
  $('timeEdit').open = index === 3;
  $('journeyLimit').value = '500';
  invalidateTime();
  timeMessage('');
}
$('journeyPreset').onchange = () => {
  const next = Number($('journeyPreset').value);
  const loadExample = () => {
    setTimeExample(next);
    if (next !== 3) return runJourneys(false);
  };
  if (!timeEdited) return loadExample();
  $('journeyPreset').value = String(exampleId);
  popup('Switch scenarios?', '<p>This replaces your edited actions and functions.</p><button class="primary" id="replaceTime">Replace edits</button><button id="keepTime">Keep editing</button>');
  $('replaceTime').onclick = () => { dialog.close(); return loadExample(); };
  $('keepTime').onclick = () => dialog.close();
};

function timePlan() {
  let initial, sequence;
  try { initial = JSON.parse($('initialState').value); }
  catch { throw Error('Enter the starting state as JSON.'); }
  try { sequence = JSON.parse($('sequence').value); }
  catch { throw Error('Enter the sequence as a JSON array.'); }
  if (!Array.isArray(sequence) || !sequence.length || sequence.length > 30)
    throw Error('Enter 1–30 actions in a JSON array.');
  const actions = [...new Map(sequence.map(a => [canonical(a),a])).values()];
  return buildPlan({initial,actions, journeys:[{name:'Your sequence',steps:sequence}],
    depth:8,limit:Number($('journeyLimit').value)});
}

async function runJourneys(edited = true) {
  if (timeBusy) return;
  invalidateTime();
  const controller = new AbortController();
  timeLock(controller);
  try {
    const plan = timePlan();
    const oldCode = $('oldStep').value, newCode = $('newStep').value;
    timeMessage('Running ' + plan.paths.length + ' journeys…');
    // Immediate previews only use bundled functions. Edited text always uses workers.
    const run = async (code,side) => {
      try {
        return edited ? await measureTime(code,plan,controller.signal) : await walk(timeExamples[exampleId][side],plan);
      } catch (err) { throw Error((side === 'before' ? 'Before' : 'After') + ' · ' + err.message); }
    };
    const [previous,current] = await Promise.all([run(oldCode,'before'),run(newCode,'after')]);
    if (controller.signal.aborted) throw Error('Stopped.');
    const report = impact(plan,previous,current);
    timeData = {plan,previous,oldCode,newCode,report};
    timeMessage('');
    showReport(report);
    if (edited) $('metrics').scrollIntoView({block:'nearest'});
  } catch (err) {
    timeMessage(controller.signal.aborted ? 'Stopped.' : err.message,true);
  } finally { controller.abort(); timeLock(null); }
}
$('runTime').onclick = () => runJourneys();

function showReport(r) {
  const stats = [[r.total,'Journeys'],[r.changed,'Changed'],[r.newErrors,'New errors'],[r.sharedErrors,'Shared errors']];
  $('metrics').innerHTML = stats.map(([n,label],i) => `<div class="panel metric ${i && n?'warn':''}"><b>${n}</b><small>${label}</small></div>`).join('');
  $('impact').hidden = false;
  const {before,after} = r.timing;
  $('timeCost').textContent = before.calls ?
    'Action time · Before '+before.milliseconds+' ms ('+before.calls+' calls) · After '+after.milliseconds+' ms ('+after.calls+' calls). Single run, timings vary.' :
    'Recorded steps only. Timing details are in the original report.';
  $('caseSelect').innerHTML = r.cases.map((c,i) => `<option value="${i}">${escape(c.name)} · ${c.status}</option>`).join('');
  $('shortPath').disabled = !r.changed;
  $('locate').disabled = !r.changed;
  $('diagnosis').textContent = r.changed ? 'Reverse one edit at a time in a copy and rerun the journeys. Your code stays untouched.' :
    r.sharedErrors ? 'Both versions threw the same error on some journeys. Inspect those steps.' : 'Both versions agree on every tested step. Try another action or a longer sequence.';
  $('correction').innerHTML = '';
  choosePath(0);
}
function choosePath(index) {
  stopPlay();
  activePath = index;
  $('caseSelect').value = String(index);
  const c = timeData.report.cases[index];
  position = c.first >= 0 ? c.first + 1 : Math.max(c.before.length,c.after.length);
  showStep();
}
function showStep() {
  const r = timeData.report, c = r.cases[activePath];
  const max = Math.max(c.before.length,c.after.length);
  const intro = c.first < 0 ? (c.status === 'Shared error' ? 'Both versions stopped with the same error.' : 'All recorded states match.') :
    `First difference at step ${c.first+1} · <code>${escape(c.field)}</code>`;
  $('traceInfo').innerHTML = `<strong>${intro}</strong>${position ? '<div>Action · <code>'+renderValue(c.steps[position-1])+'</code></div>' : '<div>Initial state</div>'}`;
  const labels = ['Start',...c.steps.slice(0,max).map((a,i) => (i+1)+' · '+shortAction(a))];
  $('timeSteps').innerHTML = labels.map((s,i) => `<button data-moment="${i}" class="${c.first>=0 && i===c.first+1?'split':''}" aria-pressed="${i===position}">${escape(s)}</button>`).join('');
  document.querySelectorAll('[data-moment]').forEach((b,i) => b.onclick = () => { stopPlay(); position=i; showStep(); });
  const old = position ? c.before[position-1] : {state:r.initial};
  const next = position ? c.after[position-1] : {state:r.initial};
  const different = !old || !next || canonical(old) !== canonical(next);
  $('states').innerHTML = [old,next].map((entry,i) => {
    const output = !entry ? 'Stopped at an earlier error' : 'error' in entry ? 'Error · '+entry.error : JSON.stringify(entry.state,null,2);
    return `<div class="snapshot ${different && i?'altered':''}"><b>${i?'After':'Before'}</b><pre>${escape(output)}</pre></div>`;
  }).join('');
  $('prevStep').disabled = position === 0;
  $('nextStep').disabled = position >= max;
}
$('caseSelect').onchange = () => choosePath(Number($('caseSelect').value));
$('shortPath').onclick = () => { if (timeData?.report.shortest >= 0) choosePath(timeData.report.shortest); };
$('prevStep').onclick = () => { stopPlay(); position--; showStep(); };
$('nextStep').onclick = () => { stopPlay(); position++; showStep(); };
$('replay').onclick = () => {
  if (playing) return stopPlay();
  const c = timeData.report.cases[activePath];
  const max = Math.max(c.before.length,c.after.length);
  position = 0; showStep();
  $('replay').textContent = 'Stop replay';
  playing = setInterval(() => {
    position++; showStep();
    if (position >= max) stopPlay();
  },950);
};
$('saveJourney').onclick = () => {
  const side = $('expectedSide').value || 'before';
  timeDownload(journeyTest(timeData.report,activePath,side),'journey.test.mjs');
};
$('saveReport').onclick = () => {
  const {report,checks} = timeData;
  timeDownload(JSON.stringify({...report,rollbacks:checks?.trials},null,2),'journeys.json');
};
$('locate').onclick = async () => {
  if (!timeData || timeBusy || !timeData.report.changed) return;
  const controller = new AbortController();
  timeLock(controller);
  $('correction').innerHTML = '';
  $('diagnosis').textContent = 'Testing edits in temporary copies…';
  const {oldCode,newCode,plan,previous,report} = timeData;
  try {
    const checks = await diagnose(oldCode,newCode,report,async source => {
      const run = await measureTime(source,plan,controller.signal);
      return impact(plan,previous,run);
    },controller.signal);
    timeData.checks = checks;
    const best = checks.best;
    if (!best) {
      $('diagnosis').textContent = checks.trials.length ? 'No tested single rollback reduced the differences without introducing a new changed journey. Inspect the first changed action.' : 'No editable block found. Check for nondeterminism or functions longer than 600 lines.';
      if (checks.trials[0]?.error) $('diagnosis').textContent += ' First trial · '+checks.trials[0].error;
      return;
    }
    $('diagnosis').textContent = 'Reverting the edit at line '+best.line+' restored '+best.restored+' of '+report.changed+' changed journeys. '+best.remaining+' still differ.'+(best.fullRevert?' This replaces the entire change.':'')+' Check that the previous behavior is intended.';
    $('correction').innerHTML = `<div class="timeGrid"><div class="snapshot altered"><b>Remove</b><pre>${escape(best.removed||'(nothing)')}</pre></div><div class="snapshot"><b>Restore</b><pre>${escape(best.restore||'(nothing)')}</pre></div></div>
      <button id="saveCandidate">Download tested version</button>`;
    $('saveCandidate').onclick = () => timeDownload('export default (\n'+expression(best.candidate)+'\n);\n','solution.mjs');
  } catch (err) { $('diagnosis').textContent = err.message; }
  finally { controller.abort(); timeLock(null); }
};

let timeLoaded = false;
function openTime() {
  $('lab').hidden = $('reviewPane').hidden = true;
  $('timePane').hidden = false;
  for (const id of ['reviewTab','labTab','timeTab']) $(id).setAttribute('aria-pressed',String(id==='timeTab'));
  if (!timeLoaded) {
    timeLoaded = true;
    setTimeExample(0);
    return runJourneys(false);
  }
}
$('timeTab').onclick = openTime;
if (startedInLab) openTime();

// Rebuild the verdict from recorded frames. Do not run functions, apply edits,
// or trust precomputed status text from a loaded report.
function readFeature(f) {
  if (!Array.isArray(f?.cases) || !f.cases.length || f.cases.length>2000)
    throw Error('Expected 1–2,000 recorded journeys per feature.');
  const paths = f.cases.map(c => {
    if (!Array.isArray(c.steps) || !c.steps.length || c.steps.length>30 ||
        typeof c.name !== 'string' || c.name.length>96) throw Error('Invalid recorded journey.');
    for (const frames of [c.before,c.after]) {
      if (!Array.isArray(frames) || !frames.length || frames.length>c.steps.length ||
          (frames.length < c.steps.length && typeof frames.at(-1)?.error !== 'string'))
        throw Error('Incomplete recorded states.');
      frames.forEach((frame,i) => {
        if (!frame || Object.keys(frame).length !== 1 ||
            (!Object.hasOwn(frame,'state') && !(i === frames.length-1 && typeof frame.error==='string')))
          throw Error('Invalid recorded step.');
      });
    }
    canonical(c);
    return {name:c.name,steps:c.steps};
  });
  canonical(f.initial);
  const run = side => ({traces:f.cases.map(c=>c[side]),elapsed:0,calls:0});
  return impact({initial:f.initial,paths},run('before'),run('after'));
}
let importedFeatures = [];
function openFeature(i) {
  stopPlay();
  const report = importedFeatures[i];
  timeData = {report};
  showReport(report);
  importedMode(true);
  timeMessage('Viewing saved results. No imported code was run.');
  if (report.shortest>=0) choosePath(report.shortest);
}
$('openImpact').onclick = () => $('impactFile').click();
$('featureSelect').onchange = () => openFeature(Number($('featureSelect').value));
$('impactFile').onchange = async () => {
  const file = $('impactFile').files[0];
  if (!file || timeBusy) return;
  timeLock(new AbortController());
  try {
    if (file.size>32000000) throw Error('Choose a report under 32 MB.');
    const data = JSON.parse(await file.text());
    const features = data.format === 'caseveto-time-1' ? data.features : [data];
    if (!Array.isArray(features) || !features.length || features.length>8) throw Error('Invalid feature list.');
    const parsed = features.map(readFeature);
    importedFeatures = parsed;
    $('featureSelect').innerHTML = features.map((f,i) => '<option value="'+i+'">'+
      escape(typeof f.name === 'string' ? f.name.slice(0,80) : 'Recorded sequence')+'</option>').join('');
    $('featureSelect').value = '0';
    openFeature(0);
  } catch (e) { timeMessage('Could not open report. '+e.message,true); }
  finally { $('impactFile').value = ''; timeLock(null); }
};
