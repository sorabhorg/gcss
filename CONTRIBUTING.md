# Contributing to GCSS (`dotgcss`)

Thank you for your interest in contributing to GCSS! This repository hosts the public npm packages, examples, and VS Code extension.

Please read our [Code of Conduct](./CODE_OF_CONDUCT.md) before participating.

## Repository Layout

```text
gcss/
├── packages/
│   ├── browser/     # @gcss/browser — compiler WASM runtime only
│   ├── lsp/         # @gcss/lsp — standalone WASM Language Service & stdio server
│   ├── dotgcss/     # dotgcss — Node.js SDK & gcss CLI wrapper
│   └── vite/        # @gcss/vite — Vite 6 plugin (compiler-only, native binary)
├── editors/
│   └── vscode/      # VS Code extension (independent package)
├── examples/        # Sample .gcss files and invalid negative fixtures
├── scripts/
│   └── build.js     # Centralized esbuild + tsc (.d.ts) build runner
├── package.json
├── pnpm-workspace.yaml
└── tsconfig.json    # Shared workspace TypeScript config
```

### Package Boundaries

- Do **not** add compiler Go sources to this repository.
- Keep `@gcss/browser` strictly compiler-only (no LSP code or exports).
- Keep `@gcss/lsp` independent of `@gcss/browser`, `dotgcss`, and native LSP binaries.
- Keep `@gcss/vite` compiler-only and free of browser/WASM imports.

## Prerequisites

- **Node.js** `>= 20.0.0`
- **pnpm** `>= 9` (workspace uses `pnpm-workspace.yaml` and `nodeLinker: hoisted`)
- Optional: a native `gcss` binary set via `GCSS_BINARY_PATH` for testing relative `@use` / `@forward` imports and `@gcss/vite`.

## Local Setup

```bash
pnpm install
pnpm build
pnpm typecheck
```

### Useful Commands

```bash
# Build all public packages (bundles + .d.ts)
node scripts/build.js

# Build a single package
node scripts/build.js browser
node scripts/build.js lsp
node scripts/build.js dotgcss
node scripts/build.js vite

# Typecheck workspace
pnpm typecheck

# Remove generated lib/ and bin/ directories (preserves wasm/ assets)
pnpm clean
```

### VS Code Extension Development

The extension in `editors/vscode/` is managed separately from the root workspace:

```bash
cd editors/vscode
pnpm install --ignore-workspace
pnpm typecheck
pnpm build
pnpm test
```

## Coding & Formatting Guidelines

- Follow `.editorconfig` (UTF-8, LF, 2-space indentation, final newline).
- Write strict TypeScript (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`).
- Keep browser entrypoints (`@gcss/browser`, `@gcss/lsp`) free of `node:*` imports.
- Do not commit generated artifacts (`lib/`, `bin/`, `*.wasm`, `*.vsix`, `node_modules/`, `dist/`, `.env*`).

## Reporting Bugs & Proposing Changes

1. Search existing [issues](https://github.com/sorabhorg/dotgcss/issues) first.
2. For bugs, include:
   - GCSS version (`gcss --version`) and runtime mode (native binary vs WASM fallback)
   - OS, architecture, and Node.js version
   - Minimal `.gcss` reproduction snippet
   - Actual vs expected output and any diagnostic codes (`GCSS-*-001`)
3. For features or breaking changes, open an issue to discuss scope before submitting a large pull request.

## Pull Request Checklist

- Changes stay strictly scoped to the intended package(s).
- `pnpm build` and `pnpm typecheck` succeed with zero errors.
- Relevant tests (including `editors/vscode` tests if modified) pass.
- READMEs and documentation match actual behavior and CLI flags.
- No secrets, local paths, or unrequested generated binaries are included.

## License

By contributing to `dotgcss`, you agree that your contributions will be licensed under the [Apache License, Version 2.0](./LICENSE).
