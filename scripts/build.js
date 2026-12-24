import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const pkgPath = path.join(rootDir, "packages");
const tscBin = path.join(rootDir, "node_modules", "typescript", "bin", "tsc");

const Browser = path.join(pkgPath, "browser");
const Dotgcss = path.join(pkgPath, "dotgcss");
const Lsp = path.join(pkgPath, "lsp");
const Vite = path.join(pkgPath, "vite");

const cjsImportMetaBanner =
  'const __importMetaUrl = require("node:url").pathToFileURL(__filename).href;';

const browserCjsImportMetaBanner =
  'const __browserImportMetaUrl = (typeof document !== "undefined" && document.currentScript && document.currentScript.src) || (typeof location !== "undefined" ? location.href : "");';

const cliBanner = "#!/usr/bin/env node";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const dim = (t) => paint("2", t);
const cyan = (t) => paint("36", t);
const green = (t) => paint("32", t);
const yellow = (t) => paint("33", t);
const bold = (t) => paint("1", t);

const shared = {
  bundle: true,
  minify: true,
  sourcemap: false,
  metafile: true,
  logLevel: "silent",
};

const browser = {
  ...shared,
  platform: "browser",
  target: "es2022",
};

const node = {
  ...shared,
  platform: "node",
  target: "node20",
};

const cjsImportMeta = {
  define: {
    "import.meta.url": "__importMetaUrl",
  },
  banner: {
    js: cjsImportMetaBanner,
  },
};

const browserCjsImportMeta = {
  define: {
    "import.meta.url": "__browserImportMetaUrl",
  },
  banner: {
    js: browserCjsImportMetaBanner,
  },
};

