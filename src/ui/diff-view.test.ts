import assert from "node:assert/strict";
import { classifyDiffLine, splitPatchByFile } from "./diff-view.js";

assert.equal(classifyDiffLine("@@ -1,2 +1,2 @@"), "hunk");
assert.equal(classifyDiffLine("+added"), "add");
assert.equal(classifyDiffLine("-removed"), "remove");
assert.equal(classifyDiffLine(" context"), "context");
assert.equal(classifyDiffLine("\\ No newline at end of file"), "note");

// git diff with a rename, a binary file and a deleted line that looks like a header.
const gitPatch = [
  "diff --git a/src/a.sql b/src/a.sql",
  "index 1111111..2222222 100644",
  "--- a/src/a.sql",
  "+++ b/src/a.sql",
  "@@ -1,3 +1,3 @@",
  " select 1;",
  "--- old comment",
  "+-- new comment",
  " select 2;",
  "diff --git a/old.txt b/new.txt",
  "similarity index 90%",
  "rename from old.txt",
  "rename to new.txt",
  "--- a/old.txt",
  "+++ b/new.txt",
  "@@ -1 +1 @@",
  "-before",
  "+after",
  "\\ No newline at end of file",
  "diff --git a/logo.png b/logo.png",
  "new file mode 100644",
  "index 0000000..3333333",
  "GIT binary patch",
  "literal 4",
  "LcmZQzWMT#Y01f~L",
  "",
  "diff --git a/gone.ts b/gone.ts",
  "deleted file mode 100644",
  "--- a/gone.ts",
  "+++ /dev/null",
  "@@ -1,2 +0,0 @@",
  "-export const a = 1;",
  "-export const b = 2;",
  "",
].join("\n");

const files = splitPatchByFile(gitPatch);
assert.deepEqual(files.map((file) => file.path), ["src/a.sql", "new.txt", "logo.png", "gone.ts"]);

assert.equal(files[0].additions, 1);
assert.equal(files[0].removals, 1);
assert.deepEqual(files[0].lines, ["@@ -1,3 +1,3 @@", " select 1;", "--- old comment", "+-- new comment", " select 2;"]);

assert.equal(files[1].previousPath, "old.txt");
assert.equal(files[1].lines.at(-1), "\\ No newline at end of file");

assert.equal(files[2].binary, true);
assert.deepEqual(files[2].lines, []);

assert.equal(files[3].removals, 2);
assert.equal(files[3].additions, 0);

// Plain `---`/`+++` patches (edit tool output) with several files and no `diff --git`.
const plainPatch = [
  "===================================================================",
  "--- one.ts",
  "+++ one.ts",
  "@@ -1,1 +1,1 @@",
  "-a",
  "+b",
  "--- two.ts\t(before)",
  "+++ two.ts\t(after)",
  "@@ -3,0 +4,1 @@",
  "+c",
].join("\n");

const plainFiles = splitPatchByFile(plainPatch);
assert.deepEqual(plainFiles.map((file) => file.path), ["one.ts", "two.ts"]);
assert.deepEqual(plainFiles.map((file) => [file.additions, file.removals]), [[1, 1], [1, 0]]);

// A patch cut mid-hunk (card truncation) keeps what arrived.
const cut = splitPatchByFile(gitPatch.split("\n").slice(0, 7).join("\n"));
assert.equal(cut.length, 1);
assert.equal(cut[0].removals, 1);

assert.deepEqual(splitPatchByFile(""), []);

console.log("diff-view tests passed");
