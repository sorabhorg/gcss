const { cpSync, existsSync, mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const extRoot = path.resolve(__dirname, "..");
const distDir = path.join(extRoot, "dist");
const lspSrcDir = path.resolve(extRoot, "..", "..", "packages", "lsp");

async function main() {
  mkdirSync(distDir, { recursive: true });

  // Extension host bundle (vscode externalized).
  await esbuild.build({
    entryPoints: [path.join(extRoot, "src", "extension.ts")],
    bundle: true,
    platform: "node",
    target: "node18",
    format: "cjs",
    external: ["vscode"],
    mainFields: ["module", "main"],
    outfile: path.join(distDir, "extension.js"),
    sourcemap: true,
    logLevel: "info",
  });

  // Pure testable modules bundle (used by Node regression tests without vscode host).
  await esbuild.build({
    entryPoints: [
      path.join(extRoot, "src", "configManager.ts"),
      path.join(extRoot, "src", "cssMask.ts"),
      path.join(extRoot, "src", "cssService.ts"),
      path.join(extRoot, "src", "diagnosticFormatter.ts"),
      path.join(extRoot, "src", "diagnostics.ts"),
      path.join(extRoot, "src", "lspBridge.ts"),
      path.join(extRoot, "src", "typeSuggestions.ts"),
    ],
    bundle: true,
    platform: "node",
    target: "node18",
    format: "cjs",
    outdir: path.join(distDir, "core"),
    mainFields: ["module", "main"],
    sourcemap: false,
    logLevel: "info",
  });

  // Copy built @gcss/lsp runtime artifacts for self-contained packaging when available.
  const lspDistDir = path.join(distDir, "lsp");
  if (
    existsSync(path.join(lspSrcDir, "lib", "server.js")) &&
    existsSync(path.join(lspSrcDir, "lib", "index.js")) &&
    existsSync(path.join(lspSrcDir, "wasm", "gcss-lsp.wasm"))
  ) {
    mkdirSync(path.join(lspDistDir, "lib"), { recursive: true });
    mkdirSync(path.join(lspDistDir, "wasm"), { recursive: true });
    writeFileSync(path.join(lspDistDir, "package.json"), '{\n  "type": "module"\n}\n', "utf8");
    for (const f of ["index.js", "server.js"]) {
      cpSync(path.join(lspSrcDir, "lib", f), path.join(lspDistDir, "lib", f));
    }
    for (const f of ["gcss-lsp.wasm", "wasm_exec.js"]) {
      const src = path.join(lspSrcDir, "wasm", f);
      if (existsSync(src)) {
        cpSync(src, path.join(lspDistDir, "wasm", f));
      }
    }
    console.log("Bundled @gcss/lsp artifacts into dist/lsp/");
  } else {
    console.warn("Warning: @gcss/lsp build artifacts not found; extension will load native CSS only until @gcss/lsp is built.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
