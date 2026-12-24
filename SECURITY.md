# Security Policy

## Supported Versions

Security updates are currently applied to the latest `1.0.x` release line:

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Send reports privately to:

- **Email:** [support@sorabh.org](mailto:support@sorabh.org)
- **Subject:** `[SECURITY] dotgcss — <short summary>`

Please include as much of the following as possible:

- Affected package(s) and version(s) (`dotgcss`, `@gcss/browser`, `@gcss/lsp`, `@gcss/vite`, or VS Code extension)
- Description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof-of-concept `.gcss` / script
- Environment details (OS, architecture, Node.js version, browser, native binary vs WASM)
- Suggested fix or mitigation, if you have one

### Response Timeline

- **Acknowledgment:** Within 72 hours
- **Initial assessment / triage:** Within 7 days
- **Fix and disclosure:** Coordinated privately once a verified fix is ready

## Security Scope & Considerations

- **Runtime binary resolution:** `dotgcss` spawns native binaries using argument arrays (without a shell) and honors `GCSS_BINARY_PATH`.
- **WebAssembly execution:**
  - `@gcss/browser` and `@gcss/lsp` execute Go WebAssembly modules via `wasm_exec.js`.
  - In Node.js, `wasm_exec.js` is evaluated via `node:vm` (`vm.runInThisContext`). Only load `wasm_exec.js` and `.wasm` files from trusted, integrity-verified sources.
  - In browsers, passing a custom `wasmExecUrl` injects a `<script>` tag; ensure custom URLs are same-origin or trusted and covered by an appropriate Content Security Policy (CSP).
- **VS Code Extension:** Loads `@gcss/lsp` WebAssembly in-process and masks `.gcss` files strictly in memory for CSS IntelliSense and validation.
- **No secrets in repo:** Never submit credentials, tokens, `.npmrc` files, or private keys in issues or pull requests.
