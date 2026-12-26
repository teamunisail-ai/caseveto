# CaseVeto

**Pick the behavior you want. Get a test that enforces it.**

Your old function, a teammate's rewrite and a code assistant's suggestion pass the same tests. They disagree on edge cases. CaseVeto compares the versions locally, hides their names during review and asks you about the most informative inputs first.

Every decision becomes a regression test. If none of the versions fits, CaseVeto finds the smallest group of answers that rules them all out together.

## Time Machine

Download the ZIP, extract it, and open [docs/index.html](docs/index.html). No account, server or installation is required. The demo opens with a simulated UniSail shortlist. It contains synthetic data and two example functions.

1. Click **Replay** to watch the student save Oxford, filter results and clear the filter. At step three the new code also clears the saved list.
2. Choose **Shortest change** to see a two-action reproduction. Click any step to compare the two states. A difference can be intentional.
3. Click **Test changed lines**. CaseVeto tries independent rollbacks in temporary copies and runs the same journeys again. A suggested version is available for download when it improves the match.
4. Choose whether to keep the before or after behavior, then **Export test**. Run `node --test journey.test.mjs` from the folder containing `solution.mjs` with your default export.

Open **Edit functions and actions** to compare your own trusted JavaScript. Each function takes the current state and one action, then returns the next JSON state. Your sequence runs first. Additional journeys use the same distinct actions, starting with short sequences. Choose **My sequence only** if some action orders are invalid. Each journey starts from a fresh copy of the initial state.

### Compare two Git revisions

From the root of a trusted repository with Node.js 20+, Git and tar, run the following command. Use any two local commits that contain the configured target.

```sh
node time-machine.mjs HEAD~1 HEAD
```

The [sample configuration](caseveto.time.json) compares CaseVeto's actual review engine using 2,000 journeys across two features. For your own project, set a target and describe your actions. A target exporting a default `(state, action) => nextState` function needs no adapter.

```json
{
  "target": "src/cart.mjs",
  "features": [{
    "name": "Cart quantity",
    "initial": {"items": 0},
    "actions": ["add", "remove", "clear"],
    "journeys": [{"name":"Remove last item","steps":["add","remove"]}],
    "limit": 500,
    "depth": 7
  }]
}
```

[Time Machine documentation](docs/time-machine.md) covers adapters, GitHub Actions, reviewing a report, and the limits of the diagnosis.

## JavaScript playground

Choose the **Playground** tab to open two editable JavaScript functions.

1. Start with **Sort numbers**. On `[10, 2, 1]`, the default JavaScript sort returns `[1, 10, 2]`. The numeric comparator returns `[1, 2, 10]`.
2. Try another example or click **Start blank**. Paste two to four standalone functions, one in each editor. Use arrow functions or ordinary function declarations. Async functions also work.
3. Type a JSON value on each line. Use **Multiple arguments** to call a function with an argument list such as `[2, 3]`. **Add edge cases** suggests extra inputs based on the values already present.
4. Choose **Run comparison** to view all results, then click **Different** or **Same** to set an expectation for that row. Use **Review blindly** to jump straight to the questions without showing a new comparison table.
5. Choose expected outputs and export your tests. Only reviewed cases are exported. Switching tabs keeps your work in memory until the tab closes.

The six editable examples cover sorting, duplicate removal, rounding, text cleanup, fallback values and palindromes. For Python use the CLI below, then load its JSON matrix in the browser.

**Trust boundary.** Only run code you trust. Edited JavaScript runs locally in a fresh worker per version, with a three-second limit for the entire list of inputs. Workers keep the interface responsive. They do not make hostile code safe. Matrix imports contain data only. Functions must return JSON-compatible results, and cannot rely on the page DOM or external imports.

### Try the original six-way review

Open **How it works** and choose **Review original matrix** in the bundled demo.

| Input | Choose | Versions left |
| --- | --- | --- |
| `slugify("Hello World")` | B · `"hello-world"` | 2 of 6 |
| `slugify("café")` | B · `"café"` | 1 of 6 |

The result is `kebab-unicode`. Export **Node.js**, **Python** or **JSON**. To try a disagreement, open **All inputs**, choose `slugify("Hello")` and pick `"Hello"`. No version matches. The two capitalization decisions explain why. The accent decision drops out of the explanation and stays in your test suite.

## Terminal quick start

Use Node.js 20+ for the CLI. Python 3.9+ is needed only for Python modules, Python tests and the full development test suite. All runtime code uses standard libraries.

```sh
node cli.mjs review examples/slug.mjs
```

