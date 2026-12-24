export {
  PLATFORM_TARGETS,
  getBinaryFileName,
  getCurrentPlatformTarget,
  resolveBinary,
  resolveBinaryPath,
  tryResolveBinary,
} from "./platform.js";

export {
  buildConfig,
  compile,
  compileAsync,
  compileFile,
  getRuntimeMode,
  getVersion,
  getVersionAsync,
  initConfig,
  runCli,
  spawnBinary,
} from "./sdk.js";

export { GcssError } from "./types.js";
export type {
  BinaryName,
  BinaryResolution,
  BinaryResolveOptions,
  CompileFileOptions,
  CompileOptions,
  CompileResult,
  PlatformTarget,
  RunBinaryOptions,
  RuntimeMode,
  SupportedArch,
  SupportedPlatform,
} from "./types.js";
