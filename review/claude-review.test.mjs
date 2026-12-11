import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { grep, parseDiff, readFile, safePath } from "./claude-review.mjs";

test("numbers new-file lines and marks the ones GitHub can comment on", () => {
  const diff = [
    "diff --git a/src/a.js b/src/a.js",
    "index 1111111..2222222 100644",
    "--- a/src/a.js",
    "+++ b/src/a.js",
    "@@ -10,3 +10,4 @@ function f() {",
    " keep",
    "-old",
    "+new",
    "++starts with a plus",
    " tail",
    "@@ -40 +41 @@",
    "-x",
    "+y",
    "diff --git a/gone.js b/gone.js",
    "deleted file mode 100644",
    "--- a/gone.js",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-bye",
    "diff --git a/old name.md b/new name.md",
    "similarity index 100%",
    "rename from old name.md",
    "rename to new name.md",
    "",
  ].join("\n");
  const [a, gone, moved] = parseDiff(diff);
  assert.equal(a.name, "src/a.js");
  assert.deepEqual([...a.lines], [10, 11, 12, 13, 41]);
  assert.match(a.text, /^ {3}11 \+new$/m);
  assert.match(a.text, /^ {3}12 \+\+starts with a plus$/m);
  assert.match(a.text, /^ {6}-old$/m);
  assert.equal(gone.name, "gone.js");
  assert.equal(gone.lines.size, 0);
  assert.equal(moved.name, "new name.md");
});

test("tools stay inside the checkout and off the skip list", () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "review-")));
  mkdirSync(path.join(root, "src"));
  mkdirSync(path.join(root, "data"));
  mkdirSync(path.join(root, ".git"));
  writeFileSync(path.join(root, "src", "a.js"), "one\ntwo sk-ant-api03-abcdefghijklmnopqrstuvwxyz\nthree\n");
  writeFileSync(path.join(root, ".env"), "TOKEN=x\n");
  writeFileSync(path.join(root, "data", "people.json"), "{}\n");
  writeFileSync(path.join(root, ".git", "config"), "x\n");

  assert.equal(safePath(root, "src/a.js").rel, "src/a.js");
  assert.equal(safePath(root, "./src/../src/a.js").rel, "src/a.js");
  for (const bad of ["../x", "src/../../x", "/etc/passwd", "C:/Windows/win.ini", ".env", "data/people.json", ".git/config", "missing.js"]) {
    assert.equal(safePath(root, bad), null, bad);
  }
  try {
    symlinkSync(tmpdir(), path.join(root, "src", "out"), "junction");
    assert.equal(safePath(root, "src/out"), null, "a link out of the checkout");
  } catch (e) {
    if (e.code !== "EPERM") throw e; // no permission to make links here; the realpath check is still covered above
  }

  const text = readFile(root, { path: "src/a.js", start_line: 2, end_line: 3 });
  assert.match(text, /^2: two \[masked\]$/m);
  assert.doesNotMatch(text, /sk-ant/);
  assert.match(readFile(root, { path: "." }), /^src\/$/m);
  assert.doesNotMatch(readFile(root, { path: "." }), /\.env|data\//);
  assert.match(readFile(root, { path: ".env" }), /^Refused/);
  assert.match(grep(root, { pattern: "x", path: "data" }), /^Refused/);
});
