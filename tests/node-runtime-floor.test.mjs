import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as guard from "../scripts/check-dependency-install.mjs";

const script = fileURLToPath(new URL("../scripts/check-dependency-install.mjs", import.meta.url));

test("each supported release line rejects versions below its security floor", () => {
  assert.equal(typeof guard.nodeRuntimeProblem, "function");
  for (const [old, minimum] of [
    ["22.23.4", "22.24.0"],
    ["24.22.1", "24.24.0"],
    ["24.23.99", "24.24.0"],
    ["26.12.1", "26.15.1"],
    ["26.15.0", "26.15.1"],
  ]) {
    assert.match(guard.nodeRuntimeProblem(old), new RegExp(minimum.replaceAll(".", "\\.")));
    assert.equal(guard.nodeRuntimeProblem(minimum), null);
  }
  for (const newer of ["22.24.1", "24.25.0", "26.16.0"]) assert.equal(guard.nodeRuntimeProblem(newer), null);
});

test("unsupported, malformed, pre-release or unreviewed major versions fail closed", () => {
  for (const version of [undefined, null, "", "24", "v24.24.0", "24.24.0-rc.1", "27.0.0", "23.99.99", "20.99.99", "24.024.0", "24.24.0\n", "24.999999999999999999.0"]) {
    assert.equal(typeof guard.nodeRuntimeProblem(version), "string", String(version));
  }
});

test("the checked-in developer runtime pin satisfies the security floor", () => {
  const pinned = readFileSync(new URL("../.nvmrc", import.meta.url), "utf8").trim();
  assert.equal(guard.nodeRuntimeProblem(pinned), null);
});

test("the entrypoint rejects an insecure version before reading any JSON project metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "rea-node-floor-"));
  try {
    // Simulate only the version string in a disposable child on this safe
    // runtime. Never run an actual vulnerable runtime or parse unsafe JSON.
    const preload = "data:text/javascript," + encodeURIComponent(
      'Object.defineProperty(process.versions, "node", { value: "26.15.0" });'
    );
    const result = spawnSync(process.execPath, ["--import", preload, script], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /26\.15\.1/);
    assert.match(result.stderr, /\.nvmrc/);
    // Both lockfiles are intentionally absent: a lockfile error would show the
    // JSON-read path was reached before the runtime safety check.
    assert.doesNotMatch(result.stderr, /Could not verify the installed direct dependencies|ENOENT|npm ci/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a supported runtime preserves the existing direct-dependency freshness contract", () => {
  assert.equal(guard.nodeRuntimeProblem(process.versions.node), null);
  const root = mkdtempSync(join(tmpdir(), "rea-node-floor-"));
  try {
    const packages = { "": { dependencies: { alpha: "1.0.0" } }, "node_modules/alpha": { version: "1.0.0" } };
    writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages }));
    mkdirSync(join(root, "node_modules"));
    const installed = join(root, "node_modules", ".package-lock.json");
    writeFileSync(installed, JSON.stringify({ packages }));
    const run = () => spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
    assert.equal(run().status, 0);
    writeFileSync(installed, JSON.stringify({ packages: { "node_modules/alpha": { version: "0.9.0" } } }));
    const stale = run();
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /alpha: installed 0\.9\.0, expected 1\.0\.0/);
    assert.match(stale.stderr, /npm ci/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SQLite compatibility matrix cannot select a runtime below the security floor", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/sqlite-runtime.yml", import.meta.url),
    "utf8",
  );
  // The checked-in matrix uses a JSON-compatible YAML flow sequence. Restrict
  // the admission check to exact versions and caret ranges with exact floors.
  const match = /^\s*node:\s*(\[[^\r\n]+\])\s*$/mu.exec(workflow);
  assert.ok(match, "missing SQLite runtime matrix");
  const versions = JSON.parse(match[1]);
  assert.ok(Array.isArray(versions) && versions.length > 0);
  for (const spec of versions) {
    assert.match(spec, /^\^?\d+\.\d+\.\d+$/u);
    assert.equal(guard.nodeRuntimeProblem(spec.replace(/^\^/u, "")), null, spec);
  }
});
