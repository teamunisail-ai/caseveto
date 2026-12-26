// Shared between Node and the standalone reviewer. Only JSON values cross the boundary.
export function canonical(value, depth = 0) {
  if (depth > 32) throw Error('JSON nesting exceeds 32 levels');
  if (value === null || typeof value === 'boolean' || typeof value === 'string')
    return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER)
    return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (value.length > 20000 || Object.keys(value).length !== value.length)
      throw Error('Expected a dense JSON array of at most 20000 items');
    return '[' + Array.from(value, x => canonical(x, depth + 1)).join(',') + ']';
  }
  if (typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    const fields = Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k], depth + 1));
    return '{' + fields.join(',') + '}';
  }
  throw Error('Expected plain JSON data with finite numbers in the safe range');
}

export function validate(matrix) {
  const {name, names, rows} = matrix ?? {};
  if (typeof name !== 'string' || !/^[A-Za-z_]\w{0,59}$/.test(name)) throw Error('Use a simple function name');
  if (!Array.isArray(names) || names.length < 2 || names.length > 12 ||
      names.some(n => typeof n !== 'string' || !n.trim() || n.length > 80) ||
      new Set(names).size !== names.length) throw Error('Supply 2–12 unique candidate names');
  if (!Array.isArray(rows) || !rows.length || rows.length > 120) throw Error('Supply 1–120 inputs');
  const seen = new Set();
  const clean = rows.map((row, i) => {
    if (!Array.isArray(row?.args) || !Array.isArray(row.outputs) || row.outputs.length !== names.length)
      throw Error('Check arguments and output count in row ' + (i + 1));
    const args = canonical(row.args);
    if (seen.has(args)) throw Error('Duplicate input at row ' + (i + 1));
    seen.add(args);
    return {args: row.args, outputs: row.outputs};
  });
  const data = {name, names, rows: clean};
  if (matrix.playground === true) data.playground = true;
  if (canonical(data).length > 1000000) throw Error('Review exceeds one million characters');
  return data;
}

export function count(mask) {
  let n = 0;
  for (; mask; mask &= mask - 1) n++;
  return n;
}

export function createReview(matrix) {
  const data = validate(matrix);
  const all = (1 << data.names.length) - 1;
  // A bit identifies a function. Each distinct output owns a disjoint group.
  const groups = data.rows.map(({outputs}) => {
    const map = new Map();
    outputs.forEach((value, i) => {
      const key = canonical(value);
      map.set(key, (map.get(key) || 0) | (1 << i));
    });
    return [...map].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, mask]) => ({value: JSON.parse(key), mask}));
  });
  const memo = new Map();
  function plan(mask) {
    if (memo.has(mask)) return memo.get(mask);
    let best = {depth: 0, row: -1, worst: 0};
    if (count(mask) > 1) {
      for (let i = 0; i < groups.length; i++) {
        const parts = groups[i].map(g => mask & g.mask).filter(Boolean);
        if (parts.length < 2) continue;
        const depth = 1 + Math.max(...parts.map(part => plan(part).depth));
        const worst = Math.max(...parts.map(count));
        if (!best.depth || depth < best.depth || (depth === best.depth && worst < best.worst))
          best = {depth, row: i, worst};
        if (depth === 1 && worst === 1) break;
      }
    }
    memo.set(mask, best);
    return best;
  }

  function support({row, value}) {
    if (!Number.isInteger(row) || !groups[row]) throw Error('Unknown input');
    const key = canonical(value);
    return groups[row].find(g => canonical(g.value) === key)?.mask ?? 0;
  }

  // Shortest subset of decisions leaving exactly the same survivors.
  // At mask 0 this is a minimum certificate that every candidate fails.
  function certificate(answers) {
    const paths = new Map([[all, []]]);
    let target = all;
    for (const a of answers) {
      const m = support(a);
      target &= m;
      for (const [prev, path] of [...paths]) {
        const next = prev & m;
        if (!paths.has(next) || paths.get(next).length > path.length + 1)
          paths.set(next, [...path, a]);
      }
    }
    return paths.get(target);
  }

  function inspect(answers) {
    const mask = answers.reduce((m, a) => m & support(a), all);
    const matches = data.names.filter((_, i) => mask & (1 << i));
    return {mask, matches, ...plan(mask)};
  }
  return {data, groups, all, plan, inspect, support, certificate};
}

export function contract(data, answers) {
  return {name: data.name, cases: answers.map(({row, value}) => ({args: data.rows[row].args, expected: value}))};
}
