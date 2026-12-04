import assert from "node:assert/strict";
import test from "node:test";
import { capReviewCardPatch } from "./review-card.js";

function fileDiff(name: string, lines: number): string {
  return [
    `diff --git a/${name} b/${name}`,
    `--- a/${name}`,
    `+++ b/${name}`,
    `@@ -0,0 +1,${lines} @@`,
    ...Array.from({ length: lines }, (_, index) => `+line ${index}`),
    "",
  ].join("\n");
}

test("a review within budget is carried unchanged", () => {
  const patch = fileDiff("a.ts", 3);
  assert.deepEqual(capReviewCardPatch(patch, 10_000), { patch });
});

test("an oversized file is dropped whole and the smaller files around it are kept", () => {
  const small = fileDiff("small.ts", 2);
  const huge = fileDiff("package-lock.json", 5_000);
  const after = fileDiff("after.ts", 2);
  const capped = capReviewCardPatch(small + huge + after, 1_000);

  assert.equal(capped.patch, small + after);
  assert.equal(capped.truncated, true);
  assert.equal(capped.omitted_files, 1);
});
