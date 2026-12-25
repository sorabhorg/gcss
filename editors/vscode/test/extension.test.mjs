import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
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
const {
  DEFAULT_SETTINGS,
  getOutputFilePath,
  isGcssFile,
  isPartialFile,
  readGcssConfig,
  resolveEffectiveConfig,
  resolveLocalModulePath,
  writeGcssConfig,
} = require(path.join(extRoot, "dist", "core", "configManager.js"));
const {
  deriveDiagnosticHints,
  formatInlineDiagnosticMessage,
  formatPrettyDiagnostic,
  parseCompilerDiagnostics,
} = require(path.join(extRoot, "dist", "core", "diagnosticFormatter.js"));
const {
  defaultValueForType,
  extractModuleSymbols,
  getTypeBasedSuggestions,
  inferTypeForCssProperty,
} = require(path.join(extRoot, "dist", "core", "typeSuggestions.js"));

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

test("package.json configures Run split menu and auto save/compile/config settings", () => {
  const pkg = JSON.parse(readFileSync(path.join(extRoot, "package.json"), "utf8"));
  const runItems = pkg.contributes.menus["editor/title/run"];
  assert.ok(Array.isArray(runItems) && runItems.length >= 10, "expected full Run dropdown menu");
  assert.equal(runItems[0].command, "gcss.buildFile", "primary Run button action should build current file");
  for (const item of runItems) {
    assert.ok(item.when.includes(".gcss"), "Run menu item must apply to .gcss and _*.gcss tabs");
  }

  const allProps = Object.assign(
    {},
    ...pkg.contributes.configuration.map((section) => section.properties),
  );
  assert.equal(allProps["gcss.autoSave"].default, false);
  assert.equal(allProps["gcss.autoSaveDelay"].default, 500);
  assert.equal(allProps["gcss.autoCompile"].default, false);
  assert.equal(allProps["gcss.autoCompileDelay"].default, 300);
  assert.equal(allProps["gcss.outputDir"].default, "./dist");
  assert.equal(allProps["gcss.configPath"].default, "gcss.config.json");
  assert.equal(allProps["gcss.useConfigFile"].default, true);
  assert.ok("gcss.minify" in allProps);
  assert.ok("gcss.sourcemap" in allProps);
  assert.ok("gcss.include" in allProps);
  assert.ok("gcss.banner" in allProps);
  assert.ok("gcss.skipPartials" in allProps);
  assert.ok("gcss.syncConfigOnSettingsChange" in allProps);
});