Enter `2` twice for the same two decisions. Use `undo`, `quit` or `=` followed by your own JSON value, such as `="HelloWorld"`. The CLI writes `contract.json` when the automatic review finishes. It writes nothing if all candidates already agree.

Run both example targets against your decisions from the repository root.

```sh
node cli.mjs check examples/slug.mjs contract.json
node cli.mjs emit contract.json examples/caseveto.test.mjs
node --test examples/caseveto.test.mjs
node cli.mjs emit contract.json examples/test_caseveto.py
python3 examples/test_caseveto.py
```

The example targets implement the two choices above. Different choices can make them fail. Windows users can use `python` in place of `python3`. Set the `PYTHON` environment variable to override the interpreter that the CLI invokes.

## Compare your own code

Create `compare.mjs`. Each input is an array of positional arguments. Pass a single array argument by wrapping it in another array.

```js
export default {
  name: 'firstNonEmpty',
  inputs: [[0, 7], [false, 'backup'], ['', 'default'], [null, 3]],
  candidates: {
    original: (x, fallback) => x || fallback,
    rewrite: (x, fallback) => x ?? fallback,
    explicit: (x, fallback) => x == null || x === '' ? fallback : x
  }
};
```

```sh
node cli.mjs pack compare.mjs review.html
```

Open `review.html` locally. The file includes the recorded outputs and a copy of the reviewer. Use **All inputs** to inspect a case the automatic planner skipped, or click a saved case to revise it. The review lives in memory, so export before closing the tab. Generated Node tests import a default function from a neighboring `solution.mjs`. Python tests import `solve` from `solution.py`.

For Python, define `name`, `inputs` and a dictionary called `candidates` at module scope. See [rounding.py](examples/rounding.py) and run `node cli.mjs pack examples/rounding.py rounding.html`. JavaScript candidates may be async. Python candidates must be synchronous. Use deterministic functions and wrap exceptions as JSON values if errors are part of your contract.

## Other languages

Any program can supply a JSON matrix. Each row contains one output per candidate in the same order as `names`. Paste it into **Load matrix** or pass the file to the CLI.

```json
{
  "name": "double",
  "names": ["multiply", "add"],
  "rows": [
    {"args": ["2"], "outputs": [4, "22"]},
    {"args": [2], "outputs": [4, 4]}
  ]
}
```

## Commands

| Command | Result |
| --- | --- |
| `node cli.mjs review file.mjs [contract.json]` | Ask questions in the terminal |
| `node cli.mjs pack file.py [review.html]` | Create one self-contained review file |
| `node cli.mjs matrix file.mjs [matrix.json]` | Collect results for reuse |
| `node cli.mjs check matrix.json contract.json` | Replay expectations on the same inputs |
| `node cli.mjs emit contract.json caseveto.test.mjs` | Generate Node tests |
| `node cli.mjs emit contract.json test_caseveto.py` | Generate Python tests |

The first four commands accept `.mjs`, `.py` or `.json` as their first argument. Output files are protected against accidental replacement. Add `--force` to overwrite. For `check`, exit status 0 means at least one version matches, 1 means none matches and 2 signals a usage or data error. To gate a single production implementation, run the generated tests directly against it.

## How the questions work

Each input divides the remaining functions into groups by output. CaseVeto evaluates the future questions for each possible answer, then chooses the input with the lowest worst-case number of questions. Ties favor the smallest largest group, then the earlier input. Functions that agree on every supplied input stay tied.

For the explanation, a separate search finds the fewest decisions that leave exactly the same candidates. See [the algorithm notes](docs/algorithm.md) for the recurrence, assumptions and bounds.

## Limits and trust

- 2–12 versions, 1–120 distinct inputs and up to one million characters in a normalized matrix. The planner is exact within the supplied table. It does not invent inputs or prove program correctness.
- Use plain JSON values. Object key order is ignored, array order matters and booleans differ from numbers. Numbers use JavaScript precision with absolute value at most `2^53 − 1`. Use strings for exact decimals or larger integers. Depth is limited to 32 levels including the matrix wrapper.
- Only run trusted modules. The CLI imports and executes them with your local permissions. An exception aborts collection. Candidate calls receive fresh argument copies, but functions can still share external state.
- The matrix reviewer only reads recorded data. The separate JavaScript playground runs functions from its editors when requested. Names are hidden in questions but visible in the file and matrix editor. Check all inputs, names and outputs before sharing. Only open HTML from a source you trust.

## Development

Run `npm test` from the repository root. The tests include an exhaustive check of 4,096 binary tables, generated Node and Python suites, CLI replay, worker execution in Node threads and a simulated DOM for the standalone reviewer. See [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT license](LICENSE)
