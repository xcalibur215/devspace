# DevSpace — Local Hardened Deployment

This checkout is the canonical VPS source for the DevSpace MCP server. It is based on `@waishnav/devspace` v1.0.4 and includes the local compatibility and hardening work used by the Mac and Oracle VPS connectors.

## Local additions

- Hybrid tool mode exposes compatibility tools and Codex-style tools together.
- Home-prefixed skill paths such as `~/.devspace/skills/...` resolve correctly.
- Destructive command patterns require explicit approval context.
- Command execution supports environment overrides, hard timeouts, separate output streams, managed sessions, polling, and termination.
- Abandoned MCP transports are evicted after 10 minutes of inactivity and the registry is capped at 256 sessions to prevent client reconnects from leaking memory.
- A first-class supervisor boundary delegates explicit VPS administration to the `vps-supervisor` Hermes profile.
- Proxy trust is limited to the local tunnel hop.

## Source and build policy

The TypeScript source in `src/` is authoritative. Do not patch generated JavaScript in `dist/` directly.

```bash
export PATH=/home/opc/.local/node/node-v22.23.1-linux-arm64/bin:$PATH
cd /home/opc/apps/devspace
npm test
npm run typecheck
npm run build
```

## Runtime

The user service launches the compiled canonical checkout through `/home/opc/.devspace/start.sh`:

```text
/home/opc/apps/devspace/dist/cli.js serve
```

The related units are:

```bash
systemctl --user status devspace.service
systemctl --user status cloudflared-devspace.service
```

DevSpace configuration, authentication state, logs, skills, and the SQLite runtime database live outside this repository under `~/.devspace` and `~/.local/share/devspace`; repository cleanup must not remove those directories.
