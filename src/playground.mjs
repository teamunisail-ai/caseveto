import {canonical, validate} from './core.mjs';

// Functions stay in this module. Imported result matrices never supply executable code.
export const presets = [
  {
    label: 'Sort numbers', name: 'sortNumbers',
    values: [[10,2,1],[4,1,3],[-5,-12,0,3],[9,90,11],[],[2,2,1]],
    versions: [
      list => [...list].sort(),
      list => [...list].sort((a, b) => a - b)
    ]
  },
  {
    label: 'Remove duplicates', name: 'unique',
    values: [[3,1,3,2],[1,1,2],[],[7,7,7],[2,1,2,1]],
    versions: [
      list => [...new Set(list)],
      list => list.filter(n => list.indexOf(n) === list.lastIndexOf(n)),
      list => [...new Set(list)].sort((a, b) => a - b)
    ]
  },
  {
    label: 'Round decimals', name: 'roundNumber',
    values: [1.9,-1.9,-0.5,0,2.5,3.01],
    versions: [n => Math.round(n), n => Math.floor(n), n => Math.trunc(n)]
  },
  {
    label: 'Clean text', name: 'cleanText',
    values: ['  Learn   JavaScript  ', 'CaseVeto', 'a   b', '   ', 'École', 'code'],
    versions: [
      text => text.trim(),
      text => text.trim().replace(/\s+/g, ' '),
      text => text.trim().replace(/\s+/g, ' ').toLowerCase()
    ]
  },
  {
    label: 'Default values', name: 'fallback', many:true,
    values: [[0,7],[false,true],['','test'],[null,'default'],['ok','fallback']],
    versions: [(value, other) => value || other, (value, other) => value ?? other,
      (value, other) => value == null || value === '' ? other : value]
  },
  {
    label: 'Check palindromes', name: 'isPalindrome',
    values: ['Racecar','level','Was it a cat I saw','coding',''],
    versions: [
      text => text === [...text].reverse().join(''),
      text => {
        const s = text.toLowerCase().replace(/\s/g, '');
        return s === [...s].reverse().join('');
      }
    ]
  }
];

export function parseCases(text, many) {
  const inputs = [], seen = new Set();
  if (text.length > 60000) throw Error('Use at most 60,000 characters for inputs.');
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    if (!line) continue;
    const prefix = 'Line ' + (i + 1) + ' · ';
    let value;
    try { value = JSON.parse(line); }
    catch { throw Error(prefix + 'Use JSON such as 42, [3,1,2] or "some text".'); }
    if (many && !Array.isArray(value)) throw Error(prefix + 'Use [arg1, arg2] for multiple arguments.');
    const args = many ? value : [value];
    const key = canonical(args);
    if (seen.has(key)) continue;
    seen.add(key);
    inputs.push(args);
  }
  if (!inputs.length || inputs.length > 120) throw Error('Enter 1–120 distinct inputs, one per line.');
  return inputs;
}

// Vary one argument at a time, preserving the input type and other arguments.
export function edgeCases(inputs) {
  function variants(v) {
    if (Array.isArray(v)) {
      const head = v.slice(0,1);
      return [[],head,head.concat(head),[...v].reverse(),v.concat(head),
        ...(v.length && v.every(n => typeof n==='number') ? [[10,2,-1,0],[-1,-12,0]] : [])];
    }
    if (typeof v === 'string') return ['', ' ', v.trim(), v.toUpperCase(), '  '+v+'  ', 'café', 'a  b'];
    if (typeof v === 'number') return [0, -1, 1, -0.5, 0.5, -v, Math.floor(v), Math.ceil(v)];
    if (typeof v === 'boolean') return [!v];
    if (v && typeof v === 'object') return [{}, Object.fromEntries(Object.entries(v).slice(1))];
    return [];
  }
  const seen = new Set(inputs.map(x => canonical(x)));
  const extra = [];
  for (const base of inputs.slice(0, 4)) {
    for (let i = 0; i < Math.min(8, base.length); i++) {
      for (const next of variants(base[i])) {
        if (extra.length >= 12 || seen.size >= 120) return extra;
        const row = base.slice();
        row[i] = next;
        const key = canonical(row);
        if (!seen.has(key)) { extra.push(row); seen.add(key); }
      }
    }
  }
  return extra;
}

export function expression(code) {
  const expr = code.trim().replace(/^export\s+default\s+/, '')
    .replace(/^(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*/, '').replace(/;+\s*$/, '');
  if (!expr || expr.length > 24000) throw Error('Use a function of 1–24,000 characters.');
  return expr;
}

export function workerSource(code, limit = 500000) {
  const expr = expression(code);
  // A fresh worker per version keeps the UI responsive. Only run trusted code.
  return `"use strict";
${canonical.toString()}
self.onmessage = async event => {
  let row = -1;
  try {
    const fn = (
${expr}
    );
    if (typeof fn !== 'function') throw Error('Paste a function or arrow function.');
    const out = [];
    let size = 0;
    for (const args of event.data) {
      row++;
      const result = canonical(await fn(...args));
      size += result.length;
      if (size > ${limit}) throw Error('Output is too large.');
      out.push(JSON.parse(result));
    }
    self.postMessage({out});
  } catch (error) {
    self.postMessage({error:(row < 0 ? '' : 'Input ' + (row + 1) + ' · ') + String(error?.message || error).slice(0,300)});
  }
};`;
}

export function execute(code, inputs, signal, limit = 500000) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([workerSource(code,limit)], {type:'text/javascript'}));
    let worker, timer, ended = false;
    function finish(err, values) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      worker?.terminate();
      URL.revokeObjectURL(url);
      signal.removeEventListener('abort', cancel);
      if (err) reject(new Error(err));
      else resolve(values);
    }
    const cancel = () => finish('Stopped.');
    try {
      if (signal.aborted) return cancel();
      worker = new Worker(url);
      signal.addEventListener('abort', cancel, {once:true});
      worker.onerror = e => {
        e.preventDefault();
        finish(e.message || 'Check your function syntax, or open the downloaded file in Chrome.');
      };
      worker.onmessage = ({data}) => {
        if (data?.error) return finish(String(data.error));
        if (!Array.isArray(data?.out) || data.out.length !== inputs.length) return finish('Unexpected output.');
        finish(null, data.out);
      };
      timer = setTimeout(() => finish('Stopped after 3 seconds. Check for an infinite loop.'), 3000);
      worker.postMessage(inputs);
    } catch (e) { finish(e.message || 'Browser workers unavailable.'); }
  });
}

export function matrixFromColumns(name, inputs, columns) {
  return validate({
    name,
    names: columns.map((_,i) => 'Version ' + String.fromCharCode(65+i)),
    rows: inputs.map((args,i) => ({args,outputs:columns.map(c => c[i])}))
  });
}
