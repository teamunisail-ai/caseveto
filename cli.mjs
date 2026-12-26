#!/usr/bin/env node
import {writeFile, readFile, realpath} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {stdin, stdout} from 'node:process';
import {fileURLToPath} from 'node:url';
import {load, pack} from './src/load.mjs';
import {canonical, contract, createReview, count} from './src/core.mjs';
import {tests} from './src/export.mjs';

const help = `CaseVeto · Turn competing implementations into regression tests

  node cli.mjs review <file> [contract.json]   Interactive terminal review
  node cli.mjs pack <file> [review.html]       Create a portable browser review
  node cli.mjs matrix <file> [matrix.json]     Save observed inputs and outputs
  node cli.mjs check <file> <contract.json>    Check a previous review
  node cli.mjs emit <contract.json> <file>     Generate .mjs or .py tests

<file> is a trusted .mjs or .py program, or a data-only .json matrix.
Add --force to overwrite an existing output file. See README.md for examples.`;

function readContract(spec) {
  if (typeof spec?.name !== 'string' || !/^[A-Za-z_]\w{0,59}$/.test(spec.name) ||
      !Array.isArray(spec.cases) || !spec.cases.length || spec.cases.length > 120)
    throw Error('Expected a named contract with 1–120 cases');
  const seen = new Set();
  for (const c of spec.cases) {
    if (!Array.isArray(c?.args) || !Object.hasOwn(c, 'expected')) throw Error('Invalid contract case');
    const key = canonical(c.args);
    if (seen.has(key)) throw Error('Repeated contract input');
    seen.add(key);
    canonical(c.expected);
  }
  return spec;
}

function call(data, row) {
  return data.name + '(' + data.rows[row].args.map(x => canonical(x)).join(', ') + ')';
}

function report(review, answers) {
  const {matches} = review.inspect(answers);
  console.log('Matching candidates:', matches.map(n => JSON.stringify(n)).join(', ') || 'none');
  const proof = review.certificate(answers);
  console.log('Minimum subset with the same matches:', proof.length);
  for (const a of proof) console.log(' ', call(review.data, a.row), '→', canonical(a.value));
  return matches.length;
}

async function interview(review) {
  const rl = createInterface({input: stdin, output: stdout});
  const answers = [];
  const lines = rl[Symbol.asyncIterator]();
  try {
    while (true) {
      const {mask, row, depth} = review.inspect(answers);
      if (row < 0) break;
      console.log(`\n${count(mask)} candidates · at most ${depth} more questions`);
      console.log(call(review.data, row));
      const choices = review.groups[row].filter(g => g.mask & mask);
      choices.forEach((g, i) => console.log(' ', i + 1, canonical(g.value)));
      stdout.write('Number, =JSON, undo or quit > ');
      const input = await lines.next();
      if (input.done) throw Error('Review ended before a decision was reached');
      const line = input.value.trim();
      if (line === 'quit') return null;
      if (line === 'undo') { answers.pop(); continue; }
      if (line.startsWith('=')) {
        try {
          const value = JSON.parse(line.slice(1));
          canonical(value);
          answers.push({row, value});
        } catch { console.error('Enter a valid JSON result, for example ="other".'); }
      } else if (/^\d+$/.test(line) && choices[Number(line) - 1]) {
        answers.push({row, value: choices[Number(line) - 1].value});
      }
    }
    report(review, answers);
    if (!answers.length) console.log('All candidates agree on these inputs. No tests were written.');
    return answers.length ? contract(review.data, answers) : null;
  } finally { rl.close(); }
}

export async function main(argv) {
  const force = argv.includes('--force');
  const [cmd, source, dest, ...rest] = argv.filter(x => x !== '--force');
  if (!cmd || ['help','--help','-h'].includes(cmd)) return console.log(help);
  if (!source || rest.length || !['review','matrix','pack','check','emit'].includes(cmd)) throw Error(help);
  async function save(file, data, ext) {
    if (!file.endsWith(ext)) throw Error('Expected an output ending in ' + ext);
    if (await realpath(source) === await realpath(file).catch(() => null)) throw Error('Refusing to overwrite the input');
    await writeFile(file, data, {flag: force ? 'w' : 'wx'});
    console.log('Wrote', file);
  }
  if (cmd === 'emit') {
    if (!dest || !/\.(mjs|py)$/.test(dest)) throw Error('Specify an output ending in .mjs or .py');
    const spec = readContract(JSON.parse(await readFile(source, 'utf8')));
    const py = dest.endsWith('.py');
    return save(dest, tests(spec, py ? 'python' : 'node'), py ? '.py' : '.mjs');
  }
  const data = await load(source);
  if (cmd === 'matrix') return save(dest || 'matrix.json', JSON.stringify(data, null, 2) + '\n', '.json');
  if (cmd === 'pack') return save(dest || 'review.html', await pack(data), '.html');
  const review = createReview(data);
  if (cmd === 'check') {
    if (!dest) throw Error('Provide a contract to check');
    const spec = readContract(JSON.parse(await readFile(dest, 'utf8')));
    if (spec.name !== data.name) throw Error('Function names differ');
    const answers = spec.cases.map(({args, expected}) => {
      const row = data.rows.findIndex(r => canonical(r.args) === canonical(args));
      if (row < 0) throw Error('Missing input in matrix: ' + canonical(args));
      return {row, value: expected};
    });
    if (!report(review, answers)) process.exitCode = 1;
    return;
  }
  const spec = await interview(review);
  if (spec) await save(dest || 'contract.json', tests(spec, 'json'), '.json');
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(err => {
    console.error('CaseVeto:', err.message);
    process.exitCode = 2;
  });
}
