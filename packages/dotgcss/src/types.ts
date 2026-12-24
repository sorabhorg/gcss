export type BinaryName = "gcss";
export type RuntimeMode = "native" | "wasm";

export type SupportedPlatform = "win32" | "linux" | "darwin";
export type SupportedArch = "x64" | "arm64";

export interface PlatformTarget {
  readonly key: string;
  readonly pkg: string;
  readonly platform: SupportedPlatform;
  readonly arch: SupportedArch;
  readonly goos: "windows" | "linux" | "darwin";
  readonly goarch: "amd64" | "arm64";
  readonly ext: ".exe" | "";
  readonly binaries: readonly [string];
}

export interface BinaryResolveOptions {
  /** Explicit path to the native binary (highest priority). */
  binPath?: string;
}

export interface BinaryResolution {
  readonly name: BinaryName;
  readonly path: string;
  readonly source: "override" | "env" | "optional-package" | "workspace";
  readonly target: PlatformTarget | undefined;
}

export interface CompileOptions {
  /** Minify emitted CSS while preserving important license comments. */
  minify?: boolean;
  /** Emit Source Map v3 alongside output file (when outputPath is provided). */
  sourcemap?: boolean;
  /** Working directory for resolving relative module imports. */
  cwd?: string;
  /** Explicit compiler binary path override. */
  binPath?: string;
  /** Disable automatic `@gcss/browser` WASM fallback when no native binary is found. */
  disableWasmFallback?: boolean;
}

export interface CompileFileOptions extends CompileOptions {
  /** Optional output CSS file path. If omitted, compiled CSS is returned in stdout. */
  outputPath?: string;
}

export interface CompileResult {
  readonly css: string;
  readonly sourceMap?: string;
  readonly stderr: string;
  readonly runtime?: RuntimeMode;
}

export interface RunBinaryOptions {
  /** Working directory for the spawned process. */
  cwd?: string;
  /** Extra environment variables. */
  env?: NodeJS.ProcessEnv;
  /** Explicit binary path override. */
  binPath?: string;
  /** Disable automatic `@gcss/browser` WASM fallback when no native binary is found. */
  disableWasmFallback?: boolean;
}

export class GcssError extends Error {
  readonly exitCode: number | null;
  readonly stderr: string;

  constructor(message: string, exitCode: number | null = null, stderr = "") {
    super(message);
    this.name = "GcssError";
    this.exitCode = exitCode;
    this.stderr = stderr;
  }
}
