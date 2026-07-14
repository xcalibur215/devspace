import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invokeSupervisor } from "./supervisor.js";

const root = await mkdtemp(join(tmpdir(), "devspace-supervisor-test-"));
const profileHome = join(root, "profile");
const command = join(root, "fake-hermes.sh");
await mkdir(profileHome);
await writeFile(
  command,
  "#!/bin/sh\nprintf 'home=%s\\n' \"$HERMES_HOME\"\nprintf 'active=%s\\n' \"$DEVSPACE_SUPERVISOR_ACTIVE\"\nprintf 'args=%s\\n' \"$*\"\n",
);
await chmod(command, 0o700);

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

await assert.rejects(
  invokeSupervisor({
    command,
    profile: "../invalid",
    profileHome,
    task: "no",
    cwd: root,
  }),
  /unsupported characters/,
);
