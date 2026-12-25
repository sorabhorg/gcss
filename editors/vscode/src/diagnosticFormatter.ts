import path from "node:path";

export type DiagnosticSeverityLabel = "error" | "warning" | "info" | "hint";

export interface PrettyDiagnosticInput {
  severity: number; // 1=Error, 2=Warning, 3=Info, 4=Hint
  code?: string;
  message: string;
  filePath?: string;
  line: number; // 0-based
  character: number; // 0-based
  endCharacter?: number; // 0-based
  sourceText?: string;
  help?: string;
  note?: string;
}

export interface DiagnosticHints {
  cleanMessage: string;
  help?: string;
  note?: string;
  symbol?: string;
  kind?:
    | "undefined-variable"
    | "missing-module"
    | "missing-import"
    | "undefined-mixin"
    | "type-mismatch"
    | "syntax"
    | "other";
}

export interface ParsedCliDiagnostic {
  severity: number;
  code?: string;
  message: string;
  filePath?: string;
  line: number; // 0-based
  character: number; // 0-based
  help?: string;
  note?: string;
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stripAnsi(input: string): string {
  return input.replace(ANSI_RE, "");
}

function severityLabel(severity: number): DiagnosticSeverityLabel {
  switch (severity) {
    case 1:
      return "error";
    case 2:
      return "warning";
    case 3:
      return "info";
    case 4:
      return "hint";
    default:
      return "error";
  }
}

function parseSeverity(word: string): number {
  const lower = word.toLowerCase();
  if (lower.startsWith("warn")) return 2;
  if (lower.startsWith("info")) return 3;
  if (lower.startsWith("hint")) return 4;
  return 1;
}

/**
 * Extracts embedded `help:` / `note:` lines and infers helpful guidance for
 * common GCSS diagnostics without altering the underlying compiler code.
 */
export function deriveDiagnosticHints(
  message: string,
  code?: string,
): DiagnosticHints {
  const lines = stripAnsi(message).split(/\r?\n/);
  const bodyLines: string[] = [];
  let help: string | undefined;
  let note: string | undefined;

  for (const raw of lines) {
    const trimmed = raw.trim();
    const helpMatch = /^help\s*:\s*(.+)$/i.exec(trimmed);
    if (helpMatch) {
      help = helpMatch[1].trim();
      continue;
    }
    const noteMatch = /^note\s*:\s*(.+)$/i.exec(trimmed);
    if (noteMatch) {
      note = noteMatch[1].trim();
      continue;
    }
    if (trimmed.length > 0) {
      bodyLines.push(trimmed);
    }
  }

  const cleanMessage = bodyLines.join(" ") || message.trim();

  // Undefined variable: e.g. `Undefined variable "$missing"` or `unknown variable '$missing'`
  const undefVarMatch =
    /(?:undefined|unknown|undeclared)\s+variable\s+['"`]?(\$[A-Za-z_][A-Za-z0-9_-]*)['"`]?/i.exec(
      cleanMessage,
    );
  if (undefVarMatch) {
    const symbol = undefVarMatch[1];
    return {
      cleanMessage,
      symbol,
      kind: "undefined-variable",
      help: help ?? `Define or import ${symbol} before using it.`,
      note: note ?? "Variable is not found in the current scope.",
    };
  }

  // Relative or named module not found: e.g. `module "./preflight" not found`
  const moduleNotFoundMatch =
    /module\s+['"`]([^'"`]+)['"`]\s+not\s+found/i.exec(cleanMessage);
  if (moduleNotFoundMatch) {
    const spec = moduleNotFoundMatch[1].trim();
    const isNative = spec.toLowerCase().startsWith("gcss:");
    const stem = spec.replace(/\.gcss$/i, "");
    const dir = path.posix.dirname(stem);
    const name = path.posix.basename(stem);
    const partialName = name.startsWith("_") ? name : `_${name}`;
    const fileCandidate = `${stem}.gcss`;
    const partialCandidate = dir === "." ? `${partialName}.gcss` : `${dir}/${partialName}.gcss`;
    return {
      cleanMessage,
      symbol: spec,
      kind: isNative ? "missing-import" : "missing-module",
      help:
        help ??
        (isNative
          ? `Add @use "${spec}"; with a valid native GCSS package name.`
          : `Check the path in @use "${spec}" or create "${fileCandidate}" / "${partialCandidate}".`),
      note:
        note ??
        (isNative
          ? `Native package "${spec}" was not recognized.`
          : `Module "${spec}" could not be resolved relative to this file.`),
    };
  }

  // Missing native module import: e.g. `gcss:math`
  const moduleMatch = /(gcss:[a-z]+)/i.exec(cleanMessage);
  if (
    moduleMatch &&
    (code === "GCSS-MODULE-001" ||
      /import|@use|missing|require|not imported/i.test(cleanMessage))
  ) {
    const pkg = moduleMatch[1].toLowerCase();
    return {
      cleanMessage,
      symbol: pkg,
      kind: "missing-import",
      help: help ?? `Add @use "${pkg}"; at the top of this file.`,
      note: note ?? `Native package "${pkg}" must be imported explicitly.`,
    };
  }

  // Other missing-import messages (when not a "module X not found" error).
  if (/not\s+imported|missing\s+import|requires?\s+@use/i.test(cleanMessage)) {
    return {
      cleanMessage,
      kind: "missing-import",
      help: help ?? "Import the required module with @use before using it.",
      note: note ?? "Required module is not imported in this file.",
    };
  }

  // Undefined mixin: e.g. `Undefined mixin "pill"`
  const undefMixinMatch =
    /(?:undefined|unknown|undeclared)\s+mixin\s+['"`]?([A-Za-z_][A-Za-z0-9_-]*)['"`]?/i.exec(
      cleanMessage,
    );
  if (undefMixinMatch) {
    const symbol = undefMixinMatch[1];
    return {
      cleanMessage,
      symbol,
      kind: "undefined-mixin",
      help: help ?? `Define or import @mixin ${symbol}() before calling @include ${symbol}().`,
      note: note ?? "Mixin is not found in the current scope.",
    };
  }

  // Type mismatch
  if (/type\s+mismatch|expected\s+type|cannot\s+assign|invalid\s+type/i.test(cleanMessage)) {
    return {
      cleanMessage,
      kind: "type-mismatch",
      help: help ?? "Provide a value matching the declared GCSS type or update the type annotation.",
      note: note ?? "GCSS validates value types at compile time.",
    };
  }

  // Selector errors (e.g. GCSS-SELECTOR-001)
  if (code?.startsWith("GCSS-SELECTOR")) {
    return {
      cleanMessage,
      kind: "syntax",
      help: help ?? "Check selector interpolation syntax (for example, .{$name} instead of .#{$name}).",
      note,
    };
  }

  return {
    cleanMessage,
    help,
    note,
    kind: code?.includes("SYNTAX") ? "syntax" : "other",
  };
}

/**
 * Formats a diagnostic into the structured compiler output format:
 *
 * ```text
 * error[GCSS-EXISTING-CODE]: Undefined variable "$missing"
 *   --> src/components/card.gcss:3:10
 *   |
 * 2 | .card {
 * > 3 |   color: $missing;
 *     |          ^^^^^^^^
 * 4 |   padding: 16px;
 *   |
 * help: Define or import $missing before using it.
 * note: Variable is not found in the current scope.
 * ```
 */
export function formatPrettyDiagnostic(input: PrettyDiagnosticInput): string {
  const hints = deriveDiagnosticHints(input.message, input.code);
  const label = severityLabel(input.severity);
  const header = input.code
    ? `${label}[${input.code}]: ${hints.cleanMessage}`
    : `${label}: ${hints.cleanMessage}`;

  const out: string[] = [header];
  const displayLine = input.line + 1;
  const displayCol = input.character + 1;

  if (input.filePath) {
    out.push(`  --> ${input.filePath}:${displayLine}:${displayCol}`);
  } else {
    out.push(`  --> line ${displayLine}:${displayCol}`);
  }

  if (input.sourceText !== undefined) {
    const lines = input.sourceText.replace(/\r\n/g, "\n").split("\n");
    if (input.line >= 0 && input.line < lines.length) {
      const startLine = Math.max(0, input.line - 2);
      const endLine = Math.min(lines.length - 1, input.line + 2);
      const numWidth = String(endLine + 1).length;
      const gutterBlank = " ".repeat(numWidth);

      out.push(`  ${gutterBlank} |`);
      for (let i = startLine; i <= endLine; i++) {
        const lineNum = String(i + 1).padStart(numWidth, " ");
        const prefix = i === input.line ? "> " : "  ";
        out.push(`${prefix}${lineNum} | ${lines[i]}`);

        if (i === input.line) {
          const lineLen = lines[i].length;
          const colStart = Math.max(0, Math.min(input.character, lineLen));
          const spanLen =
            input.endCharacter !== undefined && input.endCharacter > colStart
              ? Math.min(input.endCharacter - colStart, Math.max(1, lineLen - colStart))
              : Math.max(1, inferTokenLength(lines[i], colStart));
          const caretPad = " ".repeat(colStart);
          const carets = "^".repeat(spanLen);
          out.push(`  ${gutterBlank} | ${caretPad}${carets}`);
        }
      }
      out.push(`  ${gutterBlank} |`);
    }
  }

  const helpText = input.help ?? hints.help;
  const noteText = input.note ?? hints.note;
  if (helpText) {
    out.push(`help: ${helpText}`);
  }
  if (noteText) {
    out.push(`note: ${noteText}`);
  }

  return out.join("\n");
}

function inferTokenLength(lineText: string, col: number): number {
  if (col >= lineText.length) return 1;
  let end = col;
  while (end < lineText.length && /[A-Za-z0-9_$-]/.test(lineText[end])) {
    end++;
  }
  return Math.max(1, end - col);
}

/**
 * Formats a concise tooltip/message body containing `help:` and `note:` lines
 * for display inside VS Code diagnostics & hover tooltips.
 */
export function formatInlineDiagnosticMessage(message: string, code?: string): string {
  const hints = deriveDiagnosticHints(message, code);
  const parts = [hints.cleanMessage];
  if (hints.help) parts.push(`help: ${hints.help}`);
  if (hints.note) parts.push(`note: ${hints.note}`);
  return parts.join("\n");
}

/**
 * Parses CLI compiler diagnostics from stderr/stdout across both structured
 * (`error[CODE]: msg` + `--> file:line:col`) and single-line (`file:line:col: msg`)
 * formats.
 */
export function parseCompilerDiagnostics(
  rawOutput: string,
  fallbackFilePath?: string,
): ParsedCliDiagnostic[] {
  const text = stripAnsi(rawOutput).trim();
  if (!text) return [];

  const lines = text.split(/\r?\n/);
  const results: ParsedCliDiagnostic[] = [];
  let current: ParsedCliDiagnostic | undefined;

  const pushCurrent = (): void => {
    if (current) {
      results.push(current);
      current = undefined;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    // 1. Rust/GCSS style header: error[GCSS-CODE]: message
    const rustHeader = /^(error|warning|warn|info|hint)(?:\[([A-Za-z0-9_.-]+)\])?\s*:\s*(.+)$/i.exec(line);
    if (rustHeader && !line.toLowerCase().startsWith("help:") && !line.toLowerCase().startsWith("note:")) {
      pushCurrent();
      current = {
        severity: parseSeverity(rustHeader[1]),
        code: rustHeader[2] || undefined,
        message: rustHeader[3].trim(),
        filePath: fallbackFilePath,
        line: 0,
        character: 0,
      };
      continue;
    }

    // 2. Location pointer: --> path/to/file.gcss:3:10
    const locMatch = /^-->\s*(.+?):(\d+):(\d+)$/.exec(line);
    if (locMatch) {
      if (!current) {
        current = {
          severity: 1,
          message: "Compiler error",
          line: 0,
          character: 0,
        };
      }
      current.filePath = locMatch[1].trim();
      current.line = Math.max(0, Number.parseInt(locMatch[2], 10) - 1);
      current.character = Math.max(0, Number.parseInt(locMatch[3], 10) - 1);
      continue;
    }

    // 3. help: / note: attached to current diagnostic
    if (current) {
      const helpMatch = /^help\s*:\s*(.+)$/i.exec(line);
      if (helpMatch) {
        current.help = helpMatch[1].trim();
        continue;
      }
      const noteMatch = /^note\s*:\s*(.+)$/i.exec(line);
      if (noteMatch) {
        current.note = noteMatch[1].trim();
        continue;
      }
    }

    // 4. Single-line format: file.gcss:3:10: [CODE] message
    const singleMatch = /^(.+?\.gcss):(\d+)(?::(\d+))?:\s*(?:(error|warning|warn)\s*)?(?:\[([A-Za-z0-9_.-]+)\]\s*)?:?\s*(.+)$/i.exec(line);
    if (singleMatch) {
      pushCurrent();
      current = {
        severity: singleMatch[4] ? parseSeverity(singleMatch[4]) : 1,
        code: singleMatch[5] || undefined,
        message: singleMatch[6].trim(),
        filePath: singleMatch[1].trim(),
        line: Math.max(0, Number.parseInt(singleMatch[2], 10) - 1),
        character: singleMatch[3] ? Math.max(0, Number.parseInt(singleMatch[3], 10) - 1) : 0,
      };
      continue;
    }

    // 5. Bullet failure summary: ✖ path/to/file.gcss  error message
    const bulletMatch = /^[✖x×]\s+(\S+\.gcss)\s{2,}(.+)$/.exec(line);
    if (bulletMatch) {
      pushCurrent();
      current = {
        severity: 1,
        message: bulletMatch[2].trim(),
        filePath: bulletMatch[1].trim(),
        line: 0,
        character: 0,
      };
      continue;
    }
  }

  pushCurrent();

  // Ensure display paths are normalized if relative fallback is given.
  if (fallbackFilePath) {
    for (const d of results) {
      if (!d.filePath) {
        d.filePath = path.basename(fallbackFilePath);
      }
    }
  }

  return results;
}
