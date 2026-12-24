# @gcss/browser

Browser and WebAssembly runtime for the GCSS compiler (`gcss.wasm`).

For the WebAssembly Language Service and stdio LSP server, install `@gcss/lsp` separately.

## Compiler API

```ts
import { init, compile, compileAsync, getVersion } from "@gcss/browser";

// One-shot async compile (auto-initializes gcss.wasm)
const result = await compileAsync(`
  $brand: Color = #646cff;
  .btn { background-color: $brand; }
`, { minify: true });

console.log(result.css, result.warnings, result.error);

// Or initialize once and compile synchronously
await init();
console.log(getVersion());
console.log(compile(".a { color: red; }").css);
```

`@gcss/browser` and `@gcss/lsp` initialize independently and can be loaded together in the same browser context.

## CDN Usage

*(Available once `@gcss/browser` v`1.0.1` is published to npm. `new URL("../wasm/gcss.wasm", import.meta.url)` automatically resolves relative to the CDN ESM script.)*

- **jsDelivr:**
  - ESM: `https://cdn.jsdelivr.net/npm/@gcss/browser@1.0.1/lib/index.js`
  - WASM: `https://cdn.jsdelivr.net/npm/@gcss/browser@1.0.1/wasm/gcss.wasm`
  - Go runtime: `https://cdn.jsdelivr.net/npm/@gcss/browser@1.0.1/wasm/wasm_exec.js`
- **unpkg:**
  - ESM: `https://unpkg.com/@gcss/browser@1.0.1/lib/index.js`
  - WASM: `https://unpkg.com/@gcss/browser@1.0.1/wasm/gcss.wasm`
  - Go runtime: `https://unpkg.com/@gcss/browser@1.0.1/wasm/wasm_exec.js`

```html
<script type="module">
  import { init, compile } from "https://cdn.jsdelivr.net/npm/@gcss/browser@1.0.1/lib/index.js";

  await init({
    wasm: "https://cdn.jsdelivr.net/npm/@gcss/browser@1.0.1/wasm/gcss.wasm",
    wasmExecUrl: "https://cdn.jsdelivr.net/npm/@gcss/browser@1.0.1/wasm/wasm_exec.js",
  });
  console.log(compile(".btn { color: #646cff; }").css);
</script>
```

## Included Artifacts

- `wasm/gcss.wasm` — GCSS compiler WebAssembly binary
- `wasm/wasm_exec.js` — Go WebAssembly runtime support script
