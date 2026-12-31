import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

// Run the website entry point with an inert DOM, clipboard and translation module.
const source = readFileSync(new URL("../website/public/assets/main.js", import.meta.url), "utf8");
async function fixture(selectionAvailable = true, translation = "normal") {
  const buttons = ["A", "B"].map((id) => ({
    id, textContent: "Copy", getAttribute() { return id; },
    addEventListener(_, fn) { this.click = fn; },
  }));
  const status = { textContent: "" };
  const targets = Object.fromEntries(buttons.map(({id}) => [id, { textContent: id, closest: () => null }]));
  const writes = [], timers = new Map(), selected = [], logs = [];
  let finishTranslation;
  const translationGate = new Promise((resolve) => { finishTranslation = resolve; });
  let timer = 0;
  const moduleResult = translation === "failed"
    ? 'await Promise.reject(new Error("synthetic translation failure"))'
    : translation === "delayed" ? "await translationGate" : '({ t: (text) => text })';
  const sourceWithTranslator = source.replace('await import("./i18n.js")', moduleResult);
  assert.notEqual(sourceWithTranslator, source);
  const initialized = runInNewContext(sourceWithTranslator, {
    translationGate, console: {error: (...args) => logs.push(args)},
    document: {
      querySelectorAll: (s) => s === "[data-copy]" ? buttons : [], querySelector: () => null,
      getElementById: (s) => s === "copy-status" ? status : targets[s],
      createRange: () => ({ selectNodeContents(t) { this.target = t; } }),
    },
    window: {
      location: {hash: ""}, addEventListener() {},
      setTimeout(fn) { timers.set(++timer, fn); return timer; },
      clearTimeout(id) { timers.delete(id); },
      getSelection: () => selectionAvailable ? {removeAllRanges() {}, addRange(r) { selected.push(r.target.textContent); }} : null,
    },
    navigator: { clipboard: { writeText: (s) => new Promise((resolve, reject) => writes.push({s, resolve, reject})) } },
  });
  if (translation !== "delayed") await initialized;
  return {buttons, status, writes, selected, timers, logs, initialized, finishTranslation};
}

test("older clipboard refusal cannot select the wrong snippet after a newer click", async () => {
  const { buttons: [a,b], writes, selected, status } = await fixture();
  const first = a.click(), second = b.click();
  writes[1].resolve(); await second;
  writes[0].reject(); await first;
  assert.deepEqual(writes.map(w=>w.s), ["A","B"]);
  assert.deepEqual(selected, []);
  assert.equal(status.textContent, "Code copied to clipboard.");
  assert.equal(a.textContent,"Copy"); assert.equal(b.textContent,"Copied");
});

test("older success cannot replace the newer keyboard-copy guidance", async () => {
  const {buttons:[a,b], writes, status, selected} = await fixture();
  const first=a.click(), second=b.click();
  writes[1].reject(); await second; writes[0].resolve(); await first;
  assert.deepEqual(selected, ["B"]);
  assert.equal(status.textContent,"Code selected. Use your keyboard to copy it.");
  assert.equal(a.textContent,"Copy"); assert.equal(b.textContent,"Selected");
});

test("a prior reset timer cannot clear a new result on the same button", async () => {
  const {buttons:[a], writes, timers} = await fixture();
  const first=a.click(); writes[0].resolve(); await first;
  const older=[...timers.values()][0];
  const second=a.click(); writes[1].reject(); await second;
  older();
  assert.equal(a.textContent,"Selected");
  [...timers.values()].at(-1)();
  assert.equal(a.textContent,"Copy");
});

test("a browser without a selection cannot confirm a manual copy", async () => {
  const {buttons:[a], writes, status} = await fixture(false);
  const attempt=a.click(); writes[0].reject(); await attempt;
  assert.equal(a.textContent,"Copy"); assert.equal(status.textContent,"");
});

test("the copy workflow remains available when the optional translation import fails", async () => {
  const {buttons:[a], writes, status, logs} = await fixture(true, "failed");
  assert.equal(typeof a.click, "function");
  const attempt = a.click();
  writes[0].resolve();
  await attempt;
  assert.equal(a.textContent, "Copied");
  assert.equal(status.textContent, "Code copied to clipboard.");
  assert.equal(logs.length, 1);
});

test("copy works immediately while translation is delayed, then uses the loaded labels", async () => {
  const {buttons:[a,b], writes, status, initialized, finishTranslation} = await fixture(true, "delayed");
  try {
    assert.equal(typeof a.click, "function", "initialization must not wait for translations");
    const before = a.click();
    writes[0].resolve();
    await before;
    assert.equal(a.textContent, "Copied");
    assert.equal(status.textContent, "Code copied to clipboard.");
  } finally {
    finishTranslation({t: text => "Translated: " + text});
    await initialized;
  }
  const after = b.click();
  writes[1].resolve();
  await after;
  assert.equal(b.textContent, "Translated: Copied");
  assert.equal(status.textContent, "Translated: Code copied to clipboard.");
});
