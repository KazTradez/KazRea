import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../website/public/examples/notes-web/export.js", import.meta.url),
  "utf8",
);

for (const phase of ["headers", "body"]) {
  test(`notes export can retry after stalled ${phase}`, async () => {
    const timers = new Map();
    const status = {};
    let click, calls = 0, downloads = 0;
    const button = {
      disabled: false,
      addEventListener: (_, handler) => { click = handler; },
    };
    const waitForAbort = (signal) => new Promise((_, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
    runInNewContext(script, {
      AbortController,
      Blob,
      URL: { createObjectURL: () => "blob:synthetic", revokeObjectURL() {} },
      window: {
        setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
        clearTimeout(handle) { timers.delete(handle); },
      },
      document: {
        querySelector: (id) => id === "#export" ? button : status,
        createElement: () => ({ click: () => { downloads++; } }),
      },
      fetch: async (_, { signal } = {}) => {
        if (++calls === 1) {
          if (phase === "headers") return waitForAbort(signal);
          return { ok: true, json: () => waitForAbort(signal) };
        }
        return { ok: true, json: async () => ({ notes: [] }) };
      },
    });
    const first = click();
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(button.disabled, true);
    await click();
    assert.equal(calls, 1);
    const deadline = [...timers].find(([, ms]) => ms === 30_000);
    assert.ok(deadline, "stalled export must have a finite loading deadline");
    deadline[0]();
    await first;
    assert.equal(button.disabled, false);
    assert.equal(downloads, 0);
    assert.match(status.textContent, /timed out/i);
    assert.equal(timers.has(deadline[0]), false);
    await click();
    assert.equal(downloads, 1);
    assert.equal(calls, 2);
    assert.match(status.textContent, /Requested download of notes\.csv \(0 notes\)/);
    assert.ok(![...timers.values()].includes(30_000));
  });
}
