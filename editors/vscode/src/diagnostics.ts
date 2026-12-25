import type { Diagnostic as CssDiagnostic, Range } from "vscode-css-languageservice";
import type { TextDocument } from "vscode-languageserver-textdocument";
import type { TextSpan } from "./cssMask.js";

export interface UnifiedDiagnostic {
  range: Range;
  /** 1 = Error, 2 = Warning, 3 = Information, 4 = Hint */
  severity: number;
  code?: string;
  source: "gcss" | "css";
  message: string;
}

export interface GcssLikeDiagnostic {
  range: Range;
  severity: number;
  code?: string;
  source?: string;
  message: string;
}

function rangesOverlap(a: Range, b: Range): boolean {
  if (a.end.line < b.start.line || b.end.line < a.start.line) return false;
  if (a.end.line === b.start.line && a.end.character < b.start.character) return false;
  if (b.end.line === a.start.line && b.end.character < a.start.character) return false;
  return true;
}

function touchesMaskedSpan(
  startOffset: number,
  endOffset: number,
  maskedRanges: TextSpan[],
): boolean {
  for (const span of maskedRanges) {
    // Any diagnostic whose start falls inside (or directly adjacent to) a masked GCSS span
    // is likely a masking artifact rather than a genuine native CSS syntax error.
    if (startOffset >= span.start && startOffset <= span.end) {
      return true;
    }
    if (endOffset > span.start && startOffset < span.end) {
      return true;
    }
  }
  return false;
}

function lineHasSuppression(range: Range, ignoredLines: Set<number>, expectedLines: Set<number>): boolean {
  return ignoredLines.has(range.start.line) || expectedLines.has(range.start.line);
}

/**
 * Filters out false single-file WASM LSP diagnostics when the referenced local
 * module file or its `@public` exported symbol genuinely exists on disk.
 */
function isResolvedByWorkspace(
  d: GcssLikeDiagnostic,
  resolveModule?: (specifier: string) => boolean,
  importedVariables?: Set<string>,
  importedMixins?: Set<string>,
): boolean {
  if (resolveModule) {
    const modMatch = /module\s+['"`]([^'"`]+)['"`]\s+not\s+found/i.exec(d.message);
    if (modMatch) {
      const spec = modMatch[1].trim();
      if (spec.startsWith(".") && resolveModule(spec)) {
        return true;
      }
    }
  }

  if (importedVariables && importedVariables.size > 0) {
    const varMatch =
      /(?:undefined|unknown|undeclared)\s+variable\s+['"`]?(\$[A-Za-z_][A-Za-z0-9_-]*)['"`]?/i.exec(
        d.message,
      );
    if (varMatch && importedVariables.has(varMatch[1])) {
      return true;
    }
  }

  if (importedMixins && importedMixins.size > 0) {
    const mixinMatch =
      /(?:undefined|unknown|undeclared)\s+mixin\s+['"`]?([A-Za-z_][A-Za-z0-9_-]*)['"`]?/i.exec(
        d.message,
      );
    if (mixinMatch && importedMixins.has(mixinMatch[1])) {
      return true;
    }
  }

  return false;
}

/**
 * Merges GCSS LSP diagnostics and native CSS syntax diagnostics without duplicates.
 *
 * Precedence:
 * 1. All GCSS LSP diagnostics are preserved (already honor pragmas and type checks),
 *    except false single-file WASM diagnostics for local modules/exports verified on disk.
 * 2. CSS diagnostics on pragma-suppressed lines (`@gcss-ignore`, `@gcss-expect-error`) are dropped.
 * 3. CSS diagnostics overlapping masked GCSS spans are dropped to avoid false positives.
 * 4. CSS diagnostics overlapping or sharing the same line with a GCSS diagnostic are dropped
 *    so users never see duplicate errors from both engines.
 */
export function mergeDiagnostics(params: {
  gcssDiagnostics: GcssLikeDiagnostic[];
  cssDiagnostics: CssDiagnostic[];
  cssDocument: TextDocument;
  maskedRanges: TextSpan[];
  ignoredLines: Set<number>;
  expectedLines: Set<number>;
  resolveModule?: (specifier: string) => boolean;
  importedVariables?: Set<string>;
  importedMixins?: Set<string>;
}): UnifiedDiagnostic[] {
  const {
    gcssDiagnostics,
    cssDiagnostics,
    cssDocument,
    maskedRanges,
    ignoredLines,
    expectedLines,
    resolveModule,
    importedVariables,
    importedMixins,
  } = params;

  const activeGcssDiagnostics = gcssDiagnostics.filter(
    (d) => !isResolvedByWorkspace(d, resolveModule, importedVariables, importedMixins),
  );

  const result: UnifiedDiagnostic[] = [];
  const seen = new Set<string>();

  for (const d of activeGcssDiagnostics) {
    const key = `${d.range.start.line}:${d.range.start.character}:${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      range: d.range,
      severity: d.severity,
      code: d.code,
      source: "gcss",
      message: d.message,
    });
  }

  for (const d of cssDiagnostics) {
    if (lineHasSuppression(d.range, ignoredLines, expectedLines)) {
      continue;
    }

    const startOffset = cssDocument.offsetAt(d.range.start);
    const endOffset = cssDocument.offsetAt(d.range.end);
    if (touchesMaskedSpan(startOffset, endOffset, maskedRanges)) {
      continue;
    }

    const overlapsGcss = activeGcssDiagnostics.some(
      (g) => rangesOverlap(g.range, d.range) || g.range.start.line === d.range.start.line,
    );
    if (overlapsGcss) {
      continue;
    }

    const key = `${d.range.start.line}:${d.range.start.character}:${d.message}`;
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({
      range: d.range,
      severity: d.severity ?? 1,
      code: d.code !== undefined ? String(d.code) : undefined,
      source: "css",
      message: d.message,
    });
  }

  return result;
}
