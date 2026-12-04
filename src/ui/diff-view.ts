/**
 * Plain-text unified diff rendering for cards: no parser library, no syntax
 * highlighting. Each file's hunks are only turned into DOM when opened.
 */

export interface PatchFile {
  path: string;
  previousPath?: string;
  additions: number;
  removals: number;
  binary: boolean;
  /** Hunk lines (starting at the first `@@`), without file headers. */
  lines: string[];
}

export type DiffLineKind = "add" | "remove" | "hunk" | "context" | "note";

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

export function classifyDiffLine(line: string): DiffLineKind {
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "remove";
  if (line.startsWith("\\")) return "note";
  return "context";
}

/** Split a unified diff (git or plain `---`/`+++` style) into per-file sections. */
export function splitPatchByFile(patch: string): PatchFile[] {
  const files: PatchFile[] = [];
  const lines = patch.split("\n");
  if (lines.at(-1) === "") lines.pop();

  let current: PatchFile | undefined;
  let oldRemaining = 0;
  let newRemaining = 0;

  const start = (): PatchFile => {
    current = { path: "", additions: 0, removals: 0, binary: false, lines: [] };
    files.push(current);
    return current;
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const inHunk = oldRemaining > 0 || newRemaining > 0;

    if (inHunk) {
      const file = current ?? start();
      file.lines.push(line);
      const kind = classifyDiffLine(line);
      if (kind === "add") {
        file.additions++;
        newRemaining--;
      } else if (kind === "remove") {
        file.removals++;
        oldRemaining--;
      } else if (kind === "context") {
        oldRemaining--;
        newRemaining--;
      }
      continue;
    }

    if (line.startsWith("diff --git ")) {
      const file = start();
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      if (match) {
        file.path = match[2];
        if (match[1] !== match[2]) file.previousPath = match[1];
      }
      continue;
    }

    if (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ")) {
      const file = current && current.lines.length === 0 && !current.binary ? current : start();
      const oldPath = headerPath(line.slice(4));
      const newPath = headerPath(lines[index + 1].slice(4));
      file.path = newPath ?? oldPath ?? file.path;
      if (oldPath && newPath && oldPath !== newPath) file.previousPath = oldPath;
      index++;
      continue;
    }

    const hunk = HUNK_HEADER.exec(line);
    if (hunk) {
      const file = current ?? start();
      file.lines.push(line);
      oldRemaining = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newRemaining = hunk[2] === undefined ? 1 : Number(hunk[2]);
      continue;
    }

    if (!current) continue;

    if (line.startsWith("\\") && current.lines.length > 0) current.lines.push(line);
    else if (line.startsWith("rename from ")) current.previousPath = line.slice(12);
    else if (line.startsWith("rename to ")) current.path = line.slice(10);
    else if (line.startsWith("Binary files ") || line === "GIT binary patch") current.binary = true;
  }

  return files.map((file) => ({ ...file, path: file.path || file.previousPath || "unknown" }));
}

function headerPath(value: string): string | undefined {
  const path = value.split("\t")[0].trim();
  if (path === "/dev/null") return undefined;
  return path.replace(/^[ab]\//, "");
}

/** A `<pre>` of diff lines, each tagged with its kind for colouring. */
export function renderDiffLines(lines: readonly string[]): HTMLElement {
  const pre = document.createElement("pre");
  pre.className = "diff";

  for (const line of lines) {
    const row = document.createElement("span");
    row.className = `diff-line ${classifyDiffLine(line)}`;
    row.textContent = `${line}\n`;
    pre.append(row);
  }

  return pre;
}
