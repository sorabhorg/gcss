export {
  colors,
  complete,
  definition,
  diagnostics,
  format,
  getLspVersion,
  getLspVersionAsync,
  hover,
  initLsp,
  isLspInitialized,
  previewDoc,
  symbols,
} from "./lsp.js";

export { instantiateGoWasm } from "./loader.js";

export type {
  GcssLspWasmGlobals,
  GoConstructor,
  GoInstance,
  InitLspOptions,
  LspColor,
  LspColorInfo,
  LspColorPresentation,
  LspCompletionItem,
  LspDiagnostic,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspMarkupContent,
  LspPosition,
  LspRange,
  LspTextEdit,
  WasmSource,
} from "./types.js";
