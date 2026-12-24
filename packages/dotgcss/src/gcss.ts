import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { tryResolveBinary } from "./platform.js";
import { spawnBinary } from "./sdk.js";
import { compileWithWasm, getUsageWithWasm, getVersionWithWasm } from "./wasm-fallback.js";

interface GcssConfig {
  include?: string[];
  outDir?: string;
  sourcemap?: boolean;
  minify?: boolean;
  banner?: string;
}

interface BuildTarget {
  input: string;
  output: string;
}

const SKIP_DIRS = new Set(["node_modules", ".git", "bin"]);

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function readFlagValue(args: string[], index: number): [string, number] {
  const arg = args[index];
  const eq = arg.indexOf("=");
  if (eq >= 0) return [arg.slice(eq + 1), index];
  if (index + 1 < args.length) return [args[index + 1], index + 1];
  return ["", index];
}

function walkGcssFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walkGcssFiles(path.join(dir, entry.name), out);
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".gcss") && !entry.name.endsWith(".d.gcss")) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function globToRegExp(glob: string): RegExp {
  const norm = glob.replace(/\\/g, "/").replace(/^\.\//, "");
  const escaped = norm
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function resolveTargets(cfg: GcssConfig, rootDir: string): BuildTarget[] {
  const absRoot = path.resolve(rootDir);
  const outDir = path.resolve(absRoot, cfg.outDir || "dist");
  const includes = cfg.include && cfg.include.length > 0 ? cfg.include : ["**/*.gcss"];
  const targets: BuildTarget[] = [];
  const seen = new Set<string>();

  const addTarget = (input: string, output: string) => {
    const absIn = path.resolve(input);
    if (seen.has(absIn)) return;
    seen.add(absIn);
    targets.push({ input: absIn, output: path.resolve(output) });
  };

  for (let i = 0; i < includes.length; i++) {
    const entry = includes[i].trim();
    if (!entry) continue;

    // Explicit pair: [input.gcss, output.css]
    if (
      entry.toLowerCase().endsWith(".gcss") &&
      !entry.includes("*") &&
      !entry.includes("?") &&
      i + 1 < includes.length &&
      includes[i + 1].trim().toLowerCase().endsWith(".css")
    ) {
      addTarget(path.resolve(absRoot, entry), path.resolve(absRoot, includes[i + 1].trim()));
      i++;
      continue;
    }

    const clean = entry.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    if (!clean.includes("*") && !clean.includes("?")) {
      const full = path.resolve(absRoot, clean);
      if (existsSync(full) && statSync(full).isDirectory()) {
        for (const f of walkGcssFiles(full).sort()) {
          const rel = path.relative(full, f).replace(/\.gcss$/, ".css");
          addTarget(f, path.join(outDir, rel));
        }
        continue;
      }
      if (existsSync(full)) {
        const rel = path.relative(absRoot, full).replace(/\.gcss$/, ".css");
        addTarget(full, path.join(outDir, rel));
        continue;
      }
    }

    // Wildcard like "./*" or "dir/*" recurses all .gcss files inside that directory.
    if (clean === "*") {
      for (const f of walkGcssFiles(absRoot).sort()) {
        const rel = path.relative(absRoot, f).replace(/\.gcss$/, ".css");
        addTarget(f, path.join(outDir, rel));
      }
      continue;
    }

    if (clean.endsWith("/*") && !clean.slice(0, -2).includes("*") && !clean.slice(0, -2).includes("?")) {
      const baseDir = path.resolve(absRoot, clean.slice(0, -2));
      if (existsSync(baseDir) && statSync(baseDir).isDirectory()) {
        for (const f of walkGcssFiles(baseDir).sort()) {
          const rel = path.relative(baseDir, f).replace(/\.gcss$/, ".css");
          addTarget(f, path.join(outDir, rel));
        }
      }
      continue;
    }

    const re = globToRegExp(clean);
    for (const f of walkGcssFiles(absRoot).sort()) {
      const rel = path.relative(absRoot, f).replace(/\\/g, "/");
      if (re.test(rel)) {
        addTarget(f, path.join(outDir, rel.replace(/\.gcss$/, ".css")));
      }
    }
  }

  return targets;
}

function applyBanner(css: string, banner: string): string {
  const normalized = banner.replaceAll("\\n", "\n").trim();
  return normalized && css.trim() ? `${normalized}\n${css}` : css;
}

async function compileWasmTargets(
  targets: BuildTarget[],
  opts: { minify: boolean; sourcemap: boolean; banner: string },
): Promise<number> {
  if (targets.length === 0) {
    console.log("gcss (wasm)  no .gcss files matched");
    return 0;
  }

  const start = performance.now();
  let built = 0;
  let skipped = 0;
  const failures: Array<{ input: string; error: string }> = [];

  for (const target of targets) {
    try {
      const src = readFileSync(target.input, "utf8");
      const res = await compileWithWasm(src, {
        minify: opts.minify,
        sourcemap: opts.sourcemap,
      });
      if (res.stderr) process.stderr.write(res.stderr);

      const finalCss = applyBanner(res.css, opts.banner);
      if (!finalCss.trim()) {
        skipped++;
        continue;
      }

      mkdirSync(path.dirname(target.output), { recursive: true });
      writeFileSync(target.output, finalCss, "utf8");
      if (opts.sourcemap && res.sourceMap) {
        writeFileSync(`${target.output}.map`, res.sourceMap, "utf8");
      }
      built++;
    } catch (err) {
      failures.push({
        input: path.relative(process.cwd(), target.input).replace(/\\/g, "/"),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const elapsed = (performance.now() - start).toFixed(2);
  const parts = [`${built} built`];
  if (skipped > 0) parts.push(`${skipped} skipped`);
  parts.push(failures.length > 0 ? `${failures.length} failed` : "0 errors");
  parts.push(`${elapsed}ms`);
  console.log(`gcss (wasm)  ${parts.join(" · ")}`);

  if (failures.length > 0) {
    for (const f of failures) {
      console.error(`  ✖ ${f.input}  ${f.error}`);
    }
    return 1;
  }
  return 0;
}

async function runWasmCli(args: string[]): Promise<number> {
  if (args[0] === "--help" || args[0] === "-h" || args[0] === "help") {
    process.stdout.write(await getUsageWithWasm());
    return 0;
  }
  if (args[0] === "--version" || args[0] === "-v") {
    console.log(await getVersionWithWasm());
    return 0;
  }
  if (args[0] === "watch") {
    console.error(
      `No native gcss binary found for ${process.platform}-${process.arch}. "watch" requires a native binary.`,
    );
    return 1;
  }
  if (args[0] === "init") {
    console.error(
      `No native gcss binary found for ${process.platform}-${process.arch}. "init" requires a native binary.`,
    );
    return 1;
  }

  const list = args[0] === "build" ? args.slice(1) : args;
  let configPath = "";
  let hasMinify = false;
  let minify = false;
  let hasSourceMap = false;
  let sourcemap = false;
  let hasBanner = false;
  let banner = "";
  let inPath = "";
  let outPath = "";
  const positionals: string[] = [];

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a === "-m" || a === "--minify") {
      hasMinify = true;
      minify = true;
    } else if (a === "--no-minify" || a === "-no-minify" || a === "-m=false" || a === "--minify=false") {
      hasMinify = true;
      minify = false;
    } else if (a === "--sourcemap" || a === "-sourcemap") {
      hasSourceMap = true;
      sourcemap = true;
    } else if (a === "--no-sourcemap" || a === "-no-sourcemap" || a === "--sourcemap=false") {
      hasSourceMap = true;
      sourcemap = false;
    } else if (a === "--banner" || a === "-banner" || a.startsWith("--banner=") || a.startsWith("-banner=")) {
      hasBanner = true;
      [banner, i] = readFlagValue(list, i);
    } else if (a === "-config" || a === "--config" || a.startsWith("-config=") || a.startsWith("--config=")) {
      [configPath, i] = readFlagValue(list, i);
    } else if (a === "-i" || a === "--input" || a === "-input" || a.startsWith("-i=") || a.startsWith("--input=") || a.startsWith("-input=")) {
      [inPath, i] = readFlagValue(list, i);
    } else if (a === "-o" || a === "--output" || a === "-output" || a.startsWith("-o=") || a.startsWith("--output=") || a.startsWith("-output=")) {
      [outPath, i] = readFlagValue(list, i);
    } else {
      positionals.push(a);
    }
  }

  const effectiveInput = inPath || positionals[0] || "";
  const useConfig =
    configPath !== "" ||
    (effectiveInput === "" && outPath === "" && existsSync("gcss.config.json"));

  if (useConfig) {
    const cfgFile = path.resolve(configPath || "gcss.config.json");
    if (!existsSync(cfgFile)) {
      console.error(`Config file not found: ${cfgFile}`);
      return 1;
    }
    const cfg = JSON.parse(readFileSync(cfgFile, "utf8")) as GcssConfig;
    const effectiveCfg: GcssConfig = {
      include: effectiveInput ? [effectiveInput] : cfg.include,
      outDir: outPath || cfg.outDir || "dist",
      minify: hasMinify ? minify : Boolean(cfg.minify),
      sourcemap: hasSourceMap ? sourcemap : Boolean(cfg.sourcemap),
      banner: hasBanner ? banner : cfg.banner ?? "",
    };
    const targets = resolveTargets(effectiveCfg, path.dirname(cfgFile));
    return compileWasmTargets(targets, {
      minify: Boolean(effectiveCfg.minify),
      sourcemap: Boolean(effectiveCfg.sourcemap),
      banner: effectiveCfg.banner ?? "",
    });
  }

  if (
    effectiveInput &&
    effectiveInput !== "-" &&
    (effectiveInput.includes("*") || effectiveInput.includes("?") || (existsSync(effectiveInput) && statSync(effectiveInput).isDirectory()))
  ) {
    const targets = resolveTargets({ include: [effectiveInput], outDir: outPath || "dist" }, ".");
    return compileWasmTargets(targets, {
      minify: hasMinify && minify,
      sourcemap: hasSourceMap && sourcemap,
      banner: hasBanner ? banner : "",
    });
  }

  const input =
    !effectiveInput || effectiveInput === "-"
      ? await readStdin()
      : readFileSync(effectiveInput, "utf8");

  const res = await compileWithWasm(input, {
    minify: hasMinify && minify,
    sourcemap: hasSourceMap && sourcemap,
  });
  if (res.stderr) process.stderr.write(res.stderr);

  const finalCss = applyBanner(res.css, hasBanner ? banner : "");

  if (outPath) {
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, finalCss, "utf8");
    if (hasSourceMap && sourcemap && res.sourceMap) {
      writeFileSync(`${outPath}.map`, res.sourceMap, "utf8");
    }
    return 0;
  }

  process.stdout.write(finalCss);
  return 0;
}

try {
  const args = process.argv.slice(2);
  const code = tryResolveBinary("gcss")
    ? await spawnBinary("gcss", args)
    : await runWasmCli(args);
  process.exit(code);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
