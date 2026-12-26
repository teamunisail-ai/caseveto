import {canonical, createReview, count, contract} from './core.mjs';
import {tests} from './export.mjs';
import {presets, parseCases, edgeCases, execute, matrixFromColumns} from './playground.mjs';

const $ = id => document.getElementById(id);
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const renderValue = v => escape(canonical(v));
const original = JSON.parse($('matrix').textContent);
let review = createReview(original);
let answers = [], undoStack = [], manual = -1;
const dialog = $('modal');

function popup(title, html) {
  $('modalTitle').textContent = title;
  $('body').innerHTML = html;
  if (!dialog.open) dialog.showModal();
}
$('close').onclick = () => dialog.close();
function call(row) {
  return review.data.name + '(' + review.data.rows[row].args.map(v => canonical(v)).join(', ') + ')';
}
function pair(a) {
  return `<code>${escape(call(a.row))} → ${renderValue(a.value)}</code>`;
}
function update(next) {
  undoStack.push(answers);
  answers = next;
  manual = -1;
  if (dialog.open) dialog.close();
  render(true);
}
function change(row, value) {
  const next = answers.filter(a => a.row !== row);
  next.push({row, value});
  update(next);
}

function draw(state) {
  // Draw a bounded preview of the remaining minimax tree. Each terminal column
  // is allocated one slot per visible leaf, including equivalence classes.
  let leaves = 0;
  function visit(mask, level) {
    const row = review.plan(mask).row;
    const parts = row < 0 || level === 2 ? [] : review.groups[row].map(g => mask & g.mask).filter(Boolean);
    const children = parts.map(m => visit(m, level + 1));
    const y = children.length ? (children[0].y + children.at(-1).y) / 2 : leaves++;
    return {mask, y, children, level};
  }
  const root = visit(state.mask, 0);
  const unit = Math.min(23, 130 / leaves);
  const h = Math.max(4, Math.min(11, unit * .43));
  const lines = [], points = [];
  function paint(n, parent) {
    const x = state.depth === 0 ? 150 : 28 + n.level * (state.depth === 1 ? 244 : 122);
    const y = 70 + unit * (n.y - (leaves - 1) / 2);
    if (parent) {
      const mid = (x + parent.x) / 2;
      lines.push(`<path d="M${parent.x} ${parent.y} C${mid} ${parent.y},${mid} ${y},${x} ${y}" stroke="${n.level===1?'#8389fb':'#afb6da'}" stroke-width="1.7" fill="none"/>`);
    }
    const main = !n.level, terminal = review.plan(n.mask).row < 0;
    const r = main ? 16 : terminal && count(n.mask)===1 ? Math.min(h,6) : h;
    const color = main ? (state.mask ? '#414bf1' : '#b93425') : terminal ? '#168967' : '#5964f3';
    points.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${main ? color : terminal?'#d2faed':'#eff0ff'}" stroke="${color}" stroke-width="1.5"/>`);
    if (r > 7) points.push(`<text x="${x}" y="${y+4}" text-anchor="middle" font-family="monospace" font-weight="bold" font-size="${main?14:11}" fill="${main?'white':color}">${count(n.mask)}</text>`);
    for (const child of n.children) paint(child, {x,y});
  }
  paint(root);
  $('diagram').innerHTML = `<svg viewBox="0 0 300 140" role="img" aria-label="${count(state.mask)} candidates. Up to ${state.depth} more questions. Showing two levels."><title>Each branch is a possible answer. Green dots mark groups with no further differences.</title>${lines.join('')}${points.join('')}</svg>`;
  $('stats').innerHTML = `<div><strong>${count(state.mask)} / ${review.data.names.length}</strong><small>Candidates left</small></div><div><strong>${state.depth}</strong><small>Max auto questions</small></div>`;
}

