import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonical, createReview, validate} from '../src/core.mjs';
import {capture} from '../src/load.mjs';
import slug from '../examples/slug.mjs';

function example(table) {
  const names = table[0].map((_, i) => 'fn' + i);
  return createReview({name:'f', names, rows:table.map((outputs, i) => ({args:[i], outputs}))});
}

test('all six demo functions are identified in exactly two decisions', async () => {
  const r = createReview(await capture(slug));
  assert.equal(r.inspect([]).depth, 2);
  for (let i = 0; i < 6; i++) {
    const answers = [];
    while (r.inspect(answers).row >= 0) {
      const {row} = r.inspect(answers);
      answers.push({row, value:r.data.rows[row].outputs[i]});
    }
    assert.equal(answers.length, 2);
    assert.deepEqual(r.inspect(answers).matches, [r.data.names[i]]);
  }
});

test('observationally equal candidates remain tied after every split', () => {
  const r = example([[1, 1, 2], [{x:1,y:2}, {y:2,x:1}, true]]);
  const s = r.inspect([{row:0, value:1}]);
  assert.equal(s.depth, 0);
  assert.deepEqual(s.matches, ['fn0','fn1']);
  assert.equal(r.inspect([{row:0, value:'1'}]).mask, 0);
});

test('JSON equality ignores object order but preserves nested types and array order', () => {
  assert.equal(canonical({a:1,b:[true,null]}),canonical({b:[true,null],a:1}));
  assert.notEqual(canonical([true,2]), canonical([1,2]));
  assert.notEqual(canonical([1,2]), canonical([2,1]));
  for (const v of [undefined, NaN, Infinity, new Date(), 2n, 2 ** 54, Array(2)])
    assert.throws(() => canonical(v));
});

test('matrix validation rejects ambiguous and unbounded inputs', () => {
  const data = example([[1,2]]).data;
  for (const names of [['A'],['a','a'], Array.from({length:13},(_,i) => String(i))])
    assert.throws(() => validate({...data, names}));
  assert.throws(() => validate({...data, rows:[...data.rows,...data.rows]}), /Duplicate/);
  assert.throws(() => validate({...data, name:'bad()'}));
  assert.throws(() => validate({...data, names:['a','b','c']}));
});

test('independent exhaustive search agrees on all 4096 four-candidate binary tables', () => {
  // Enumerate arrays of surviving indices, without the planner or its mask code.
  function optimum(table, ids) {
    let best = Infinity;
    for (const row of table) {
      const left = ids.filter(i => row[i] === 0);
      const right = ids.filter(i => row[i] === 1);
      if (left.length && right.length)
        best = Math.min(best, 1 + Math.max(optimum(table,left), optimum(table,right)));
    }
    return best === Infinity ? 0 : best;
  }
  for (let bits = 0; bits < 4096; bits++) {
    const table = Array.from({length:3}, (_,j) => Array.from({length:4}, (_,i) => bits >> (j*4+i) & 1));
    const r = example(table);
    const got = r.inspect([]);
    assert.equal(got.depth, optimum(table,[0,1,2,3]));
    if (got.row >= 0) {
      const groupDepths = [0,1].map(v => optimum(table,[0,1,2,3].filter(i => table[got.row][i] === v)));
      assert.equal(Math.max(...groupDepths) + 1, got.depth);
    }
  }
});

test('minimum conflict can require three expectations, even with redundant evidence', () => {
  const r = example([[1,1,1],[1,1,0],[1,0,1],[0,1,1],[1,0,1]]);
  const answers = r.data.rows.map((_,row) => ({row, value:1}));
  const proof = r.certificate(answers);
  assert.equal(proof.length,3);
  assert.equal(r.inspect(proof).mask,0);
  for (const a of proof) assert.ok(r.inspect(proof.filter(x => x !== a)).mask);
  const custom = {row:0, value:null};
  assert.deepEqual(r.certificate([...answers,custom]),[custom]);
});

test('minimum support agrees with enumeration on 250 multi-output reviews', () => {
  let seed = 927;
  function random(n) { seed = (1664525*seed + 1013904223) >>> 0; return Math.floor(seed / 2**32 * n); }
  for (let run = 0; run < 250; run++) {
    const table = Array.from({length:6}, () => Array.from({length:7}, () => random(3)));
    const r = example(table);
    const answers = table.map((col,row) => ({row,value:col[random(7)]}));
    const subset = r.certificate(answers);
    function survivors(a) { return [0,1,2,3,4,5,6].filter(i => a.every(x => table[x.row][i] === x.value)).join(); }
    const want = survivors(answers);
    assert.equal(survivors(subset), want);
    for (let bits = 0; bits < 64; bits++) {
      const check = answers.filter((_,i) => (bits >> i) & 1);
      if (check.length < subset.length) assert.notEqual(survivors(check), want);
    }
  }
});

test('async functions and mutating candidates have independent inputs', async () => {
  const input = [[['a','b']]];
  const data = await capture({name:'f', inputs:input, candidates:{
    async reverse(a) { return a.reverse(); }, same:a => a
  }});
  assert.deepEqual(data.rows[0].outputs,[['b','a'],['a','b']]);
  assert.deepEqual(input,[[['a','b']]]);
  await assert.rejects(capture({name:'f', inputs:input, candidates:{bad:() => undefined, good:() => 1}}), /bad, row 1/);
});
