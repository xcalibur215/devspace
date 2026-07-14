#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const baseUrl = (process.env.DEVSPACE_SMOKE_BASE_URL ?? "http://127.0.0.1:7676").replace(/\/$/, "");
const ownerToken = process.env.DEVSPACE_SMOKE_OWNER_TOKEN;
const workspacePath = process.env.DEVSPACE_SMOKE_WORKSPACE;
if (!ownerToken || !workspacePath) {
  throw new Error("Set DEVSPACE_SMOKE_OWNER_TOKEN and DEVSPACE_SMOKE_WORKSPACE.");
}

const results = [];
function pass(name, detail = "") {
  results.push({ name, status: "PASS", detail });
  console.log(`PASS ${name}${detail ? `: ${detail}` : ""}`);
}

async function jsonRequest(path, init) {
  const response = await fetch(`${baseUrl}${path}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

async function getAccessToken() {
  const redirectUri = "http://127.0.0.1/callback";
  const client = await jsonRequest("/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "DevSpace smoke test",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: redirectUri,
    scope: "devspace",
    state: "smoke",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: `${baseUrl}/mcp`,
  });
  const authorize = await fetch(`${baseUrl}/authorize?${params}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...Object.fromEntries(params), owner_token: ownerToken }),
  });
  assert.equal(authorize.status, 302, `authorize returned ${authorize.status}`);
  const code = new URL(authorize.headers.get("location")).searchParams.get("code");
  assert.ok(code);
  const tokens = await jsonRequest("/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.client_id,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      resource: `${baseUrl}/mcp`,
    }),
  });
  return tokens.access_token;
}

const accessToken = await getAccessToken();
pass("authentication health");
const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
  requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
});
const client = new Client({ name: "devspace-smoke", version: "1.0.0" });
await client.connect(transport);
pass("MCP handshake");