function render(focus = false) {
  const {data} = review;
  const state = review.inspect(answers);
  const row = manual < 0 ? state.row : manual;
  const done = row < 0;
  const names = state.matches.map(n => `<code>${escape(n)}</code>`).join('');
  $('title').textContent = !done ? 'What should this return?' :
    !state.mask ? 'No candidate fits.' : state.matches.length === 1 ? 'One candidate fits.' : 'These candidates tie.';
  $('desc').textContent = !done ? 'Choose the behavior you expect. Each answer becomes a regression test.' :
    !state.mask ? 'Your expectations rule out every supplied implementation. Keep the tests to guide a fix.' :
    'These results apply only to the inputs you reviewed. Check another case or export your tests.';
  const controls = `<div class="controls"><button class="plain" id="browse">${icon('list')}All inputs (${data.rows.length})</button>
    <div class="actions"><button class="plain" id="undo" ${undoStack.length ? '' : 'disabled'}>${icon('back')}Undo</button>
    <button class="plain" id="reset" ${answers.length || manual >= 0 ? '' : 'disabled'}>${icon('restart')}Reset</button></div></div>`;
  if (!done) {
    const options = review.groups[row].filter(g => manual >= 0 || g.mask & state.mask);
    const args = data.rows[row].args.map(renderValue).join(', ');
    const buttons = options.map((g,i) => `<button class="choice" data-choice="${i}"><kbd>${String.fromCharCode(65+i)}</kbd><code>${renderValue(g.value)}</code>${icon('next')}</button>`).join('');
    $('question').innerHTML = `<div class="code"><div class="meta"><span>${manual < 0 ? 'Question ' + String(answers.length + 1).padStart(2, '0') : 'Manual review'}</span><span>Input #${row+1}</span></div>
       <code class="call"><b>${escape(data.name)}</b>(<em>${args}</em>)</code></div>
       <div class="choices"><div class="label">Expected output</div>${buttons}
       <button class="choice custom" id="other"><span aria-hidden="true">＋</span>Enter a different output</button>
       ${manual >= 0 ? '<button class="plain" id="resume">Back to automatic review</button>' : ''}</div>${controls}`;
    document.querySelectorAll('[data-choice]').forEach((b,i) => b.onclick = () => change(row, options[i].value));
    $('other').onclick = () => custom(row);
    if ($('resume')) $('resume').onclick = () => { manual = -1; render(true); };
  } else {
    const proof = review.certificate(answers);
    const lines = proof.length ? proof.map(pair).join('') : 'All implementations agree on the supplied inputs.';
    const close = data.names.map((n,i) => ({n, misses:answers.filter(a => !(review.support(a) & (1<<i))).length}))
      .sort((a,b) => a.misses - b.misses)[0];
    $('question').innerHTML = `<div class="result">
      ${state.mask ? '<div class="winner"><strong>Matching implementations</strong>' + names + '</div>' :
        `<div class="issue"><strong>Closest by number of cases</strong><code>${escape(close.n)} · ${close.misses} of ${answers.length} failed</code></div>`}
      <div class="label">${state.mask ? 'Smallest supporting set' : 'Smallest conflict'}</div>
      <div class="proof">${lines}</div>
      <p>${!state.mask ? 'No supplied function passes this set, even if you drop all other expectations.' : 'These cases alone leave the same matches. Export includes every reviewed case.'}</p>
      <button id="more">Review another input ${icon('next')}</button>
      </div>${controls}`;
    $('more').onclick = browse;
  }
  $('browse').onclick = browse;
  $('undo').onclick = () => { if (undoStack.length) { answers = undoStack.pop(); manual = -1; render(true); } };
  $('reset').onclick = () => update([]);
  draw(state);
  $('n').textContent = answers.length;
  $('history').innerHTML = answers.map((a,i) => `<button class="entry" data-edit="${i}" title="Review this decision">${pair(a)}${icon('next')}</button>`).join('') ||
    '<p>Choose an output to add your first test.</p>';
  document.querySelectorAll('[data-edit]').forEach((b,i) => b.onclick = () => edit(answers[i]));
  $('download').disabled = !answers.length;
  if (focus) {
    $('title').focus({preventScroll:true});
    if ($('title').getBoundingClientRect().top < 0) $('title').scrollIntoView({block:'start'});
  }
}

