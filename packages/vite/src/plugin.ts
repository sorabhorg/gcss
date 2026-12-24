import fs from "node:fs";
import path from "node:path";
import type { Plugin, ViteDevServer } from "vite";
import { verifyNativeBinary } from "./binary.js";
import { compileGcssInMemory, formatCompilerError } from "./compiler.js";
import {
  fromVirtualCssId,
  isDirectGcssImport,
  resolvePluginOptions,
  toVirtualCssId,
} from "./options.js";
import { GcssPluginState } from "./state.js";
import type { GcssViteOptions, ResolvedGcssViteOptions, VerifiedBinary } from "./types.js";
import { createGcssWatcher } from "./watcher.js";

function resolveAbsoluteGcssPath(source: string, importer: string | undefined, root: string): string | undefined {
  const cleanImporter = importer ? importer.split("?")[0] : undefined;
  const baseDir = cleanImporter && path.isAbsolute(cleanImporter)
    ? path.dirname(cleanImporter)
    : root;

  const candidate = path.isAbsolute(source) ? source : path.resolve(baseDir, source);
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return undefined;
}

export function gcss(userOptions: GcssViteOptions = {}): Plugin {
  const state = new GcssPluginState();
  let options: ResolvedGcssViteOptions | undefined;
  let verifiedBinary: VerifiedBinary | undefined;
  let devServer: ViteDevServer | undefined;
  let lastOverlayError: string | undefined;

  const getOptions = (): ResolvedGcssViteOptions => {
    if (!options) {
      throw new Error("[@gcss/vite] Plugin accessed before configResolved.");
    }
    return options;
  };

  const watcher = createGcssWatcher(
    getOptions,
    state,
    () => {
      // Clear previous overlay tracking before next compile pass; re-emitted only if error persists.
      lastOverlayError = undefined;
    },
  );

  return {
    name: "vite-plugin-gcss",
    enforce: "pre",

    configResolved(config) {
      options = resolvePluginOptions(userOptions, config);
      verifiedBinary = verifyNativeBinary(options.binPath);
    },

    buildStart() {
      if (options?.isBuild) {
        state.clear();
      }
    },

    configureServer(server) {
      devServer = server;
      watcher.attach(server);
    },

    resolveId(source, importer) {
      if (!isDirectGcssImport(source)) return null;
      const opts = getOptions();
      const absPath = resolveAbsoluteGcssPath(source, importer, opts.root);
      if (!absPath) return null;

      state.registerEntry(absPath);
      return toVirtualCssId(absPath);
    },

    load(id) {
      const absGcssPath = fromVirtualCssId(id);
      if (!absGcssPath) return null;

      const opts = getOptions();
      const binPath = verifiedBinary?.path ?? opts.binPath;
      state.registerEntry(absGcssPath);

      try {
        const compiled = compileGcssInMemory(absGcssPath, {
          minify: opts.isBuild,
          binPath,
        });

        const logger = devServer?.config.logger;
        for (const msg of compiled.debug) {
          logger?.info(msg, { timestamp: true });
        }
        for (const msg of compiled.warnings) {
          logger?.warn(msg, { timestamp: true });
        }

        const { recovered } = state.recordSuccess(absGcssPath, compiled.css);
        if (recovered && devServer) {
          devServer.config.logger.info(`[@gcss/vite] Recovered ${absGcssPath}`, {
            timestamp: true,
          });
          if (opts.overlay && !state.hasErrors()) {
            // Re-run clears client error overlay via standard CSS update payload.
            lastOverlayError = undefined;
          }
        }

        return {
          code: compiled.css,
          map: { mappings: "" },
        };
      } catch (err) {
        const formatted = formatCompilerError(absGcssPath, err);

        if (opts.isBuild) {
          this.error(formatted);
          return null;
        }

        const fallbackCss = state.recordError(absGcssPath, formatted);
        devServer?.config.logger.error(formatted, { timestamp: true });

        if (opts.overlay && devServer && lastOverlayError !== formatted) {
          lastOverlayError = formatted;
          devServer.ws.send({
            type: "error",
            err: {
              message: formatted,
              stack: "",
              id: absGcssPath,
              plugin: "vite-plugin-gcss",
            },
          });
        }

        return {
          code: fallbackCss,
          map: { mappings: "" },
        };
      }
    },

    handleHotUpdate({ file, server }) {
      return watcher.handleHotFile(file, server);
    },

    closeBundle() {
      watcher.dispose();
    },
  };
}

export default gcss;
