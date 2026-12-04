import { registerClaudeTools } from "./claude.js";
import { registerCodexTools, registerProcessControlTools } from "./codex.js";
import { registerInspectionTools } from "./inspection.js";
import { registerSupervisorTool, registerWorkspaceInfoTools } from "./workspace-tools.js";
import {
  toolNames,
  type ToolInstructionContext,
  type ToolRegistrationContext,
} from "./types.js";

export function hybridInstructions({ agents, skills }: ToolInstructionContext): string {
  return `${agents}${skills}Both compatibility tools (${toolNames.write}, ${toolNames.edit}, ${toolNames.shell}) and Codex-style tools (apply_patch, exec_command, write_stdin, read_process_output, stop_process) are available. Prefer apply_patch or ${toolNames.edit} for targeted file changes and exec_command for commands that need environment variables, timeouts, or process sessions. Use ${toolNames.grep}, ${toolNames.glob}, and ${toolNames.ls} for search and directory inspection. Use invoke_supervisor only for explicit supervisor requests, approval-gated orchestration, or work direct tools cannot perform.`;
}

export function registerHybridTools(context: ToolRegistrationContext): void {
  registerClaudeTools(context);
  registerCodexTools(context);
  registerProcessControlTools(context);
  registerInspectionTools(context);
  registerWorkspaceInfoTools(context);
  registerSupervisorTool(context);
}