function custom(row) {
  popup('Different output', `<code>${escape(call(row))}</code><p>Enter JSON. Wrap strings in double quotes. A new value can rule out all remaining candidates.</p>
   <textarea rows="4" id="value" aria-label="Expected output in JSON" placeholder='"my-result"'></textarea><div class="error" role="alert" id="error"></div><button id="apply" class="primary">Save expectation</button>`);
  $('value').focus();
  $('apply').onclick = () => {
    try {
      if ($('value').value.length > 20000) throw Error('Limit the result to 20,000 characters.');
      const value = JSON.parse($('value').value);
      canonical(value);
      change(row, value);
    } catch (err) { $('error').textContent = err.message; }
  };
}
function edit(a) {
  popup('Reviewed case', `${pair(a)}<button class="primary" id="revise">Change output</button><button id="remove">Remove case</button>`);
  $('revise').onclick = () => { manual = a.row; dialog.close(); render(true); };
  $('remove').onclick = () => update(answers.filter(x => x !== a));
}
function browse() {
  popup('All inputs', '<p>Pick any case, even one the remaining candidates agree on. You can replace an earlier decision.</p>' +
    review.data.rows.map((_,i) => {
      const saved = answers.find(a => a.row === i);
      return `<button class="entry ${saved?'done':''}" data-row="${i}"><code>${escape(call(i))}</code><small>${saved?'Reviewed':review.groups[i].length + ' outputs'}</small></button>`;
    }).join(''));
  document.querySelectorAll('[data-row]').forEach((b,i) => b.onclick = () => { manual = i; dialog.close(); render(true); });
}
$('helpBtn').onclick = () => { popup('How it works', `<p><b>Time Machine.</b> Compare two functions that take a state and an action. Run the same sequences through both versions. Use the timeline to inspect the first changed step, test a rollback or download a regression test. Differences may be intentional.</p><p><b>Playground.</b> Paste JavaScript functions in the editors and add JSON inputs. Run comparison shows all outputs. Review blindly hides version names while you decide. Use the Python CLI adapter with Load matrix for Python functions.</p>
<p><b>1. Pick behavior.</b> Every option is an observed result for the displayed input. Press A, B or C, click an output, or enter your own. Implementation names stay hidden in the questions. The matrix itself includes names.</p>
<p><b>2. Follow the split.</b> Each branch represents one possible answer. Numbers count candidates. Green dots mark groups that cannot be split further. The diagram previews two levels. The question bound assumes automatic review without edits.</p>
<p><b>3. Challenge a match.</b> Open All inputs to review extra cases. If no candidate fits, the smallest conflict shows which expectations rule them out together.</p>
<p><b>4. Export tests.</b> Use a default export in solution.mjs or a solve function in solution.py. Save your tests before closing the tab. Reviews live in memory.</p>
<p>To compare a Python module, run the CLI on your computer and open the resulting matrix here.</p><code>node cli.mjs matrix examples/rounding.py matrix.json</code><button id="original">Review original matrix · ${escape(original.name)}</button>`);
  $('original').onclick = () => startReview(original);
};
$('loadBtn').onclick = () => {
  popup('Load a matrix', `<p>Upload or paste a JSON table of observed results. Each row has one output per candidate, in order. Loading replaces the current review.</p>
    <input type="file" id="upload" aria-label="Choose JSON matrix" accept=".json,application/json">
    <textarea id="raw" aria-label="Matrix JSON" rows="10" spellcheck="false"></textarea>
    <div class="error" role="alert" id="error"></div>
    <div class="row"><button id="sample">Use example</button><button class="primary" id="apply">Start new review</button></div>`);
  $('raw').value = JSON.stringify(review.data, null, 2);
  $('sample').onclick = () => {
    $('raw').value = JSON.stringify({name:'double', names:['a','b'], rows:[{args:['2'],outputs:[4,'22']},{args:[2],outputs:[4,4]}]},null,2);
  };
  $('upload').onchange = async () => {
    const file = $('upload').files[0];
    if (!file) return;
    const raw = $('raw'), error = $('error');
    if (file.size > 4000000) { error.textContent = 'Choose a file smaller than 4 MB.'; return; }
    try { raw.value = await file.text(); error.textContent = ''; }
    catch { error.textContent = 'Could not read the file.'; }
  };
  $('apply').onclick = () => {
    try {
      const next = createReview(JSON.parse($('raw').value));
      review = next; reviewOrigin = null;
      answers = []; manual = -1; undoStack = [];
      dialog.close(); showPane(false); render(true);
    } catch (err) { $('error').textContent = err.message; }
  };
};
$('download').onclick = () => {
  if (!answers.length) return;
  const format = $('format').value;
  const filename = {node:'caseveto.test.mjs', python:'test_caseveto.py', json:'contract.json'}[format];
  const body = tests(contract(review.data, answers), format);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], {type:'text/plain;charset=utf-8'}));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
