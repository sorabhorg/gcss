import * as vscode from "vscode";
import {
  getCssColorPresentations,
  getCssColors,
  getCssCompletions,
  getCssDiagnostics,
  getCssHover,
} from "./cssService.js";
import { mergeDiagnostics } from "./diagnostics.js";
import { loadGcssLsp, type GcssLspClient } from "./lspBridge.js";

const GCSS_SELECTOR: vscode.DocumentSelector = { language: "gcss" };
const TRIGGER_CHARS = ["$", "@", "!", ".", ":", "{", "|", "\"", "'", "-", "(", "#"];

function toVscodeRange(r: { start: { line: number; character: number }; end: { line: number; character: number } }): vscode.Range {
  return new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);
}

function toVscodeSeverity(severity: number): vscode.DiagnosticSeverity {
  switch (severity) {
    case 1:
      return vscode.DiagnosticSeverity.Error;
    case 2:
      return vscode.DiagnosticSeverity.Warning;
    case 3:
      return vscode.DiagnosticSeverity.Information;
    case 4:
      return vscode.DiagnosticSeverity.Hint;
    default:
      return vscode.DiagnosticSeverity.Error;
  }
}

function mapLspCompletionKind(kind: number): vscode.CompletionItemKind {
  // LSP CompletionItemKind is 1-based; VS Code CompletionItemKind is 0-based.
  return Math.max(0, kind - 1) as vscode.CompletionItemKind;
}

function mapLspSymbolKind(kind: number): vscode.SymbolKind {
  return Math.max(0, kind - 1) as vscode.SymbolKind;
}

