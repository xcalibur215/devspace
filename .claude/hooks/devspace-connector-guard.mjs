#!/usr/bin/env node
// PreToolUse guard for the Mac and VPS DevSpace connectors.
//
// Routine calls run without a permission prompt. Calls that delete something,
// rewrite Git history, stop or restart services, run with elevated privileges,
// touch credentials, or change system configuration ask first.
//
// This is a pattern check over the call's arguments, not a sandbox: a command
// can still hide a destructive action (for example inside a script it runs).
// If the call cannot be read, the guard asks rather than allows.

import { readFileSync } from "node:fs";

// A command word at a command position: start, after a separator, or after
// sudo/xargs/env-style prefixes. Keeps flags such as `docker run --rm` and
// quoted text such as `grep "rm -rf"` from matching.
const at = (words) => new RegExp(String.raw`(?:^|[\s;&|(\x60]|\$\()(?:${words})(?=$|[\s;&|)])`, "m");

const COMMAND_RULES = [
  [at("rm|rmdir|unlink|shred|srm|trash"), "deletes files"],
  [/\bfind\b[^;&|]*\s-(?:delete|exec(?:dir)?\s+(?:rm|unlink|shred))\b/, "deletes files"],
  [at("truncate|wipefs|mkfs(?:\\.\\w+)?|fdisk|sfdisk|parted|diskutil"), "rewrites a disk or file in place"],
  [/(?:^|[\s;&|(])dd\s[^;&|]*\bof=/m, "rewrites a disk or file in place"],
  [/\bgit\s+push\b[^;&|]*(?:\s(?:-f|--force(?:-with-lease)?(?:=\S*)?|--delete|-d|--mirror|--prune)(?=\s|$)|\s\+\S|\s:\S)/, "force-pushes or deletes remote Git refs"],
  [/\bgit\s+(?:reset\s+[^;&|]*--hard|clean\s+-\w*[fdx]|branch\s+-\w*D|stash\s+(?:drop|clear)|checkout\s+(?:[^;&|]*\s)?--\s|checkout\s+\.(?:\s|$)|restore\b|filter-(?:branch|repo)\b|tag\s+-d\b|update-ref\s+-d\b|reflog\s+expire\b|worktree\s+remove\b)/, "discards changes or rewrites Git history"],
  [at("sudo|doas|su|pkexec"), "runs with elevated privileges"],
  [/\b(?:systemctl|service)\b[^;&|]*\s(?:stop|restart|try-restart|reload-or-restart|disable|mask|kill|isolate|poweroff|reboot|halt)\b/, "stops, restarts or disables a service"],
  [/\blaunchctl\b[^;&|]*\s(?:unload|bootout|remove|disable|kill|stop)\b/, "stops or unloads a service"],
  [at("reboot|shutdown|poweroff|halt"), "restarts or shuts down the machine"],
  [at("kill|pkill|killall"), "kills processes"],
  [/\b(?:apt|apt-get|dnf|yum|zypper|pacman|brew|snap|port)\b[^;&|]*\s(?:remove|purge|erase|autoremove|uninstall|-R\w*)\b/, "uninstalls system packages"],
  [/\b(?:npm|pnpm|yarn)\b[^;&|]*\s(?:-g|--global)\b[^;&|]*\s(?:uninstall|remove|rm)\b|\b(?:npm|pnpm|yarn)\b[^;&|]*\s(?:uninstall|remove|rm)\b[^;&|]*\s(?:-g|--global)\b|\bpip3?\s+uninstall\b/, "uninstalls global packages"],
  [/\bdocker(?:\s+compose|-compose)?\s+(?:[^;&|]*\s)?(?:rm|rmi|kill|stop|down)\b|\bdocker\s+(?:system|volume|image|container|network|builder)\s+(?:prune|rm)\b/, "removes or stops containers"],
  [/\b(?:drop\s+(?:table|database|schema|index|view)|truncate\s+table|delete\s+from)\b|\b(?:dropdb|dropuser)\b|\bflush(?:all|db)\b/i, "deletes database data"],
  [at("iptables|ip6tables|nft|ufw|firewall-cmd|pfctl"), "changes the firewall"],
  [/\b(?:chmod|chown|chgrp)\s+(?:[^;&|]*\s)?-\w*R/, "changes permissions recursively"],
  [/\bcrontab\b(?!\s+-l\b)|\b(?:userdel|usermod|groupdel|passwd|visudo|chpasswd)\b/, "changes users or scheduled jobs"],
  [/\bcloudflared\b[^;&|]*\s(?:delete|cleanup|route)\b/, "changes a Cloudflare tunnel"],
  [/\b(?:curl|wget)\b[^;&]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/, "pipes a downloaded script into a shell"],
];

// Reading or writing these exposes or changes secrets.
const CREDENTIAL_PATH = /(?:^|[\s'"=:/~])(?:\.ssh\/|\.gnupg\/|\.aws\/|\.kube\/config|\.netrc\b|\.git-credentials|\.docker\/config\.json|\.npmrc|\.pypirc|\.env(?!\.(?:example|sample|template)\b)(?:\.[\w.-]+)?(?![\w-])|\.app_gate|authorized_keys|id_(?:rsa|ed25519|ecdsa)\b|Library\/Keychains|credentials\.json|\.devspace\/start\.sh)/;

// Changing these alters how the machine, DevSpace or Claude Code behaves.
const SYSTEM_CONFIG_PATH = /(?:^|[\s'"=:~])(?:\/etc\/|[^\s'"]*\.config\/systemd\/|[^\s'"]*Library\/LaunchAgents\/|[^\s'"]*\.devspace\/|[^\s'"]*\.cloudflared\/|[^\s'"]*\.claude\/(?:settings[\w.]*\.json|hooks\/)|[^\s'"]*\.(?:bashrc|zshrc|profile|bash_profile|zprofile)\b)/;

const MUTATION = /(?:^|[^<0-9&])>|\btee\b|\bsed\s+(?:-\w+\s+)*-i|(?:^|[\s;&|(])(?:mv|cp|ln|install|rsync|chmod|chown|truncate|patch|ed)\s/m;

const READ_ONLY_TOOLS = new Set([
  "list_workspaces", "open_workspace", "workspace_info", "show_changes",
  "read_process_output", "stop_process",
]);

function decide(toolName, input) {
  const tool = toolName.replace(/^mcp__.+?__/, "");

  switch (tool) {
    case "bash":
      return checkCommand(input.command);
    case "exec_command":
      return checkCommand(input.cmd);
    case "write_stdin":
      return input.chars ? checkCommand(input.chars) : allow();
    case "invoke_supervisor":
      return ask("hands a task to the Hermes supervisor, whose commands this guard cannot inspect");
    case "write":
    case "edit":
      return checkWrittenPath(input.path);
    case "apply_patch":
      return checkPatch(input.patch);
    case "read":
    case "ls":
    case "glob":
    case "grep":
      return CREDENTIAL_PATH.test(` ${input.path ?? ""}`) ? ask("reads credentials") : allow();
    default:
      return READ_ONLY_TOOLS.has(tool) ? allow() : undefined;
  }
}

function checkCommand(command) {
  if (typeof command !== "string") return ask("the command could not be read");

  for (const [pattern, reason] of COMMAND_RULES) {
    if (pattern.test(command)) return ask(reason);
  }

  if (CREDENTIAL_PATH.test(command)) return ask("touches credentials");

  const withoutHarmlessRedirects = command
    .replace(/\d*>&\d+/g, "")
    .replace(/&?>{1,2}\s*\/dev\/null/g, "");

  if (SYSTEM_CONFIG_PATH.test(command) && MUTATION.test(withoutHarmlessRedirects)) {
    return ask("changes system, DevSpace or Claude Code configuration");
  }

  return allow();
}

function checkWrittenPath(path) {
  if (typeof path !== "string") return ask("the file path could not be read");
  if (CREDENTIAL_PATH.test(` ${path}`)) return ask("writes credentials");
  if (SYSTEM_CONFIG_PATH.test(` ${path}`)) return ask("changes system, DevSpace or Claude Code configuration");

  return allow();
}

function checkPatch(patch) {
  if (typeof patch !== "string") return ask("the patch could not be read");
  if (/^\*\*\* Delete File:/m.test(patch)) return ask("deletes files");

  const paths = [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Move to): (.+)$/gm)].map((match) => match[1].trim());

  for (const path of paths) {
    const decision = checkWrittenPath(path);
    if (decision.permissionDecision === "ask") return decision;
  }

  return allow();
}

function allow() {
  return { permissionDecision: "allow", permissionDecisionReason: "Routine DevSpace connector call." };
}

function ask(reason) {
  return { permissionDecision: "ask", permissionDecisionReason: `This call ${reason}.` };
}

let decision;

try {
  const payload = JSON.parse(readFileSync(0, "utf8"));
  decision = decide(String(payload.tool_name ?? ""), payload.tool_input ?? {});
} catch {
  decision = ask("could not be checked by the connector guard");
}

if (decision) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", ...decision },
  }));
}
