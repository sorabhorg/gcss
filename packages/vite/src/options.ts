import path from "node:path";
import type { ResolvedConfig } from "vite";
import type { GcssViteOptions, ResolvedGcssViteOptions } from "./types.js";

const DEFAULT_IGNORED_SEGMENTS = ["node_modules", ".git", "bin"];

export const VIRTUAL_CSS_SUFFIX = ".css?gcss";

export function normalizePosixPath(p: string): string {
  return path.resolve(p).replace(/\\/g, "/");
}

export function isDirectGcssImport(source: string): boolean {
  // Intentionally ignore query imports (?inline, ?raw, ?url, etc.) and CSS Modules (*.module.gcss) per D1.
  if (source.includes("?")) return false;
  if (!source.endsWith(".gcss")) return false;
  if (source.endsWith(".module.gcss")) return false;
  return true;
}

export function toVirtualCssId(absGcssPath: string): string {
  return `${normalizePosixPath(absGcssPath)}${VIRTUAL_CSS_SUFFIX}`;
}

export function fromVirtualCssId(id: string): string | undefined {
  const normalized = id.replace(/\\/g, "/");
  if (!normalized.endsWith(VIRTUAL_CSS_SUFFIX)) return undefined;
  return normalized.slice(0, -VIRTUAL_CSS_SUFFIX.length);
}

export function resolvePluginOptions(
  userOptions: GcssViteOptions,
  config: ResolvedConfig,
): ResolvedGcssViteOptions {
  const root = normalizePosixPath(config.root);
  const outDirRaw = config.build.outDir || "dist";
  const outDir = path.isAbsolute(outDirRaw)
    ? normalizePosixPath(outDirRaw)
    : normalizePosixPath(path.resolve(config.root, outDirRaw));

  const seenRoots = new Set<string>([root]);
  for (const extra of userOptions.watchRoots ?? []) {
    const resolved = path.isAbsolute(extra)
      ? normalizePosixPath(extra)
      : normalizePosixPath(path.resolve(config.root, extra));
    seenRoots.add(resolved);
  }

  const ignore = new Set<string>([outDir]);
  for (const item of userOptions.ignore ?? []) {
    const resolved = path.isAbsolute(item)
      ? normalizePosixPath(item)
      : normalizePosixPath(path.resolve(config.root, item));
    ignore.add(resolved);
  }

  const debounceMs =
    typeof userOptions.debounceMs === "number" && Number.isFinite(userOptions.debounceMs) && userOptions.debounceMs >= 0
      ? Math.floor(userOptions.debounceMs)
      : 60;

  return {
    root,
    outDir,
    watchRoots: [...seenRoots],
    ignore: [...ignore],
    debounceMs,
    binPath: userOptions.binPath,
    overlay: Boolean(userOptions.overlay),
    isBuild: config.command === "build",
  };
}

export function isIgnoredPath(filePath: string, options: ResolvedGcssViteOptions): boolean {
  const norm = normalizePosixPath(filePath);
  const segments = norm.split("/");
  for (const seg of DEFAULT_IGNORED_SEGMENTS) {
    if (segments.includes(seg)) return true;
  }
  for (const ignored of options.ignore) {
    if (norm === ignored || norm.startsWith(`${ignored}/`)) {
      return true;
    }
  }
  return false;
}

export function isWatchedFile(filePath: string, options: ResolvedGcssViteOptions): boolean {
  if (isIgnoredPath(filePath, options)) return false;
  const norm = normalizePosixPath(filePath);
  const inWatchRoot = options.watchRoots.some(
    (root) => norm === root || norm.startsWith(`${root}/`),
  );
  if (!inWatchRoot) return false;
  if (norm.endsWith(".gcss")) return true;
  if (path.posix.basename(norm) === "package.json") return true;
  return false;
}
