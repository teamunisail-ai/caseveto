# Contributing

Use Node.js 20+ and Python 3.9+. There are no runtime or test dependencies to install.

1. Start with `npm test` and add a failing case for the behavior you want to change.
2. Keep the shared planner in `src/core.mjs` free of platform APIs. The terminal and portable reviewer use the same engine.
3. If you change the UI, shared modules, packer or slug example, regenerate the demo with `node cli.mjs pack examples/slug.mjs docs/index.html --force`. Run `npm test` again and open the generated file locally.
4. In a pull request describe the observed behavior, the intended behavior and the tests you ran. Use synthetic inputs only.

Useful additions include examples from other languages, tests for data validation and improvements to keyboard navigation. For a new output format, run the exported files against both a matching and a deliberately wrong target.
