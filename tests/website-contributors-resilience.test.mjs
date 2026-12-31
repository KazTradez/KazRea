import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

const source = await readFile(new URL("../website/public/assets/contributors.js", import.meta.url), "utf8");

async function until(predicate) {
  for (let i = 0; i < 600; i++) {
    if (predicate()) return;
    await delay(5);
  }
  assert.fail("fixture never settled");
}

async function fixture({ translation, lang = "en" }, check) {
  const dir = await mkdtemp(join(tmpdir(), "rea-contributors-"));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const search = { hidden: true }, status = { textContent: "" }, empty = { hidden: true };
  const input = Object.assign(new EventTarget(), { value: "" });
  const people = ["alice", "bob", "alicia"].map(name => ({
    hidden: false,
    getAttribute(key) { assert.equal(key, "data-contributor"); return name; },
  }));
  const old = { document: globalThis.document, contributorGate: globalThis.contributorGate,
    contributorStarted: globalThis.contributorStarted };
  const logs = [], previousError = console.error;
  let imported;
  try {
    globalThis.document = {
      documentElement: { lang },
      querySelector(selector) {
        return { "[data-contributors-search]": search, "[data-contributors-status]": status,
          "[data-contributors-empty]": empty }[selector] ?? null;
      },
      getElementById(id) { return id === "contributor-search" ? input : null; },
      querySelectorAll(selector) { assert.equal(selector, "[data-contributor]"); return people; },
    };
    globalThis.contributorGate = gate;
    globalThis.contributorStarted = false;
    console.error = (...args) => logs.push(args);
    await Promise.all([
      writeFile(join(dir, "package.json"), '{"type":"module"}\n'),
      writeFile(join(dir, "contributors.js"), source),
      writeFile(join(dir, "i18n.js"), translation),
    ]);
    imported = import(pathToFileURL(join(dir, "contributors.js")).href);
    imported.catch(() => {}); // old static import may reject
    const select = (value, event = "input") => {
      input.value = value;
      input.dispatchEvent(new Event(event));
    };
    await check({ search, status, empty, people, logs, release, imported, select });
  } finally {
    release();
    await imported?.catch(() => {});
    await import(pathToFileURL(join(dir, "i18n.js")).href).catch(() => {});
    await new Promise(resolve => setImmediate(resolve));
    console.error = previousError;
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
}

test("contributor search works when the optional translation module fails", async () => {
  await fixture({ translation: 'throw new Error("fixture unavailable");' }, async f => {
    await f.imported;
    await until(() => f.logs.length);
    assert.equal(f.search.hidden, false);
    assert.equal(f.status.textContent, "Contributors: 3");
    f.select(" @ALI ");
    assert.deepEqual(f.people.map(p => p.hidden), [false, true, false]);
    assert.equal(f.status.textContent, "Contributors: 2");
    f.select("absent");
    assert.equal(f.status.textContent, "Contributors: 0");
    assert.equal(f.empty.hidden, false);
    f.select("", "search");
    assert.equal(f.empty.hidden, true);
    assert.equal(f.status.textContent, "Contributors: 3");
  });
});

test("delayed localization relabels the latest filtered result without changing visibility", async () => {
  await fixture({ translation: 'globalThis.contributorStarted=true; await globalThis.contributorGate; export function t(_,{count}) { return "Current: "+count; }' }, async f => {
    await until(() => globalThis.contributorStarted);
    assert.equal(f.search.hidden, false);
    f.select("bob");
    assert.equal(f.status.textContent, "Contributors: 1");
    f.release();
    await until(() => f.status.textContent === "Current: 1");
    assert.deepEqual(f.people.map(p => p.hidden), [true, false, true]);
    f.select("ali");
    assert.equal(f.status.textContent, "Current: 2");
  });
});

test("invalid locale and missing count placeholder do not disable filtering", async () => {
  await fixture({ translation: 'export function t() { return "Not a count"; }', lang: "not_a_locale" }, async f => {
    await f.imported;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.search.hidden, false);
    assert.equal(f.status.textContent, "Contributors: 3");
    f.select("bob");
    assert.equal(f.status.textContent, "Contributors: 1");
    assert.deepEqual(f.people.map(p => p.hidden), [true, false, true]);
  });
});
