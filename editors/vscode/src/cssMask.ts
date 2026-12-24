export interface TextSpan {
  start: number;
  end: number;
}

export interface MaskedCssResult {
  /** Virtual CSS text with identical length and newline positions as the input. */
  css: string;
  /** Offset spans whose GCSS syntax was masked or replaced for CSS parsing. */
  maskedRanges: TextSpan[];
  /** 0-based lines suppressed by `// @gcss-ignore`. */
  ignoredLines: Set<number>;
  /** 0-based lines suppressed by `// @gcss-expect-error`. */
  expectedLines: Set<number>;
}

const GCSS_STMT_DIRECTIVES = new Set([
  "use",
  "export",
  "forward",
  "public",
  "type",
  "alias",
  "warn",
  "debug",
  "error",
  "assert",
  "return",
  "break",
  "continue",
  "emit",
  "extend",
  "content",
]);

const GCSS_WRAPPER_DIRECTIVES = new Set([
  "if",
  "else",
  "each",
  "match",
  "case",
  "default",
  "mixin",
  "include",
]);

const NATIVE_NS_RE =
  /\b(?:math|string|map|list|color|path|meta|css|unit|regex|selector|media|supports|fn|url)\s*\.\s*[A-Za-z_-]+\s*\(/;
const MATH_CALL_RE = /\bmath\s*\(/;
const GCSS_VALUE_EXPR_RE = /\$[A-Za-z_][A-Za-z0-9_-]*|\|>|\?\?/;

function isIdentChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_-]/.test(ch);
}

function isIdentStart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z_]/.test(ch);
}

function isSpace(ch: string | undefined): boolean {
  return ch !== undefined && (ch === " " || ch === "\t" || ch === "\r" || ch === "\n");
}

function fillSpaces(buf: string[], start: number, end: number): void {
  const limit = Math.min(end, buf.length);
  for (let i = Math.max(0, start); i < limit; i++) {
    if (buf[i] !== "\n" && buf[i] !== "\r") {
      buf[i] = " ";
    }
  }
}

function fillToken(buf: string[], start: number, end: number, ch = "_"): void {
  const limit = Math.min(end, buf.length);
  for (let i = Math.max(0, start); i < limit; i++) {
    if (buf[i] !== "\n" && buf[i] !== "\r") {
      buf[i] = ch;
    }
  }
}

function fillCssValuePlaceholder(buf: string[], start: number, end: number): void {
  const limit = Math.min(end, buf.length);
  let first = Math.max(0, start);
  let last = limit - 1;
  while (first < limit && isSpace(buf[first])) first++;
  while (last > first && isSpace(buf[last])) last--;
  if (first > last) return;

  // Replace entire GCSS expression value with a single valid CSS identifier token
  // of identical length (keeping any embedded newlines intact).
  for (let i = first; i <= last; i++) {
    if (buf[i] === "\n" || buf[i] === "\r") {
      continue;
    }
    buf[i] = "a";
  }
}

function directiveKind(line: string): "ignore" | "expect" | "inline-ignore" | "inline-expect" | "" {
  const t = line.trim();
  if (t.startsWith("//")) {
    const body = t.slice(2).trim();
    if (body.startsWith("@gcss-ignore")) return "ignore";
    if (body.startsWith("@gcss-expect-error")) return "expect";
    return "";
  }
  const idx = t.indexOf("//");
  if (idx >= 0) {
    const body = t.slice(idx + 2).trim();
    if (body.startsWith("@gcss-ignore")) return "inline-ignore";
    if (body.startsWith("@gcss-expect-error")) return "inline-expect";
  }
  return "";
}

function collectSuppressions(source: string): { ignoredLines: Set<number>; expectedLines: Set<number> } {
  const ignoredLines = new Set<number>();
  const expectedLines = new Set<number>();
  const lines = source.replace(/\r\n/g, "\n").split("\n");

  for (let i = 0; i < lines.length; i++) {
    const dk = directiveKind(lines[i]);
    if (!dk) continue;
    if (dk === "inline-ignore") {
      ignoredLines.add(i);
      continue;
    }
    if (dk === "inline-expect") {
      expectedLines.add(i);
      continue;
    }
    const target = dk === "expect" ? expectedLines : ignoredLines;
    target.add(i);
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === "") j++;
    if (j < lines.length) {
      target.add(j);
      if (lines[j].includes("{") && !lines[j].includes("}")) {
        let depth =
          (lines[j].match(/\{/g)?.length ?? 0) - (lines[j].match(/\}/g)?.length ?? 0);
        for (let k = j + 1; k < lines.length && depth > 0; k++) {
          target.add(k);
          depth +=
            (lines[k].match(/\{/g)?.length ?? 0) - (lines[k].match(/\}/g)?.length ?? 0);
        }
      }
    }
  }

  return { ignoredLines, expectedLines };
}

