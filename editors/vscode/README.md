# GCSS VS Code Extension

Full native CSS and GCSS (`.gcss`) language support powered by VS Code's CSS language service (`vscode-css-languageservice`) and the standalone `@gcss/lsp` WebAssembly Language Service.

## Features

- **Native CSS syntax highlighting** via `source.css` embedded in `syntaxes/gcss.tmLanguage.json` plus `syntaxes/gcss.injection.tmLanguage.json` for GCSS directives, variables, interpolation, `^&` compile-time nesting, `%placeholder`, `|>`, `=>`, `??`, types, comments, and all 15 native packages.
- **Native CSS IntelliSense, hover, color previews & syntax validation** using an offset-preserving virtual CSS masker (`src/cssMask.ts`) with modern CSS lint rules disabled so modern features (`@layer`, `@container`, `@starting-style`, `@scope`, `@property`, `:has()`, `oklch()`, `color-mix()`, `light-dark()`, native `&` nesting, custom properties) are never falsely rejected.
- **GCSS LSP integration** reusing `@gcss/lsp` (`gcss-lsp.wasm`) for diagnostics, type checks, missing-import errors, auto-import completions, hover, GCSSDoc preview, go-to-definition, document symbols, and formatting.
- **Deduplicated diagnostics** prioritizing GCSS LSP on overlapping/same-line issues and honoring `// @gcss-ignore` and `// @gcss-expect-error` pragmas.
- **Ordinary `.css` isolation**: all contributions target `gcss` / `.gcss` exclusively.

## Development & Tests

```bash
pnpm install --ignore-workspace
pnpm build
pnpm typecheck
pnpm test
```

## Notes

- Does not require any native LSP executable; reuses `gcss/packages/lsp` WebAssembly artifacts.
- `dotgcss-1.1.6.vsix` is a pre-existing stale package left untouched during development.
