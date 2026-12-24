import path from "node:path";
import type { ModuleNode, ViteDevServer } from "vite";
import { isWatchedFile } from "./options.js";
import type { GcssPluginState } from "./state.js";
import type { ResolvedGcssViteOptions } from "./types.js";

export interface GcssWatchController {
  attach(server: ViteDevServer): void;
  handleHotFile(file: string, server: ViteDevServer): ModuleNode[] | undefined;
  dispose(): void;
}

/**
 * Conservative watcher for `.gcss` files and relevant `package.json` manifests.
 * Coalesces quick successive saves via debounce and invalidates active `.gcss`
 * entry modules in Vite's module graph for CSS-only HMR updates.
 */
export function createGcssWatcher(
  getOptions: () => ResolvedGcssViteOptions,
  state: GcssPluginState,
  onBeforeInvalidate: () => void,
): GcssWatchController {
  let debounceTimer: NodeJS.Timeout | undefined;
  const pendingFiles = new Set<string>();

  function collectEntryModules(server: ViteDevServer): ModuleNode[] {
    const found = new Map<string, ModuleNode>();
    for (const virtualId of state.getEntryVirtualIds()) {
      const mod = server.moduleGraph.getModuleById(virtualId);
      if (mod) {
        found.set(mod.id ?? virtualId, mod);
      }
      const byFile = server.moduleGraph.getModulesByFile(virtualId);
      if (byFile) {
        for (const m of byFile) {
          found.set(m.id ?? virtualId, m);
        }
      }
    }
    return [...found.values()];
  }

  function flushInvalidation(server: ViteDevServer): void {
    pendingFiles.clear();
    const modules = collectEntryModules(server);
    if (modules.length === 0) return;

    onBeforeInvalidate();

    const timestamp = Date.now();
    const updates = [];
    for (const mod of modules) {
      server.moduleGraph.invalidateModule(mod, undefined, timestamp, true);
      updates.push({
        type: "js-update" as const,
        path: mod.url,
        acceptedPath: mod.url,
        timestamp,
      });
    }

    // Use Vite's standard HMR update payload for the self-accepting virtual CSS modules:
    // triggers Vite's in-place updateStyle() without full reload or component remount.
    server.ws.send({
      type: "update",
      updates,
    });
  }

  function scheduleInvalidation(server: ViteDevServer, file: string): void {
    const opts = getOptions();
    if (!isWatchedFile(file, opts)) return;

    pendingFiles.add(file);
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      flushInvalidation(server);
    }, opts.debounceMs);
  }

  return {
    attach(server: ViteDevServer): void {
      const opts = getOptions();
      for (const root of opts.watchRoots) {
        server.watcher.add(root);
        server.watcher.add(path.join(root, "package.json"));
      }

      const onEvent = (file: string) => {
        scheduleInvalidation(server, file);
      };

      server.watcher.on("change", onEvent);
      server.watcher.on("add", onEvent);
      server.watcher.on("unlink", onEvent);
      server.httpServer?.once("close", () => {
        if (debounceTimer) {
          clearTimeout(debounceTimer);
          debounceTimer = undefined;
        }
        server.watcher.off("change", onEvent);
        server.watcher.off("add", onEvent);
        server.watcher.off("unlink", onEvent);
      });
    },

    handleHotFile(file: string, server: ViteDevServer): ModuleNode[] | undefined {
      const opts = getOptions();
      if (!isWatchedFile(file, opts)) return undefined;

      // Returning [] suppresses Vite's default full-reload for unrecognized `.gcss` / `package.json`
      // files while our debounced watcher performs a single CSS-only invalidation pass.
      scheduleInvalidation(server, file);
      return [];
    },

    dispose(): void {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
      pendingFiles.clear();
    },
  };
}
