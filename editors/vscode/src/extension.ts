import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { resolveCompilerCommand, runCompiler } from "./compiler.js";
import {
  configFromSettings,
  DEFAULT_SETTINGS,
  findGcssConfigPath,
  getOutputFilePath,
  isGcssFile,
  isPartialFile,
  readGcssConfig,
  resolveEffectiveConfig,
  resolveLocalModulePath,
  writeGcssConfig,
  type GcssExtensionSettings,
} from "./configManager.js";
import {
  getCssColorPresentations,
  getCssColors,
  getCssCompletions,
  getCssDiagnostics,
  getCssHover,
} from "./cssService.js";
import {
  deriveDiagnosticHints,
  formatInlineDiagnosticMessage,
  formatPrettyDiagnostic,
  parseCompilerDiagnostics,
  stripAnsi,
} from "./diagnosticFormatter.js";
import { mergeDiagnostics } from "./diagnostics.js";
import { loadGcssLsp, type GcssLspClient } from "./lspBridge.js";
import {
  defaultValueForType,
  extractModuleSymbols,
  getTypeBasedSuggestions,
  inferTypeForCssProperty,
  type ModuleSymbolTable,
} from "./typeSuggestions.js";

const GCSS_SELECTOR: vscode.DocumentSelector = { language: "gcss" };
const TRIGGER_CHARS = ["$", "@", "!", ".", ":", "{", "|", "\"", "'", "-", "(", "#", "=", "/"];

function toVscodeRange(r: {
  start: { line: number; character: number };
  end: { line: number; character: number };
}): vscode.Range {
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

function fromVscodeSeverity(severity: vscode.DiagnosticSeverity): number {
  switch (severity) {
    case vscode.DiagnosticSeverity.Error:
      return 1;
    case vscode.DiagnosticSeverity.Warning:
      return 2;
    case vscode.DiagnosticSeverity.Information:
      return 3;
    case vscode.DiagnosticSeverity.Hint:
      return 4;
  }
}

function mapLspCompletionKind(kind: number): vscode.CompletionItemKind {
  return Math.max(0, kind - 1) as vscode.CompletionItemKind;
}

function mapTypeSuggestionKind(kind: string): vscode.CompletionItemKind {
  switch (kind) {
    case "type":
      return vscode.CompletionItemKind.TypeParameter;
    case "variable":
      return vscode.CompletionItemKind.Variable;
    case "value":
      return vscode.CompletionItemKind.Value;
    case "mixin":
      return vscode.CompletionItemKind.Method;
    case "function":
      return vscode.CompletionItemKind.Function;
    case "enum":
      return vscode.CompletionItemKind.Enum;
    case "module":
      return vscode.CompletionItemKind.Module;
    case "snippet":
      return vscode.CompletionItemKind.Snippet;
    default:
      return vscode.CompletionItemKind.Text;
  }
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

function getWorkspaceRoot(uri?: vscode.Uri): string {
  if (uri) {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (folder) return folder.uri.fsPath;
    if (uri.scheme === "file") return path.dirname(uri.fsPath);
  }
  const first = vscode.workspace.workspaceFolders?.[0];
  return first ? first.uri.fsPath : process.cwd();
}

function getSettings(scope?: vscode.Uri): GcssExtensionSettings {
  const cfg = vscode.workspace.getConfiguration("gcss", scope);
  return {
    autoSave: cfg.get<boolean>("autoSave", DEFAULT_SETTINGS.autoSave),
    autoSaveDelay: Math.max(100, cfg.get<number>("autoSaveDelay", DEFAULT_SETTINGS.autoSaveDelay)),
    autoCompile: cfg.get<boolean>("autoCompile", DEFAULT_SETTINGS.autoCompile),
    autoCompileDelay: Math.max(0, cfg.get<number>("autoCompileDelay", DEFAULT_SETTINGS.autoCompileDelay)),
    configPath: cfg.get<string>("configPath", DEFAULT_SETTINGS.configPath) || "gcss.config.json",
    useConfigFile: cfg.get<boolean>("useConfigFile", DEFAULT_SETTINGS.useConfigFile),
    outputDir: cfg.get<string>("outputDir", DEFAULT_SETTINGS.outputDir) || "./dist",
    include: cfg.get<string[]>("include", DEFAULT_SETTINGS.include),
    minify: cfg.get<boolean>("minify", DEFAULT_SETTINGS.minify),
    sourcemap: cfg.get<boolean>("sourcemap", DEFAULT_SETTINGS.sourcemap),
    banner: cfg.get<string>("banner", DEFAULT_SETTINGS.banner),
    skipPartials: cfg.get<boolean>("skipPartials", DEFAULT_SETTINGS.skipPartials),
    syncConfigOnSettingsChange: cfg.get<boolean>(
      "syncConfigOnSettingsChange",
      DEFAULT_SETTINGS.syncConfigOnSettingsChange,
    ),
    showOutputOnError: cfg.get<boolean>("showOutputOnError", DEFAULT_SETTINGS.showOutputOnError),
  };
}

function toImportSpecifier(fromFile: string, targetFile: string): string {
  const fromDir = path.dirname(fromFile);
  let rel = path.relative(fromDir, targetFile).replace(/\\/g, "/");
  const dir = path.posix.dirname(rel);
  let base = path.posix.basename(rel).replace(/\.gcss$/i, "");
  if (base.startsWith("_")) {
    base = base.slice(1);
  }
  rel = dir === "." ? `./${base}` : `${dir}/${base}`;
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

function collectImportedPublicNames(
  fromFile: string,
  source: string,
): { importedVariables: Set<string>; importedMixins: Set<string> } {
  const importedVariables = new Set<string>();
  const importedMixins = new Set<string>();
  const visited = new Set<string>();

  const loadExported = (filePath: string): ModuleSymbolTable => {
    const empty: ModuleSymbolTable = {
      variables: [],
      types: [],
      enums: [],
      mixins: [],
      functions: [],
    };
    if (visited.has(filePath)) return empty;
    visited.add(filePath);

    let text: string;
    try {
      text = readFileSync(filePath, "utf8");
    } catch {
      return empty;
    }

    const table = extractModuleSymbols(text);
    const forwardRe = /@forward\s+(?:(?:\{[^}]*\}|\*)\s+from\s+)?["']([^"']+)["']/g;
    for (const match of text.matchAll(forwardRe)) {
      const spec = match[1];
      if (!spec || spec.startsWith("gcss:")) continue;
      const target = resolveLocalModulePath(filePath, spec);
      if (!target) continue;
      const fwd = loadExported(target);
      table.variables.push(...fwd.variables.filter((v) => v.isPublic));
      table.mixins.push(...fwd.mixins.filter((m) => m.isPublic));
    }
    return table;
  };

  // 1. Wildcard imports: @use * from "./theme";
  const wildcardRe = /@use\s+\*\s+from\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(wildcardRe)) {
    const spec = match[1];
    if (!spec || spec.startsWith("gcss:")) continue;
    const resolved = resolveLocalModulePath(fromFile, spec);
    if (!resolved) continue;
    const table = loadExported(resolved);
    for (const v of table.variables) {
      if (v.isPublic) importedVariables.add(v.name);
    }
    for (const m of table.mixins) {
      if (m.isPublic) importedMixins.add(m.name);
    }
  }

  // 2. Named imports: @use { $brand, $palette.danger as danger, pill } from "./tokens";
  const namedRe = /@use\s+\{([^}]*)\}\s+from\s+["']([^"']+)["']/g;
  for (const match of source.matchAll(namedRe)) {
    const specList = match[1];
    const spec = match[2];
    if (!spec || spec.startsWith("gcss:")) continue;
    const resolved = resolveLocalModulePath(fromFile, spec);
    if (!resolved) continue;
    for (const rawItem of specList.split(",")) {
      const item = rawItem.trim();
      if (!item) continue;
      const asMatch = /^([^\s]+)\s+as\s+([A-Za-z_][A-Za-z0-9_-]*)$/.exec(item);
      if (asMatch) {
        const original = asMatch[1];
        const alias = asMatch[2];
        if (original.startsWith("$")) importedVariables.add(`$${alias}`);
        else importedMixins.add(alias);
      } else if (item.startsWith("$")) {
        const base = item.includes(".") ? `$${item.split(".").pop()}` : item;
        importedVariables.add(base);
      } else {
        importedMixins.add(item);
      }
    }
  }

  return { importedVariables, importedMixins };
}

