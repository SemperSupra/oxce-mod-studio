# Visual Editors
Run npm ci, npm test and npm run package. Use npm run test:web -- --ui for
the packaged web extension acceptance test and tests/browser.smoke.mjs for
standalone browser acceptance. See README.md for prerequisites and scope.

Keep the shared UI independent of the two host adapters. Preserve indexed
palette data and keep exports separate from imported source files. Qualify
changes against both hosts. Record exact artifact hashes and failures.
