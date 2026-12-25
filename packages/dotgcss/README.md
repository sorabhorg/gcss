# dotgcss

[![npm version](https://img.shields.io/npm/v/dotgcss)](https://www.npmjs.com/package/dotgcss)
[![License: Apache-2.0](https://img.shields.io/npm/l/dotgcss)](https://www.apache.org/licenses/LICENSE-2.0)

**The official Node.js package for GCSS.**

GCSS is a CSS-compatible stylesheet language and compiler written in Go. It extends native CSS with compile-time variables, type annotations, functions, mixins, modules, and control flow, while producing standard CSS.

The `dotgcss` package provides the compiler for Node.js projects, including a JavaScript/TypeScript API and a command-line interface. It supports native execution and a WebAssembly fallback.

## Installation

Requires Node.js 20 or later.

```bash
npm install -D dotgcss
```

## Features

- Native CSS syntax and modern CSS function support.
- Compile-time variables and type checking.
- Reusable functions, mixins, and modules.
- Lists, maps, conditional logic, and iteration.
- CSS minification and source map generation.
- Compiler diagnostics and TypeScript declarations.
- Cross-platform support with a WebAssembly fallback.

## GCSS at a glance

```gcss
$brand: Color = #7298e0;
$spacing: Length = 1rem;

.button {
  background-color: $brand;
  padding: $spacing;
  border-radius: 8px;
}
```

Compiled CSS:

```css
.button {
  background-color: #7298e0;
  padding: 1rem;
  border-radius: 8px;
}
```

## Resources

- [GitHub repository](https://github.com/sorabhorg/gcss)
- [npm package](https://www.npmjs.com/package/dotgcss)
- [Report an issue](https://github.com/sorabhorg/gcss/issues)

## License

Apache License 2.0. See [LICENSE](./LICENSE) for details.