function formatSize(bytes) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(2)} kB`;
}

function formatMs(ms) {
  return `${Math.round(ms)}ms`;
}

async function runBuild(options) {
  const start = performance.now();
  const result = await esbuild.build(options);
  const elapsed = performance.now() - start;
  const outputs = Object.entries(result.metafile.outputs).map(([file, meta]) => ({
    file: path.relative(rootDir, path.resolve(process.cwd(), file)).replace(/\\/g, "/"),
    bytes: meta.bytes,
    elapsed,
  }));
  return { outputs, warnings: result.warnings };
}

function buildLibrary(pkg, options) {
  const entry = path.join(pkg, "src", "index.ts");
  const isNode = options.platform === "node";

  return [
    runBuild({
      ...options,
      format: "esm",
      entryPoints: [entry],
      outfile: path.join(pkg, "lib", "index.js"),
    }),
    runBuild({
      ...options,
      ...(isNode ? cjsImportMeta : browserCjsImportMeta),
      format: "cjs",
      entryPoints: [entry],
      outfile: path.join(pkg, "lib", "index.cjs"),
    }),
  ];
}

function collectTsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

function emitDeclarations(pkg, { lib = "ES2022", types = [], files } = {}) {
  const start = performance.now();
  const srcDir = path.join(pkg, "src");
  const outDir = path.join(pkg, "lib");
  const entryFiles = files ?? collectTsFiles(srcDir);

  const args = [
    tscBin,
    "--ignoreConfig",
    "--target", "ES2022",
    "--module", "NodeNext",
    "--moduleResolution", "NodeNext",
    "--lib", lib,
    "--rootDir", srcDir,
    "--outDir", outDir,
    "--declaration",
    "--declarationMap", "false",
    "--emitDeclarationOnly",
    "--strict",
    "--noUnusedLocals",
    "--noUnusedParameters",
    "--noFallthroughCasesInSwitch",
    "--skipLibCheck",
  ];

  if (types.length > 0) {
    args.push("--types", types.join(","));
  }

  args.push(...entryFiles);

  execFileSync(process.execPath, args, { cwd: rootDir, stdio: "inherit" });
  return performance.now() - start;
}

const TARGETS = {
  browser: {
    label: "@gcss/browser",
    bundle: () => buildLibrary(Browser, browser),
    types: () => emitDeclarations(Browser, { lib: "ES2022,DOM" }),
  },
  lsp: {
    label: "@gcss/lsp",
    bundle: () => [
      ...buildLibrary(Lsp, browser),
      runBuild({
        ...node,
        format: "esm",
        entryPoints: [path.join(Lsp, "src", "server.ts")],
        outfile: path.join(Lsp, "lib", "server.js"),
      }),
      runBuild({
        ...node,
        ...cjsImportMeta,
        format: "cjs",
        entryPoints: [path.join(Lsp, "src", "server.ts")],
        outfile: path.join(Lsp, "lib", "server.cjs"),
      }),
      runBuild({
        ...node,
        format: "esm",
        entryPoints: [path.join(Lsp, "src", "cli.ts")],
        outfile: path.join(Lsp, "bin", "gcss-lsp.js"),
        banner: { js: cliBanner },
      }),
    ],
    types: () => emitDeclarations(Lsp, { lib: "ES2022,DOM", types: ["node"] }),
  },
  dotgcss: {
    label: "dotgcss",
    bundle: () => [
      ...buildLibrary(Dotgcss, { ...node, external: ["@gcss/browser"] }),
      runBuild({
        ...node,
        format: "esm",
        external: ["@gcss/browser"],
        entryPoints: [path.join(Dotgcss, "src", "gcss.ts")],
        outfile: path.join(Dotgcss, "bin", "gcss.js"),
        banner: { js: cliBanner },
      }),
    ],
    types: () => emitDeclarations(Dotgcss, { lib: "ES2022", types: ["node"] }),
  },
  vite: {
    label: "@gcss/vite",
    bundle: () => buildLibrary(Vite, { ...node, external: ["dotgcss", "vite"] }),
    types: () => emitDeclarations(Vite, { lib: "ES2022", types: ["node"] }),
  },
};

const ORDER = ["browser", "lsp", "dotgcss", "vite"];
const requested = process.argv.slice(2);
const selected = requested.length > 0 ? requested : ORDER;

for (const name of selected) {
  if (!TARGETS[name]) {
    console.error(`Unknown target "${name}". Expected one of: ${ORDER.join(", ")}`);
    process.exit(1);
  }
}

const totalStart = performance.now();
let totalBundles = 0;
let totalWarnings = 0;

const bundledEntries = await Promise.all(
  selected.map(async (name) => [name, await Promise.all(TARGETS[name].bundle())]),
);
const bundledMap = new Map(bundledEntries);

console.log(`${bold(cyan("gcss"))} ${dim(`building ${selected.length} package(s)...`)}\n`);

for (const name of ORDER) {
  if (!selected.includes(name)) continue;

  const target = TARGETS[name];
  const results = bundledMap.get(name);
  const outputs = results.flatMap((r) => r.outputs).sort((a, b) => a.file.localeCompare(b.file));
  const warnings = results.flatMap((r) => r.warnings);
  const maxFileLen = Math.max(...outputs.map((o) => o.file.length));

  console.log(`${bold(target.label)}`);
  for (const out of outputs) {
    totalBundles++;
    console.log(
      `  ${green("✓")} ${out.file.padEnd(maxFileLen)}  ${dim(formatSize(out.bytes).padStart(9))}  ${dim(formatMs(out.elapsed).padStart(6))}`,
    );
  }

  if (warnings.length > 0) {
    totalWarnings += warnings.length;
    const formatted = await esbuild.formatMessages(warnings, { kind: "warning", color: useColor });
    for (const msg of formatted) {
      console.log(`  ${yellow("▲")} ${msg.trimEnd()}`);
    }
  }

  const dtsElapsed = target.types();
  console.log(`  ${green("✓")} ${dim(`packages/${name}/lib/*.d.ts`.padEnd(maxFileLen))}  ${dim("types".padStart(9))}  ${dim(formatMs(dtsElapsed).padStart(6))}\n`);
}

const totalSec = ((performance.now() - totalStart) / 1000).toFixed(2);
const warnSummary = totalWarnings > 0 ? yellow(`${totalWarnings} warning(s)`) : dim("0 warnings");
console.log(
  `${bold(green("done"))}  ${selected.length} package(s) · ${totalBundles} bundle(s) · ${warnSummary} · ${dim(`${totalSec}s`)}`,
);