try {
  const listed = await client.listTools();
  const tools = new Map(listed.tools.map((tool) => [tool.name, tool]));
  const required = [
    "list_workspaces", "open_workspace", "workspace_info", "read", "write", "edit", "apply_patch",
    "bash", "exec_command", "write_stdin", "read_process_output", "stop_process",
    "grep", "glob", "ls", "invoke_supervisor",
  ];
  for (const name of required) assert.ok(tools.has(name), `missing tool ${name}`);
  for (const tool of tools.values()) {
    assert.equal(tool.inputSchema?.type, "object", `${tool.name} input schema is not an object`);
    JSON.stringify(tool.inputSchema);
  }
  pass("tool discovery", `${tools.size} tools`);
  pass("schema validation");

  const roots = await client.callTool({ name: "list_workspaces", arguments: {} });
  assert.ok(roots.structuredContent.roots.some((root) => workspacePath.startsWith(root)));
  pass("workspace discovery");

  const opened = await client.callTool({ name: "open_workspace", arguments: { path: workspacePath } });
  assert.equal(opened.isError, undefined);
  const workspaceId = opened.structuredContent.workspaceId;
  assert.ok(workspaceId);
  pass("workspace opening");

  const info = await client.callTool({ name: "workspace_info", arguments: { workspaceId } });
  assert.equal(info.structuredContent.root, workspacePath);
  pass("workspace session reuse");

  const add = await client.callTool({
    name: "apply_patch",
    arguments: {
      workspaceId,
      patch: "*** Begin Patch\n*** Add File: smoke.txt\n+alpha\n*** End Patch",
    },
  });
  assert.equal(add.isError, undefined);
  pass("file write");

  const edit = await client.callTool({
    name: "edit",
    arguments: { workspaceId, path: "smoke.txt", edits: [{ oldText: "alpha", newText: "beta" }] },
  });
  assert.equal(edit.isError, undefined);
  pass("file edit");

  const read = await client.callTool({ name: "read", arguments: { workspaceId, path: "smoke.txt" } });
  assert.match(read.content[0].text, /beta/);
  pass("file read");

  const fullWrite = await client.callTool({
    name: "write",
    arguments: { workspaceId, path: "write-smoke.txt", content: "full write smoke\n" },
  });
  assert.equal(fullWrite.isError, undefined);
  pass("full-file write");

  const listedFiles = await client.callTool({ name: "ls", arguments: { workspaceId, path: "." } });
  assert.match(listedFiles.content[0].text, /smoke\.txt/);
  const globbed = await client.callTool({ name: "glob", arguments: { workspaceId, pattern: "**/*.txt" } });
  assert.match(globbed.content[0].text, /smoke\.txt/);
  const searched = await client.callTool({ name: "grep", arguments: { workspaceId, pattern: "beta" } });
  assert.match(searched.content[0].text, /smoke\.txt/);
  pass("file list, glob, and content search");

  const command = await client.callTool({
    name: "exec_command",
    arguments: {
      workspaceId,
      cmd: "printf '%s:%s' \"$DEVSPACE_SMOKE_VALUE\" \"$(pwd)\"",
      environment: { DEVSPACE_SMOKE_VALUE: "env-ok" },
      yieldTimeMs: 5_000,
    },
  });
  assert.equal(command.structuredContent.exitCode, 0);
  assert.match(command.structuredContent.result, /env-ok/);
  pass("command execution with cwd and environment");

  const git = await client.callTool({
    name: "exec_command",
    arguments: { workspaceId, cmd: "git status --short && git log -1 --oneline", yieldTimeMs: 5_000 },
  });
  assert.equal(git.structuredContent.exitCode, 0);
  pass("Git execution");

  const failed = await client.callTool({
    name: "exec_command",
    arguments: { workspaceId, cmd: "printf expected-error >&2; exit 17", yieldTimeMs: 5_000 },
  });
  assert.equal(failed.structuredContent.exitCode, 17);
  assert.match(failed.structuredContent.result, /expected-error/);
  assert.match(failed.structuredContent.stderr, /expected-error/);
  assert.equal(failed.structuredContent.stdout, "");
  pass("non-zero exit handling");

  const longOutput = await client.callTool({
    name: "exec_command",
    arguments: {
      workspaceId,
      cmd: "node -e \"console.log('x'.repeat(20000))\"",
      maxOutputTokens: 100,
      yieldTimeMs: 5_000,
    },
  });
  assert.equal(longOutput.structuredContent.outputTruncated, true);
  pass("long output truncation");

  const directory = await client.callTool({
    name: "exec_command",
    arguments: { workspaceId, cmd: "mkdir smoke-dir && test -d smoke-dir && rmdir smoke-dir", yieldTimeMs: 5_000 },
  });
  assert.equal(directory.structuredContent.exitCode, 0);
  pass("directory creation and cleanup");

  let gatedMessage = "";
  try {
    const gated = await client.callTool({
      name: "exec_command",
      arguments: { workspaceId, cmd: "git reset --hard HEAD~1" },
    });
    gatedMessage = gated.content?.[0]?.text ?? "";
  } catch (error) {
    gatedMessage = String(error);
  }
  assert.match(gatedMessage, /requires explicit user approval/);
  pass("destructive command approval gate");

  const timed = await client.callTool({
    name: "exec_command",
    arguments: { workspaceId, cmd: "sleep 5", timeoutMs: 50, yieldTimeMs: 5_000 },
  });
  assert.equal(timed.structuredContent.timedOut, true);
  pass("timeout handling");

  const background = await client.callTool({
    name: "exec_command",
    arguments: { workspaceId, cmd: "while true; do echo tick; sleep 1; done", yieldTimeMs: 20 },
  });
  const sessionId = background.structuredContent.sessionId;
  assert.ok(sessionId);
  const polled = await client.callTool({
    name: "read_process_output",
    arguments: { workspaceId, sessionId, yieldTimeMs: 100 },
  });
  assert.equal(polled.structuredContent.running, true);
  await client.callTool({ name: "stop_process", arguments: { workspaceId, sessionId } });
  pass("process output and termination");

  await client.callTool({
    name: "apply_patch",
    arguments: {
      workspaceId,
      patch: "*** Begin Patch\n*** Update File: smoke.txt\n*** Move to: moved.txt\n@@\n-beta\n+gamma\n*** End Patch",
    },
  });
  await client.callTool({
    name: "apply_patch",
    arguments: { workspaceId, patch: "*** Begin Patch\n*** Delete File: moved.txt\n*** End Patch" },
  });
  await client.callTool({
    name: "apply_patch",
    arguments: { workspaceId, patch: "*** Begin Patch\n*** Delete File: write-smoke.txt\n*** End Patch" },
  });
  pass("file move and delete");

  if (process.env.DEVSPACE_SMOKE_GIT_MUTATIONS === "1") {
    await client.callTool({
      name: "apply_patch",
      arguments: {
        workspaceId,
        patch: "*** Begin Patch\n*** Add File: git-smoke.txt\n+git mutation smoke\n*** End Patch",
      },
    });
    const commit = await client.callTool({
      name: "exec_command",
      arguments: {
        workspaceId,
        cmd: "git add git-smoke.txt && git commit -m 'test: DevSpace MCP git mutation' && git diff --cached && git branch --show-current",
        yieldTimeMs: 10_000,
      },
    });
    assert.equal(commit.structuredContent.exitCode, 0);
    pass("Git add, cached diff, branch, and commit");
  }

  if (process.env.DEVSPACE_SMOKE_SUPERVISOR === "1") {
    const supervisor = await client.callTool({
      name: "invoke_supervisor",
      arguments: { workspaceId, task: "Reply with exactly supervisor-smoke-ok", timeoutMs: 120_000 },
    });
    assert.equal(supervisor.structuredContent.exitCode, 0);
    assert.match(supervisor.structuredContent.result, /supervisor-smoke-ok/i);
    pass("supervisor invocation");
  } else {
    console.log("SKIP supervisor invocation (set DEVSPACE_SMOKE_SUPERVISOR=1)");
  }
} finally {
  await client.close();
}

console.log(`SUMMARY ${results.length} passed, 0 failed`);
