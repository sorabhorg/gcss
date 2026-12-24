# @gcss/vite

Independent Vite 6 plugin for direct `.gcss` imports using the native `dotgcss` compiler binary and Vite's standard CSS pipeline.

## Requirements

- Node.js `>= 20.0.0`
- Vite `^6.0.0` (verified on Vite `6.4.x`)
- A compatible native `gcss` binary (`>= 1.0.1`) resolved through `dotgcss` (or `binPath` / `GCSS_BINARY_PATH`).
  **File-based compilation requires a native binary and never falls back to WASM**, because relative `@use` / `@forward` imports require filesystem access.

## Installation

```bash
pnpm add -D @gcss/vite vite
```

## Usage

```ts
// vite.config.ts
import { defineConfig } from "vite";
import gcss from "@gcss/vite";

export default defineConfig({
  plugins: [gcss()],
});
```

```ts
// src/main.ts
import "./styles/index.gcss";
```

## Options

```ts
gcss({
  // Extra directories to watch for shared partials or package manifests.
  watchRoots: [],
  // Additional absolute paths or directory prefixes to ignore.
  // node_modules, .git, bin, and Vite's resolved build.outDir are always ignored.
  ignore: [],
  // Coalesce quick successive saves in development (ms). Default: 60.
  debounceMs: 60,
  // Optional explicit path to a native gcss binary.
  binPath: undefined,
  // Optional Vite error overlay on dev compile errors. Default: false (terminal diagnostics only).
  overlay: false,
});
```

## Behavior

- **Development (`vite dev`)**:
  - Compiles `.gcss` strictly in memory via `compileFile(inputPath, { minify: false, sourcemap: false })` with no `outputPath`.
  - Never writes intermediate `.css` or `.css.map` files to disk.
  - Feeds CSS into Vite's standard CSS pipeline via virtual ID `<absPath>.css?gcss`, preserving relative `url(...)` asset resolution and CSS-only HMR updates without full page reloads or component remounts.
  - On compile errors, retains the last valid stylesheet, logs ANSI-stripped diagnostics (and optionally sends Vite's error overlay when `overlay: true`), and recovers automatically on the next valid save.
- **Production (`vite build`)**:
  - Compiles with `compileFile(inputPath, { minify: true, sourcemap: false })`.
  - Fails the build immediately on compiler errors.
  - Preserves CSS cascade, asset URL rebasing/hashing, Vite CSS code splitting, emits zero `.css.map` files, and prevents duplicate CSS output.

## Known Limitations

- **Conservative watching:** Does not track exact `@use` / `@forward` AST dependency graphs. Changes, additions, or deletions of `.gcss` files (and relevant `package.json` manifests) inside `config.root` and `watchRoots` invalidate active `.gcss` entry modules.
- **Native binary required:** Missing or incompatible (`< 1.0.1`) native binaries fail loudly instead of falling back to WASM.
- **No GCSS/CSS sourcemaps:** `sourcemap: false` is always enforced.
- **Deferred features:** HTML `<link href="*.gcss">` transforms, CSS Modules (`*.module.gcss`), and query imports (`?inline`, `?raw`, `?url`) are intentionally excluded from v1.
- **Vite versions:** Only Vite `^6.0.0` is advertised and tested.
