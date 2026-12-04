import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { delimiter } from "node:path";

const MAX_OUTPUT_CHARACTERS = 1_000_000;
const activeProfiles = new Set<string>();

export interface SupervisorInvocationInput {
  command: string;
  profile: string;
  profileHome: string;
  task: string;
  cwd: string;
  timeoutMs?: number;
  environment?: Record<string, string>;
}

export interface SupervisorInvocationResult {
  output: string;
  exitCode?: number;
  signal?: string;
  timedOut: boolean;
  outputTruncated: boolean;
  wallTimeMs: number;
}

function validateProfile(profile: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(profile)) {
    throw new Error("Supervisor profile contains unsupported characters.");
  }
}

interface BoundedOutput {
  output: string;
  truncated: boolean;
}

function appendBounded(current: string, chunk: string): BoundedOutput {
  const next = current + chunk;

  if (next.length <= MAX_OUTPUT_CHARACTERS) return { output: next, truncated: false };

  const marker = "\n... supervisor output truncated ...\n";
  const budget = MAX_OUTPUT_CHARACTERS - marker.length;
  const head = Math.ceil(budget / 2);
  const tail = Math.floor(budget / 2);

  return { output: next.slice(0, head) + marker + next.slice(-tail), truncated: true };
}

export async function invokeSupervisor(
  input: SupervisorInvocationInput,
): Promise<SupervisorInvocationResult> {
  validateProfile(input.profile);
  await access(input.profileHome);

  if (process.env.DEVSPACE_SUPERVISOR_ACTIVE === input.profile) {
    throw new Error(`Refusing recursive invocation of supervisor profile ${input.profile}.`);
  }

  if (activeProfiles.has(input.profile)) {
    throw new Error(`Supervisor profile ${input.profile} already has an active DevSpace invocation.`);
  }

  activeProfiles.add(input.profile);
  const startedAt = Date.now();
  let output = "";
  let outputTruncated = false;
  let timedOut = false;

  try {
    return await new Promise<SupervisorInvocationResult>((resolve, reject) => {
      const path = [
        process.env.PATH,
        "/opt/homebrew/bin",
        "/usr/local/bin",
        `${process.env.HOME ?? ""}/.local/bin`,
        "/usr/bin",
        "/bin",
      ]
        .filter(Boolean)
        .join(delimiter);

      const child = spawn(input.command, ["-p", input.profile, "--oneshot", input.task], {
        cwd: input.cwd,
        env: {
          ...process.env,
          ...input.environment,
          PATH: path,
          HERMES_HOME: input.profileHome,
          DEVSPACE_SUPERVISOR_ACTIVE: input.profile,
          NO_COLOR: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });

      const append = (chunk: Buffer): void => {
        const bounded = appendBounded(output, chunk.toString("utf8"));
        output = bounded.output;
        outputTruncated ||= bounded.truncated;
      };

      child.stdout.on("data", append);
      child.stderr.on("data", append);
      child.once("error", reject);

      const timeoutMs = Math.min(Math.max(input.timeoutMs ?? 300_000, 1_000), 900_000);

      const timeout = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
      }, timeoutMs);

      timeout.unref();

      child.once("close", (code, signal) => {
        clearTimeout(timeout);
        resolve({
          output,
          exitCode: code ?? undefined,
          signal: signal ?? undefined,
          timedOut,
          outputTruncated,
          wallTimeMs: Date.now() - startedAt,
        });
      });
    });
  } finally {
    activeProfiles.delete(input.profile);
  }
}
