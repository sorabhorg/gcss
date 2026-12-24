import process from "node:process";
import { getLspVersion } from "./lsp.js";
import { initNodeLsp, startLspServer } from "./server.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let wasmPath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--version" || a === "-v") {
      await initNodeLsp({ wasmPath });
      console.log(`gcss-lsp ${getLspVersion()}`);
      return;
    }
    if (a === "--wasm" && i + 1 < args.length) {
      wasmPath = args[++i];
      continue;
    }
  }

  await startLspServer({
    wasmPath,
    exitProcess: true,
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
