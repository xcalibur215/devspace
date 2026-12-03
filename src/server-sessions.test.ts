import assert from "node:assert/strict";
import { overflowSessionIds, staleSessionIds } from "./server.js";

const sessions = new Map([
  ["oldest", { createdAt: 1_000, lastSeenAt: 2_000 }],
  ["middle", { createdAt: 2_000, lastSeenAt: 8_500 }],
  ["newest", { createdAt: 3_000, lastSeenAt: 9_500 }],
]);

assert.deepEqual(staleSessionIds(sessions, 10_000, 5_000), ["oldest"]);
assert.deepEqual(staleSessionIds(sessions, 10_000, 500), ["oldest", "middle", "newest"]);
assert.deepEqual(overflowSessionIds(sessions, 2), ["oldest"]);
assert.deepEqual(overflowSessionIds(sessions, 1), ["oldest", "middle"]);
assert.deepEqual(overflowSessionIds(sessions, 3), []);
