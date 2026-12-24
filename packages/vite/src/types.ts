export interface GcssViteOptions {
  /** Extra directories to watch for shared `.gcss` partials and `package.json` manifests. */
  watchRoots?: string[];
  /** Additional paths or directory prefixes to ignore during dev watching. */
  ignore?: string[];
  /** Debounce window (ms) for coalescing quick successive saves. Default: `60`. */
  debounceMs?: number;
  /** Optional explicit path to a native `gcss` compiler binary. */
  binPath?: string;
  /** Send Vite HMR error overlay on dev compile errors in addition to terminal logs. Default: `false`. */
  overlay?: boolean;
}

export interface ResolvedGcssViteOptions {
  readonly root: string;
  readonly outDir: string;
  readonly watchRoots: readonly string[];
  readonly ignore: readonly string[];
  readonly debounceMs: number;
  readonly binPath: string | undefined;
  readonly overlay: boolean;
  readonly isBuild: boolean;
}

export interface GcssCompileOutput {
  readonly css: string;
  readonly warnings: readonly string[];
  readonly debug: readonly string[];
}

export interface VerifiedBinary {
  readonly path: string;
  readonly version: string;
}
