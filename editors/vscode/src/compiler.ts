import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export interface ResolvedCompilerCommand {
  command: string;
  baseArgs: string[];
  label: string;
}

export interface CompileRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/**
 * Resolves the `gcss` CLI executable cleanly without invoking a shell:
 * 1. Explicit `GCSS_BINARY_PATH` environment override
 * 2. Local workspace `packages/dotgcss/bin/gcss.js`
 * 3. `gcss` available on `PATH`
 */
export function resolveCompilerCommand(
  extensionPath: string,
  workspaceRoot?: string,
): ResolvedCompilerCommand {
  const envBin = process.env.GCSS_BINARY_PATH;
  if (envBin && existsSync(envBin)) {
    return { command: envBin, baseArgs: [], label: envBin };
  }

  const cliCandidates = [
    workspaceRoot ? path.join(workspaceRoot, "packages", "dotgcss", "bin", "gcss.js") : undefined,
    path.resolve(extensionPath, "..", "..", "packages", "dotgcss", "bin", "gcss.js"),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of cliCandidates) {
    if (existsSync(candidate)) {
      return {
        command: process.execPath,
        baseArgs: [candidate],
        label: `node ${candidate}`,
      };
    }
  }

  return {
    command: process.platform === "win32" ? "gcss.exe" : "gcss",
    baseArgs: [],
    label: "gcss",
  };
}

/** Executes the GCSS CLI with argument arrays (never via a shell). */
export function runCompiler(
  resolved: ResolvedCompilerCommand,
  args: string[],
  cwd: string,
): Promise<CompileRunResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (exitCode: number): void => {
      if (settled) return;
      settled = true;
      resolve({
        exitCode,
        stdout,
        stderr,
        durationMs: Date.now() - started,
      });
    };

    try {
      const child = spawn(resolved.command, [...resolved.baseArgs, ...args], {
        cwd,
        shell: false,
        windowsHide: true,
        env: { ...process.env, NO_COLOR: "1" },
      });

      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", (err) => {
        stderr += err.message;
        finish(1);
      });
      child.on("close", (code) => {
        finish(code ?? 0);
      });
    } catch (err) {
      stderr += err instanceof Error ? err.message : String(err);
      finish(1);
    }
  });
}
