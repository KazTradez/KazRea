import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../website/public/examples/notes-web/export.js", import.meta.url),
  "utf8",
);

test("failed handoff releases its URL; retry reports a request, not a saved file", async () => {
  const timers = new Map();
  const allocated = [];
  const revoked = [];
  const links = [];
  const status = {};
  let click;
  const button = { addEventListener: (_, fn) => { click = fn; } };
  runInNewContext(script, {
    AbortController,
    Blob,
    URL: {
      createObjectURL(blob) {
        allocated.push(blob);
        return `blob:fixture-${allocated.length}`;
      },
      revokeObjectURL: (url) => revoked.push(url),
    },
    document: {
      querySelector: (id) => id === "#export" ? button : status,
      createElement: () => ({
        click() {
          links.push([this.href, this.download]);
          if (links.length === 1) throw new Error("synthetic browser refusal");
        },
      }),
    },
    window: {
      setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
      clearTimeout(fn) { timers.delete(fn); },
    },
    fetch: async () => ({
      ok: true,
      json: async () => ({ notes: [{ id: 7, title: 'One, "note"' }] }),
    }),
  });
  await click();
  assert.deepEqual(revoked, ["blob:fixture-1"]);
  assert.equal(timers.size, 0);
  assert.equal(button.disabled, false);
  assert.equal(status.textContent, "Could not start the notes.csv download. Try exporting again.");

  await click();
  assert.equal(button.disabled, false);
  assert.equal(status.textContent, "Requested download of notes.csv (1 note). Check your browser’s downloads.");
  assert.deepEqual(links, [["blob:fixture-1", "notes.csv"], ["blob:fixture-2", "notes.csv"]]);
  assert.equal(allocated[1].type, "text/csv");
  assert.equal(await allocated[1].text(), 'id,title\n7,"One, ""note"""\n');
  assert.deepEqual([...timers.values()], [1000]);
  assert.deepEqual(revoked, ["blob:fixture-1"]);
  [...timers.keys()][0]();
  assert.deepEqual(revoked, ["blob:fixture-1", "blob:fixture-2"]);
});

test("spreadsheet-like titles refuse the entire CSV without changing notes, then permit retry", async () => {
  const blobs = [];
  let downloads = 0, click, notes;
  const status = {};
  const button = { addEventListener: (_, fn) => { click = fn; } };
  runInNewContext(script, {
    AbortController, Blob,
    URL: {
      createObjectURL(blob) { blobs.push(blob); return "blob:synthetic"; },
      revokeObjectURL() {},
    },
    document: {
      querySelector: (id) => id === "#export" ? button : status,
      createElement: () => ({ click() { downloads++; } }),
    },
    window: { setTimeout() { return 1; }, clearTimeout() {} },
    fetch: async () => ({ ok: true, json: async () => ({ notes }) }),
  });
  for (const title of ["=1", "+1", "-1", "@name", "＝1", "＋1", "－1", "＠name",
    "  =1", "\uFEFF=1", "\tplain", "\rplain", "\nplain", " \tplain"]) {
    notes = [{ id: 1, title: "Ordinary note" }, { id: 2, title }];
    await click();
    assert.match(status.textContent, /spreadsheet formula; no CSV was exported/);
    assert.equal(blobs.length, 0);
    assert.equal(downloads, 0);
    assert.equal(button.disabled, false);
  }
  notes = [{ id: 1, title: 'Ordinary, "quoted" note' }, { id: 2, title: "A + B" }];
  await click();
  assert.equal(downloads, 1);
  assert.equal(blobs.length, 1);
  assert.equal(await blobs[0].text(), 'id,title\n1,"Ordinary, ""quoted"" note"\n2,"A + B"\n');
});
