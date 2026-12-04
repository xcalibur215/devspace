import assert from "node:assert/strict";
import test from "node:test";
import { assertCommandApproved } from "./command-policy.js";

test("ordinary commands run without approval context", () => {
  for (const command of [
    "git status",
    "git add src/file.ts",
    "git commit -m test",
    "git push origin feature",
    "rm -rf ./dist",
    "npm test",
  ]) {
    assert.doesNotThrow(() => assertCommandApproved(command), command);
  }
});

test("catastrophic commands require approval context", () => {
  for (const command of [
    "rm -rf /",
    "rm -fr ~/*",
    "mkfs.ext4 /dev/sda",
    "dd if=/dev/zero of=/dev/sda",
    "git reset --hard HEAD~1",
    "git clean -fdx",
    "git push --force origin main",
    "git branch -D main",
    "DROP DATABASE production",
  ]) {
    assert.throws(() => assertCommandApproved(command), /requires explicit user approval/, command);
    assert.throws(() => assertCommandApproved(command, "   "), /requires explicit user approval/, command);
    assert.doesNotThrow(() => assertCommandApproved(command, "User approved this exact action."), command);
  }
});
