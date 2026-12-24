import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import type { BinaryName, BinaryResolution, BinaryResolveOptions, PlatformTarget } from "./types.js";

export const PLATFORM_TARGETS: readonly PlatformTarget[] = [
  {
    key: "win32-x64",
    pkg: "@gcss/win32-x64",
    platform: "win32",
    arch: "x64",
    goos: "windows",
    goarch: "amd64",
    ext: ".exe",
    binaries: ["gcss.exe"],
  },
  {
    key: "win32-arm64",
    pkg: "@gcss/win32-arm64",
    platform: "win32",
    arch: "arm64",
    goos: "windows",
    goarch: "arm64",
    ext: ".exe",
    binaries: ["gcss.exe"],
  },
  {
    key: "linux-x64",
    pkg: "@gcss/linux-x64",
    platform: "linux",
    arch: "x64",
    goos: "linux",
    goarch: "amd64",
    ext: "",
    binaries: ["gcss"],
  },
  {
    key: "linux-arm64",
    pkg: "@gcss/linux-arm64",
    platform: "linux",
    arch: "arm64",
    goos: "linux",
    goarch: "arm64",
    ext: "",
    binaries: ["gcss"],
  },
  {
    key: "darwin-x64",
    pkg: "@gcss/darwin-x64",
    platform: "darwin",
    arch: "x64",
    goos: "darwin",
    goarch: "amd64",
    ext: "",
    binaries: ["gcss"],
  },
  {
    key: "darwin-arm64",
    pkg: "@gcss/darwin-arm64",
    platform: "darwin",
    arch: "arm64",
    goos: "darwin",
    goarch: "arm64",
    ext: "",
    binaries: ["gcss"],
  },
];

function getEnvOverride(_name: BinaryName): string | undefined {
  return process.env.GCSS_BINARY_PATH;
}

export function getCurrentPlatformTarget(
  platform: string = process.platform,
  arch: string = process.arch,
): PlatformTarget | undefined {
  return PLATFORM_TARGETS.find((t) => t.platform === platform && t.arch === arch);
}

export function getBinaryFileName(name: BinaryName, target?: PlatformTarget): string {
  const ext = target ? target.ext : process.platform === "win32" ? ".exe" : "";
  return `${name}${ext}`;
}

/**
 * Resolves the native `gcss` binary using:
 * 1. Explicit `options.binPath` override
 * 2. Environment variable (`GCSS_BINARY_PATH`)
 * 3. Optional dependency package (`@gcss/<platform>-<arch>`)
 * 4. Monorepo fallback (`packages/binary/<platform>-<arch>/bin` or root `bin`)
 */
export function resolveBinary(
  name: BinaryName,
  options: BinaryResolveOptions = {},
): BinaryResolution {
  const target = getCurrentPlatformTarget();
  const exeName = getBinaryFileName(name, target);

  if (options.binPath) {
    if (!existsSync(options.binPath)) {
      throw new Error(`GCSS binary override not found: ${options.binPath}`);
    }
    return { name, path: options.binPath, source: "override", target };
  }

  const envPath = getEnvOverride(name);
  if (envPath) {
    if (!existsSync(envPath)) {
      throw new Error(`GCSS binary from env var not found: ${envPath}`);
    }
    return { name, path: envPath, source: "env", target };
  }

  if (target) {
    const req = createRequire(import.meta.url);
    try {
      const resolved = req.resolve(`${target.pkg}/bin/${exeName}`);
      if (existsSync(resolved)) {
        return { name, path: resolved, source: "optional-package", target };
      }
    } catch {
      // Optional dependency not installed — fall through to local workspace paths.
    }
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const pkgRoot = path.resolve(currentDir, "..");
  const candidates: string[] = [];

  if (target) {
    candidates.push(path.resolve(pkgRoot, "..", "binary", target.key, "bin", exeName));
  }
  candidates.push(path.resolve(pkgRoot, "..", "..", "bin", exeName));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { name, path: candidate, source: "workspace", target };
    }
  }

  const hint = target
    ? `Install optional dependency "${target.pkg}" or run "node scripts/build.js matrix".`
    : `Unsupported platform "${process.platform}-${process.arch}". Set GCSS_BINARY_PATH to a compatible binary.`;
  throw new Error(`Could not locate "${exeName}". ${hint}`);
}

export function resolveBinaryPath(
  name: BinaryName,
  options: BinaryResolveOptions = {},
): string {
  return resolveBinary(name, options).path;
}

/**
 * Attempts to resolve a native binary without throwing.
 * Returns `undefined` when no matching OS/architecture binary is installed.
 */
export function tryResolveBinary(
  name: BinaryName,
  options: BinaryResolveOptions = {},
): BinaryResolution | undefined {
  try {
    return resolveBinary(name, options);
  } catch {
    return undefined;
  }
}
