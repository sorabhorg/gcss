import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {
  compile as wasmCompile,
  getUsage as wasmGetUsage,
  getVersion as wasmGetVersion,
  init as wasmInit,
  isInitialized as isWasmInitialized,
} from "@gcss/browser";
import { GcssError, type CompileOptions, type CompileResult } from "./types.js";

function resolveBrowserAsset(subPath: string): string {
  const req = createRequire(import.meta.url);
  try {
    const resolved = req.resolve(`@gcss/browser/${subPath}`);
    if (existsSync(resolved)) return resolved;
  } catch {
    // Fall through to workspace paths.
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const pkgRoot = path.resolve(currentDir, "..");
  const candidates = [
    path.resolve(pkgRoot, "..", "browser", subPath),
    path.resolve(pkgRoot, "..", "..", "bin", path.basename(subPath)),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new GcssError(`Could not locate @gcss/browser/${subPath} for WASM fallback.`);
}

let nodeWasmReady: Promise<void> | undefined;

async function ensureNodeWasm(): Promise<void> {
  if (isWasmInitialized()) return;
  if (nodeWasmReady) return nodeWasmReady;

  nodeWasmReady = (async () => {
    const g = globalThis as {
      Go?: unknown;
      require?: NodeRequire;
    };

    if (typeof g.Go !== "function") {
      // Go's wasm_exec.js expects Node globals when running outside a browser.
      const wasmExecPath = resolveBrowserAsset("wasm/wasm_exec.js");
      const script = readFileSync(wasmExecPath, "utf8");
      const req = createRequire(import.meta.url);
      g.require ??= req;
      vm.runInThisContext(script, { filename: wasmExecPath });
    }

    const wasmPath = resolveBrowserAsset("wasm/gcss.wasm");
    const wasmBytes = readFileSync(wasmPath);
    await wasmInit({ wasm: wasmBytes });
  })().catch((err) => {
    nodeWasmReady = undefined;
    throw err;
  });

  return nodeWasmReady;
}

/**
 * Compiles a GCSS source string in Node.js using `@gcss/browser` (`gcss.wasm`).
 */
export async function compileWithWasm(
  source: string,
  options: CompileOptions = {},
): Promise<CompileResult> {
  await ensureNodeWasm();
  const res = wasmCompile(source, {
    minify: options.minify,
    sourcemap: options.sourcemap,
  });

  if (res.error) {
    throw new GcssError(res.error, 1, res.error);
  }

  const stderrLines = [
    ...res.debug.map((d) => `[debug] ${d.message}`),
    ...res.warnings.map((w) => `[warn] ${w.message}`),
  ];

  return {
    css: res.css,
    sourceMap: options.sourcemap && res.map ? res.map : undefined,
    stderr: stderrLines.length > 0 ? `${stderrLines.join("\n")}\n` : "",
    runtime: "wasm",
  };
}

/**
 * Returns the compiler version from `@gcss/browser` (`gcss.wasm`).
 */
export async function getVersionWithWasm(): Promise<string> {
  await ensureNodeWasm();
  return `gcss ${wasmGetVersion()}`;
}

/**
 * Returns the CLI help/usage text from `@gcss/browser` (`gcss.wasm`).
 */
export async function getUsageWithWasm(): Promise<string> {
  await ensureNodeWasm();
  return wasmGetUsage();
}
