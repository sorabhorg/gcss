# GCSS (`dotgcss`)

Public JavaScript/TypeScript packages, tooling, examples, and VS Code extension for **GCSS** (`.gcss`) — a typed, modular, compiled stylesheet language that compiles to standard CSS with optional Source Map v3 output.

> **Version:** `1.0.1` · **License:** [Apache-2.0](./LICENSE) · **Node.js:** `>= 20.0.0`

## Packages

| Package | Path | Purpose |
| --- | --- | --- |
| [`dotgcss`](./packages/dotgcss) | `packages/dotgcss` | Node.js SDK and `gcss` CLI wrapper (native `@gcss/<platform>-<arch>` binary with automatic WASM fallback via `@gcss/browser`) |
| [`@gcss/browser`](./packages/browser) | `packages/browser` | Standalone browser/WebAssembly compiler runtime (`gcss.wasm` + `wasm_exec.js`) |
| [`@gcss/lsp`](./packages/lsp) | `packages/lsp` | Standalone WebAssembly Language Service and stdio `gcss-lsp` JSON-RPC server (`gcss-lsp.wasm` + `wasm_exec.js`) |
| [`@gcss/vite`](./packages/vite) | `packages/vite` | Vite 6 plugin for direct `.gcss` imports using the native `dotgcss` compiler binary |

### Editor Extension & Examples

- **VS Code Extension:** [`editors/vscode/`](./editors/vscode) — native CSS + GCSS syntax highlighting, IntelliSense, hover, color previews, diagnostics, formatting, and `@gcss/lsp` integration.
- **Examples:** [`examples/`](./examples) — sample `.gcss` files covering comments, directives, invalid fixtures, modules, native packages, operators, syntax, and types.

## Architecture Notes

- `@gcss/browser` (compiler WASM) and `@gcss/lsp` (language server WASM) are **independent packages** with no cross-dependency and can initialize side-by-side in the same browser context.
- `@gcss/vite` depends on `dotgcss` only and never bundles WASM into production browser output.
- The private Go compiler, native platform binaries, and WASM sources live outside this repository.

## Development

```bash
# Install workspace dependencies
pnpm install

# Build all packages (esbuild + .d.ts declarations)
pnpm build
# Or build a single package: browser | lsp | dotgcss | vite
node scripts/build.js dotgcss

# Typecheck all packages via root tsconfig.json
pnpm typecheck

# Run examples
cd examples
pnpm gcss     # compiles ./modules/index.gcss (requires native binary for relative @use)
pnpm build    # compiles ./gcss.config.json (includes invalid/ negative fixtures)
```

### Environment Overrides

- `GCSS_BINARY_PATH` — path to a native `gcss` compiler binary (overrides optional package lookup and WASM fallback).
- `GCSS_LSP_WASM_PATH` — path to `gcss-lsp.wasm` when running `@gcss/lsp/server` or the `gcss-lsp` CLI.

## Documentation & Community

- [Contributing Guide](./CONTRIBUTING.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Security Policy](./SECURITY.md)
- [Support](./SUPPORT.md)
- [License (Apache-2.0)](./LICENSE)

## Author

- **sorabh** — [support@sorabh.org](mailto:support@sorabh.org) · [https://sorabh.org](https://sorabh.org)
- Issues: [https://github.com/sorabhorg/dotgcss/issues](https://github.com/sorabhorg/dotgcss/issues)