document.addEventListener('keydown', e => {
  if ($('reviewPane').hidden || dialog.open || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT') return;
  if (/^[a-l]$/i.test(e.key)) document.querySelectorAll('[data-choice]')[e.key.toUpperCase().charCodeAt(0)-65]?.click();
});
render();

// Playground state is separate from the last review, so switching tabs never runs code.
let comparison = null, running = null, editorCount = 0;
let currentName = 'compare', changed = false, reviewOrigin = null;
const startedInLab = review.data.playground === true;
function showPane(lab) {
  $('timePane').hidden = true;
  $('timeTab').setAttribute('aria-pressed', 'false');
  $('lab').hidden = !lab;
  $('reviewPane').hidden = lab;
  $('labTab').setAttribute('aria-pressed', String(lab));
  $('reviewTab').setAttribute('aria-pressed', String(!lab));
}
$('labTab').onclick = () => showPane(true);
$('reviewTab').onclick = () => {
  if (comparison && !answers.length && (reviewOrigin || startedInLab && review.data.playground)) {
    startReview(comparison);
  } else showPane(false);
};

function notice(text, error = false) {
  $('runNotice').textContent = text;
  $('runNotice').className = error ? 'error' : '';
}
function invalidate() {
  comparison = null;
  $('comparison').hidden = true;
  changed = true;
  notice('Inputs or code changed. Run again to compare.');
}
function editorValues() {
  return Array.from({length:editorCount}, (_,i) => $('code'+i).value);
}
function editors(values) {
  editorCount = values.length;
  $('editors').innerHTML = values.map((_,i) => `<div class="editor">
    <div class="editorHead"><label for="code${i}"><span>${String.fromCharCode(65+i)}</span> Version ${String.fromCharCode(65+i)}</label>
    ${values.length > 2 ? `<button class="remove" id="drop${i}" aria-label="Remove version ${String.fromCharCode(65+i)}">${icon('x')}</button>` : '<small>JavaScript</small>'}</div>
    <textarea id="code${i}" rows="5" spellcheck="false" autocapitalize="off" placeholder="x => x * 2"></textarea></div>`).join('');
  values.forEach((code,i) => {
    const field = $('code'+i);
    field.value = code;
    field.oninput = () => { currentName = 'compare'; invalidate(); };
    if (values.length > 2) $('drop'+i).onclick = () => {
      editors(editorValues().filter((_,j) => j !== i));
      invalidate();
    };
  });
  $('addVersion').disabled = editorCount >= 4;
}
$('addVersion').onclick = () => {
  if (editorCount >= 4) return;
  editors([...editorValues(),'']);
  invalidate();
  $('code'+(editorCount-1)).focus();
};
function inputHint() {
  $('inputHint').textContent = $('mode').value === 'many'
    ? 'One argument list per line. For add(2, 3), enter [2, 3].'
    : 'One JSON value per line. Try [5, 12, 3], 42 or "some text".';
}
$('mode').onchange = () => { inputHint(); invalidate(); };
$('inputs').oninput = invalidate;
$('edge').onclick = () => {
  try {
    const many = $('mode').value === 'many';
    const inputs = parseCases($('inputs').value,many);
    const extra = edgeCases(inputs);
    if (!extra.length) return notice('No new edge cases for these inputs. Try another example.');
    const next = [...inputs,...extra].map(a => JSON.stringify(many ? a : a[0])).join('\n');
    if (next.length > 60000) throw Error('The added cases would exceed 60,000 characters.');
    $('inputs').value = next;
    invalidate();
    notice('Added ' + extra.length + ' edge cases. Run again to test them.');
  } catch (err) { notice(err.message,true); }
};

function results(data) {
  comparison = data;
  const rows = data.rows.map((row,index) => ({...row, index, diff:new Set(row.outputs.map(v => canonical(v))).size > 1}));
  const n = rows.filter(r => r.diff).length;
  $('summary').textContent = n + ' of ' + rows.length + ' inputs differ';
  const subset = rows.filter(r => !$('diffOnly').checked || r.diff);
  const header = ['Input',...data.names,'Result'].map(name => '<th scope="col">'+escape(name)+'</th>').join('');
  const body = subset.map(r => `<tr class="${r.diff?'different':'equal'}"><td><code>${r.args.length ? r.args.map(renderValue).join(', ') : '()'}</code></td>${r.outputs.map(v => '<td><code>'+renderValue(v)+'</code></td>').join('')}<td><button class="pickRow" data-pick="${r.index}" title="Choose expected output for input ${r.index+1}"><span>${r.diff?'Different':'Same'}</span>${icon('next')}</button></td></tr>`).join('');
  $('table').innerHTML = subset.length ? `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>` : '<p>All versions agree on these inputs. Try adding edge cases.</p>';
  document.querySelectorAll('[data-pick]').forEach((button,i) => {
    button.onclick = () => startReview(data, subset[i].index);
  });
  $('comparison').hidden = false;
}
$('diffOnly').onchange = () => { if (comparison) results(comparison); };

function applyPreset(id) {
  const preset = presets[id];
  changed = false;
  $('preset').value = String(id);
  $('mode').value = preset?.many ? 'many' : 'one';
  $('diffOnly').checked = false;
  currentName = preset?.name || 'compare';
  inputHint();
  notice('');
  if (!preset) {
    editors(['','']);
    $('inputs').value = '';
    comparison = null;
    $('comparison').hidden = true;
    $('code0').focus();
    return;
  }
  editors(preset.versions.map(fn => fn.toString()));
  $('inputs').value = preset.values.map(v => JSON.stringify(v)).join('\n');
  const inputs = parseCases($('inputs').value,preset.many);
  // Show an immediate preview using only the bundled functions.
  const columns = preset.versions.map(fn => inputs.map(args => fn(...JSON.parse(canonical(args)))));
  results(matrixFromColumns(preset.name,inputs,columns));
}
function requestPreset(id) {
  if (!changed) { activePreset = String(id); return applyPreset(id); }
  const old = activePreset;
  $('preset').value = old;
  popup('Replace your edits?', '<p>Switching examples will replace the functions and inputs in the playground. Your review stays available.</p><button id="replace" class="primary">Replace edits</button><button id="keep">Keep editing</button>');
  $('replace').onclick = () => { dialog.close(); activePreset = String(id); applyPreset(id); };
  $('keep').onclick = () => dialog.close();
}
let activePreset = '0';
$('preset').innerHTML = presets.map((p,i) => `<option value="${i}">${escape(p.label)}</option>`).join('')+'<option value="-1">Your own code</option>';
$('preset').onchange = () => requestPreset(Number($('preset').value));
$('blank').onclick = () => requestPreset(-1);

function startReview(data, selected = -1) {
  const activate = () => {
    if (reviewOrigin !== data) {
      review = createReview(data);
      reviewOrigin = data;
      answers = []; undoStack = []; manual = -1;
    }
    manual = selected;
    dialog.close();
    showPane(false);
    render(true);
    $('reviewTab').scrollIntoView({block:'start'});
  };
  if (!answers.length || reviewOrigin === data) return activate();
  popup('Start a new review?', '<p>Your current test cases will be cleared. Export them first if you want to keep them.</p><button class="primary" id="replace">Start new review</button><button id="keep">Cancel</button>');
  $('replace').onclick = activate;
  $('keep').onclick = () => dialog.close();
}
$('useResults').onclick = () => { if (comparison) startReview(comparison); };

function busy(on) {
  for (const id of ['mode','inputs','edge','preset','blank','run','blind','addVersion','loadBtn','reviewTab'])
    $(id).disabled = on || (id === 'addVersion' && editorCount >= 4);
  for (let i=0;i<editorCount;i++) {
    $('code'+i).readOnly = on;
    if (editorCount > 2) $('drop'+i).disabled = on;
  }
  $('stop').hidden = !on;
}
async function compare(blind) {
  if (running) return;
  const controller = new AbortController();
  running = controller;
  busy(true);
  notice('Comparing versions…');
  $('comparison').hidden = true;
  try {
    const inputs = parseCases($('inputs').value,$('mode').value === 'many');
    const codes = editorValues();
    const columns = await Promise.all(codes.map(async (code,i) => {
      try { return await execute(code,inputs,controller.signal); }
      catch (err) { throw Error('Version '+String.fromCharCode(65+i)+' · '+err.message); }
    }));
    const next = matrixFromColumns(currentName,inputs,columns);
    const data = reviewOrigin && canonical(reviewOrigin) === canonical(next) ? reviewOrigin : next;
    notice('');
    if (blind) {
      comparison = null;
      startReview(data);
    } else {
      $('diffOnly').checked = false;
      results(data);
      $('comparison').scrollIntoView({block:'nearest'});
    }
  } catch (err) {
    notice(controller.signal.aborted ? 'Comparison stopped.' : err.message,true);
  } finally {
    controller.abort();
    running = null;
    busy(false);
  }
}
$('run').onclick = () => compare(false);
$('blind').onclick = () => compare(true);
$('stop').onclick = () => running?.abort();
applyPreset(0);
showPane(startedInLab);
if (startedInLab) {
  review = createReview(comparison);
  reviewOrigin = comparison;
  render();
}
