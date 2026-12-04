import assert from "node:assert/strict";
import {
  REVIEW_CARD_MAX_CHARS,
  TOOL_CARD_MAX_CHARS,
  capCardText,
  cardMeta,
  shouldAttachWidget,
  toolWidgetDescriptorMeta,
  WORKSPACE_APP_URI,
} from "./card-meta.js";

// Which tools show a card in each mode.
assert.equal(shouldAttachWidget("changes", "workspace"), true);
assert.equal(shouldAttachWidget("changes", "show_changes"), true);
for (const kind of ["read", "write", "edit", "search", "directory", "shell"] as const) {
  assert.equal(shouldAttachWidget("changes", kind), false, kind);
  assert.equal(shouldAttachWidget("full", kind), true, kind);
  assert.equal(shouldAttachWidget("off", kind), false, kind);
}

assert.deepEqual(toolWidgetDescriptorMeta("changes", "shell"), { _meta: {} });
assert.deepEqual(toolWidgetDescriptorMeta("changes", "show_changes"), {
  _meta: { ui: { resourceUri: WORKSPACE_APP_URI, visibility: ["model"] } },
});

// No card, no copy: a read result in `changes` mode carries no _meta at all.
const bigFile = "line\n".repeat(50_000);
assert.deepEqual(
  cardMeta("changes", "read", "read", { path: "a.txt", payload: { content: [{ type: "text", text: bigFile }] } }),
  {},
);
assert.deepEqual(cardMeta("off", "show_changes", "show_changes", { payload: { patch: "x" } }), {});

// Small payloads pass through unchanged apart from image bytes.
const small = cardMeta("full", "read", "read", {
  path: "a.txt",
  payload: { content: [{ type: "text", text: "hi\n" }, { type: "image", data: "AAAA", mimeType: "image/png" }] },
});
assert.deepEqual(small, {
  _meta: {
    tool: "read",
    card: {
      path: "a.txt",
      payload: { content: [{ type: "text", text: "hi\n" }, { type: "text", text: "[image/png image]" }] },
    },
  },
});

// Large payloads are capped on whole lines and say how much is missing.
const shell = cardMeta("full", "shell", "bash", { payload: { content: [{ type: "text", text: bigFile }] } });
const shellPayload = shell._meta?.card.payload as { content: Array<{ text: string }>; truncated: true; omittedLines: number };
assert.ok(shellPayload.content[0].text.length <= TOOL_CARD_MAX_CHARS);
assert.ok(shellPayload.content[0].text.endsWith("\n"));
assert.equal(shellPayload.truncated, true);
assert.equal(shellPayload.omittedLines, 50_000 - shellPayload.content[0].text.length / 5);

// show_changes gets the larger review budget and keeps its file list untouched.
const bigPatch = "+x\n".repeat(200_000);
const review = cardMeta("changes", "show_changes", "show_changes", {
  files: [{ path: "a", additions: 200_000, removals: 0 }],
  payload: { patch: bigPatch },
});
const reviewCard = review._meta?.card as { files: unknown[]; payload: { patch: string; truncated: true } };
assert.equal(reviewCard.files.length, 1);
assert.ok(reviewCard.payload.patch.length <= REVIEW_CARD_MAX_CHARS);
assert.ok(reviewCard.payload.patch.length > TOOL_CARD_MAX_CHARS);
assert.equal(reviewCard.payload.truncated, true);

// edit cards keep the patch and drop the redundant plain diff.
const edit = cardMeta("full", "edit", "edit", { payload: { patch: "@@ -1 +1 @@\n-a\n+b\n", diff: "-a\n+b" } });
assert.deepEqual(edit._meta?.card.payload, { patch: "@@ -1 +1 @@\n-a\n+b\n" });

// capCardText
assert.deepEqual(capCardText("short", 10), { text: "short", truncated: false, omittedLines: 0 });
assert.deepEqual(capCardText("aa\nbb\ncc\n", 5), { text: "aa\n", truncated: true, omittedLines: 2 });
assert.deepEqual(capCardText("aa\nbb\ncc", 5), { text: "aa\n", truncated: true, omittedLines: 2 });
assert.deepEqual(capCardText("abcdefgh", 3), { text: "abc", truncated: true, omittedLines: 1 });

console.log("card-meta tests passed");
