# Support

Need help using GCSS (`dotgcss`)? Use the channels below depending on your question.

## Documentation

- **Repository Overview:** [README.md](./README.md)
- **Packages:**
  - [dotgcss (Node.js SDK & CLI)](./packages/dotgcss/README.md)
  - [@gcss/browser (Browser/WASM compiler)](./packages/browser/README.md)
  - [@gcss/lsp (Standalone WASM Language Service & LSP)](./packages/lsp/README.md)
  - [@gcss/vite (Vite 6 plugin)](./packages/vite/README.md)
  - [VS Code Extension](./editors/vscode/README.md)

## Where to Ask Questions

- **Bug Reports & Feature Requests:** [GitHub Issues](https://github.com/sorabhorg/dotgcss/issues)
- **General Inquiries:** [support@sorabh.org](mailto:support@sorabh.org)
- **Security Vulnerabilities:** Do **not** open a public issue — follow [SECURITY.md](./SECURITY.md).
- **Code of Conduct Reports:** [support@sorabh.org](mailto:support@sorabh.org) (see [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)).

## Common Troubleshooting

### `gcss` CLI falls back to WASM or fails on relative `@use` / `@forward`
WASM fallback runs without filesystem access, so relative imports (`@use "./tokens";`), `watch`, and `init` require a native `gcss` binary:
- Install the matching optional platform package (`@gcss/win32-x64`, `@gcss/win32-arm64`, `@gcss/linux-x64`, `@gcss/linux-arm64`, `@gcss/darwin-x64`, or `@gcss/darwin-arm64`), or
- Set `GCSS_BINARY_PATH` to the path of a compatible native `gcss` executable (`>= 1.0.1`).

### `@gcss/vite` fails to start
`@gcss/vite` requires Vite `^6.0.0` and a native `gcss` binary (`>= 1.0.1`). It intentionally does not fall back to WASM.

### `@gcss/lsp` cannot locate `gcss-lsp.wasm`
Ensure `packages/lsp/wasm/gcss-lsp.wasm` is present or set `GCSS_LSP_WASM_PATH` when launching the Node.js stdio server or `gcss-lsp` CLI.

### Reporting Useful Bug Details
Please include:
1. Command or package version (`gcss --version`, `gcss-lsp --version`, or `package.json` version)
2. Runtime mode (native binary vs WASM fallback)
3. OS, architecture, Node.js version, and browser/editor version (if applicable)
4. Minimal `.gcss` snippet reproducing the issue and full diagnostic output
