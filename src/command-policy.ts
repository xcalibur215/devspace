const APPROVAL_GATED_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+[^\n]*(?:-rf|-fr)[^\n]*(?:\s\/\s*$|\s\/\*|\s~(?:\/|\s|$))/i, reason: "recursive deletion of a host-wide path" },
  { pattern: /\b(?:mkfs(?:\.[a-z0-9]+)?|diskutil\s+eraseDisk)\b/i, reason: "filesystem or disk erasure" },
  { pattern: /\bdd\b[^\n]*\bof=\/dev\//i, reason: "raw device overwrite" },
  { pattern: /\bgit\s+reset\s+--hard\b/i, reason: "destructive Git reset" },
  { pattern: /\bgit\s+clean\s+-[^\s]*f/i, reason: "destructive Git clean" },
  { pattern: /\bgit\s+push\b[^\n]*(?:--force(?:-with-lease)?|-f)(?:\s|$)/i, reason: "force push" },
  { pattern: /\bgit\s+branch\s+-D\b/, reason: "forced branch deletion" },
  { pattern: /\b(?:drop\s+database|truncate\s+table)\b/i, reason: "destructive database operation" },
];

export function assertCommandApproved(command: string, approvalContext?: string): void {
  const match = APPROVAL_GATED_PATTERNS.find(({ pattern }) => pattern.test(command));

  if (!match) return;

  if (approvalContext?.trim()) return;

  throw new Error(
    `Command requires explicit user approval because it requests ${match.reason}. ` +
      "Re-call with approval_context containing the user's approval; the context will be visible in the tool invocation.",
  );
}
