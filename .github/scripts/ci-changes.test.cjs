const assert = require("node:assert/strict");
const { test } = require("node:test");
const { decide } = require("./ci-changes.cjs");

const packages = [
  { name: "@kofra/ui", dir: "packages/ui", hasTest: true, deps: [] },
  { name: "@kofra/site", dir: "apps/site", hasTest: true, deps: ["@kofra/ui"] },
];
const outputs = (files, full = false) => decide(files, packages, full).outputs;
const everyJob = { typecheck: true, build: true, test: true, test_packages: "", test_web: true };

test("anything the gate cannot place runs every job and every package's tests", () => {
  assert.deepEqual(outputs(null), everyJob);
  assert.deepEqual(outputs(["packages/storage-policy/upload-limits.ts"]), everyJob);
  assert.deepEqual(outputs(["packages/ui/package.json"]), everyJob);
  assert.deepEqual(outputs(["docs/x.md"], true), everyJob);
});

test("a change to a package also tests the packages that depend on it", () => {
  assert.equal(outputs(["packages/ui/src/Button.svelte"]).test_packages, "@kofra/ui @kofra/site");
  assert.equal(outputs(["apps/site/src/app.html"]).test_packages, "@kofra/site");
  assert.equal(outputs(["docs/x.md"]).test, false);
});
