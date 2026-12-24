# dotgcss

Node.js SDK (`lib/*`) and CLI wrapper (`bin/gcss.js`) for the GCSS stylesheet compiler, powered by optional OS/architecture native binary packages under `@gcss/*` with WebAssembly fallback via `@gcss/browser`.

For the WebAssembly-based Language Server (`gcss-lsp`), install `@gcss/lsp` separately.

## Optional Binary Packages

| Package | Folder | `GOOS` / `GOARCH` | Binary |
| --- | --- | --- | --- |
| `@gcss/win32-x64` | `core/packages/win32-x64` | `windows` / `amd64` | `gcss.exe` |
| `@gcss/win32-arm64` | `core/packages/win32-arm64` | `windows` / `arm64` | `gcss.exe` |
| `@gcss/linux-x64` | `core/packages/linux-x64` | `linux` / `amd64` | `gcss` |
| `@gcss/linux-arm64` | `core/packages/linux-arm64` | `linux` / `arm64` | `gcss` |
| `@gcss/darwin-x64` | `core/packages/darwin-x64` | `darwin` / `amd64` | `gcss` |
| `@gcss/darwin-arm64` | `core/packages/darwin-arm64` | `darwin` / `arm64` | `gcss` |

## SDK Usage (`lib/*`)

```ts
import { compile, compileFile, resolveBinaryPath, getVersion } from "dotgcss";

const { css } = compile(`
  $brand: Color = #646cff;
  .btn { background-color: $brand; }
`);

compileFile("src/index.gcss", { outputPath: "dist/index.css", minify: true, sourcemap: true });
console.log(getVersion(), resolveBinaryPath("gcss"));
```

## CLI Usage (`bin/gcss.js`)

```bash
gcss --version
gcss init
gcss -o dist/styles.css src/index.gcss
```

## Environment Overrides

- `GCSS_BINARY_PATH` — override the `gcss` binary path
