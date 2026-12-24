import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { resolveBinaryPath, tryResolveBinary } from "./platform.js";
import {
  GcssError,
  type BinaryName,
  type CompileFileOptions,
  type CompileOptions,
  type CompileResult,
  type RunBinaryOptions,
  type RuntimeMode,
} from "./types.js";
import { compileWithWasm, getVersionWithWasm } from "./wasm-fallback.js";

function ensureSuccess(
  res: SpawnSyncReturns<string>,
  binaryName: BinaryName,
): void {
  if (res.error) {
    throw new GcssError(
      `Failed to execute ${binaryName}: ${res.error.message}`,
    );
  }
  if (res.status !== 0) {
    const detail =
      res.stderr?.trim() ||
      res.stdout?.trim() ||
      `${binaryName} exited with code ${res.status}`;
    throw new GcssError(detail, res.status, res.stderr ?? "");
  }
}

/**
 * Compiles a GCSS source string via stdin (`gcss -`) using the resolved native binary.
 */
export function compile(
  source: string,
  options: CompileOptions = {},
): CompileResult {
  const binPath = resolveBinaryPath("gcss", { binPath: options.binPath });
  const args: string[] = [];
  if (options.minify) args.push("-m");
  args.push("-");

  const res = spawnSync(binPath, args, {
    input: source,
    encoding: "utf8",
    cwd: options.cwd,
  });
  ensureSuccess(res, "gcss");

  return {
    css: res.stdout ?? "",
    stderr: res.stderr ?? "",
    runtime: "native",
  };
}

/**
 * Returns `"native"` if a matching OS/arch binary is available, or `"wasm"` when falling back to `@gcss/browser`.
 */
export function getRuntimeMode(options: { binPath?: string } = {}): RuntimeMode {
  return tryResolveBinary("gcss", options) ? "native" : "wasm";
}

/**
 * Compiles a GCSS source string using the native OS/arch binary when available,
 * automatically falling back to `@gcss/browser` (`gcss.wasm`) otherwise.
 */
export async function compileAsync(
  source: string,
  options: CompileOptions = {},
): Promise<CompileResult> {
  if (tryResolveBinary("gcss", { binPath: options.binPath })) {
    return compile(source, options);
  }
  if (options.disableWasmFallback) {
    // Trigger the canonical missing-binary error message.
    resolveBinaryPath("gcss", { binPath: options.binPath });
  }
  return compileWithWasm(source, options);
}

/**
 * Compiles a `.gcss` file using the resolved native binary.
 * When `options.outputPath` is set, writes the CSS (and `.css.map` if `sourcemap: true`).
 */
export function compileFile(
  inputPath: string,
  options: CompileFileOptions = {},
): CompileResult {
  const binPath = resolveBinaryPath("gcss", { binPath: options.binPath });
  const args: string[] = [];
  if (options.minify) args.push("-m");
  if (options.sourcemap && options.outputPath) args.push("--sourcemap");
  if (options.outputPath) args.push("-o", options.outputPath);
  args.push(inputPath);

  const res = spawnSync(binPath, args, {
    encoding: "utf8",
    cwd: options.cwd,
  });
  ensureSuccess(res, "gcss");

  if (options.outputPath) {
    const css = existsSync(options.outputPath)
      ? readFileSync(options.outputPath, "utf8")
      : "";
    const mapPath = `${options.outputPath}.map`;
    const sourceMap =
      options.sourcemap && existsSync(mapPath)
        ? readFileSync(mapPath, "utf8")
        : undefined;
    return {
      css,
      sourceMap,
      stderr: res.stderr ?? "",
      runtime: "native",
    };
  }

  return {
    css: res.stdout ?? "",
    stderr: res.stderr ?? "",
    runtime: "native",
  };
}

/**
 * Runs a config-driven build (`gcss -c <configPath>`).
 */
export function buildConfig(
  configPath = "gcss.config.json",
  options: RunBinaryOptions = {},
): string {
  const binPath = resolveBinaryPath("gcss", { binPath: options.binPath });
  const res = spawnSync(binPath, ["-config", configPath], {
    encoding: "utf8",
    cwd: options.cwd,
    env: options.env ? { ...process.env, ...options.env } : process.env,
  });
  ensureSuccess(res, "gcss");
  return res.stdout ?? "";
}

/**
 * Creates a starter `gcss.config.json` (`gcss init [--force]`).
 */
export function initConfig(
  force = false,
  options: RunBinaryOptions = {},
): string {
  const binPath = resolveBinaryPath("gcss", { binPath: options.binPath });
  const args = force ? ["init", "--force"] : ["init"];
  const res = spawnSync(binPath, args, {
    encoding: "utf8",
    cwd: options.cwd,
    env: options.env ? { ...process.env, ...options.env } : process.env,
  });
  ensureSuccess(res, "gcss");
  return res.stdout ?? "";
}

/**
 * Returns the resolved native `gcss` binary version string.
 */
export function getVersion(options: RunBinaryOptions = {}): string {
  const binPath = resolveBinaryPath("gcss", { binPath: options.binPath });
  const res = spawnSync(binPath, ["--version"], {
    encoding: "utf8",
    cwd: options.cwd,
  });
  ensureSuccess(res, "gcss");
  return (res.stdout ?? "").trim();
}

/**
 * Returns the compiler version using the native binary if available,
 * otherwise falling back to `@gcss/browser` (`gcss.wasm`).
 */
export async function getVersionAsync(options: RunBinaryOptions = {}): Promise<string> {
  if (tryResolveBinary("gcss", { binPath: options.binPath })) {
    return getVersion(options);
  }
  if (options.disableWasmFallback) {
    resolveBinaryPath("gcss", { binPath: options.binPath });
  }
  return getVersionWithWasm();
}

/**
 * Spawns a native GCSS compiler binary with inherited stdio (used by `bin/gcss.js`).
 */
export function spawnBinary(
  name: BinaryName,
  args: string[] = [],
  options: RunBinaryOptions = {},
): Promise<number> {
  const binPath = resolveBinaryPath(name, { binPath: options.binPath });
  return new Promise((resolve, reject) => {
    const child = spawn(binPath, args, {
      stdio: "inherit",
      cwd: options.cwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        process.kill(process.pid, signal);
        return;
      }
      resolve(code ?? 0);
    });
  });
}

export function runCli(
  args: string[] = [],
  options: RunBinaryOptions = {},
): Promise<number> {
  return spawnBinary("gcss", args, options);
}