function skipString(src: string, start: number): number {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (src[i] === quote) return i + 1;
    i++;
  }
  return src.length;
}

function skipComment(src: string, start: number): number {
  if (src[start] === "/" && src[start + 1] === "/") {
    let i = start + 2;
    while (i < src.length && src[i] !== "\n") i++;
    return i;
  }
  if (src[start] === "/" && src[start + 1] === "$") {
    let i = start + 2;
    while (i < src.length) {
      if (src[i] === "$" && src[i + 1] === "/") return i + 2;
      i++;
    }
    return src.length;
  }
  if (src[start] === "/" && src[start + 1] === "*") {
    let i = start + 2;
    while (i < src.length) {
      if (src[i] === "*" && src[i + 1] === "/") return i + 2;
      i++;
    }
    return src.length;
  }
  return start;
}

function readBalancedEnd(
  src: string,
  openIdx: number,
  openCh: string,
  closeCh: string,
  allowComments = true,
): number {
  let depth = 0;
  let i = openIdx;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      i = skipString(src, i);
      continue;
    }
    if (
      allowComments &&
      ch === "/" &&
      (src[i + 1] === "/" || src[i + 1] === "*" || src[i + 1] === "$")
    ) {
      i = skipComment(src, i);
      continue;
    }
    if (ch === "#" && src[i + 1] === "{") {
      depth += openCh === "{" ? 1 : 0;
      i += 2;
      continue;
    }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return src.length;
}

function findStmtEnd(src: string, start: number): number {
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      i = skipString(src, i);
      continue;
    }
    if (ch === "/" && (src[i + 1] === "/" || src[i + 1] === "*" || src[i + 1] === "$")) {
      i = skipComment(src, i);
      continue;
    }
    if (ch === "{") braceDepth++;
    else if (ch === "}") {
      if (braceDepth === 0) return i;
      braceDepth--;
    } else if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]" && bracketDepth > 0) bracketDepth--;
    else if (ch === ";" && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
      return i + 1;
    }
    i++;
  }
  return src.length;
}

function isUrlStart(src: string, idx: number): boolean {
  const slice = src.slice(idx, idx + 4).toLowerCase();
  if (slice !== "url(") return false;
  const prev = src[idx - 1];
  return !isIdentChar(prev);
}

function hasGcssValueSyntax(valueText: string): boolean {
  return (
    GCSS_VALUE_EXPR_RE.test(valueText) ||
    NATIVE_NS_RE.test(valueText) ||
    MATH_CALL_RE.test(valueText)
  );
}

function isSelectorPlaceholderContext(src: string, idx: number): boolean {
  // Distinguish %placeholder selector from numeric percentages (e.g., 50%, 100%).
  if (src[idx] !== "%" || !isIdentStart(src[idx + 1])) return false;
  let k = idx - 1;
  while (k >= 0 && (src[k] === " " || src[k] === "\t")) k--;
  if (k < 0) return true;
  const prev = src[k];
  return prev === "\n" || prev === "\r" || prev === "{" || prev === "}" || prev === ";" || prev === "," || prev === "/";
}

/**
 * Produces an offset-preserving virtual CSS document for `vscode-css-languageservice`.
 *
 * Invariants:
 * - `result.css.length === source.length`
 * - Every `\n` and `\r` remains at its exact original offset
 * - Native CSS syntax (selectors, properties, values, functions, at-rules,
 *   custom properties, native `&` nesting, pseudo-classes/elements) is preserved verbatim.
 */