test("configManager handles partials, entry files, ./dist default, and gcss.config.json", () => {
  assert.equal(isPartialFile("_tokens.gcss"), true);
  assert.equal(isPartialFile("src/components/_card.gcss"), true);
  assert.equal(isPartialFile("index.gcss"), false);
  assert.equal(isGcssFile("_tokens.gcss"), true);
  assert.equal(isGcssFile("index.gcss"), true);
  assert.equal(isGcssFile("styles.css"), false);

  const outPath = getOutputFilePath(
    path.join("/project", "src", "card.gcss"),
    "/project",
    "./dist",
  );
  assert.equal(outPath, path.resolve("/project", "dist", "src", "card.css"));

  const tmp = mkdtempSync(path.join(os.tmpdir(), "gcss-ext-test-"));
  try {
    const cfgPath = path.join(tmp, "gcss.config.json");
    // Without file, falls back to settings (default ./dist).
    const fallback = resolveEffectiveConfig(DEFAULT_SETTINGS, tmp);
    assert.equal(fallback.source, "settings");
    assert.equal(fallback.outDir, "./dist");

    writeGcssConfig(cfgPath, {
      include: ["./src/index.gcss"],
      outDir: "./build",
      minify: true,
      sourcemap: true,
      banner: "/* GCSS */",
    });

    const loaded = readGcssConfig(cfgPath);
    assert.deepEqual(loaded.include, ["./src/index.gcss"]);
    assert.equal(loaded.outDir, "./build");
    assert.equal(loaded.minify, true);
    assert.equal(loaded.sourcemap, true);
    assert.equal(loaded.banner, "/* GCSS */");

    const effective = resolveEffectiveConfig(DEFAULT_SETTINGS, tmp);
    assert.equal(effective.source, "config");
    assert.equal(effective.outDir, "./build");
    assert.equal(effective.minify, true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("diagnosticFormatter renders structured compiler diagnostics and parses CLI output", () => {
  const src = `/* Card styles */\n.card {\n  color: $missing;\n  padding: 16px;\n}\n`;
  const formatted = formatPrettyDiagnostic({
    severity: 1,
    code: "GCSS-EXISTING-CODE",
    message: 'Undefined variable "$missing"',
    filePath: "index.gcss",
    line: 2,
    character: 9,
    endCharacter: 17,
    sourceText: src,
  });

  assert.ok(formatted.includes('error[GCSS-EXISTING-CODE]: Undefined variable "$missing"'));
  assert.ok(formatted.includes("--> index.gcss:3:10"));
  assert.ok(formatted.includes("> 3 |   color: $missing;"));
  assert.ok(formatted.includes("^^^^^^^^"));
  assert.ok(formatted.includes("help: Define or import $missing before using it."));
  assert.ok(formatted.includes("note: Variable is not found in the current scope."));

  const hints = deriveDiagnosticHints('Undefined variable "$missing"', "GCSS-EXISTING-CODE");
  assert.equal(hints.kind, "undefined-variable");
  assert.equal(hints.symbol, "$missing");

  const inline = formatInlineDiagnosticMessage('Undefined variable "$missing"', "GCSS-EXISTING-CODE");
  assert.ok(inline.includes("help: Define or import $missing before using it."));
  assert.ok(inline.includes("note: Variable is not found in the current scope."));

  const parsed = parseCompilerDiagnostics(formatted);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].code, "GCSS-EXISTING-CODE");
  assert.equal(parsed[0].filePath, "index.gcss");
  assert.equal(parsed[0].line, 2);
  assert.equal(parsed[0].character, 9);
  assert.equal(parsed[0].help, "Define or import $missing before using it.");
  assert.equal(parsed[0].note, "Variable is not found in the current scope.");
});

test("typeSuggestions prioritizes matching GCSS types, aliases, enums, and modules", () => {
  const tokens = `@public $brand: Color = #2563eb;\n@public $gap: Length = 16px;\n@public @mixin pill() { border-radius: 999px; }\n`;
  const tokensSyms = extractModuleSymbols(tokens);
  assert.equal(tokensSyms.variables.length, 2);
  assert.equal(tokensSyms.variables[0].type, "Color");
  assert.equal(tokensSyms.variables[0].isPublic, true);

  const src = `@type Theme = "light" | "dark";\n$enum Size { sm: 4px, md: 8px };\n$accent: Color = \n$space: \n.card {\n  color: \n  padding: \n}\n@use "\n`;

  // 1. After `$accent: Color = ` -> $brand is boosted before $gap, plus Color snippets.
  const colorAssign = getTypeBasedSuggestions({
    source: src,
    line: 2,
    character: 17,
    importedSymbols: [tokensSyms],
  });
  const brandAssign = colorAssign.find((i) => i.label === "$brand");
  const gapAssign = colorAssign.find((i) => i.label === "$gap");
  assert.ok(brandAssign && gapAssign);
  assert.ok(brandAssign.sortText < gapAssign.sortText, "Color variable should sort before Length");

  // 2. After `$space: ` -> built-in types, @type alias, and $enum.
  const typeList = getTypeBasedSuggestions({ source: src, line: 3, character: 8 });
  assert.ok(typeList.some((i) => i.label === "Color"));
  assert.ok(typeList.some((i) => i.label === "Length"));
  assert.ok(typeList.some((i) => i.label === "Theme"));
  assert.ok(typeList.some((i) => i.label === "Size"));

  // 3. Inside `color: ` -> boosts $brand (Color).
  const propColor = getTypeBasedSuggestions({
    source: src,
    line: 5,
    character: 9,
    importedSymbols: [tokensSyms],
  });
  const brandProp = propColor.find((i) => i.label === "$brand");
  const gapProp = propColor.find((i) => i.label === "$gap");
  assert.ok(brandProp && brandProp.sortText.startsWith("0_"));
  assert.ok(gapProp && gapProp.sortText.startsWith("2_"));

  // 4. Inside `padding: ` -> boosts $gap (Length).
  const propPad = getTypeBasedSuggestions({
    source: src,
    line: 6,
    character: 11,
    importedSymbols: [tokensSyms],
  });
  const padGap = propPad.find((i) => i.label === "$gap");
  assert.ok(padGap && padGap.sortText.startsWith("0_"));

  // 5. Inside `@use "` -> native modules + local modules.
  const useMods = getTypeBasedSuggestions({
    source: src,
    line: 8,
    character: 6,
    localModules: ["./tokens"],
  });
  assert.ok(useMods.some((i) => i.label === "gcss:math"));
  assert.ok(useMods.some((i) => i.label === "./tokens"));

  assert.equal(inferTypeForCssProperty("background-color"), "Color");
  assert.equal(defaultValueForType("Color"), "#000000");
  assert.equal(defaultValueForType("Length"), "0px");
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

  assert.ok(masked.css.includes("url(https://example.com/bg.png)"));
  assert.ok(masked.css.includes('"http://example.com"'));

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

  const comp = getCssCompletions(mixed, 4, 5);
  assert.ok(
    comp.items.some((i) => i.label === "display"),
    "expected native CSS completion for 'display'",
  );

  const hov = getCssHover(mixed, 4, 4);
  assert.ok(hov, "expected native CSS hover for 'display'");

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

  assert.equal(merged.length, 1);
  assert.equal(merged[0].source, "gcss");
  assert.equal(merged[0].range.start.line, 5);
});

test("live @gcss/lsp WASM integration produces zero duplicates and accurate GCSS errors", async () => {
  const lsp = await loadGcssLsp(extRoot);
  assert.ok(lsp, "expected @gcss/lsp WASM to load in workspace");
  assert.match(lsp.version, /^\d+\.\d+\.\d+$/);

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

test("relative local modules resolve on disk and suppress false WASM module-not-found diagnostics", async () => {
  const gcsswindDir = path.resolve(extRoot, "..", "..", "examples", "gcsswind");
  const indexFile = path.join(gcsswindDir, "index.gcss");
  const utilitiesFile = path.join(gcsswindDir, "utilities.gcss");
  const modulesIndex = path.resolve(extRoot, "..", "..", "examples", "modules", "index.gcss");

  assert.equal(
    resolveLocalModulePath(indexFile, "./preflight"),
    path.join(gcsswindDir, "preflight.gcss"),
  );
  assert.equal(
    resolveLocalModulePath(utilitiesFile, "./theme"),
    path.join(gcsswindDir, "theme.gcss"),
  );
  assert.equal(
    resolveLocalModulePath(modulesIndex, "./tokens"),
    path.resolve(extRoot, "..", "..", "examples", "modules", "_tokens.gcss"),
  );
  assert.equal(resolveLocalModulePath(indexFile, "./does-not-exist"), undefined);

  // Wrong hint regression: module "./preflight" not found must NOT say "Import the required module with @use".
  const missingModHints = deriveDiagnosticHints('module "./preflight" not found', "GCSS-MODULE-001");
  assert.equal(missingModHints.kind, "missing-module");
  assert.equal(missingModHints.symbol, "./preflight");
  assert.ok(!missingModHints.help.includes("Import the required module with @use"));

  // Existing module errors from WASM LSP are filtered when the file exists on disk.
  const indexSrc = readFileSync(indexFile, "utf8");
  const indexCss = getCssDiagnostics(indexSrc, indexFile);
  const filteredIndex = mergeDiagnostics({
    gcssDiagnostics: [
      {
        range: { start: { line: 2, character: 0 }, end: { line: 2, character: 18 } },
        severity: 1,
        code: "GCSS-MODULE-001",
        source: "gcss",
        message: 'module "./preflight" not found',
      },
      {
        range: { start: { line: 3, character: 0 }, end: { line: 3, character: 18 } },
        severity: 1,
        code: "GCSS-MODULE-001",
        source: "gcss",
        message: 'module "./utilities" not found',
      },
      {
        range: { start: { line: 4, character: 0 }, end: { line: 4, character: 22 } },
        severity: 1,
        code: "GCSS-MODULE-001",
        source: "gcss",
        message: 'module "./does-not-exist" not found',
      },
    ],
    cssDiagnostics: indexCss.diagnostics,
    cssDocument: indexCss.document,
    maskedRanges: indexCss.masked.maskedRanges,
    ignoredLines: indexCss.masked.ignoredLines,
    expectedLines: indexCss.masked.expectedLines,
    resolveModule: (spec) => resolveLocalModulePath(indexFile, spec) !== undefined,
  });

  assert.equal(filteredIndex.length, 1);
  assert.equal(filteredIndex[0].message, 'module "./does-not-exist" not found');

  // Imported @public variables from ./theme are also recognized.
  const themeSrc = readFileSync(path.join(gcsswindDir, "theme.gcss"), "utf8");
  const themeSyms = extractModuleSymbols(themeSrc);
  const importedVars = new Set(themeSyms.variables.filter((v) => v.isPublic).map((v) => v.name));
  assert.ok(importedVars.has("$colors"), "expected @public $colors to be extracted from theme.gcss");

  const utilSrc = readFileSync(utilitiesFile, "utf8");
  const utilCss = getCssDiagnostics(utilSrc, utilitiesFile);
  const filteredUtil = mergeDiagnostics({
    gcssDiagnostics: [
      {
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 20 } },
        severity: 1,
        code: "GCSS-MODULE-001",
        source: "gcss",
        message: 'module "./theme" not found',
      },
      {
        range: { start: { line: 7, character: 35 }, end: { line: 7, character: 42 } },
        severity: 1,
        code: "GCSS-VAR-001",
        source: "gcss",
        message: 'Undefined variable "$colors"',
      },
    ],
    cssDiagnostics: utilCss.diagnostics,
    cssDocument: utilCss.document,
    maskedRanges: utilCss.masked.maskedRanges,
    ignoredLines: utilCss.masked.ignoredLines,
    expectedLines: utilCss.masked.expectedLines,
    resolveModule: (spec) => resolveLocalModulePath(utilitiesFile, spec) !== undefined,
    importedVariables: importedVars,
  });
  assert.deepEqual(
    filteredUtil.filter((d) => d.source === "gcss"),
    [],
  );
});
