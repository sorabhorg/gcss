# GCSS VS Code Extension

Language support, diagnostics, quick fixes, type-based suggestions, and build
tooling for GCSS entry files (`<fileName>.gcss`) and partials
(`_<fileName>.gcss`).

## Features

- **Native CSS and GCSS editing:** Syntax highlighting, IntelliSense, hover documentation, color previews, color pickers, go-to-definition, document outline symbols, and formatting for `.gcss` and `_*.gcss` files. Ordinary `.css` files are untouched.
- **Compiler diagnostics & Quick Fixes:** Inline diagnostics with `help:` and `note:` hints, formatted output in the **GCSS** output panel, and Quick Fix actions (`Ctrl+.`) to define variables, import symbols from local modules or partials, create variables in a module, import native `gcss:*` modules, define mixins, or suppress a line with `// @gcss-ignore`.
- **Type-based suggestions:** Context-aware completions for GCSS types (`Color`, `Length`, `Number`, `Integer`, `Float`, `String`, `Boolean`, `Map`, `List`, `Any`, `style`), `@type` aliases, `$enum` members, native modules, local modules (including `_partial.gcss` files), and property-matched `$variables`.
- **Run button & dropdown menu:** Every `.gcss` and `_*.gcss` tab shows a split Run button in the editor title bar:
  - Click **Run** to build the current file (or rebuild via `gcss.config.json` for partials).
  - Click the **dropdown arrow** for all GCSS actions: Build Current File, Build Project, Start / Stop Watch, Toggle Auto Compile, Create / Open / Sync `gcss.config.json`, Format Document, Preview GCSSDoc, Show Compiler Diagnostics, and Open GCSS Settings.
- **Auto save, auto compile, and `gcss.config.json` management:** Control save/compile delays, default `./dist` output, and `gcss.config.json` options directly from VS Code settings.

## Diagnostic Output Format

Compiler diagnostics are displayed in the **GCSS** output channel with location pointers, source excerpts, and guidance:

```text
error[GCSS-EXISTING-CODE]: Undefined variable "$missing"
  --> index.gcss:3:10
  |
1 | /* Card styles */
2 | .card {
> 3 |   color: $missing;
    |          ^^^^^^^^
4 |   padding: 16px;
  |
help: Define or import $missing before using it.
note: Variable is not found in the current scope.
```

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `gcss.autoSave` | `false` | Automatically save modified `.gcss` and `_*.gcss` files. |
| `gcss.autoSaveDelay` | `500` | Delay (ms) before auto-saving after edits. |
| `gcss.autoCompile` | `false` | Automatically compile `.gcss` files after saving. |
| `gcss.autoCompileDelay` | `300` | Delay (ms) before auto-compiling after save. |
| `gcss.skipPartials` | `true` | Rebuild via `gcss.config.json` when building `_<fileName>.gcss` partials instead of emitting standalone CSS. |
| `gcss.showOutputOnError` | `true` | Open the GCSS output panel when a build fails. |
| `gcss.configPath` | `"gcss.config.json"` | Path to `gcss.config.json` relative to the workspace root. |
| `gcss.useConfigFile` | `true` | Prefer `gcss.config.json` when present in the workspace. |
| `gcss.outputDir` | `"./dist"` | Default output directory (`outDir` in `gcss.config.json`). |
| `gcss.include` | `["./**/*.gcss"]` | Entry files or globs to compile (`include` in `gcss.config.json`). |
| `gcss.minify` | `false` | Minify compiled CSS (`minify` in `gcss.config.json`). |
| `gcss.sourcemap` | `false` | Generate Source Map v3 files (`sourcemap` in `gcss.config.json`). |
| `gcss.banner` | `""` | Optional comment banner prepended to CSS output (`banner` in `gcss.config.json`). |
| `gcss.syncConfigOnSettingsChange` | `false` | Automatically update an existing `gcss.config.json` when build settings change. |

## Development & Tests

```bash
cd editors/vscode
pnpm install --ignore-workspace
pnpm typecheck
pnpm build
pnpm test
```
