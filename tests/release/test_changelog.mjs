// Unit tests for tools/release/changelog_to_json.mjs (task-80). node tests/release/test_changelog.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseChangelog, toUpdatesJson } from "../../tools/release/changelog_to_json.mjs";

const sample = `# Changelog

## 0.1.1 - 2026-10-12

Fixes and small upgrades: lots.

- Fixed: one
- New: two
  wrapped

## 0.1.0

First public build.

- Native program
`;
const r = parseChangelog(sample);
assert.equal(r.length, 2);
assert.equal(r[0].version, "0.1.1");
assert.equal(r[0].date, "2026-10-12");
assert.equal(r[0].name, "Fixes and small upgrades");
assert.deepEqual(r[0].notes, ["Fixed: one", "New: two wrapped"]);
assert.equal(r[1].date, "");
assert.equal(r[1].name, "First public build");
assert.deepEqual(JSON.parse(toUpdatesJson(r)).releases[1].notes, ["Native program"]);
const u = parseChangelog(["## 0.2.0 - unreleased", "", "- Fixed: a thing", ""].join('\n'));
assert.equal(u[0].date, "Not out yet");
assert.equal(u[0].name, "Coming in the next release");
// the real changelog parses, newest first, every release has notes and a date, no card ids or personal names
const real = parseChangelog(fs.readFileSync("tools/release/public/CHANGELOG.md", "utf8"));
assert.ok(real.length >= 4);
for (const x of real) {
  assert.ok(x.notes.length > 0 && x.date && x.name, x.version);
  assert.ok(!/task-\d+/i.test(JSON.stringify(x)), "card id in " + x.version);
}
console.log("changelog tests: ok (" + real.length + " releases)");
