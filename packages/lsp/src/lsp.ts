import { getLspWasmGlobals, instantiateGoWasm } from "./loader.js";
import type {
  InitLspOptions,
  LspColorInfo,
  LspCompletionItem,
  LspDiagnostic,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspPosition,
  LspTextEdit,
} from "./types.js";

let lspInitPromise: Promise<void> | undefined;

function parseJSON<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Initializes the standalone GCSS Language Service WebAssembly module (`gcss-lsp.wasm`).
 * Independent of `@gcss/browser` / `gcss.wasm` and requires no native LSP executable.
 * Safe to call multiple times — subsequent calls reuse the active instance.
 */
export function initLsp(options: InitLspOptions = {}): Promise<void> {
  const globals = getLspWasmGlobals();
  if (typeof globals.gcssLspVersion === "function") {
    return Promise.resolve();
  }
  if (lspInitPromise) return lspInitPromise;

  const source = options.wasm ?? new URL("../wasm/gcss-lsp.wasm", import.meta.url);
  lspInitPromise = instantiateGoWasm(source, options.wasmExecUrl)
    .then(() => {
      if (typeof getLspWasmGlobals().gcssLspVersion !== "function") {
        throw new Error("GCSS LSP WASM loaded but gcssLspVersion global was not registered.");
      }
    })
    .catch((err) => {
      lspInitPromise = undefined;
      throw err;
    });

  return lspInitPromise;
}

export function isLspInitialized(): boolean {
  return typeof getLspWasmGlobals().gcssLspVersion === "function";
}

export function getLspVersion(): string {
  const fn = getLspWasmGlobals().gcssLspVersion;
  if (typeof fn !== "function") {
    throw new Error("GCSS LSP WASM is not initialized. Call await initLsp() first.");
  }
  return fn();
}

export async function getLspVersionAsync(options: InitLspOptions = {}): Promise<string> {
  await initLsp(options);
  return getLspVersion();
}

export function diagnostics(uri: string, text: string): LspDiagnostic[] {
  const fn = getLspWasmGlobals().gcssLspDiagnostics;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspDiagnostic[]>(fn(uri, text), []);
}

export function complete(uri: string, text: string, pos: LspPosition): LspCompletionItem[] {
  const fn = getLspWasmGlobals().gcssLspComplete;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspCompletionItem[]>(fn(uri, text, pos.line, pos.character), []);
}

export function hover(text: string, pos: LspPosition): LspHoverResult | null {
  const fn = getLspWasmGlobals().gcssLspHover;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspHoverResult | null>(fn(text, pos.line, pos.character), null);
}

export function definition(uri: string, text: string, pos: LspPosition): LspLocation | null {
  const fn = getLspWasmGlobals().gcssLspDefinition;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspLocation | null>(fn(uri, text, pos.line, pos.character), null);
}

export function symbols(text: string): LspDocumentSymbol[] {
  const fn = getLspWasmGlobals().gcssLspSymbols;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspDocumentSymbol[]>(fn(text), []);
}

export function colors(text: string): LspColorInfo[] {
  const fn = getLspWasmGlobals().gcssLspColors;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspColorInfo[]>(fn(text), []);
}

export function format(text: string): LspTextEdit[] {
  const fn = getLspWasmGlobals().gcssLspFormat;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return parseJSON<LspTextEdit[]>(fn(text), []);
}

export function previewDoc(text: string): string {
  const fn = getLspWasmGlobals().gcssLspPreviewDoc;
  if (typeof fn !== "function") throw new Error("GCSS LSP WASM is not initialized.");
  return fn(text);
}
