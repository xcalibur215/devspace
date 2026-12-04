import * as z from "zod/v4";
import { findFilesTool, grepFilesTool, listDirectoryTool, type ToolResponse } from "../pi-tools.js";
import {
  toolNames,
  workspaceIdDescription,
  type ToolRegistrationContext,
} from "./types.js";
import {
  contentText,
  logFailedToolResponse,
  logToolCall,
  resultOutputSchema,
} from "./shared.js";

type InspectionTool = typeof toolNames.grep | typeof toolNames.glob | typeof toolNames.ls;

/**
 * grep, glob, and ls: read-only discovery tools for surfaces that offer them.
 * Every path is resolved inside the workspace before Pi sees it.
 */
export function registerInspectionTools(context: ToolRegistrationContext): void {
  const { server, workspaces } = context;

  server.registerTool(
    toolNames.grep,
    {
      title: "Grep",
      description:
        "Search file contents in a workspace. Use this before broad reads when looking for symbols, text, or usage sites. Respects project ignore rules.",
      inputSchema: {
        workspace_id: z.string().describe(workspaceIdDescription),
        pattern: z.string().describe("Search pattern."),
        path: z
          .string()
          .optional()
          .describe("Optional file or directory to search, relative to the workspace root."),
        include: z
          .string()
          .optional()
          .describe("Optional glob that searched files must match, such as *.ts."),
      },
      outputSchema: resultOutputSchema(),
      annotations: { readOnlyHint: true },
    },
    async ({ workspace_id, pattern, path, include }) => runInspection(context, toolNames.grep, workspace_id, path, async (workspace, absolutePath) => (
      grepFilesTool({ pattern, path: absolutePath, glob: include }, { cwd: workspace.root })
    )),
  );

  server.registerTool(
    toolNames.glob,
    {
      title: "Glob",
      description:
        "Find files by glob pattern in a workspace. Use this to discover filenames or narrow file sets before reading. Respects project ignore rules.",
      inputSchema: {
        workspace_id: z.string().describe(workspaceIdDescription),
        pattern: z.string().describe("File glob pattern."),
        path: z
          .string()
          .optional()
          .describe("Optional directory to search, relative to the workspace root."),
      },
      outputSchema: resultOutputSchema(),
      annotations: { readOnlyHint: true },
    },
    async ({ workspace_id, pattern, path }) => runInspection(context, toolNames.glob, workspace_id, path, async (workspace, absolutePath) => (
      findFilesTool({ pattern, path: absolutePath }, { cwd: workspace.root })
    )),
  );

  server.registerTool(
    toolNames.ls,
    {
      title: "List directory",
      description: "List a directory in a workspace. Use this for directory inspection before reading files.",
      inputSchema: {
        workspace_id: z.string().describe(workspaceIdDescription),
        path: z
          .string()
          .optional()
          .describe("Directory to list, relative to the workspace root. Defaults to the workspace root."),
      },
      outputSchema: resultOutputSchema(),
      annotations: { readOnlyHint: true },
    },
    async ({ workspace_id, path }) => runInspection(context, toolNames.ls, workspace_id, path, async (workspace, absolutePath) => (
      listDirectoryTool({ path: absolutePath }, { cwd: workspace.root })
    )),
  );

  async function runInspection(
    { config }: ToolRegistrationContext,
    tool: InspectionTool,
    workspaceId: string,
    path: string | undefined,
    run: (workspace: { root: string }, absolutePath: string | undefined) => Promise<ToolResponse>,
  ) {
    const startedAt = performance.now();
    const workspace = await workspaces.getWorkspace(workspaceId);
    const absolutePath = path === undefined ? undefined : await workspaces.resolvePath(workspace, path);
    const response = await run(workspace, absolutePath);

    if (response.isError) {
      logFailedToolResponse(config, { tool, workspaceId, path }, response.content, startedAt);

      return response;
    }

    logToolCall(config, {
      tool,
      workspaceId,
      path,
      success: true,
      durationMs: Math.round(performance.now() - startedAt),
    });

    return {
      ...response,
      structuredContent: {
        result: contentText(response.content),
      },
    };
  }
}
