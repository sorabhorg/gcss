import path from "node:path";
import { compileFile, GcssError } from "dotgcss";
import type { GcssCompileOutput } from "./types.js";

const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, "");
}

export function parseDiagnosticLines(stderr: string): {
  warnings: string[];
  debug: string[];
} {
  const warnings: string[] = [];
  const debug: string[] = [];
  if (!stderr) return { warnings, debug };

  for (const rawLine of stripAnsi(stderr).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.includes("[warn]")) {
      warnings.push(line);
    } else if (line.includes("[debug]")) {
      debug.push(line);
    }
  }
  return { warnings, debug };
}

export function formatCompilerError(inputPath: string, err: unknown): string {
  if (err instanceof GcssError) {
    const clean = stripAnsi(err.stderr || err.message).trim();
    return `[@gcss/vite] Failed to compile ${inputPath}\n${clean}`;
  }
  return `[@gcss/vite] Failed to compile ${inputPath}: ${err instanceof Error ? err.message : String(err)}`;
}

/**
 * Compiles a `.gcss` file strictly in memory via `dotgcss.compileFile` with no `outputPath`.
 * Always passes `sourcemap: false`; sets `minify: true` for production builds.
 */
export function compileGcssInMemory(
  inputPath: string,
  options: { minify: boolean; binPath?: string },
): GcssCompileOutput {
  const result = compileFile(inputPath, {
    minify: options.minify,
    sourcemap: false,
    binPath: options.binPath,
    cwd: path.dirname(inputPath),
  });

  const { warnings, debug } = parseDiagnosticLines(result.stderr);
  return {
    css: result.css,
    warnings,
    debug,
  };
}
