# CaseVeto Time Machine

Time Machine replays deterministic JavaScript transitions. It checks the observable state after **each** action, so an unexpected change still appears if a later step restores the original state. It cannot infer the full behavior of an arbitrary application from source alone. Choose actions and a state representation that reflect the feature you want to protect.

## Local review

Open `docs/index.html` and choose Time Machine. The included examples cover saved code snippets, a shopping cart and editor history. For your own code select **Custom JavaScript**, edit both functions and supply JSON values.

- The initial state can be an object, array, number, string, boolean or null.
- The sequence is an array of 1–30 JSON actions. An action could be `{"type":"save","id":7}`. Each version receives fresh copies of the same actions.
- Only state returned by the function is carried to the next step. Use deterministic functions with no external state. Async functions are supported. Exceptions stop the affected journey on that side.
- A named run is followed by distinct combinations in length order. The browser uses at most eight generated steps and 2,000 journeys. A one-action alphabet has only eight distinct generated sequences at that depth. **Shortest change** selects the shortest observed differing prefix. It cannot rule out untested inputs.
- **Test changed lines** tests up to five separate edit blocks in temporary copies. Changes are grouped using a longest common subsequence of lines. The editor and repository stay untouched. A candidate must restore at least one changed journey, introduce no newly differing journeys and avoid increasing the count of new errors. Check the remaining cases manually. Reversing a change may remove a feature you intended.
- Choose **Keep before** or **Keep after** before exporting a Node regression test for the selected journey. An expected exception is recorded too. Run the test from the project root. Review the selected version and its outputs before committing it.

## Git comparisons

`node time-machine.mjs BASE HEAD [config-file] [new-output-directory]` uses `caseveto.time.json` and `caseveto-impact` by default. Choose a fresh output directory on each run to preserve prior reports.

The runner resolves commits to immutable IDs and expands each tracked snapshot into a temporary directory using `git archive`. Each revision runs in a separate Node process. Custom adapters come from the current working tree, so both target revisions use the same driver. The CLI does not install dependencies, build a project, start a server or change the checkout. Use self-contained ES modules, including their tracked local imports. Each archive is limited to 128 MiB.

The target normally exports a single default transition function. If your domain uses another API, specify a repository-relative `adapter` in the configuration. Its default export receives the target module namespace and returns a transition function. See [decision-adapter.mjs](../src/decision-adapter.mjs). Run the command from the root of the repository being compared. To use the CLI from another repository, invoke its absolute path and keep the manifest, target and adapter in the repository under test.

The manifest supports 1–8 named features. Each has an initial state, an alphabet of 1–24 actions, optional named journeys, a generated depth from 1 to 12 and a journey limit of 1–2,000. The total cannot exceed 4,000 journeys. The default limit is 500 per feature and the default generated depth is 6. Very large state histories are rejected. Targets above 600 lines are compared without rollback suggestions. Only edits inside the selected target file are tested for rollback. Imported dependencies still run at their respective revisions.

| Exit | Meaning |
| --- | --- |
| 0 | All recorded states match without exceptions. |
| 1 | A state changed or an exception was recorded. Check whether the change was intentional. |
| 2 | The comparison could not complete. Check revisions, configuration, runtime errors or the output directory. |

## Pull request checks

The [workflow](../.github/workflows/time-machine.yml) runs for pull requests targeting `main`. It compares the actual base and head commits. The job has read-only repository permissions and disables persisted checkout credentials. A behavior change causes a failing check for review. This workflow does not change branch protection, approve changes or merge pull requests.

Open the **CaseVeto Time Machine** run in GitHub Actions. The summary lists changed journeys, errors, approximate action times and a short reproduction per affected feature. Download the `caseveto-impact` artifact and extract it.

- Load `report.json` with **Open a saved report** in the standalone HTML file. Switch between features and replay each saved step. This is a data-only view. It never executes code from a report.
- Read `report.md` for an overview. Timing is a single observation summed over action calls. Different early stops can produce different call counts. Timing is excluded from the verdict.
- Each `feature-N.test.mjs` checks the original behavior for one representative journey, prioritizing the earliest difference. Put it in the project and run `node --test path/to/feature-N.test.mjs` from the repository root with the same adapter available.
- If present, `suggested-module.txt` is a candidate replacement for the configured target file. Compare it with the intended changes before applying anything.

## Trust and data

Run only code you trust. A worker or a child process provides separate execution and a time limit, not a security sandbox. Edited browser functions have a three-second budget per version. The CLI allows 20 seconds per process. Keep actions, states and test fixtures free of private data. Reports include recorded states and can contain code, error messages and proposed edits. GitHub artifacts may be visible to repository readers. Use synthetic examples and review your repository's workflow settings before enabling comparisons of external contributions.
