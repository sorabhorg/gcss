import { getVersion, tryResolveBinary } from "dotgcss";
import type { VerifiedBinary } from "./types.js";

export const MIN_SUPPORTED_VERSION: readonly [number, number, number] = [1, 0, 1];

export function parseGcssVersion(raw: string): readonly [number, number, number] | undefined {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(raw.trim());
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isVersionAtLeast(
  actual: readonly [number, number, number],
  minimum: readonly [number, number, number],
): boolean {
  for (let i = 0; i < 3; i++) {
    if (actual[i] > minimum[i]) return true;
    if (actual[i] < minimum[i]) return false;
  }
  return true;
}

/**
 * Ensures a compatible native `gcss` binary is available.
 * Never falls back to WASM because file-based compilation requires filesystem module resolution.
 */
export function verifyNativeBinary(binPath?: string): VerifiedBinary {
  const resolved = tryResolveBinary("gcss", { binPath });
  if (!resolved) {
    const targetHint = binPath
      ? `Explicit binPath "${binPath}" was not found.`
      : `No native gcss binary was found for ${process.platform}-${process.arch}.`;
    throw new Error(
      `[@gcss/vite] ${targetHint} File-based .gcss compilation requires a compatible native binary (>= ${MIN_SUPPORTED_VERSION.join(".")}) and does not use WASM fallback. Install the matching @gcss/* optional package or set GCSS_BINARY_PATH / binPath.`,
    );
  }

  let versionRaw: string;
  try {
    versionRaw = getVersion({ binPath: resolved.path });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `[@gcss/vite] Failed to execute native gcss binary at "${resolved.path}": ${detail}`,
    );
  }

  const parsed = parseGcssVersion(versionRaw);
  if (!parsed || !isVersionAtLeast(parsed, MIN_SUPPORTED_VERSION)) {
    throw new Error(
      `[@gcss/vite] Incompatible native gcss binary "${versionRaw}" at "${resolved.path}". Required version: >= ${MIN_SUPPORTED_VERSION.join(".")}.`,
    );
  }

  return {
    path: resolved.path,
    version: parsed.join("."),
  };
}
