# AGENTS.md — DevSpace (VPS Canonical Checkout)

## Profile
- Canonical location: `/home/opc/apps/devspace`
- Upstream base: `@waishnav/devspace` v1.0.4
- Active branch: `main`
- The hardened TypeScript source in `src/` is authoritative.
- Never patch generated files in `dist/` directly; edit `src/`, run the tests, then rebuild.

## Local capabilities
- Hybrid tool mode exposes both compatibility and Codex-style tools.
- Home-prefixed paths such as `~/.devspace/skills/...` are expanded correctly.
- Destructive commands are approval-gated.
- Long-running commands have managed process sessions, timeouts, output polling, and termination support.
- `invoke_supervisor` delegates explicit VPS-wide or elevated work to the `vps-supervisor` profile with a profile-specific `HERMES_HOME`.

## Service
- Systemd user unit: `devspace.service`
- Launcher: `/home/opc/.devspace/start.sh`
- Runtime entry point: `/home/opc/apps/devspace/dist/cli.js serve`
- Tool mode: `DEVSPACE_TOOL_MODE=hybrid`
- Tunnel unit: `cloudflared-devspace.service`

## Validation

```bash
export PATH=/home/opc/.local/node/node-v22.23.1-linux-arm64/bin:$PATH
npm test
npm run typecheck
npm run build
systemctl --user restart devspace.service
systemctl --user is-active devspace.service cloudflared-devspace.service
```

## Recovery state
- The pre-consolidation VPS checkout is preserved by Git backup branches and a named stash created on 2026-07-14.
- Do not delete those recovery references until the canonical deployment has remained stable and they have been reviewed deliberately.
