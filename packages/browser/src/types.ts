export interface WasmDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly line: number;
  readonly column: number;
}

export interface WasmCompileOptions {
  /** Minify emitted CSS while preserving important license comments. */
  minify?: boolean;
  /** Emit Source Map v3 JSON in the `map` field. */
  sourcemap?: boolean;
  /** Virtual source file path used in diagnostics and source maps. */
  filePath?: string;
  /** Output CSS file name recorded in source maps. */
  outFile?: string;
}

export interface WasmCompileResult {
  readonly css: string;
  readonly map: string;
  readonly warnings: WasmDiagnostic[];
  readonly debug: WasmDiagnostic[];
  readonly error: string;
}

export type WasmSource =
  | string
  | URL
  | ArrayBuffer
  | ArrayBufferView
  | Response
  | WebAssembly.Module;

export interface InitWasmOptions {
  /** Custom URL, Response, bytes, or compiled Module for the `.wasm` artifact. */
  wasm?: WasmSource;
  /** Optional URL to load Go's `wasm_exec.js` in browser environments if `globalThis.Go` is absent. */
  wasmExecUrl?: string | URL;
}

export interface GoInstance {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

export type GoConstructor = new () => GoInstance;

export interface GcssWasmGlobals {
  Go?: GoConstructor;
  compileGCSS?: (source: string, options?: WasmCompileOptions) => WasmCompileResult;
  gcssVersion?: () => string;
  gcssUsage?: () => string;
}
