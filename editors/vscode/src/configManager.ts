import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface GcssConfig {
  include?: string[];
  outDir?: string;
  minify?: boolean;
  sourcemap?: boolean;
  banner?: string;
}

export interface GcssExtensionSettings {
  autoSave: boolean;
  autoSaveDelay: number;
  autoCompile: boolean;
  autoCompileDelay: number;
  configPath: string;
  useConfigFile: boolean;
  outputDir: string;
  include: string[];
  minify: boolean;
  sourcemap: boolean;
  banner: string;
  skipPartials: boolean;
  syncConfigOnSettingsChange: boolean;
  showOutputOnError: boolean;
}

export interface EffectiveBuildConfig {
  source: "config" | "settings";
  configFilePath?: string;
  include: string[];
  outDir: string;
  minify: boolean;
  sourcemap: boolean;
  banner: string;
}

export const DEFAULT_SETTINGS: GcssExtensionSettings = {
  autoSave: false,
  autoSaveDelay: 500,
  autoCompile: false,
  autoCompileDelay: 300,
  configPath: "gcss.config.json",
  useConfigFile: true,
  outputDir: "./dist",
  include: ["./**/*.gcss"],
  minify: false,
  sourcemap: false,
  banner: "",
  skipPartials: true,
  syncConfigOnSettingsChange: false,
  showOutputOnError: true,
};

/** Returns true for partial files (`_<fileName>.gcss`). */
export function isPartialFile(filePath: string): boolean {
  const base = path.basename(filePath);
  return base.startsWith("_") && base.toLowerCase().endsWith(".gcss");
}

/** Returns true for any `.gcss` file (`<fileName>.gcss` or `_<fileName>.gcss`). */
export function isGcssFile(filePath: string): boolean {
  return filePath.toLowerCase().endsWith(".gcss");
}

/**
 * Resolves a relative GCSS module specifier (e.g. `"./preflight"`, `"./theme"`,
 * `"./tokens"`) to an existing `<name>.gcss`, `_<name>.gcss`, or directory index file.
 */
export function resolveLocalModulePath(
  fromFile: string,
  specifier: string,
): string | undefined {
  const trimmed = specifier.trim();
  if (!trimmed.startsWith(".") || trimmed.startsWith("gcss:")) {
    return undefined;
  }

  const raw = path.resolve(path.dirname(fromFile), trimmed);
  const dir = path.dirname(raw);
  const base = path.basename(raw);
  const stem = base.replace(/\.gcss$/i, "");

  const candidates = [
    raw.toLowerCase().endsWith(".gcss") ? raw : `${raw}.gcss`,
    path.join(dir, `${stem}.gcss`),
    path.join(dir, `_${stem}.gcss`),
    path.join(dir, stem, "index.gcss"),
    path.join(dir, stem, "_index.gcss"),
  ];

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (existsSync(candidate)) {
      try {
        if (statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Ignore stat errors and continue checking remaining candidates.
      }
    }
  }

  return undefined;
}

/** Resolves the compiled `.css` output path for a given `.gcss` source file. */
export function getOutputFilePath(
  inputPath: string,
  baseDir: string,
  outDir: string,
): string {
  const resolvedOutDir = path.isAbsolute(outDir)
    ? outDir
    : path.resolve(baseDir, outDir);
  const rel = path.relative(baseDir, inputPath);
  const safeRel =
    rel && !rel.startsWith("..") && !path.isAbsolute(rel)
      ? rel
      : path.basename(inputPath);
  return path.join(resolvedOutDir, safeRel.replace(/\.gcss$/i, ".css"));
}

/** Searches upward from `startDir` (up to `stopDir`) for `gcss.config.json`. */
export function findGcssConfigPath(
  startDir: string,
  configFileName = "gcss.config.json",
  stopDir?: string,
): string | undefined {
  if (path.isAbsolute(configFileName)) {
    return existsSync(configFileName) ? configFileName : undefined;
  }

  let current = path.resolve(startDir);
  const boundary = stopDir ? path.resolve(stopDir) : undefined;

  while (true) {
    const candidate = path.join(current, configFileName);
    if (existsSync(candidate)) {
      return candidate;
    }
    if (boundary && current === boundary) {
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  return undefined;
}

/** Reads and validates a `gcss.config.json` file. Returns `undefined` if missing or invalid. */
export function readGcssConfig(configPath: string): GcssConfig | undefined {
  if (!existsSync(configPath)) return undefined;
  try {
    const raw = readFileSync(configPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }
    const obj = parsed as Record<string, unknown>;
    const config: GcssConfig = {};
    if (Array.isArray(obj.include)) {
      config.include = obj.include.filter((item): item is string => typeof item === "string");
    }
    if (typeof obj.outDir === "string" && obj.outDir.trim()) {
      config.outDir = obj.outDir;
    }
    if (typeof obj.minify === "boolean") {
      config.minify = obj.minify;
    }
    if (typeof obj.sourcemap === "boolean") {
      config.sourcemap = obj.sourcemap;
    }
    if (typeof obj.banner === "string") {
      config.banner = obj.banner;
    }
    return config;
  } catch {
    return undefined;
  }
}

/** Writes a clean, formatted `gcss.config.json` file. */
export function writeGcssConfig(configPath: string, config: GcssConfig): void {
  const payload: Record<string, unknown> = {
    include: config.include && config.include.length > 0 ? config.include : ["./**/*.gcss"],
    outDir: config.outDir || "./dist",
    sourcemap: Boolean(config.sourcemap),
    minify: Boolean(config.minify),
  };
  if (config.banner && config.banner.length > 0) {
    payload.banner = config.banner;
  }
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

/** Builds a `GcssConfig` object directly from VS Code extension settings. */
export function configFromSettings(
  settings: Pick<GcssExtensionSettings, "include" | "outputDir" | "minify" | "sourcemap" | "banner">,
): GcssConfig {
  const cfg: GcssConfig = {
    include: settings.include.length > 0 ? settings.include : ["./**/*.gcss"],
    outDir: settings.outputDir || "./dist",
    minify: settings.minify,
    sourcemap: settings.sourcemap,
  };
  if (settings.banner) {
    cfg.banner = settings.banner;
  }
  return cfg;
}

/** Merges `gcss.config.json` (when enabled and present) with VS Code settings. */
export function resolveEffectiveConfig(
  settings: GcssExtensionSettings,
  workspaceRoot: string,
  fileDir?: string,
): EffectiveBuildConfig {
  const configFilePath = settings.useConfigFile
    ? findGcssConfigPath(fileDir ?? workspaceRoot, settings.configPath, workspaceRoot) ??
      findGcssConfigPath(workspaceRoot, settings.configPath)
    : undefined;

  if (configFilePath) {
    const fileCfg = readGcssConfig(configFilePath);
    if (fileCfg) {
      return {
        source: "config",
        configFilePath,
        include: fileCfg.include && fileCfg.include.length > 0 ? fileCfg.include : settings.include,
        outDir: fileCfg.outDir ?? settings.outputDir ?? "./dist",
        minify: fileCfg.minify ?? settings.minify,
        sourcemap: fileCfg.sourcemap ?? settings.sourcemap,
        banner: fileCfg.banner ?? settings.banner,
      };
    }
  }

  return {
    source: "settings",
    include: settings.include.length > 0 ? settings.include : ["./**/*.gcss"],
    outDir: settings.outputDir || "./dist",
    minify: settings.minify,
    sourcemap: settings.sourcemap,
    banner: settings.banner,
  };
}
