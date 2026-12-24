# @gcss/lsp

Standalone WebAssembly-based Language Service and stdio LSP server for GCSS (`.gcss`), powered by `gcss-lsp.wasm` and Go's `wasm_exec.js` runtime.

It has **no dependency on a native LSP executable or on `@gcss/browser` / `gcss.wasm`**.

## Browser Language Service API (`@gcss/lsp`)

```ts
import { initLsp, diagnostics, complete, hover, definition, symbols, colors, format, previewDoc } from "@gcss/lsp";

await initLsp();
const diags = diagnostics("file:///index.gcss", "$c: Color = #fff;\n.a { color: $c; }");
const items = complete("file:///index.gcss", ".a { col", { line: 0, character: 8 });
```

`@gcss/lsp` and `@gcss/browser` initialize independently and can be loaded together in the same browser context.

## Node.js Stdio LSP Server (`@gcss/lsp/server` & `gcss-lsp`)

```ts
import { initNodeLsp, startLspServer } from "@gcss/lsp/server";

// Programmatic stdio JSON-RPC 2.0 server
await startLspServer();

// Or initialize only the WASM Language Service in Node.js
await initNodeLsp();
```

Standalone CLI command (once bundled to `bin/gcss-lsp.js`):

```bash
gcss-lsp
gcss-lsp --version
gcss-lsp --wasm /path/to/gcss-lsp.wasm
```

## Environment Variables

- `GCSS_LSP_WASM_PATH` — override the path to `gcss-lsp.wasm` when using Node.js APIs or the `gcss-lsp` CLI.

## CDN Usage

*(Available once `@gcss/lsp` v`1.0.1` is published to npm. `new URL("../wasm/gcss-lsp.wasm", import.meta.url)` automatically resolves relative to the CDN ESM script.)*

- **jsDelivr:**
  - ESM: `https://cdn.jsdelivr.net/npm/@gcss/lsp@1.0.1/lib/index.js`
  - WASM: `https://cdn.jsdelivr.net/npm/@gcss/lsp@1.0.1/wasm/gcss-lsp.wasm`
  - Go runtime: `https://cdn.jsdelivr.net/npm/@gcss/lsp@1.0.1/wasm/wasm_exec.js`
- **unpkg:**
  - ESM: `https://unpkg.com/@gcss/lsp@1.0.1/lib/index.js`
  - WASM: `https://unpkg.com/@gcss/lsp@1.0.1/wasm/gcss-lsp.wasm`
  - Go runtime: `https://unpkg.com/@gcss/lsp@1.0.1/wasm/wasm_exec.js`

```html
<script type="module">
  import { initLsp, diagnostics } from "https://cdn.jsdelivr.net/npm/@gcss/lsp@1.0.1/lib/index.js";

  await initLsp({
    wasm: "https://cdn.jsdelivr.net/npm/@gcss/lsp@1.0.1/wasm/gcss-lsp.wasm",
    wasmExecUrl: "https://cdn.jsdelivr.net/npm/@gcss/lsp@1.0.1/wasm/wasm_exec.js",
  });
  console.log(diagnostics("file:///index.gcss", ".a { color: red; }"));
</script>
```

## Included / Expected Artifacts

- `wasm/wasm_exec.js` — Go WebAssembly runtime support script (included; Go Authors BSD-3-Clause)
- `wasm/gcss-lsp.wasm` — GCSS Language Service WebAssembly binary (must be built from `core/src/cmd/wasm-lsp`)

## Current Limitations

- `colorPresentation` is not yet exported by `core/src/cmd/wasm-lsp/lsp_wasm_main.go`; the stdio server currently returns `[]` for `textDocument/colorPresentation`.
- `wasm/gcss-lsp.wasm`, `lib/*`, and `bin/gcss-lsp.js` are build outputs and must be compiled before runtime use or publishing.