function findLocalGcssFiles(dir: string, excludeFile: string, maxFiles = 60): string[] {
  const out: string[] = [];
  const skipDirs = new Set(["node_modules", ".git", "dist", "out", "bin"]);

  const walk = (current: string, depth: number): void => {
    if (depth > 3 || out.length >= maxFiles || !existsSync(current)) return;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= maxFiles) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) walk(full, depth + 1);
      } else if (entry.isFile() && isGcssFile(entry.name) && full !== excludeFile) {
        out.push(full);
      }
    }
  };

  walk(dir, 0);
  return out;
}

function loadImportedModuleSymbols(doc: vscode.TextDocument): {
  importedSymbols: ModuleSymbolTable[];
  localModules: string[];
} {
  const importedSymbols: ModuleSymbolTable[] = [];
  const localModules: string[] = [];
  if (doc.uri.scheme !== "file") return { importedSymbols, localModules };

  const currentFile = doc.uri.fsPath;
  const text = doc.getText();
  const useRe = /@(?:use|forward)\s+(?:(?:\{[^}]*\}|\*)\s+from\s+)?["']([^"']+)["']/g;
  for (const match of text.matchAll(useRe)) {
    const spec = match[1];
    if (!spec || spec.startsWith("gcss:")) continue;
    const resolved = resolveLocalModulePath(currentFile, spec);
    if (resolved && existsSync(resolved)) {
      try {
        importedSymbols.push(extractModuleSymbols(readFileSync(resolved, "utf8")));
      } catch {
        // Ignore unreadable files during completion.
      }
    }
  }

  for (const file of findLocalGcssFiles(path.dirname(currentFile), currentFile, 40)) {
    localModules.push(toImportSpecifier(currentFile, file));
  }

  return { importedSymbols, localModules };
}

function findInsertLineForDeclaration(doc: vscode.TextDocument): number {
  let insertLine = 0;
  for (let i = 0; i < doc.lineCount; i++) {
    const trimmed = doc.lineAt(i).text.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("@use") || trimmed.startsWith("@forward") || trimmed.startsWith("@layer")) {
      insertLine = i + 1;
      continue;
    }
    break;
  }
  return insertLine;
}

function inferPropertyFromLine(lineText: string): string | undefined {
  const m = /^\s*([a-z-]+)\s*:/i.exec(lineText);
  return m && !m[1].startsWith("$") ? m[1] : undefined;
}

function buildDisplayPath(filePath: string, workspaceRoot: string): string {
  const rel = path.relative(workspaceRoot, filePath).replace(/\\/g, "/");
  return rel && !rel.startsWith("..") ? rel : path.basename(filePath);
}

