import {canonical} from './core.mjs';

export function tests(spec, format) {
  if (!spec.cases.length) throw Error('Choose an output first');
  // Escape the JSON string once more as a source literal. No user text becomes code.
  const literal = JSON.stringify(canonical(spec.cases));
  if (format === 'json') return JSON.stringify(spec, null, 2) + '\n';
  if (format === 'node') return `// Run with node --test caseveto.test.mjs next to solution.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import solve from './solution.mjs';

${canonical.toString()}

const cases = JSON.parse(${literal});
for (const {args, expected} of cases) {
  test('${spec.name} ' + JSON.stringify(args), async () => {
    const actual = await solve(...args);
    assert.deepStrictEqual(JSON.parse(canonical(actual)), expected);
  });
}
`;
  if (format === 'python') return `# Run with python -m unittest test_caseveto next to solution.py
import json
import unittest
from solution import solve

CASES = json.loads(${literal})


def typed(value):
    # Keep booleans distinct from numbers, even in nested data.
    if type(value) in (int, float) and abs(value) <= 9007199254740991:
        return ('number', value)
    if type(value) is list:
        return ('array', [typed(x) for x in value])
    if type(value) is dict and all(type(k) is str for k in value):
        return ('object', {k: typed(v) for k, v in value.items()})
    if value is None or type(value) in (str, bool):
        return (type(value).__name__, value)
    raise ValueError('Expected a JSON-compatible result')


class ReviewedBehavior(unittest.TestCase):
    def test_cases(self):
        for case in CASES:
            with self.subTest(args=repr(case['args'])):
                actual = solve(*case['args'])
                self.assertEqual(typed(actual), typed(case['expected']))


if __name__ == '__main__':
    unittest.main()
`;
  throw Error('Unknown test format');
}
