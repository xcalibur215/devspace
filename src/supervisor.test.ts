import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { invokeSupervisor } from "./supervisor.js";

async function fakeHermes(t: test.TestContext): Promise<{ root: string; profileHome: string; command: string }> {
  const root = await mkdtemp(join(tmpdir(), "devspace-supervisor-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const profileHome = join(root, "profile");
  const command = join(root, "fake-hermes.sh");
  await mkdir(profileHome);

  await writeFile(
    command,
    "#!/bin/sh\nprintf 'home=%s\\n' \"$HERMES_HOME\"\nprintf 'active=%s\\n' \"$DEVSPACE_SUPERVISOR_ACTIVE\"\nprintf 'args=%s\\n' \"$*\"\n",
  );
  await chmod(command, 0o700);

  return { root, profileHome, command };
}

test("the supervisor runs the profile one-shot with an explicit HERMES_HOME", { skip: process.platform === "win32" }, async (t) => {
  const { root, profileHome, command } = await fakeHermes(t);

  const result = await invokeSupervisor({
    command,
    profile: "test-supervisor",
    profileHome,
    task: "inspect safely",
    cwd: root,
    timeoutMs: 5_000,
  });

  assert.equal(result.exitCode, 0);
  assert.equal(result.timedOut, false);
  assert.match(result.output, new RegExp(`home=${profileHome}`));
  assert.match(result.output, /active=test-supervisor/);
  assert.match(result.output, /args=-p test-supervisor --oneshot inspect safely/);
});

test("a profile name that could escape its directory is refused", { skip: process.platform === "win32" }, async (t) => {
  const { root, profileHome, command } = await fakeHermes(t);

  await assert.rejects(
    invokeSupervisor({ command, profile: "../invalid", profileHome, task: "no", cwd: root }),
    /unsupported characters/,
  );
});