function findModuleExportsForSymbol(
  currentFile: string,
  workspaceRoot: string,
  symbol: string,
  kind: "variable" | "mixin",
): Array<{ filePath: string; specifier: string }> {
  const matches: Array<{ filePath: string; specifier: string }> = [];
  const searchDirs = Array.from(new Set([path.dirname(currentFile), workspaceRoot]));
  const visited = new Set<string>();

  for (const dir of searchDirs) {
    for (const filePath of findLocalGcssFiles(dir, currentFile, 80)) {
      if (visited.has(filePath)) continue;
      visited.add(filePath);
      try {
        const syms = extractModuleSymbols(readFileSync(filePath, "utf8"));
        const found =
          kind === "variable"
            ? syms.variables.some((v) => v.name === symbol && v.isPublic)
            : syms.mixins.some((m) => m.name === symbol && m.isPublic);
        if (found) {
          matches.push({
            filePath,
            specifier: toImportSpecifier(currentFile, filePath),
          });
        }
      } catch {
        // Ignore unreadable files.
      }
    }
  }

  return matches;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel("GCSS");
  const diagnostics = vscode.languages.createDiagnosticCollection("gcss");
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = "gcss.openSettings";
  context.subscriptions.push(output, diagnostics, statusBar);

  let watchTerminal: vscode.Terminal | undefined;
  let isWatching = false;
  let isBuilding = false;
  const autoSaveTimers = new Map<string, NodeJS.Timeout>();
  const autoCompileTimers = new Map<string, NodeJS.Timeout>();
  const diagTimers = new Map<string, NodeJS.Timeout>();

  const updateStatusBar = (doc?: vscode.TextDocument): void => {
    const active = doc ?? vscode.window.activeTextEditor?.document;
    if (!active || active.languageId !== "gcss") {
      statusBar.hide();
      return;
    }
    const settings = getSettings(active.uri);
    const flags: string[] = [];
    if (isBuilding) flags.push("$(loading~spin) Building");
    else if (isWatching) flags.push("$(eye) Watching");
    else flags.push("GCSS");
    if (settings.autoCompile) flags.push("Auto");
    if (isPartialFile(active.fileName)) flags.push("Partial");
    statusBar.text = flags.join(" · ");
    statusBar.tooltip = `GCSS (${settings.outputDir}) — Click to open settings`;
    statusBar.show();
  };

  let lsp: GcssLspClient | undefined;
  try {
    lsp = await loadGcssLsp(context.extensionPath);
    if (lsp) {
      output.appendLine(`GCSS LSP loaded (v${lsp.version})`);
    } else {
      output.appendLine("GCSS LSP not found; native CSS support remains active.");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    output.appendLine(`Failed to initialize GCSS LSP: ${msg}`);
  }

  const refreshDiagnostics = (doc: vscode.TextDocument): void => {
    if (doc.languageId !== "gcss") return;

    const text = doc.getText();
    const uri = doc.uri.toString();
    const gcssDiags = lsp ? lsp.diagnostics(uri, text) : [];
    const cssResult = getCssDiagnostics(text, uri);

    const resolveModule =
      doc.uri.scheme === "file"
        ? (specifier: string) => resolveLocalModulePath(doc.uri.fsPath, specifier) !== undefined
        : undefined;
    const importedNames =
      doc.uri.scheme === "file"
        ? collectImportedPublicNames(doc.uri.fsPath, text)
        : undefined;

    const merged = mergeDiagnostics({
      gcssDiagnostics: gcssDiags,
      cssDiagnostics: cssResult.diagnostics,
      cssDocument: cssResult.document,
      maskedRanges: cssResult.masked.maskedRanges,
      ignoredLines: cssResult.masked.ignoredLines,
      expectedLines: cssResult.masked.expectedLines,
      resolveModule,
      importedVariables: importedNames?.importedVariables,
      importedMixins: importedNames?.importedMixins,
    });

    const vsDiags = merged.map((d) => {
      const formattedMessage =
        d.source === "gcss"
          ? formatInlineDiagnosticMessage(d.message, d.code)
          : d.message;
      const vd = new vscode.Diagnostic(
        toVscodeRange(d.range),
        formattedMessage,
        toVscodeSeverity(d.severity),
      );
      vd.source = d.source;
      if (d.code) vd.code = d.code;
      return vd;
    });

    diagnostics.set(doc.uri, vsDiags);
  };

  const logFormattedDiagnostics = (
    title: string,
    items: Array<{
      severity: number;
      code?: string;
      message: string;
      filePath?: string;
      line: number;
      character: number;
      endCharacter?: number;
      sourceText?: string;
      help?: string;
      note?: string;
    }>,
    reveal: boolean,
  ): void => {
    output.appendLine(`\n--- ${title} ---`);
    if (items.length === 0) {
      output.appendLine("No diagnostics.");
    } else {
      for (const item of items) {
        output.appendLine(formatPrettyDiagnostic(item));
        output.appendLine("");
      }
    }
    if (reveal) {
      output.show(true);
    }
  };

  const scheduleDiagnostics = (doc: vscode.TextDocument): void => {
    if (doc.languageId !== "gcss") return;
    const key = doc.uri.toString();
    const existing = diagTimers.get(key);
    if (existing) clearTimeout(existing);
    diagTimers.set(
      key,
      setTimeout(() => {
        diagTimers.delete(key);
        refreshDiagnostics(doc);
      }, 100),
    );
  };

  const scheduleAutoSave = (doc: vscode.TextDocument): void => {
    if (doc.languageId !== "gcss" || doc.uri.scheme !== "file" || !doc.isDirty) return;
    const settings = getSettings(doc.uri);
    if (!settings.autoSave) return;

    const key = doc.uri.toString();
    const existing = autoSaveTimers.get(key);
    if (existing) clearTimeout(existing);
    autoSaveTimers.set(
      key,
      setTimeout(() => {
        autoSaveTimers.delete(key);
        if (doc.isDirty) {
          void doc.save();
        }
      }, settings.autoSaveDelay),
    );
  };

  const printCliFailure = (
    title: string,
    rawOutput: string,
    fallbackFile: string,
    workspaceRoot: string,
    showOutput: boolean,
  ): void => {
    const parsed = parseCompilerDiagnostics(rawOutput, fallbackFile);
    if (parsed.length > 0) {
      logFormattedDiagnostics(
        title,
        parsed.map((d) => {
          const absFile = d.filePath
            ? path.isAbsolute(d.filePath)
              ? d.filePath
              : path.resolve(workspaceRoot, d.filePath)
            : fallbackFile;
          let sourceText: string | undefined;
          if (absFile && existsSync(absFile)) {
            try {
              sourceText = readFileSync(absFile, "utf8");
            } catch {
              sourceText = undefined;
            }
          }
          return {
            severity: d.severity,
            code: d.code,
            message: d.message,
            filePath: absFile ? buildDisplayPath(absFile, workspaceRoot) : d.filePath,
            line: d.line,
            character: d.character,
            sourceText,
            help: d.help,
            note: d.note,
          };
        }),
        showOutput,
      );
      return;
    }

    output.appendLine(`\n--- ${title} ---`);
    output.appendLine(stripAnsi(rawOutput).trim() || "Build failed with no output.");
    if (showOutput) output.show(true);
  };

  const buildProject = async (anchorUri?: vscode.Uri, quiet = false): Promise<void> => {
    const workspaceRoot = getWorkspaceRoot(anchorUri);
    const settings = getSettings(anchorUri);
    const fileDir = anchorUri?.scheme === "file" ? path.dirname(anchorUri.fsPath) : workspaceRoot;
    const effective = resolveEffectiveConfig(settings, workspaceRoot, fileDir);
    const resolved = resolveCompilerCommand(context.extensionPath, workspaceRoot);

    isBuilding = true;
    updateStatusBar();
    try {
      let args: string[];
      let cwd = workspaceRoot;
      if (effective.source === "config" && effective.configFilePath) {
        cwd = path.dirname(effective.configFilePath);
        args = ["build", "--config", effective.configFilePath];
      } else {
        const firstEntry = effective.include[0] ?? "./**/*.gcss";
        args = [];
        if (effective.minify) args.push("-m");
        if (effective.sourcemap) args.push("--sourcemap");
        if (effective.banner) args.push("--banner", effective.banner);
        args.push("-o", effective.outDir, firstEntry);
      }

      const res = await runCompiler(resolved, args, cwd);
      if (res.exitCode === 0) {
        const msg =
          effective.source === "config" && effective.configFilePath
            ? `GCSS build succeeded (${path.basename(effective.configFilePath)}, ${res.durationMs}ms)`
            : `GCSS build succeeded -> ${effective.outDir} (${res.durationMs}ms)`;
        output.appendLine(msg);
        if (res.stdout.trim()) output.appendLine(stripAnsi(res.stdout).trim());
        if (!quiet) void vscode.window.setStatusBarMessage(msg, 3500);
      } else {
        const rawErr = [res.stderr, res.stdout].filter(Boolean).join("\n");
        printCliFailure(
          "Compiler diagnostics",
          rawErr,
          effective.configFilePath ?? workspaceRoot,
          workspaceRoot,
          settings.showOutputOnError,
        );
        void vscode.window.showErrorMessage("GCSS build failed. See the GCSS output panel for details.");
      }
    } finally {
      isBuilding = false;
      updateStatusBar();
    }
  };

  const buildFile = async (
    targetUri?: vscode.Uri,
    options: { quiet?: boolean; forceDirect?: boolean } = {},
  ): Promise<void> => {
    const uri = targetUri ?? vscode.window.activeTextEditor?.document.uri;
    if (!uri || uri.scheme !== "file" || !isGcssFile(uri.fsPath)) {
      void vscode.window.showWarningMessage("Open a .gcss or _*.gcss file to build.");
      return;
    }

    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    if (doc?.isDirty) {
      await doc.save();
    }

    const filePath = uri.fsPath;
    const workspaceRoot = getWorkspaceRoot(uri);
    const settings = getSettings(uri);
    const effective = resolveEffectiveConfig(settings, workspaceRoot, path.dirname(filePath));

    // Partials (`_<fileName>.gcss`) normally feed entry files through gcss.config.json.
    if (isPartialFile(filePath) && settings.skipPartials && !options.forceDirect) {
      if (effective.configFilePath) {
        output.appendLine(
          `Partial ${path.basename(filePath)} changed — rebuilding via ${path.basename(effective.configFilePath)}.`,
        );
        await buildProject(uri, options.quiet);
        return;
      }
      const msg = `${path.basename(filePath)} is a partial file. Set "gcss.skipPartials": false or create gcss.config.json to emit CSS.`;
      output.appendLine(msg);
      if (!options.quiet) void vscode.window.setStatusBarMessage(msg, 4000);
      return;
    }

    const baseDir = effective.configFilePath
      ? path.dirname(effective.configFilePath)
      : path.dirname(filePath);
    const outFile = getOutputFilePath(filePath, baseDir, effective.outDir);
    const resolved = resolveCompilerCommand(context.extensionPath, workspaceRoot);

    const args: string[] = [];
    if (effective.minify) args.push("-m");
    if (effective.sourcemap) args.push("--sourcemap");
    if (effective.banner) args.push("--banner", effective.banner);
    args.push("-o", outFile, filePath);

    isBuilding = true;
    updateStatusBar();
    try {
      const res = await runCompiler(resolved, args, baseDir);
      if (res.exitCode === 0) {
        const displayOut = buildDisplayPath(outFile, workspaceRoot);
        const msg = `GCSS compiled ${path.basename(filePath)} -> ${displayOut} (${res.durationMs}ms)`;
        output.appendLine(msg);
        if (res.stderr.trim()) output.appendLine(stripAnsi(res.stderr).trim());
        if (!options.quiet) void vscode.window.setStatusBarMessage(msg, 3500);
      } else {
        const rawErr = [res.stderr, res.stdout].filter(Boolean).join("\n");
        printCliFailure(
          "Compiler diagnostics",
          rawErr,
          filePath,
          workspaceRoot,
          settings.showOutputOnError,
        );
        if (!options.quiet) {
          void vscode.window.showErrorMessage(
            `GCSS failed to compile ${path.basename(filePath)}. See the GCSS output panel.`,
          );
        }
      }
    } finally {
      isBuilding = false;
      updateStatusBar();
    }
  };

  const scheduleAutoCompile = (doc: vscode.TextDocument): void => {
    if (doc.languageId !== "gcss" || doc.uri.scheme !== "file") return;
    const settings = getSettings(doc.uri);
    if (!settings.autoCompile) return;

    const key = doc.uri.toString();
    const existing = autoCompileTimers.get(key);
    if (existing) clearTimeout(existing);
    autoCompileTimers.set(
      key,
      setTimeout(() => {
        autoCompileTimers.delete(key);
        void buildFile(doc.uri, { quiet: true });
      }, settings.autoCompileDelay),
    );
  };

  const resolveConfigTargetPath = (anchorUri?: vscode.Uri): string => {
    const root = getWorkspaceRoot(anchorUri);
    const settings = getSettings(anchorUri);
    const found = findGcssConfigPath(
      anchorUri?.scheme === "file" ? path.dirname(anchorUri.fsPath) : root,
      settings.configPath,
      root,
    );
    return found ?? (path.isAbsolute(settings.configPath) ? settings.configPath : path.join(root, settings.configPath));
  };

  // Initial pass for already-open documents.
  for (const doc of vscode.workspace.textDocuments) {
    refreshDiagnostics(doc);
  }
  updateStatusBar();

  // Workspace listeners.
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => updateStatusBar(editor?.document)),
    vscode.window.onDidCloseTerminal((term) => {
      if (term === watchTerminal) {
        watchTerminal = undefined;
        isWatching = false;
        void vscode.commands.executeCommand("setContext", "gcss.isWatching", false);
        updateStatusBar();
      }
    }),
    vscode.workspace.onDidOpenTextDocument(refreshDiagnostics),
    vscode.workspace.onDidChangeTextDocument((e) => {
      scheduleDiagnostics(e.document);
      scheduleAutoSave(e.document);
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      refreshDiagnostics(doc);
      scheduleAutoCompile(doc);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      const key = doc.uri.toString();
      const sTimer = autoSaveTimers.get(key);
      if (sTimer) {
        clearTimeout(sTimer);
        autoSaveTimers.delete(key);
      }
      const cTimer = autoCompileTimers.get(key);
      if (cTimer) {
        clearTimeout(cTimer);
        autoCompileTimers.delete(key);
      }
      if (doc.languageId === "gcss") {
        diagnostics.delete(doc.uri);
      }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration("gcss")) return;
      updateStatusBar();
      const activeUri = vscode.window.activeTextEditor?.document.uri;
      const settings = getSettings(activeUri);
      if (
        settings.syncConfigOnSettingsChange &&
        (e.affectsConfiguration("gcss.outputDir") ||
          e.affectsConfiguration("gcss.include") ||
          e.affectsConfiguration("gcss.minify") ||
          e.affectsConfiguration("gcss.sourcemap") ||
          e.affectsConfiguration("gcss.banner"))
      ) {
        const cfgPath = resolveConfigTargetPath(activeUri);
        if (existsSync(cfgPath)) {
          writeGcssConfig(cfgPath, configFromSettings(settings));
          output.appendLine(`Synced VS Code settings -> ${cfgPath}`);
        }
      }
    }),
  );

  // Register commands for the Run split button, dropdown menu, and Command Palette.
  context.subscriptions.push(
    vscode.commands.registerCommand("gcss.buildFile", (uri?: vscode.Uri) => buildFile(uri)),
    vscode.commands.registerCommand("gcss.buildProject", (uri?: vscode.Uri) => buildProject(uri)),
    vscode.commands.registerCommand("gcss.toggleWatch", () => {
      if (isWatching && watchTerminal) {
        watchTerminal.dispose();
        watchTerminal = undefined;
        isWatching = false;
        void vscode.commands.executeCommand("setContext", "gcss.isWatching", false);
        updateStatusBar();
        void vscode.window.setStatusBarMessage("GCSS watch stopped.", 3000);
        return;
      }

      const activeUri = vscode.window.activeTextEditor?.document.uri;
      const root = getWorkspaceRoot(activeUri);
      const resolved = resolveCompilerCommand(context.extensionPath, root);
      const settings = getSettings(activeUri);
      const effective = resolveEffectiveConfig(settings, root);

      watchTerminal = vscode.window.createTerminal({ name: "GCSS Watch", cwd: root });
      const args = effective.configFilePath
        ? ["watch", "--config", effective.configFilePath]
        : ["watch", "-o", effective.outDir, effective.include[0] ?? "./**/*.gcss"];
      const cmdParts = [resolved.command, ...resolved.baseArgs, ...args].map((p) =>
        /\s/.test(p) ? `"${p}"` : p,
      );
      watchTerminal.sendText(cmdParts.join(" "));
      watchTerminal.show(true);
      isWatching = true;
      void vscode.commands.executeCommand("setContext", "gcss.isWatching", true);
      updateStatusBar();
    }),
    vscode.commands.registerCommand("gcss.toggleAutoCompile", async () => {
      const cfg = vscode.workspace.getConfiguration("gcss");
      const next = !cfg.get<boolean>("autoCompile", false);
      await cfg.update(
        "autoCompile",
        next,
        vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global,
      );
      updateStatusBar();
      void vscode.window.setStatusBarMessage(`GCSS auto compile ${next ? "enabled" : "disabled"}.`, 3000);
    }),
    vscode.commands.registerCommand("gcss.initConfig", async (uri?: vscode.Uri) => {
      const target = resolveConfigTargetPath(uri ?? vscode.window.activeTextEditor?.document.uri);
      if (existsSync(target)) {
        const choice = await vscode.window.showWarningMessage(
          `${path.basename(target)} already exists. Overwrite with current GCSS settings?`,
          "Overwrite",
          "Open Existing",
        );
        if (choice === "Open Existing") {
          const doc = await vscode.workspace.openTextDocument(target);
          await vscode.window.showTextDocument(doc);
          return;
        }
        if (choice !== "Overwrite") return;
      }
      const settings = getSettings(uri);
      writeGcssConfig(target, configFromSettings(settings));
      const doc = await vscode.workspace.openTextDocument(target);
      await vscode.window.showTextDocument(doc);
      void vscode.window.showInformationMessage(`Created ${path.basename(target)} (outDir: ${settings.outputDir}).`);
    }),
    vscode.commands.registerCommand("gcss.openConfig", async (uri?: vscode.Uri) => {
      const target = resolveConfigTargetPath(uri ?? vscode.window.activeTextEditor?.document.uri);
      if (!existsSync(target)) {
        const choice = await vscode.window.showInformationMessage(
          `${path.basename(target)} does not exist yet.`,
          "Create from Settings",
        );
        if (choice === "Create from Settings") {
          await vscode.commands.executeCommand("gcss.initConfig", uri);
        }
        return;
      }
      const doc = await vscode.workspace.openTextDocument(target);
      await vscode.window.showTextDocument(doc);
    }),
    vscode.commands.registerCommand("gcss.syncSettingsToConfig", async (uri?: vscode.Uri) => {
      const target = resolveConfigTargetPath(uri ?? vscode.window.activeTextEditor?.document.uri);
      const settings = getSettings(uri);
      writeGcssConfig(target, configFromSettings(settings));
      output.appendLine(`Synced VS Code settings -> ${target}`);
      void vscode.window.showInformationMessage(`Updated ${path.basename(target)} from GCSS settings.`);
    }),
    vscode.commands.registerCommand("gcss.syncConfigToSettings", async (uri?: vscode.Uri) => {
      const target = resolveConfigTargetPath(uri ?? vscode.window.activeTextEditor?.document.uri);
      const fileCfg = readGcssConfig(target);
      if (!fileCfg) {
        void vscode.window.showWarningMessage(`Could not read ${path.basename(target)}.`);
        return;
      }
      const cfg = vscode.workspace.getConfiguration("gcss");
      const scope = vscode.workspace.workspaceFolders
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
      if (fileCfg.outDir !== undefined) await cfg.update("outputDir", fileCfg.outDir, scope);
      if (fileCfg.include !== undefined) await cfg.update("include", fileCfg.include, scope);
      if (fileCfg.minify !== undefined) await cfg.update("minify", fileCfg.minify, scope);
      if (fileCfg.sourcemap !== undefined) await cfg.update("sourcemap", fileCfg.sourcemap, scope);
      if (fileCfg.banner !== undefined) await cfg.update("banner", fileCfg.banner, scope);
      output.appendLine(`Loaded ${target} into VS Code settings.`);
      void vscode.window.showInformationMessage(`Loaded ${path.basename(target)} into GCSS settings.`);
    }),
    vscode.commands.registerCommand("gcss.formatDocument", async () => {
      await vscode.commands.executeCommand("editor.action.formatDocument");
    }),
    vscode.commands.registerCommand("gcss.previewDoc", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== "gcss") {
        void vscode.window.showWarningMessage("Open a .gcss file to preview GCSSDoc.");
        return;
      }
      if (!lsp) {
        void vscode.window.showWarningMessage("GCSS LSP is not available for GCSSDoc preview.");
        return;
      }
      const preview = lsp.previewDoc(editor.document.getText());
      const doc = await vscode.workspace.openTextDocument({
        content: preview || "No GCSSDoc comments found in this file.",
        language: "markdown",
      });
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: true });
    }),
    vscode.commands.registerCommand("gcss.showDiagnostics", () => {
      const doc = vscode.window.activeTextEditor?.document;
      if (!doc || doc.languageId !== "gcss") {
        output.show(true);
        return;
      }
      refreshDiagnostics(doc);
      const workspaceRoot = getWorkspaceRoot(doc.uri);
      const list = diagnostics.get(doc.uri) ?? [];
      logFormattedDiagnostics(
        "Compiler diagnostics",
        list.map((d) => ({
          severity: fromVscodeSeverity(d.severity),
          code: typeof d.code === "string" ? d.code : undefined,
          message: d.message,
          filePath: doc.uri.scheme === "file" ? buildDisplayPath(doc.uri.fsPath, workspaceRoot) : path.basename(doc.fileName),
          line: d.range.start.line,
          character: d.range.start.character,
          endCharacter: d.range.end.line === d.range.start.line ? d.range.end.character : undefined,
          sourceText: doc.getText(),
        })),
        true,
      );
    }),
    vscode.commands.registerCommand("gcss.openSettings", async () => {
      await vscode.commands.executeCommand("workbench.action.openSettings", "gcss.");
    }),
    vscode.commands.registerCommand(
      "gcss.createVariableInModule",
      async (args: {
        targetUri: vscode.Uri;
        symbol: string;
        typeName: string;
        defaultValue: string;
      }) => {
        const currentFile = args.targetUri.fsPath;
        const workspaceRoot = getWorkspaceRoot(args.targetUri);
        const candidates = findLocalGcssFiles(path.dirname(currentFile), currentFile, 40);
        const picks: Array<vscode.QuickPickItem & { filePath?: string }> = candidates
          .sort((a, b) => Number(isPartialFile(b)) - Number(isPartialFile(a)))
          .map((f) => ({
            label: buildDisplayPath(f, workspaceRoot),
            description: isPartialFile(f) ? "partial" : "module",
            filePath: f,
          }));
        picks.push({
          label: "$(add) Create _tokens.gcss in current folder",
          description: "new partial",
          filePath: path.join(path.dirname(currentFile), "_tokens.gcss"),
        });

        const selected = await vscode.window.showQuickPick(picks, {
          placeHolder: `Select a file to declare @public ${args.symbol}: ${args.typeName}`,
        });
        if (!selected?.filePath) return;

        const decl = `@public ${args.symbol}: ${args.typeName} = ${args.defaultValue};\n`;
        if (existsSync(selected.filePath)) {
          const existing = readFileSync(selected.filePath, "utf8");
          const sep = existing.endsWith("\n") || !existing ? "" : "\n";
          writeFileSync(selected.filePath, `${existing}${sep}${decl}`, "utf8");
        } else {
          writeFileSync(selected.filePath, decl, "utf8");
        }

        const doc = await vscode.workspace.openTextDocument(args.targetUri);
        const specifier = toImportSpecifier(currentFile, selected.filePath);
        const insertLine = findInsertLineForDeclaration(doc);
        const edit = new vscode.WorkspaceEdit();
        edit.insert(
          args.targetUri,
          new vscode.Position(insertLine, 0),
          `@use { ${args.symbol} } from "${specifier}";\n`,
        );
        await vscode.workspace.applyEdit(edit);
      },
    ),
  );

  // Quick Fix Code Actions (Ctrl+.) for undefined variables, missing imports, and mixins.
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      GCSS_SELECTOR,
      {
        provideCodeActions(doc, _range, ctx) {
          const actions: vscode.CodeAction[] = [];
          const insertLine = findInsertLineForDeclaration(doc);
          const workspaceRoot = getWorkspaceRoot(doc.uri);

          for (const diag of ctx.diagnostics) {
            const code = typeof diag.code === "string" ? diag.code : undefined;
            const hints = deriveDiagnosticHints(diag.message, code);
            const lineText = doc.lineAt(diag.range.start.line).text;

            if (hints.kind === "undefined-variable" && hints.symbol) {
              const prop = inferPropertyFromLine(lineText);
              const inferredType = prop ? inferTypeForCssProperty(prop) : "Any";
              const defaultVal = defaultValueForType(inferredType);

              // 1. Define variable locally in this file.
              const defineAction = new vscode.CodeAction(
                `Define variable '${hints.symbol}'`,
                vscode.CodeActionKind.QuickFix,
              );
              defineAction.diagnostics = [diag];
              defineAction.isPreferred = true;
              const defineEdit = new vscode.WorkspaceEdit();
              defineEdit.insert(
                doc.uri,
                new vscode.Position(insertLine, 0),
                `${hints.symbol}: ${inferredType} = ${defaultVal};\n`,
              );
              defineAction.edit = defineEdit;
              actions.push(defineAction);

              // 2. Import from an existing module exporting this variable.
              if (doc.uri.scheme === "file") {
                const exporters = findModuleExportsForSymbol(
                  doc.uri.fsPath,
                  workspaceRoot,
                  hints.symbol,
                  "variable",
                );
                for (const exp of exporters) {
                  const impAction = new vscode.CodeAction(
                    `Import '${hints.symbol}' from "${exp.specifier}"`,
                    vscode.CodeActionKind.QuickFix,
                  );
                  impAction.diagnostics = [diag];
                  const impEdit = new vscode.WorkspaceEdit();
                  impEdit.insert(
                    doc.uri,
                    new vscode.Position(insertLine, 0),
                    `@use { ${hints.symbol} } from "${exp.specifier}";\n`,
                  );
                  impAction.edit = impEdit;
                  actions.push(impAction);
                }

                // 3. Create variable in a partial / module and import it.
                const createAction = new vscode.CodeAction(
                  `Create variable '${hints.symbol}' in module...`,
                  vscode.CodeActionKind.QuickFix,
                );
                createAction.diagnostics = [diag];
                createAction.command = {
                  command: "gcss.createVariableInModule",
                  title: `Create variable '${hints.symbol}' in module`,
                  arguments: [
                    {
                      targetUri: doc.uri,
                      symbol: hints.symbol,
                      typeName: inferredType,
                      defaultValue: defaultVal,
                    },
                  ],
                };
                actions.push(createAction);
              }
            }

            if (hints.kind === "missing-module" && hints.symbol && doc.uri.scheme === "file") {
              const target = path.resolve(
                path.dirname(doc.uri.fsPath),
                hints.symbol.endsWith(".gcss") ? hints.symbol : `${hints.symbol}.gcss`,
              );
              const partialTarget = path.join(
                path.dirname(target),
                path.basename(target).startsWith("_")
                  ? path.basename(target)
                  : `_${path.basename(target)}`,
              );

              const createMod = new vscode.CodeAction(
                `Create module "${path.basename(target)}"`,
                vscode.CodeActionKind.QuickFix,
              );
              createMod.diagnostics = [diag];
              const createEdit = new vscode.WorkspaceEdit();
              createEdit.createFile(vscode.Uri.file(target), { ignoreIfExists: true });
              createMod.edit = createEdit;
              actions.push(createMod);

              if (partialTarget !== target) {
                const createPartial = new vscode.CodeAction(
                  `Create partial "${path.basename(partialTarget)}"`,
                  vscode.CodeActionKind.QuickFix,
                );
                createPartial.diagnostics = [diag];
                const partialEdit = new vscode.WorkspaceEdit();
                partialEdit.createFile(vscode.Uri.file(partialTarget), { ignoreIfExists: true });
                createPartial.edit = partialEdit;
                actions.push(createPartial);
              }
            }

            if (hints.kind === "missing-import" && hints.symbol) {
              const importAction = new vscode.CodeAction(
                `Import "${hints.symbol}"`,
                vscode.CodeActionKind.QuickFix,
              );
              importAction.diagnostics = [diag];
              importAction.isPreferred = true;
              const importEdit = new vscode.WorkspaceEdit();
              importEdit.insert(
                doc.uri,
                new vscode.Position(0, 0),
                `@use "${hints.symbol}";\n`,
              );
              importAction.edit = importEdit;
              actions.push(importAction);
            }

            if (hints.kind === "undefined-mixin" && hints.symbol) {
              const defMixin = new vscode.CodeAction(
                `Define mixin '${hints.symbol}'`,
                vscode.CodeActionKind.QuickFix,
              );
              defMixin.diagnostics = [diag];
              defMixin.isPreferred = true;
              const edit = new vscode.WorkspaceEdit();
              edit.insert(
                doc.uri,
                new vscode.Position(insertLine, 0),
                `@mixin ${hints.symbol}() {\n  \n}\n\n`,
              );
              defMixin.edit = edit;
              actions.push(defMixin);

              if (doc.uri.scheme === "file") {
                const exporters = findModuleExportsForSymbol(
                  doc.uri.fsPath,
                  workspaceRoot,
                  hints.symbol,
                  "mixin",
                );
                for (const exp of exporters) {
                  const impAction = new vscode.CodeAction(
                    `Import '${hints.symbol}' from "${exp.specifier}"`,
                    vscode.CodeActionKind.QuickFix,
                  );
                  impAction.diagnostics = [diag];
                  const impEdit = new vscode.WorkspaceEdit();
                  impEdit.insert(
                    doc.uri,
                    new vscode.Position(insertLine, 0),
                    `@use { ${hints.symbol} } from "${exp.specifier}";\n`,
                  );
                  impAction.edit = impEdit;
                  actions.push(impAction);
                }
              }
            }

            // Secondary quick fix: suppress line with // @gcss-ignore.
            const ignoreAction = new vscode.CodeAction(
              "Ignore this line (// @gcss-ignore)",
              vscode.CodeActionKind.QuickFix,
            );
            ignoreAction.diagnostics = [diag];
            const indent = /^\s*/.exec(lineText)?.[0] ?? "";
            const ignoreEdit = new vscode.WorkspaceEdit();
            ignoreEdit.insert(
              doc.uri,
              new vscode.Position(diag.range.start.line, 0),
              `${indent}// @gcss-ignore\n`,
            );
            ignoreAction.edit = ignoreEdit;
            actions.push(ignoreAction);
          }

          return actions;
        },
      },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
  );

  // Completions: type-based suggestions + @gcss/lsp + native CSS without duplicates.
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      GCSS_SELECTOR,
      {
        provideCompletionItems(doc, position) {
          const text = doc.getText();
          const uri = doc.uri.toString();
          const items: vscode.CompletionItem[] = [];
          const seen = new Set<string>();

          // 1. Type-based & scope-aware suggestions (prioritized with sortText).
          const { importedSymbols, localModules } = loadImportedModuleSymbols(doc);
          for (const ts of getTypeBasedSuggestions({
            source: text,
            line: position.line,
            character: position.character,
            importedSymbols,
            localModules,
          })) {
            const key = ts.label.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);

            const item = new vscode.CompletionItem(ts.label, mapTypeSuggestionKind(ts.kind));
            item.detail = ts.detail;
            if (ts.documentation) {
              item.documentation = new vscode.MarkdownString(ts.documentation);
            }
            if (ts.insertText) {
              item.insertText =
                ts.kind === "snippet"
                  ? new vscode.SnippetString(ts.insertText)
                  : ts.insertText;
            }
            item.sortText = ts.sortText;
            items.push(item);
          }

          // 2. GCSS LSP completions.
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

          // 3. Native CSS completions.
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

  // Color previews & pickers.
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
