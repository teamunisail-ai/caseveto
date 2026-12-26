import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve, extname} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {canonical, validate} from './core.mjs';

export async function capture({name, inputs, candidates, playground}) {
  const names = Object.keys(candidates);
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 120 || names.length < 2 || names.length > 12)
    throw Error('Supply 1–120 inputs and 2–12 candidates');
  const rows = [];
  for (const args of inputs) {
    if (!Array.isArray(args)) throw Error('Each input must be an array of arguments');
    const saved = canonical(args);
    const outputs = [];
    for (const label of names) {
      try {
        const fn = candidates[label];
        const result = await fn(...JSON.parse(saved));
        outputs.push(JSON.parse(canonical(result)));
      } catch (err) {
        throw Error(label + ', row ' + (rows.length + 1) + ': ' + (err?.message ?? err));
      }
    }
    rows.push({args: JSON.parse(saved), outputs});
  }
  return validate({name, names, rows, playground});
}

export async function load(file) {
  const path = resolve(file);
  switch (extname(path)) {
    case '.json': return validate(JSON.parse(await readFile(path, 'utf8')));
    case '.mjs': return capture((await import(pathToFileURL(path).href)).default);
    case '.py': {
      const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
      const helper = fileURLToPath(new URL('capture.py', import.meta.url));
      const {stdout} = await promisify(execFile)(python, [helper, path], {maxBuffer: 16000000});
      return validate(JSON.parse(stdout));
    }
    default: throw Error('Choose a trusted .mjs or .py file, or a data-only .json matrix');
  }
}

export async function pack(data) {
  validate(data);
  const read = path => readFile(new URL(path, import.meta.url), 'utf8');
  const [html, styles, core, emit, lab, machine, ui, timeline] = await Promise.all(
    ['review.html','review.css','core.mjs','export.mjs','playground.mjs','time.mjs','review.mjs','timeline.mjs'].map(read));
  // Strip only module headers. Example imports inside test templates must survive.
  const js = [core, emit, lab, machine, ui, timeline].map(source => source.replace(/^(?:import [^\n]+;\n)+/, ''))
    .join('\n').replace(/^export (?=async function |function |const )/gm, '');
  const payload = JSON.stringify(data).replaceAll('<', '\\u003c');
  const assets = {styles, js, payload};
  return html.replace(/@@(styles|js|payload)@@/g, (_, key) => assets[key]);
}
