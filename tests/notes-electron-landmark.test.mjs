import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const html = readFileSync(new URL("../website/public/examples/notes-electron/index.html", import.meta.url), "utf8");
test("standalone Notes example supports mobile sizing and landmark navigation", () => {
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1"/);
  assert.match(html, /<main>\s*<h1>Notes<\/h1>[\s\S]*?id="export"[\s\S]*?id="status" role="status"[\s\S]*?<\/main>/);
});
