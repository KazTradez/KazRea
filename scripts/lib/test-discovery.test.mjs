import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import * as discovery from "./test-discovery.mjs";

const { compareTestDiscovery } = discovery;
const root = resolve("synthetic-repository");
const report = (expected, files) => compareTestDiscovery(expected,
  files.map(file => ({ file, projectName:"fixture" })), root);

test("empty expected inventory is not positive discovery evidence", () => {
  assert.throws(() => report([], []), /expected.*test/i);
});

test("duplicate expected file paths invalidate the inventory", () => {
  assert.throws(() => report(["tests/note.test.ts", "tests/note.test.ts"],
    ["tests/note.test.ts"]), /duplicate/i);
});

test("file paths with noncanonical dot/parent or redundant separator aliases are refused", () => {
  for (const file of ["tests/./note.test.ts", "tests/other/../note.test.ts", "tests//note.test.ts"]) {
    assert.throws(() => report(["tests/note.test.ts"], [file]), /canonical/i);
  }
});

test("literal POSIX backslash is not mapped onto a different slash-path file", {skip:sep === "\\"}, () => {
  const wrong = report(["tests/note.test.ts"], ["tests\\note.test.ts"]);
  assert.deepEqual(wrong.missing, ["tests/note.test.ts"]);
  assert.deepEqual(wrong.unexpected, ["tests\\note.test.ts"]);
  const matching = report(["tests/note\\file.test.ts"], ["tests/note\\file.test.ts"]);
  assert.deepEqual(matching.missing, []);
  assert.deepEqual(matching.unexpected, []);
});

test("ordinary absolute and relative files match; missing/extra/duplicates remain explicit", () => {
  const expected = ["tests/a.test.ts", "tests/b.test.ts"];
  const matched = report(expected, [join(root, "tests", "a.test.ts"), "tests/b.test.ts"]);
  assert.deepEqual(matched, {missing:[], unexpected:[], duplicates:[], discovered:2});
  const imperfect = report(expected, ["tests/a.test.ts","tests/a.test.ts","tests/c.test.ts"]);
  assert.deepEqual(imperfect.missing, ["tests/b.test.ts"]);
  assert.deepEqual(imperfect.unexpected, ["tests/c.test.ts"]);
  assert.equal(imperfect.duplicates.length, 1);
});

test("outside-root and control-character paths cannot be admitted", () => {
  for (const file of ["../outside.test.ts", "tests/note.test.ts\n"]) {
    assert.throws(() => report(["tests/note.test.ts"], [file]));
  }
});

async function localFixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "rea-discovery-fixture-"));
  t.after(() => rm(dir, {recursive:true,force:true}));
  await mkdir(join(dir,"tests"));
  await writeFile(join(dir,"tests","note.test.ts"), "ordinary synthetic file");
  return dir;
}

test("owned expected paths inspect only ordinary tests and do not require incidental files", async t => {
  const dir = await localFixture(t);
  assert.deepEqual(await discovery.inspectExpectedTestPaths(["", "tests/note.test.ts", "src/ordinary.ts"], dir),
    ["tests/note.test.ts"]);
});

test("missing tracked expected file is not silently skipped", async t => {
  const dir = await localFixture(t);
  await assert.rejects(() => discovery.inspectExpectedTestPaths(["tests/note.test.ts","tests/missing.test.ts"], dir),
    /missing/i);
});

test("nonregular expected paths are never accepted", async t => {
  const dir = await localFixture(t);
  await mkdir(join(dir,"tests","directory.test.ts"));
  await assert.rejects(() => discovery.inspectExpectedTestPaths(["tests/directory.test.ts"], dir),
    /regular/i);
  if (process.platform !== "win32") {
    await symlink(join(dir,"tests","note.test.ts"), join(dir,"tests","linked.test.ts"));
    await assert.rejects(() => discovery.inspectExpectedTestPaths(["tests/linked.test.ts"], dir),
      /regular/i);
  }
});

test("empty, duplicate and out-of-root synthetic inventory paths refuse before file inspection", async t => {
  const dir = await localFixture(t);
  for (const paths of [[], ["tests/note.test.ts","tests/note.test.ts"], ["../outside.test.ts"], ["tests/./note.test.ts"]]) {
    await assert.rejects(() => discovery.inspectExpectedTestPaths(paths, dir));
  }
});
