<h1><img width="88" alt="GCSS" src="./editors/vscode/images/leng.svg" /> GCSS</h1>

[![npm version](https://img.shields.io/npm/v/dotgcss?label=dotgcss)](https://www.npmjs.com/package/dotgcss)
&nbsp;&nbsp;
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
&nbsp;&nbsp;
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
&nbsp;&nbsp;
[![GitHub Issues](https://img.shields.io/github/issues/sorabhorg/gcss?label=issues)](https://github.com/sorabhorg/gcss/issues)
GCSS (`.gcss`) is a typed, modular stylesheet language that compiles to
standard CSS, with optional Source Map v3 output. It adds typed variables,
scoped module imports, mixins, and compile-time math while remaining compatible
with modern CSS.

```scss
// _tokens.gcss
@public $brand: Color = #2563eb;
@public $palette: Map = { primary: #2563eb, danger: #dc2626 };
$internal-secret: #000000;

@public @mixin pill() {
  border-radius: 999px;
}
```

```scss
// index.gcss
@use { $brand, $palette.danger as danger, pill } from "./tokens";
@use "gcss:math";

.badge {
  background-color: $brand;
  border-color: $danger;
  padding: math(2px * 3) math(4px * 3);
  @include pill();
}
```

```css
.badge {
  background-color: #2563eb;
  border-color: #dc2626;
  padding: 6px 12px;
  border-radius: 999px;
}
```

[npm]: https://www.npmjs.com/
[pnpm]: https://pnpm.io/

## Install

Requires Node.js `>= 20.0.0`. Install the [`dotgcss`](https://www.npmjs.com/package/dotgcss)
package globally for the `gcss` command, or add it to a project:

```bash
# Global CLI
npm install -g dotgcss
```

# Or per-project

```bash
pnpm add -D dotgcss
```

## Learn GCSS

GCSS can also be called programmatically from Node.js via `dotgcss`. See the
[dotgcss package guide](./packages/dotgcss/README.md) for SDK usage.

Explore sample `.gcss` files covering comments,
directives, invalid fixtures, modules, native packages, operators, syntax, and
types, or install the [VS Code extension](./editors/vscode) for syntax
highlighting, IntelliSense, hover, color previews, diagnostics, and formatting.

---

## Documentation & Community

- [Contributing Guide](./CONTRIBUTING.md)
- [VS Code Extension](./editors/vscode) — syntax highlighting, IntelliSense, hover, color previews, diagnostics, and formatting for `.gcss` files
- Package guides: [`dotgcss`](./packages/dotgcss/README.md), [`@gcss/browser`](./packages/browser/README.md), [`@gcss/lsp`](./packages/lsp/README.md), and [`@gcss/vite`](./packages/vite/README.md)
- [Support](./SUPPORT.md) — help channels and issue reporting
- [Contributing](./CONTRIBUTING.md) — development setup and pull request guidelines
- [Code of Conduct](./CODE_OF_CONDUCT.md)
- [Security Policy](./SECURITY.md)
- [Support](./SUPPORT.md)
- [License (Apache-2.0)](./LICENSE)

## Author

- **sorabh** — [support@sorabh.org](mailto:support@sorabh.org) · [https://sorabh.org](https://sorabh.org)
- Issues: [https://github.com/sorabhorg/dotgcss/issues](https://github.com/sorabhorg/dotgcss/issues)
- [License](./LICENSE) — Apache License, Version 2.0