function formatHoverContents(contents: unknown): vscode.MarkdownString[] {
  if (!contents) return [];
  if (typeof contents === "string") return [new vscode.MarkdownString(contents)];
  if (Array.isArray(contents)) return contents.flatMap((c) => formatHoverContents(c));
  if (typeof contents === "object" && "value" in contents) {
    const obj = contents as { language?: string; value: string };
    const md = new vscode.MarkdownString();
    if (obj.language) {
      md.appendCodeblock(obj.value, obj.language);
    } else {
      md.appendMarkdown(obj.value);
    }
    return [md];
  }
  return [];
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel("GCSS");
  const diagnostics = vscode.languages.createDiagnosticCollection("gcss");
  context.subscriptions.push(output, diagnostics);

  let lsp: GcssLspClient | undefined;
  try {
    lsp = await loadGcssLsp(context.extensionPath);
    if (lsp) {
      output.appendLine(`GCSS LSP loaded (@gcss/lsp v${lsp.version})`);
    } else {
      output.appendLine("GCSS LSP WASM not found; native CSS language support remains active.");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    output.appendLine(`Failed to initialize @gcss/lsp: ${msg}`);
  }

  const refreshDiagnostics = (doc: vscode.TextDocument): void => {
    if (doc.languageId !== "gcss") return;

    const text = doc.getText();
    const uri = doc.uri.toString();
    const gcssDiags = lsp ? lsp.diagnostics(uri, text) : [];
    const cssResult = getCssDiagnostics(text, uri);

    const merged = mergeDiagnostics({
      gcssDiagnostics: gcssDiags,
      cssDiagnostics: cssResult.diagnostics,
      cssDocument: cssResult.document,
      maskedRanges: cssResult.masked.maskedRanges,
      ignoredLines: cssResult.masked.ignoredLines,
      expectedLines: cssResult.masked.expectedLines,
    });

    const vsDiags = merged.map((d) => {
      const vd = new vscode.Diagnostic(
        toVscodeRange(d.range),
        d.message,
        toVscodeSeverity(d.severity),
      );
      vd.source = d.source;
      if (d.code) vd.code = d.code;
      return vd;
    });

    diagnostics.set(doc.uri, vsDiags);
  };

  let timer: NodeJS.Timeout | undefined;
  const scheduleDiagnostics = (doc: vscode.TextDocument): void => {
    if (doc.languageId !== "gcss") return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      refreshDiagnostics(doc);
    }, 100);
  };

  for (const doc of vscode.workspace.textDocuments) {
    refreshDiagnostics(doc);
  }

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(refreshDiagnostics),
    vscode.workspace.onDidChangeTextDocument((e) => scheduleDiagnostics(e.document)),
    vscode.workspace.onDidSaveTextDocument(refreshDiagnostics),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (doc.languageId === "gcss") diagnostics.delete(doc.uri);
    }),
  );

  // Completions: merge @gcss/lsp + native CSS completions without duplicates.
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      GCSS_SELECTOR,
      {
        provideCompletionItems(doc, position) {
          const text = doc.getText();
          const uri = doc.uri.toString();
          const items: vscode.CompletionItem[] = [];
          const seen = new Set<string>();

          if (lsp) {
            for (const it of lsp.complete(uri, text, {
              line: position.line,
              character: position.character,
            })) {
              const key = it.label.toLowerCase();
              if (seen.has(key)) continue;
              seen.add(key);

              const item = new vscode.CompletionItem(it.label, mapLspCompletionKind(it.kind));
              if (it.detail) item.detail = it.detail;
              if (it.documentation?.value) {
                item.documentation = new vscode.MarkdownString(it.documentation.value);
              }
              if (it.filterText) item.filterText = it.filterText;
              if (it.insertText) item.insertText = it.insertText;
              if (it.textEdit) {
                item.range = toVscodeRange(it.textEdit.range);
                item.insertText = it.textEdit.newText;
              }
              if (it.additionalTextEdits && it.additionalTextEdits.length > 0) {
                item.additionalTextEdits = it.additionalTextEdits.map(
                  (e) => new vscode.TextEdit(toVscodeRange(e.range), e.newText),
                );
              }
              items.push(item);
            }
          }

          const cssList = getCssCompletions(text, position.line, position.character, uri);
          for (const it of cssList.items) {
            const key = it.label.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);

            const item = new vscode.CompletionItem(
              it.label,
              it.kind !== undefined ? mapLspCompletionKind(it.kind) : undefined,
            );
            if (it.detail) item.detail = it.detail;
            if (it.documentation) {
              const docText =
                typeof it.documentation === "string" ? it.documentation : it.documentation.value;
              item.documentation = new vscode.MarkdownString(docText);
            }
            if (it.sortText) item.sortText = it.sortText;
            if (it.filterText) item.filterText = it.filterText;
            if (it.textEdit && "range" in it.textEdit) {
              item.range = toVscodeRange(it.textEdit.range);
              item.insertText =
                it.insertTextFormat === 2
                  ? new vscode.SnippetString(it.textEdit.newText)
                  : it.textEdit.newText;
            } else if (it.insertText) {
              item.insertText =
                it.insertTextFormat === 2
                  ? new vscode.SnippetString(it.insertText)
                  : it.insertText;
            }
            items.push(item);
          }

          return items;
        },
      },
      ...TRIGGER_CHARS,
    ),
  );

  // Hover: prefer GCSS LSP for GCSS symbols/directives/stdlib, fall back to native CSS.
  context.subscriptions.push(
    vscode.languages.registerHoverProvider(GCSS_SELECTOR, {
      provideHover(doc, position) {
        const text = doc.getText();
        const uri = doc.uri.toString();

        if (lsp) {
          const gcssHover = lsp.hover(text, {
            line: position.line,
            character: position.character,
          });
          if (gcssHover?.contents?.value) {
            return new vscode.Hover(new vscode.MarkdownString(gcssHover.contents.value));
          }
        }

        const cssHover = getCssHover(text, position.line, position.character, uri);
        if (!cssHover) return undefined;
        const parts = formatHoverContents(cssHover.contents);
        if (parts.length === 0) return undefined;
        return new vscode.Hover(parts, cssHover.range ? toVscodeRange(cssHover.range) : undefined);
      },
    }),
  );

  // Color previews & color pickers: native CSS colors (hex, rgb, hsl, oklch, hwb, named) + GCSS LSP.
  context.subscriptions.push(
    vscode.languages.registerColorProvider(GCSS_SELECTOR, {
      provideDocumentColors(doc) {
        const text = doc.getText();
        const uri = doc.uri.toString();
        const out: vscode.ColorInformation[] = [];
        const seen = new Set<string>();

        for (const info of getCssColors(text, uri)) {
          const key = `${info.range.start.line}:${info.range.start.character}:${info.range.end.line}:${info.range.end.character}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(
            new vscode.ColorInformation(
              toVscodeRange(info.range),
              new vscode.Color(info.color.red, info.color.green, info.color.blue, info.color.alpha),
            ),
          );
        }

        if (lsp) {
          for (const info of lsp.colors(text)) {
            const key = `${info.range.start.line}:${info.range.start.character}:${info.range.end.line}:${info.range.end.character}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(
              new vscode.ColorInformation(
                toVscodeRange(info.range),
                new vscode.Color(info.color.red, info.color.green, info.color.blue, info.color.alpha),
              ),
            );
          }
        }

        return out;
      },

      provideColorPresentations(color, ctx) {
        const presentations = getCssColorPresentations(
          ctx.document.getText(),
          { red: color.red, green: color.green, blue: color.blue, alpha: color.alpha },
          {
            start: { line: ctx.range.start.line, character: ctx.range.start.character },
            end: { line: ctx.range.end.line, character: ctx.range.end.character },
          },
          ctx.document.uri.toString(),
        );
        return presentations.map((p) => new vscode.ColorPresentation(p.label));
      },
    }),
  );

  // Go to definition (GCSS LSP).
  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider(GCSS_SELECTOR, {
      provideDefinition(doc, position) {
        if (!lsp) return undefined;
        const loc = lsp.definition(doc.uri.toString(), doc.getText(), {
          line: position.line,
          character: position.character,
        });
        if (!loc) return undefined;
        return new vscode.Location(vscode.Uri.parse(loc.uri), toVscodeRange(loc.range));
      },
    }),
  );

  // Document outline symbols (GCSS LSP).
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(GCSS_SELECTOR, {
      provideDocumentSymbols(doc) {
        if (!lsp) return [];
        return lsp.symbols(doc.getText()).map(
          (s) =>
            new vscode.DocumentSymbol(
              s.name,
              s.detail ?? "",
              mapLspSymbolKind(s.kind),
              toVscodeRange(s.range),
              toVscodeRange(s.selectionRange),
            ),
        );
      },
    }),
  );

  // Document formatting (GCSS LSP).
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider(GCSS_SELECTOR, {
      provideDocumentFormattingEdits(doc) {
        if (!lsp) return [];
        return lsp
          .format(doc.getText())
          .map((e) => new vscode.TextEdit(toVscodeRange(e.range), e.newText));
      },
    }),
  );
}

export function deactivate(): void {
  // Subscriptions are disposed automatically by VS Code.
}
