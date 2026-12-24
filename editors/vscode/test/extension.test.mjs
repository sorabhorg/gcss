import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extRoot = path.resolve(__dirname, "..");

const { maskGcssToCss } = require(path.join(extRoot, "dist", "core", "cssMask.js"));
const {
  getCssColors,
  getCssCompletions,
  getCssDiagnostics,
  getCssHover,
} = require(path.join(extRoot, "dist", "core", "cssService.js"));
const { mergeDiagnostics } = require(path.join(extRoot, "dist", "core", "diagnostics.js"));
const { loadGcssLsp } = require(path.join(extRoot, "dist", "core", "lspBridge.js"));

function assertOffsetInvariants(source, masked) {
  assert.equal(
    masked.length,
    source.length,
    "masked virtual CSS must preserve exact character length",
  );
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\n" || source[i] === "\r") {
      assert.equal(masked[i], source[i], `newline mismatch at offset ${i}`);
    }
  }
}

test("package.json keeps .css isolated and registers gcss grammar/injection", () => {
  const pkg = JSON.parse(readFileSync(path.join(extRoot, "package.json"), "utf8"));
  assert.deepEqual(pkg.contributes.languages[0].extensions, [".gcss"]);
  assert.equal(pkg.contributes.languages[0].id, "gcss");
  assert.equal(pkg.contributes.grammars.length, 2);
  assert.equal(pkg.contributes.grammars[0].scopeName, "source.gcss");
  assert.deepEqual(pkg.contributes.grammars[1].injectTo, ["source.gcss"]);

  const mainGrammar = JSON.parse(
    readFileSync(path.join(extRoot, "syntaxes", "gcss.tmLanguage.json"), "utf8"),
  );
  assert.ok(mainGrammar.patterns.some((p) => p.include === "source.css"));

  const injection = JSON.parse(
    readFileSync(path.join(extRoot, "syntaxes", "gcss.injection.tmLanguage.json"), "utf8"),
  );
  assert.ok(injection.injectionSelector.includes("source.gcss"));

  const directivesMatch = mainGrammar.repository["gcss-directives"].patterns[0].match;
  for (const dir of [
    "use", "export", "forward", "public", "type", "alias",
    "each", "if", "else", "match", "case", "default", "break", "continue",
    "function", "return", "mixin", "include", "content", "emit", "extend",
    "warn", "debug", "error", "assert",
  ]) {
    assert.ok(directivesMatch.includes(dir), `grammar missing directive @${dir}`);
  }
});

test("native modern CSS produces zero false diagnostics", () => {
  const modernCss = `
@charset "UTF-8";
@layer reset, base, components;
@import url(https://fonts.example.com/css?family=Inter);

@property --brand {
  syntax: "<color>";
  inherits: true;
  initial-value: #3b82f6;
}

@layer base {
  :root {
    --surface: light-dark(#ffffff, #0f172a);
    --accent: oklch(62% 0.21 255);
  }

  .card:has(> .header:is(h1, h2))::part(title) {
    color: color-mix(in oklch, var(--accent) 80%, white);
    background-color: var(--surface);
    padding: clamp(0.75rem, 2vw, 1.5rem);
    field-sizing: content;
    anchor-name: --card-anchor;
    view-transition-name: hero-card;
    interpolate-size: allow-keywords;

    &:hover {
      background-color: rgb(240 245 255 / 0.9);
    }

    @starting-style {
      opacity: 0;
    }

    @container (inline-size > 400px) {
      display: grid;
      grid-template-columns: 1fr 2fr;
    }
  }

  @scope (.card) to (.slot) {
    p:where(.muted) {
      color: hsl(215 16% 47%);
    }
  }
}

@keyframes fade-in {
  0% { opacity: 0; }
  100% { opacity: 1; }
}
`;
  const { diagnostics, masked } = getCssDiagnostics(modernCss);
  assertOffsetInvariants(modernCss, masked.css);
  assert.deepEqual(
    diagnostics,
    [],
    `unexpected false CSS diagnostics: ${JSON.stringify(diagnostics, null, 2)}`,
  );
});

test("genuine CSS syntax errors are detected at accurate locations", () => {
  const brokenUnclosed = `.card {\n  color: red;\n`;
  const r1 = getCssDiagnostics(brokenUnclosed);
  assert.ok(r1.diagnostics.length > 0, "expected error for unclosed brace");

  const brokenMissingColon = `.card {\n  color red;\n}\n`;
  const r2 = getCssDiagnostics(brokenMissingColon);
  assert.ok(r2.diagnostics.length > 0, "expected error for missing colon");
  assert.equal(r2.diagnostics[0].range.start.line, 1);

  const brokenMissingParen = `.card {\n  width: calc(100% - 10px;\n}\n`;
  const r3 = getCssDiagnostics(brokenMissingParen);
  assert.ok(r3.diagnostics.length > 0, "expected error for unclosed parenthesis");
  assert.equal(r3.diagnostics[0].range.start.line, 1);
});

