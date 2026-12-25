# Contributing to GCSS

Thank you for contributing to GCSS. Before participating, please read the
[Code of Conduct](./CODE_OF_CONDUCT.md).

Do not report security vulnerabilities through public issues. Follow the
[Security Policy](./SECURITY.md) instead.

## Reporting Bugs

Search existing [GitHub Issues](https://github.com/sorabhorg/gcss/issues) before
opening a new report. Include:

- GCSS version (`gcss --version`)
- Operating system, architecture, and Node.js version
- A minimal `.gcss` snippet or project configuration that reproduces the issue
- Actual vs. expected output, including any diagnostic messages

## Proposing Features

For new features or breaking changes, open an issue on
[GitHub Issues](https://github.com/sorabhorg/gcss/issues) first to discuss the
design and scope before starting a large pull request.

## Development Setup

### Prerequisites

- Node.js `>= 20.0.0`
- pnpm

### Common Commands

```bash
# Install dependencies
pnpm install

# Build workspace packages
pnpm build

# Typecheck workspace packages
pnpm typecheck

# Remove generated build outputs
pnpm clean
```

## Testing

Run the test suite for any area you modify:

```bash
# Vite plugin tests (unit and integration)
pnpm --filter @gcss/vite test
```

The VS Code extension in `editors/vscode/` is installed and tested separately:

```bash
cd editors/vscode
pnpm install --ignore-workspace
pnpm typecheck
pnpm build
pnpm test
```

## Coding Guidelines

- Follow `.editorconfig` (UTF-8, LF line endings, 2-space indentation, final newline).
- Write strict TypeScript matching `tsconfig.json` (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`).
- Keep browser-targeted code free of `node:*` imports.
- Do not commit generated artifacts (`lib/`, `bin/`, `dist/`, `node_modules/`, `*.vsix`, `.env*`).

## Pull Requests

- Keep changes focused on the issue or package you intend to modify.
- Verify that `pnpm build` and `pnpm typecheck` succeed without errors.
- Ensure relevant tests pass.
- Update documentation whenever user-facing behavior or CLI flags change.
- Do not include secrets, local machine paths, or unrequested build outputs.

## License

By contributing to GCSS, you agree that your contributions will be licensed
under the [Apache License, Version 2.0](./LICENSE).
