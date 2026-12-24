import {
  getCSSLanguageService,
  type Color,
  type ColorInformation,
  type ColorPresentation,
  type CompletionList,
  type Diagnostic as CssDiagnostic,
  type Hover,
  type Range,
} from "vscode-css-languageservice";
import { TextDocument } from "vscode-languageserver-textdocument";
import { maskGcssToCss, type MaskedCssResult } from "./cssMask.js";

const cssLanguageService = getCSSLanguageService();

// Disable outdated dataset/style lint rules so modern native CSS features
// (@starting-style, @container, @layer, @scope, anchor positioning, oklch(),
// light-dark(), field-sizing, view-transition-*, native nesting, etc.)
// are never falsely rejected. Genuine CSS syntax errors stay active.
cssLanguageService.configure({
  validate: true,
  lint: {
    compatibleVendorPrefixes: "ignore",
    vendorPrefix: "ignore",
    duplicateProperties: "ignore",
    emptyRules: "ignore",
    importStatement: "ignore",
    boxModel: "ignore",
    universalSelector: "ignore",
    zeroUnits: "ignore",
    fontFaceProperties: "ignore",
    hexColorLength: "warning",
    argumentsInColorFunction: "ignore",
    unknownProperties: "ignore",
    ieHack: "ignore",
    unknownVendorSpecificProperties: "ignore",
    propertyIgnoredDueToDisplay: "ignore",
    important: "ignore",
    float: "ignore",
    idSelector: "ignore",
    unknownAtRules: "ignore",
    validProperties: [],
  },
});

export interface AnalyzedCssDocument {
  masked: MaskedCssResult;
  document: TextDocument;
  stylesheet: ReturnType<typeof cssLanguageService.parseStylesheet>;
}

export function analyzeCssDocument(
  source: string,
  uri = "untitled:document.gcss",
): AnalyzedCssDocument {
  const masked = maskGcssToCss(source);
  const document = TextDocument.create(uri, "css", 1, masked.css);
  const stylesheet = cssLanguageService.parseStylesheet(document);
  return { masked, document, stylesheet };
}

export function getCssDiagnostics(
  source: string,
  uri = "untitled:document.gcss",
): { diagnostics: CssDiagnostic[]; masked: MaskedCssResult; document: TextDocument } {
  const analyzed = analyzeCssDocument(source, uri);
  const diagnostics = cssLanguageService.doValidation(analyzed.document, analyzed.stylesheet);
  return {
    diagnostics,
    masked: analyzed.masked,
    document: analyzed.document,
  };
}

export function getCssCompletions(
  source: string,
  line: number,
  character: number,
  uri = "untitled:document.gcss",
): CompletionList {
  const analyzed = analyzeCssDocument(source, uri);
  return cssLanguageService.doComplete(
    analyzed.document,
    { line, character },
    analyzed.stylesheet,
  );
}

export function getCssHover(
  source: string,
  line: number,
  character: number,
  uri = "untitled:document.gcss",
): Hover | null {
  const analyzed = analyzeCssDocument(source, uri);
  return cssLanguageService.doHover(
    analyzed.document,
    { line, character },
    analyzed.stylesheet,
  );
}

export function getCssColors(
  source: string,
  uri = "untitled:document.gcss",
): ColorInformation[] {
  const analyzed = analyzeCssDocument(source, uri);
  return cssLanguageService.findDocumentColors(analyzed.document, analyzed.stylesheet);
}

export function getCssColorPresentations(
  source: string,
  color: Color,
  range: Range,
  uri = "untitled:document.gcss",
): ColorPresentation[] {
  const analyzed = analyzeCssDocument(source, uri);
  return cssLanguageService.getColorPresentations(
    analyzed.document,
    analyzed.stylesheet,
    color,
    range,
  );
}
