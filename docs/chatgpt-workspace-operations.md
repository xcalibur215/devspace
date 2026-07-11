# ChatGPT workspace operations

DevSpace exposes authenticated, workspace-scoped development tools over Streamable HTTP MCP. A client opens an approved checkout once with `open_workspace`, retains the returned `workspaceId`, and supplies it to later file, command, process, and supervisor calls. Paths and working directories remain confined to that workspace.

## Recommended tool mode

Set `DEVSPACE_TOOL_MODE=hybrid` when a connector must support both older ChatGPT tool names and Codex-style calls. Hybrid mode advertises:

- workspace: `list_workspaces`, `open_workspace`, `workspace_info`
- files: `read`, `write`, `edit`, `apply_patch`
- discovery: `grep`, `glob`, `ls`
- commands: `bash`, `exec_command`
- processes: `write_stdin`, `read_process_output`, `stop_process`
- orchestration: `invoke_supervisor`

`apply_patch` supports atomic add, update, move, and delete operations. `exec_command` supports a workspace-relative working directory, explicit environment variables, a hard timeout, bounded output, PTY sessions, real exit codes, separate stdout/stderr for non-PTY commands, and follow-up process calls. PTY output is reported as stdout because terminal streams are inherently combined.

## Hermes supervisor fallback

Direct tools should handle normal repository work. Use `invoke_supervisor` only when the user explicitly asks, a task needs approval-gated orchestration, or direct execution lacks the required host privilege.

| Host | Profile | Explicit home |
| --- | --- | --- |
| macOS | `supervisor` | `~/.hermes/profiles/supervisor` |
| Linux VPS | `vps-supervisor` | `~/.hermes/profiles/vps-supervisor` |

Override them with `DEVSPACE_SUPERVISOR_PROFILE`, `DEVSPACE_SUPERVISOR_HOME`, and `DEVSPACE_SUPERVISOR_COMMAND`. DevSpace always passes `HERMES_HOME`, rejects concurrent DevSpace invocations for the same profile, and blocks recursive invocation when the child environment identifies the same active profile.

## Security and approvals

- Authentication is required; never expose `/mcp` without OAuth.
- Open only deliberate roots with `DEVSPACE_ALLOWED_ROOTS`.
- File and command calls cannot select a working directory outside the opened workspace.
- Normal Git work can run directly. Force pushes, history rewrites, destructive cleans/resets, repository deletion, service destruction, firewall changes, permission changes, and destructive migrations require explicit user approval.
- DevSpace rejects recognizable catastrophic shell, Git, disk, and database commands unless the caller supplies a visible `approvalContext` from the user.
- Do not pass secrets through commands or log them. Command environment values are not included in DevSpace tool logs.
- `invoke_supervisor` is not a silent fallback: its real output, exit code, signal, timeout, and truncation state are returned.

## Validation

```bash
npm test
npm run typecheck
npm run build
DEVSPACE_SMOKE_BASE_URL=https://your-host.example.com \
DEVSPACE_SMOKE_OWNER_TOKEN='<owner password>' \
DEVSPACE_SMOKE_WORKSPACE=/path/to/disposable/repo \
npm run smoke
```

Add `DEVSPACE_SMOKE_SUPERVISOR=1` only when the configured supervisor may be invoked. The smoke script performs OAuth, MCP handshake and discovery, validates schemas, opens and reuses a workspace, exercises disposable file changes, executes Git and commands, verifies non-zero exits and timeouts, reads/stops a process, and optionally calls the supervisor.

Use only a disposable repository: the script creates, edits, moves, and deletes `smoke.txt`.

## Service configuration

```text
DEVSPACE_ALLOWED_ROOTS=/approved/root
DEVSPACE_PUBLIC_BASE_URL=https://your-host.example.com
DEVSPACE_TOOL_MODE=hybrid
DEVSPACE_TRUST_PROXY=1
DEVSPACE_SUPERVISOR_PROFILE=supervisor-or-vps-supervisor
DEVSPACE_SUPERVISOR_HOME=/explicit/profile/home
```

On macOS, reload a changed LaunchAgent with `launchctl bootout` followed by `launchctl bootstrap`; `kickstart` alone may retain old environment values. On the VPS, run `systemctl --user daemon-reload` after unit changes and restart only `devspace.service` when its launcher or build changes.

When `DEVSPACE_TRUST_PROXY=1`, DevSpace trusts exactly one reverse-proxy hop (the local tunnel connector); it does not enable Express's permissive trust-all-proxies mode.

## Troubleshooting

- `Tool bash not found` or `Tool edit not found`: confirm `DEVSPACE_TOOL_MODE=hybrid`, reload the actual service, then run live tool discovery. Verify the process executable points at the intended build.
- Schema validation failure: run `npm run smoke`; the MCP SDK validates returned structured content as well as advertised input schemas.
- OAuth failure: verify the public base URL, callback host allowlist, protected-resource metadata, token expiry, and reverse-proxy headers. Do not rotate credentials as a first response.
- PATH problem: inspect the service environment. DevSpace preserves the service PATH, and supervisor calls add common Homebrew, user-local, and system locations.
- Stale deployment: compare the live process command and checkout commit, rebuild, reload the service, and repeat discovery through the public route.
- Hermes home warning: set both supervisor variables explicitly and confirm the profile directory exists. DevSpace never intentionally downgrades to the default Hermes home.
- Git authentication failure: first prove local `git status`, `git log`, and `git diff` work. Diagnose SSH agent or credential helper state separately from command execution.
