# Security Policy

## Supported Versions

Security updates are applied to the current `1.0.x` release line:

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

Do not report security vulnerabilities through public GitHub Issues.

Send reports privately by email to [support@sorabh.org](mailto:support@sorabh.org)
with the subject line:

```text
[SECURITY] GCSS — <short summary>
```

Please include:

- Affected package(s) and version(s)
- A clear description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Relevant environment details (OS, architecture, Node.js version, or browser)
- Any suggested fix or mitigation

Never include credentials, tokens, `.npmrc` files, or private keys in reports,
issues, or pull requests.

## Security Issues vs. Ordinary Bugs

Use this private security channel only for issues that affect confidentiality,
integrity, or availability—such as code execution, path traversal, or unsafe
handling of untrusted input.

Report ordinary bugs (such as syntax or compilation errors, incorrect CSS
output, editor glitches, or feature requests) on
[GitHub Issues](https://github.com/sorabhorg/gcss/issues).

## Response Timeline

- **Acknowledgment:** Within 72 hours
- **Initial assessment:** Within 7 days
- **Fix and disclosure:** Coordinated privately once a verified fix is ready
