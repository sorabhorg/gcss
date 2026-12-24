import { getWasmGlobals, instantiateGoWasm } from "./loader.js";
import type { InitWasmOptions, WasmCompileOptions, WasmCompileResult } from "./types.js";

let initPromise: Promise<void> | undefined;

/**
 * Initializes the GCSS compiler WebAssembly module (`gcss.wasm`).
 * Safe to call multiple times — subsequent calls reuse the active instance.
 */
export function init(options: InitWasmOptions = {}): Promise<void> {
  const globals = getWasmGlobals();
  if (typeof globals.compileGCSS === "function") {
    return Promise.resolve();
  }
  if (initPromise) return initPromise;

  const source = options.wasm ?? new URL("../wasm/gcss.wasm", import.meta.url);
  initPromise = instantiateGoWasm(source, options.wasmExecUrl)
    .then(() => {
      if (typeof getWasmGlobals().compileGCSS !== "function") {
        throw new Error("GCSS WASM loaded but compileGCSS global was not registered.");
      }
    })
    .catch((err) => {
      initPromise = undefined;
      throw err;
    });

  return initPromise;
}

export function isInitialized(): boolean {
  return typeof getWasmGlobals().compileGCSS === "function";
}

/**
 * Compiles a GCSS string synchronously using the already-initialized WASM instance.
 */
export function compile(source: string, options: WasmCompileOptions = {}): WasmCompileResult {
  const fn = getWasmGlobals().compileGCSS;
  if (typeof fn !== "function") {
    throw new Error("GCSS WASM is not initialized. Call await init() first or use compileAsync().");
  }
  return fn(source, options);
}

/**
 * Initializes `gcss.wasm` if needed, then compiles the provided GCSS source string.
 */
export async function compileAsync(
  source: string,
  options: WasmCompileOptions = {},
  initOptions: InitWasmOptions = {},
): Promise<WasmCompileResult> {
  await init(initOptions);
  return compile(source, options);
}

/**
 * Returns the compiler version reported by `gcss.wasm`.
 */
export function getVersion(): string {
  const fn = getWasmGlobals().gcssVersion;
  if (typeof fn !== "function") {
    throw new Error("GCSS WASM is not initialized. Call await init() first.");
  }
  return fn();
}

export async function getVersionAsync(initOptions: InitWasmOptions = {}): Promise<string> {
  await init(initOptions);
  return getVersion();
}

/**
 * Returns the CLI usage text reported by `gcss.wasm`.
 */
export function getUsage(): string {
  const fn = getWasmGlobals().gcssUsage;
  if (typeof fn !== "function") {
    throw new Error("GCSS WASM is not initialized. Call await init() first.");
  }
  return fn();
}

export async function getUsageAsync(initOptions: InitWasmOptions = {}): Promise<string> {
  await init(initOptions);
  return getUsage();
}

export { instantiateGoWasm } from "./loader.js";
export type {
  GcssWasmGlobals,
  GoConstructor,
  GoInstance,
  InitWasmOptions,
  WasmCompileOptions,
  WasmCompileResult,
  WasmDiagnostic,
  WasmSource,
} from "./types.js";
