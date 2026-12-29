import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Exercise the shipped module in a fresh context, with two inert anchor elements.
import { runInNewContext } from "node:vm";
const source = readFileSync(new URL("../website/public/assets/i18n.js", import.meta.url), "utf8");
// Only remove the module export binding for evaluation as a VM script.
const entry = source.replace("export function t(", "function t(");
assert.notEqual(entry, source);
function fixture(hash, payload) {
  const hrefs = ["https://docs.invalid/fr/guide/?from=menu", "https://docs.invalid/ko/guide/"];
  const links = hrefs.map(href => ({
    href, addEventListener(type, fn) { this[type] = fn; },
  }));
  const events = {}, logs = [];
  const location = { hash };
  const translate = runInNewContext(entry + "\nt;", {
    URL, document: {
      getElementById: (id) => id === "website-messages" && payload !== undefined
        ? { textContent: payload } : null,
      querySelector: () => null,
      querySelectorAll: () => links,
    },
    window: { location, addEventListener(type, fn) { events[type] = fn; } },
    console: { error: (...args) => logs.push(args) },
  });
  return { hrefs, links, events, location, translate, logs };
}
test("language links already include the current section before copy or open in a new tab", () => {
  const { hrefs, links } = fixture("#section%20two");
  assert.deepEqual(links.map(a => a.href), hrefs.map(url => url + "#section%20two"));
});
test("in-page navigation updates every language destination, and clearing the hash removes it", () => {
  const { hrefs, links, location, events } = fixture("#first");
  location.hash = "#after"; events.hashchange?.();
  assert.deepEqual(links.map(a => a.href), hrefs.map(url => url + "#after"));
  location.hash = ""; events.hashchange?.();
  assert.deepEqual(links.map(a => a.href), hrefs);
});
test("no fragment keeps the original paths and query intact", () => {
  const {hrefs, links} = fixture("");
  assert.deepEqual(links.map(a => a.href), hrefs);
});
test("ordinary activation still uses the latest fragment before hashchange delivery", () => {
  const {hrefs, links, location} = fixture("#old");
  location.hash = "#new"; links[0].click();
  assert.equal(links[0].href, hrefs[0] + "#new");
});

test("a valid interaction catalogue retains translations, placeholders and authored fallbacks", () => {
  const {translate, logs} = fixture("#current", JSON.stringify({
    "Copy": "Copier",
    "Contributors: {count}": "Contributeurs : {count}",
  }));
  assert.equal(translate("Copy"), "Copier");
  assert.equal(translate("Contributors: {count}", {count: "3"}), "Contributeurs : 3");
  assert.equal(translate("Missing: {count}", {count: "2"}), "Missing: 2");
  assert.equal(translate("toString"), "toString");
  assert.deepEqual(logs, []);
});

test("malformed interaction catalogues retain navigation and authored feedback", () => {
  for (const payload of [
    "{", "null", "[]", "42", '"not a catalogue"',
    '{"Copy":42}', '{"Copy":"  "}',
    '{"Copy":"Copier","Other":[]}',
  ]) {
    const {hrefs, links, events, location, translate, logs} = fixture("#current", payload);
    assert.deepEqual(links.map(a => a.href), hrefs.map(url => url + "#current"));
    location.hash = "#new";
    events.hashchange();
    assert.deepEqual(links.map(a => a.href), hrefs.map(url => url + "#new"));
    assert.equal(translate("Copy"), "Copy");
    assert.equal(translate("Code copied to clipboard."), "Code copied to clipboard.");
    assert.equal(translate("Contributors: {count}", {count: "4"}), "Contributors: 4");
    assert.equal(logs.length, 1);
    assert.match(logs[0][0], /using authored labels/);
  }
});