test("GCSS-only syntax masks cleanly with zero false CSS diagnostics", () => {
  const gcssOnly = `// Source-only single-line comment
/$ Multi-line
   GCSS-only comment $/
/**
 * Doc comment for spacing helper.
 * @param $n multiplier
 */
@use "gcss:math";
@use { $brand, $palette.danger as danger } from "./tokens";
@export { primary };
@forward * from "./shared";
@type Theme = "light" | "dark" | "system";
@type User = { name: String, age: Number };
@type Opacity = range<0, 1>;
@alias space = &math.min;

$enum Size { sm: 4px, md: 8px, lg: 16px };
@public $primary: Color = #2563eb !default;
$theme: Theme = "dark";
$center: style = {
  display: flex;
  justify-content: center;
};

@function double($v: Number): Number => $v * 2;
@function spacing($n: Number): Length {
  @return math($n * 4px);
}

@mixin pill() {
  border-radius: 9999px;
}

@warn "sample warning";
@debug $primary;
@assert true, "always passes";

%btn-base {
  display: inline-flex;
  padding: 8px 16px;
}

.{$theme}-box {
  @extend %btn-base;
  @emit $center;
  @include pill();
  color: $primary;
  padding: 8px |> double();
  border-radius: $radius ?? 8px;
  background-color: $theme == "dark" ? #111827 : #ffffff;
  font-size: math(8px + 4px) !important;
  margin: $Size.md;
}

#{$theme}-header {
  position: sticky;
}

@each $key, $val in { a: 1, b: 2 } {
  .item-{$key} {
    order: $val;
  }
}

@if $theme == "dark" {
  body {
    color: white;
  }
} @else {
  body {
    color: black;
  }
}

.match-demo {
  @match $theme {
    @case "dark" { color: white; }
    @default { color: black; }
  }
}

.parent {
  padding: 16px;

  & .native-child {
    color: blue;
  }

  ^& .compiled-child {
    color: green;
  }

  ^&:hover {
    color: red;
  }
}
`;
  const { diagnostics, masked, document } = getCssDiagnostics(gcssOnly);
  assertOffsetInvariants(gcssOnly, masked.css);
  const merged = mergeDiagnostics({
    gcssDiagnostics: [],
    cssDiagnostics: diagnostics,
    cssDocument: document,
    maskedRanges: masked.maskedRanges,
    ignoredLines: masked.ignoredLines,
    expectedLines: masked.expectedLines,
  });
  assert.deepEqual(
    merged,
    [],
    `unexpected false diagnostics on GCSS syntax: ${JSON.stringify(merged, null, 2)}`,
  );
});

test("mixed native CSS + GCSS provides IntelliSense, hover, and color previews", () => {
  const mixed = `@use "gcss:math";
$brand: Color = #3b82f6;

.card {
  display: flex;
  background-color: #ef4444;
  color: rgb(59, 130, 246);
  padding: math(4px * 2);

  &:hover {
    opacity: 0.9;
  }

  ^&--primary {
    border-color: $brand;
  }
}

@if $dark {
  .card {
    background: url(https://example.com/bg.png);
    content: "http://example.com";
  }
}
`;
  const masked = maskGcssToCss(mixed);
  assertOffsetInvariants(mixed, masked.css);

  // URL with // must not be masked as a comment.
  assert.ok(masked.css.includes("url(https://example.com/bg.png)"));
  assert.ok(masked.css.includes('"http://example.com"'));

  // Zero merged false CSS errors.
  const cssRes = getCssDiagnostics(mixed);
  const merged = mergeDiagnostics({
    gcssDiagnostics: [],
    cssDiagnostics: cssRes.diagnostics,
    cssDocument: cssRes.document,
    maskedRanges: cssRes.masked.maskedRanges,
    ignoredLines: cssRes.masked.ignoredLines,
    expectedLines: cssRes.masked.expectedLines,
  });
  assert.deepEqual(merged, []);

  // CSS completions inside .card block (line 4: `  display: flex;`).
  const comp = getCssCompletions(mixed, 4, 5);
  assert.ok(
    comp.items.some((i) => i.label === "display"),
    "expected native CSS completion for 'display'",
  );

  // CSS hover on `display` (line 4, char 4).
  const hov = getCssHover(mixed, 4, 4);
  assert.ok(hov, "expected native CSS hover for 'display'");

  // Color previews on hex (#ef4444) and rgb(...).
  const cols = getCssColors(mixed);
  assert.ok(cols.length >= 2, `expected >= 2 CSS color previews, got ${cols.length}`);
  assert.ok(cols.some((c) => c.range.start.line === 5));
  assert.ok(cols.some((c) => c.range.start.line === 6));
});

