import * as z from "zod/v4";
import { invokeSupervisor } from "../supervisor.js";
import {
  SHELL_TOOL_ANNOTATIONS,
  workspaceIdDescription,
  type ToolRegistrationContext,
} from "./types.js";
import { resultOutputSchema, runLoggedToolOperation, textBlock } from "./shared.js";

/** list_workspaces and workspace_info: read-only views of the allowed roots and an open workspace. */
export function registerWorkspaceInfoTools(context: ToolRegistrationContext): void {
  const { server, config, workspaces } = context;

  server.registerTool(
    "list_workspaces",
    {
      title: "List allowed roots",
      description: "List the allowed roots that open_workspace accepts paths under. This does not scan the directories.",
      inputSchema: {},
      outputSchema: resultOutputSchema({ roots: z.array(z.string()) }),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const roots = [...config.allowedRoots];
      const result = roots.length > 0 ? roots.join("\n") : "No allowed roots are configured.";

      return {
        content: [textBlock(result)],
        structuredContent: { result, roots },
      };
    },
  );

  server.registerTool(
    "workspace_info",
    {
      title: "Workspace info",
      description: "Return the root and checkout or worktree mode of an open workspace without reopening it.",
      inputSchema: {
        workspace_id: z.string().describe(workspaceIdDescription),
      },
      outputSchema: resultOutputSchema({
        workspace_id: z.string(),
        root: z.string(),
        mode: z.enum(["checkout", "worktree"]),
        source_root: z.string().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ workspace_id }) => {
      const workspace = await workspaces.getWorkspace(workspace_id);
      const result = `Workspace ${workspace.id}: ${workspace.root} (${workspace.mode})`;

      return {
        content: [textBlock(result)],
        structuredContent: {
          result,
          workspace_id: workspace.id,
          root: workspace.root,
          mode: workspace.mode,
          source_root: workspace.sourceRoot,
        },
      };
    },
  );
}

/** invoke_supervisor: hands a task to the configured Hermes supervisor profile and returns its real outcome. */
export function registerSupervisorTool(context: ToolRegistrationContext): void {
  const { server, config, workspaces } = context;

  server.registerTool(
    "invoke_supervisor",
    {
      title: "Invoke Hermes supervisor",
      description:
        "Invoke the configured Hermes supervisor as an explicit fallback or orchestration layer. Ordinary file and command work should use direct DevSpace tools. HERMES_HOME is always passed explicitly, concurrent calls for the same profile are rejected, and recursion is blocked.",
      inputSchema: {
        workspace_id: z.string().describe(workspaceIdDescription),
        task: z.string().min(1).max(100_000).describe("Complete task for the supervisor."),
        profile: z
          .string()
          .optional()
          .describe("Optional profile override. Defaults to the configured supervisor profile."),
        working_directory: z
          .string()
          .optional()
          .describe("Working directory relative to the workspace root."),
        timeout_ms: z.number().int().min(1_000).max(900_000).optional(),
        approval_context: z
          .string()
          .max(20_000)
          .optional()
          .describe("Optional explicit approval context appended to the task."),
      },
      outputSchema: resultOutputSchema({
        exit_code: z.number().int().optional(),
        signal: z.string().optional(),
        timed_out: z.boolean(),
        output_truncated: z.boolean(),
        wall_time_ms: z.number().nonnegative(),
        profile: z.string(),
      }),
      annotations: SHELL_TOOL_ANNOTATIONS,
    },
    async ({ workspace_id, task, profile, working_directory, timeout_ms, approval_context }) => {
      const startedAt = performance.now();
      const selectedProfile = profile?.trim() || config.supervisor.profile;

      // A profile override keeps the configured home's parent directory.
      const profileHome = profile?.trim()
        ? config.supervisor.home.replace(/[^/\\]+$/, selectedProfile)
        : config.supervisor.home;

      const fullTask = approval_context
        ? `${task}\n\nExplicit approval context supplied by the MCP caller:\n${approval_context}`
        : task;

      const invocation = await runLoggedToolOperation(
        config,
        { tool: "invoke_supervisor", workspaceId: workspace_id },
        startedAt,
        async () => {
          const workspace = await workspaces.getWorkspace(workspace_id);
          const cwd = await workspaces.resolveWorkingDirectory(workspace, working_directory);

          return invokeSupervisor({
            command: config.supervisor.command,
            profile: selectedProfile,
            profileHome,
            task: fullTask,
            cwd,
            timeoutMs: timeout_ms,
          });
        },
        (outcome) => ({
          exitCode: outcome.exitCode,
          success: !outcome.timedOut && !outcome.signal && outcome.exitCode === 0,
        }),
      );

      const status = invocation.timedOut
        ? "timed out"
        : invocation.signal
          ? `exited after signal ${invocation.signal}`
          : `exited with code ${invocation.exitCode ?? "unknown"}`;

      const result = invocation.output
        ? `${invocation.output.replace(/\n$/, "")}\nSupervisor ${selectedProfile} ${status}.`
        : `Supervisor ${selectedProfile} ${status}.`;

      return {
        content: [textBlock(result)],
        structuredContent: {
          result,
          exit_code: invocation.exitCode,
          signal: invocation.signal,
          timed_out: invocation.timedOut,
          output_truncated: invocation.outputTruncated,
          wall_time_ms: invocation.wallTimeMs,
          profile: selectedProfile,
        },
      };
    },
  );
}
