import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspDiagnostic {
  range: LspRange;
  severity: number;
  code?: string;
  source: string;
  message: string;
}

export interface LspTextEdit {
  range: LspRange;
  newText: string;
}

export interface LspCompletionItem {
  label: string;
  kind: number;
  detail?: string;
  documentation?: { kind: string; value: string };
  insertText?: string;
  filterText?: string;
  textEdit?: LspTextEdit;
  additionalTextEdits?: LspTextEdit[];
}

export interface LspHoverResult {
  contents: { kind: string; value: string };
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export interface LspDocumentSymbol {
  name: string;
  detail?: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
}

export interface LspColorInfo {
  range: LspRange;
  color: { red: number; green: number; blue: number; alpha: number };
}

export interface GcssLspClient {
  version: string;
  diagnostics(uri: string, text: string): LspDiagnostic[];
  complete(uri: string, text: string, pos: LspPosition): LspCompletionItem[];
  hover(text: string, pos: LspPosition): LspHoverResult | null;
  definition(uri: string, text: string, pos: LspPosition): LspLocation | null;
  symbols(text: string): LspDocumentSymbol[];
  colors(text: string): LspColorInfo[];
  format(text: string): LspTextEdit[];
  previewDoc(text: string): string;
}

function resolveLspPackageDir(extensionPath: string): string | undefined {
  const candidates = [
    path.join(extensionPath, "dist", "lsp"),
    path.resolve(extensionPath, "..", "..", "packages", "lsp"),
  ];
  for (const dir of candidates) {
    if (
      existsSync(path.join(dir, "lib", "server.js")) &&
      existsSync(path.join(dir, "lib", "index.js")) &&
      existsSync(path.join(dir, "wasm", "gcss-lsp.wasm"))
    ) {
      return dir;
    }
  }
  return undefined;
}

// Dynamic ESM import wrapper so CommonJS VS Code extension host loads ESM `@gcss/lsp` cleanly.
const importEsm = new Function("specifier", "return import(specifier);") as (
  specifier: string,
) => Promise<Record<string, unknown>>;

/**
 * Initializes the existing `@gcss/lsp` WASM Language Service in-process.
 * Returns `undefined` when `@gcss/lsp` artifacts are unavailable so native CSS
 * support continues working gracefully.
 */
export async function loadGcssLsp(extensionPath: string): Promise<GcssLspClient | undefined> {
  const lspDir = resolveLspPackageDir(extensionPath);
  if (!lspDir) {
    return undefined;
  }

  const serverUrl = pathToFileURL(path.join(lspDir, "lib", "server.js")).href;
  const indexUrl = pathToFileURL(path.join(lspDir, "lib", "index.js")).href;
  const wasmPath = process.env.GCSS_LSP_WASM_PATH ?? path.join(lspDir, "wasm", "gcss-lsp.wasm");
  const wasmExecPath = path.join(lspDir, "wasm", "wasm_exec.js");

  const serverMod = (await importEsm(serverUrl)) as {
    initNodeLsp: (opts?: { wasmPath?: string; wasmExecPath?: string }) => Promise<void>;
  };
  const api = (await importEsm(indexUrl)) as unknown as Omit<GcssLspClient, "version"> & {
    getLspVersion: () => string;
  };

  await serverMod.initNodeLsp({ wasmPath, wasmExecPath });

  return {
    version: api.getLspVersion(),
    diagnostics: (uri, text) => api.diagnostics(uri, text),
    complete: (uri, text, pos) => api.complete(uri, text, pos),
    hover: (text, pos) => api.hover(text, pos),
    definition: (uri, text, pos) => api.definition(uri, text, pos),
    symbols: (text) => api.symbols(text),
    colors: (text) => api.colors(text),
    format: (text) => api.format(text),
    previewDoc: (text) => api.previewDoc(text),
  };
}