test("diagnostic deduplication favors GCSS LSP and respects ignore pragmas", () => {
  const src = `// @gcss-ignore
.ignored {
  color red;
}
.real-err {
  color blue;
}
`;
  const cssRes = getCssDiagnostics(src);
  const merged = mergeDiagnostics({
    gcssDiagnostics: [
      {
        range: { start: { line: 5, character: 2 }, end: { line: 5, character: 7 } },
        severity: 1,
        code: "GCSS-SYNTAX-001",
        source: "gcss",
        message: "GCSS syntax error",
      },
    ],
    cssDiagnostics: cssRes.diagnostics,
    cssDocument: cssRes.document,
    maskedRanges: cssRes.masked.maskedRanges,
    ignoredLines: cssRes.masked.ignoredLines,
    expectedLines: cssRes.masked.expectedLines,
  });

  // Ignored block produces zero diagnostics; line 5 keeps GCSS diagnostic only (no duplicate CSS error).
  assert.equal(merged.length, 1);
  assert.equal(merged[0].source, "gcss");
  assert.equal(merged[0].range.start.line, 5);
});

test("live @gcss/lsp WASM integration produces zero duplicates and accurate GCSS errors", async () => {
  const lsp = await loadGcssLsp(extRoot);
  assert.ok(lsp, "expected @gcss/lsp WASM to load in workspace");
  assert.match(lsp.version, /^\d+\.\d+\.\d+$/);

  // 1. Valid mixed native CSS + GCSS -> zero diagnostics.
  const validMixed = `@use "gcss:math";
$brand: Color = #3b82f6;

.card {
  display: flex;
  color: $brand;
  padding: math(4px * 2);

  &:hover {
    background-color: color-mix(in oklch, #3b82f6 80%, white);
  }

  ^&--primary {
    border: 1px solid $brand;
  }
}
`;
  const validCss = getCssDiagnostics(validMixed, "file:///valid.gcss");
  const validMerged = mergeDiagnostics({
    gcssDiagnostics: lsp.diagnostics("file:///valid.gcss", validMixed),
    cssDiagnostics: validCss.diagnostics,
    cssDocument: validCss.document,
    maskedRanges: validCss.masked.maskedRanges,
    ignoredLines: validCss.masked.ignoredLines,
    expectedLines: validCss.masked.expectedLines,
  });
  assert.deepEqual(validMerged, []);

  // 2. Missing native import -> GCSS-MODULE-001, no duplicate CSS error.
  const missingImport = `.box {\n  padding: math(4px * 2);\n}\n`;
  const miCss = getCssDiagnostics(missingImport, "file:///missing.gcss");
  const miMerged = mergeDiagnostics({
    gcssDiagnostics: lsp.diagnostics("file:///missing.gcss", missingImport),
    cssDiagnostics: miCss.diagnostics,
    cssDocument: miCss.document,
    maskedRanges: miCss.masked.maskedRanges,
    ignoredLines: miCss.masked.ignoredLines,
    expectedLines: miCss.masked.expectedLines,
  });
  assert.equal(miMerged.length, 1);
  assert.equal(miMerged[0].code, "GCSS-MODULE-001");
  assert.equal(miMerged[0].source, "gcss");

  // 3. Invalid .#{$name} selector -> GCSS-SELECTOR-001, no duplicate CSS error.
  const badSel = `$name: "btn";\n.#{$name} {\n  color: red;\n}\n`;
  const bsCss = getCssDiagnostics(badSel, "file:///badsel.gcss");
  const bsMerged = mergeDiagnostics({
    gcssDiagnostics: lsp.diagnostics("file:///badsel.gcss", badSel),
    cssDiagnostics: bsCss.diagnostics,
    cssDocument: bsCss.document,
    maskedRanges: bsCss.masked.maskedRanges,
    ignoredLines: bsCss.masked.ignoredLines,
    expectedLines: bsCss.masked.expectedLines,
  });
  assert.equal(bsMerged.length, 1);
  assert.equal(bsMerged[0].code, "GCSS-SELECTOR-001");
  assert.equal(bsMerged[0].source, "gcss");

  // 4. Auto-import completion works via @gcss/lsp.
  const items = lsp.complete("file:///a.gcss", ".a { padding: math.; }", {
    line: 0,
    character: 19,
  });
  assert.ok(items.length > 0);
  assert.ok(
    items[0].additionalTextEdits?.some((e) => e.newText.includes("gcss:math")),
    "expected auto-import edit for gcss:math",
  );
});
