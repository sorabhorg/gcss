export type WasmSource =
  | string
  | URL
  | ArrayBuffer
  | ArrayBufferView
  | Response
  | WebAssembly.Module;

export interface InitLspOptions {
  /** Custom URL, Response, bytes, or compiled Module for `gcss-lsp.wasm`. */
  wasm?: WasmSource;
  /** Optional URL to load Go's `wasm_exec.js` in browser environments if `globalThis.Go` is absent. */
  wasmExecUrl?: string | URL;
}

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspLocation {
  uri: string;
  range: LspRange;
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

export interface LspColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

export interface LspColorInfo {
  range: LspRange;
  color: LspColor;
}

export interface LspColorPresentation {
  label: string;
}

export interface LspMarkupContent {
  kind: string;
  value: string;
}

export interface LspCompletionItem {
  label: string;
  kind: number;
  detail?: string;
  documentation?: LspMarkupContent;
  insertText?: string;
  filterText?: string;
  textEdit?: LspTextEdit;
  additionalTextEdits?: LspTextEdit[];
}

export interface LspDocumentSymbol {
  name: string;
  detail?: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
}

export interface LspHoverResult {
  contents: LspMarkupContent;
}

export interface GoInstance {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

export type GoConstructor = new () => GoInstance;

export interface GcssLspWasmGlobals {
  Go?: GoConstructor;
  gcssLspVersion?: () => string;
  gcssLspDiagnostics?: (uri: string, text: string) => string;
  gcssLspComplete?: (uri: string, text: string, line: number, character: number) => string;
  gcssLspHover?: (text: string, line: number, character: number) => string;
  gcssLspDefinition?: (uri: string, text: string, line: number, character: number) => string;
  gcssLspSymbols?: (text: string) => string;
  gcssLspColors?: (text: string) => string;
  gcssLspFormat?: (text: string) => string;
  gcssLspPreviewDoc?: (text: string) => string;
}