export function maskGcssToCss(source: string): MaskedCssResult {
  const buf = Array.from(source);
  const maskedRanges: TextSpan[] = [];
  const { ignoredLines, expectedLines } = collectSuppressions(source);

  const maskRange = (start: number, end: number): void => {
    if (end > start) {
      fillSpaces(buf, start, end);
      maskedRanges.push({ start, end });
    }
  };

  // Track open `{` frames: "css" (keep `{` and `}`) vs "unwrapped" (mask matching `}`).
  const braceStack: Array<"css" | "unwrapped"> = [];
  // Track whether we are at statement/selector position vs declaration value position.
  let inValue = false;
  let parenDepth = 0;

  // Strip UTF-8 BOM without changing length.
  if (source.startsWith("\uFEFF")) {
    buf[0] = " ";
  }

  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i];

    // 1. Preserve quoted strings verbatim (except masking doesn't touch contents).
    if (ch === '"' || ch === "'") {
      i = skipString(source, i);
      continue;
    }

    // 2. Preserve unquoted url(...) verbatim so `//` inside https:// is never treated as a comment.
    if ((ch === "u" || ch === "U") && isUrlStart(source, i)) {
      i = readBalancedEnd(source, i + 3, "(", ")", false);
      continue;
    }

    // 3. GCSS single-line comment: // ...
    if (ch === "/" && source[i + 1] === "/") {
      const end = skipComment(source, i);
      fillSpaces(buf, i, end);
      i = end;
      continue;
    }

    // 4. GCSS multi-line comment: /$ ... $/
    if (ch === "/" && source[i + 1] === "$") {
      const end = skipComment(source, i);
      maskRange(i, end);
      i = end;
      continue;
    }

    // 5. Block comments: /** ... */ masked (GCSSDoc); /* ... */ and /*! ... */ preserved.
    if (ch === "/" && source[i + 1] === "*") {
      const end = skipComment(source, i);
      if (source[i + 2] === "*" && source[i + 3] !== "/") {
        fillSpaces(buf, i, end);
      }
      i = end;
      continue;
    }

    // 6. Track parens inside values / at-rule headers.
    if (ch === "(") {
      parenDepth++;
      i++;
      continue;
    }
    if (ch === ")") {
      if (parenDepth > 0) parenDepth--;
      i++;
      continue;
    }

    // 7. Compile-time nesting `^&` -> ` &` (preserves native nesting structure & exact length).
    if (ch === "^" && source[i + 1] === "&") {
      buf[i] = " ";
      buf[i + 1] = "&";
      maskedRanges.push({ start: i, end: i + 2 });
      i += 2;
      continue;
    }

    // 8. `%placeholder` selector -> `.placeholder` (1:1 length).
    if (ch === "%" && parenDepth === 0 && !inValue && isSelectorPlaceholderContext(source, i)) {
      buf[i] = ".";
      maskedRanges.push({ start: i, end: i + 1 });
      i++;
      continue;
    }

    // 9. Selector/text interpolation: #{$expr}, {$expr}, {? expr}
    if (
      (ch === "#" && source[i + 1] === "{") ||
      (ch === "{" && (source[i + 1] === "$" || source[i + 1] === "?"))
    ) {
      const openIdx = ch === "#" ? i + 1 : i;
      const end = readBalancedEnd(source, openIdx, "{", "}");
      // Distinguish block starting with a variable declaration `.a { $x: 1px; }` from `{$x}` interp!
      if (ch === "{" && source[i + 1] === "$") {
        let k = i + 2;
        while (k < n && isIdentChar(source[k])) k++;
        while (k < n && isSpace(source[k])) k++;
        if (source[k] === ":") {
          // Real CSS rule block whose first line is a GCSS variable declaration.
          braceStack.push("css");
          inValue = false;
          i++;
          continue;
        }
      }
      fillToken(buf, i, end, "a");
      maskedRanges.push({ start: i, end });
      i = end;
      continue;
    }

    // 10. `$enum` and variable declarations `$name: ...;`
    if (ch === "$" && parenDepth === 0 && !inValue) {
      let j = i + 1;
      while (j < n && isIdentChar(source[j])) j++;
      const varWord = source.slice(i, j);
      if (varWord === "$enum") {
        const end = findStmtEnd(source, j);
        maskRange(i, end);
        i = end;
        continue;
      }
      let k = j;
      while (k < n && isSpace(source[k])) k++;
      if (source[k] === ":") {
        const end = findStmtEnd(source, k + 1);
        maskRange(i, end);
        i = end;
        continue;
      }
      i = j;
      continue;
    }

    // 11. GCSS directives (leaving all native CSS at-rules untouched!).
    if (ch === "@" && parenDepth === 0) {
      let j = i + 1;
      while (j < n && isIdentChar(source[j])) j++;
      const dir = source.slice(i + 1, j).toLowerCase();

      if (dir === "function") {
        // Scan until '=>' (arrow function) or '{' (block function).
        let k = j;
        while (k < n && source[k] !== "{" && !(source[k] === "=" && source[k + 1] === ">")) {
          if (source[k] === '"' || source[k] === "'") {
            k = skipString(source, k);
            continue;
          }
          k++;
        }
        const end =
          source[k] === "{"
            ? readBalancedEnd(source, k, "{", "}")
            : findStmtEnd(source, k + 2);
        maskRange(i, end);
        i = end;
        continue;
      }

      if (dir === "public") {
        // Mask `@public` keyword only; the following declaration ($var / @mixin / @function) is handled next.
        maskRange(i, j);
        i = j;
        continue;
      }

      if (GCSS_STMT_DIRECTIVES.has(dir)) {
        const end = findStmtEnd(source, j);
        maskRange(i, end);
        i = end;
        continue;
      }

      if (GCSS_WRAPPER_DIRECTIVES.has(dir)) {
        // Scan to ';' (e.g. `@include foo();`) or '{' (block wrapper like `@if $c { ... }`).
        let k = j;
        let pDepth = 0;
        while (k < n) {
          const c = source[k];
          if (c === '"' || c === "'") {
            k = skipString(source, k);
            continue;
          }
          if (c === "/" && (source[k + 1] === "/" || source[k + 1] === "*" || source[k + 1] === "$")) {
            k = skipComment(source, k);
            continue;
          }
          if (c === "(") pDepth++;
          else if (c === ")" && pDepth > 0) pDepth--;
          else if (pDepth === 0 && (c === ";" || c === "{")) break;
          k++;
        }

        if (source[k] === "{") {
          // For `@each $k, $v in { a: 1, b: 2 } { ... }`, skip map/expression literals before the body `{`.
          if (dir === "each") {
            while (source[k] === "{") {
              const afterLit = readBalancedEnd(source, k, "{", "}");
              let next = afterLit;
              while (next < n && isSpace(source[next])) next++;
              if (source[next] === "{") {
                k = next;
              } else {
                break;
              }
            }
          }

          // Top-level `@mixin` bodies normally contain bare declarations (invalid outside a selector in CSS).
          // Mask the full block unless nested inside a CSS rule block.
          if (dir === "mixin" && braceStack.length === 0) {
            const end = readBalancedEnd(source, k, "{", "}");
            maskRange(i, end);
            i = end;
            continue;
          }

          // Unwrap block wrapper so inner CSS declarations/rules stay valid at exact offsets.
          maskRange(i, k + 1);
          braceStack.push("unwrapped");
          inValue = false;
          i = k + 1;
          continue;
        }
        const end = source[k] === ";" ? k + 1 : k;
        maskRange(i, end);
        i = end;
        continue;
      }

      // Native CSS at-rule (@media, @supports, @layer, @container, @starting-style, @scope, @property, etc.).
      i = j;
      continue;
    }

    // 12. CSS declaration value start (`:` inside a rule block, NOT pseudo-classes like `&:hover`).
    if (ch === ":" && parenDepth === 0 && braceStack.length > 0 && !inValue) {
      // Check if this looks like a declaration `prop: value;` vs a nested selector `a:hover {`.
      let scan = i + 1;
      let sParen = 0;
      let sBrace = 0;
      let term = "";
      while (scan < n) {
        const c = source[scan];
        if (c === '"' || c === "'") {
          scan = skipString(source, scan);
          continue;
        }
        if (c === "/" && (source[scan + 1] === "/" || source[scan + 1] === "*" || source[scan + 1] === "$")) {
          scan = skipComment(source, scan);
          continue;
        }
        if (c === "(") sParen++;
        else if (c === ")" && sParen > 0) sParen--;
        else if (c === "{") {
          if (sParen === 0) {
            term = "{";
            break;
          }
          sBrace++;
        } else if (c === "}") {
          if (sParen === 0 && sBrace === 0) {
            term = "}";
            break;
          }
          if (sBrace > 0) sBrace--;
        } else if (c === ";" && sParen === 0 && sBrace === 0) {
          term = ";";
          break;
        }
        scan++;
      }

      if (term === ";") {
        // Real property declaration value: inspect for GCSS-only expressions.
        const valStart = i + 1;
        const valEnd = scan;
        const valSlice = source.slice(valStart, valEnd);
        if (hasGcssValueSyntax(valSlice)) {
          // Preserve trailing `!important` if present so CSS keeps recognizing it.
          const impMatch = /\s*!important\s*$/i.exec(valSlice);
          const replaceEnd = impMatch ? valStart + impMatch.index : valEnd;
          fillCssValuePlaceholder(buf, valStart, replaceEnd);
          maskedRanges.push({ start: valStart, end: replaceEnd });
          i = valEnd + 1;
          continue;
        }
        inValue = true;
        i++;
        continue;
      }
      // Pseudo-class/pseudo-element selector (e.g. `&:hover {`, `a:is(.x) {`).
      i++;
      continue;
    }

    if (ch === ";" && parenDepth === 0) {
      inValue = false;
      i++;
      continue;
    }

    if (ch === "{") {
      braceStack.push("css");
      inValue = false;
      i++;
      continue;
    }

    if (ch === "}") {
      inValue = false;
      const frame = braceStack.pop();
      if (frame === "unwrapped") {
        maskRange(i, i + 1);
      }
      i++;
      continue;
    }

    i++;
  }

  return {
    css: buf.join(""),
    maskedRanges,
    ignoredLines,
    expectedLines,
  };
}
