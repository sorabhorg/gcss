import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {
  colors,
  complete,
  definition,
  diagnostics,
  format,
  getLspVersion,
  hover,
  initLsp,
  isLspInitialized,
  previewDoc,
  symbols,
} from "./lsp.js";
import type { LspPosition } from "./types.js";

export interface NodeLspInitOptions {
  /** Explicit path to `gcss-lsp.wasm`. Defaults to `GCSS_LSP_WASM_PATH` or bundled `wasm/gcss-lsp.wasm`. */
  wasmPath?: string;
  /** Explicit path to Go's `wasm_exec.js`. Defaults to bundled `wasm/wasm_exec.js`. */
  wasmExecPath?: string;
}

export interface StartLspServerOptions extends NodeLspInitOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  /** When true (default for CLI), `exit` terminates the Node process with code 0/1. */
  exitProcess?: boolean;
}

interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const TRIGGER_CHARACTERS = ["$", "@", "!", ".", ":", "{", "|", "\"", "'"];

function resolveLocalAsset(subPath: string, overridePath?: string): string {
  if (overridePath) {
    if (!existsSync(overridePath)) {
      throw new Error(`GCSS LSP asset override not found: ${overridePath}`);
    }
    return overridePath;
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const pkgRoot = path.resolve(currentDir, "..");
  const candidate = path.resolve(pkgRoot, subPath);
  if (existsSync(candidate)) {
    return candidate;
  }

  throw new Error(
    `Could not locate @gcss/lsp/${subPath}. Build gcss-lsp.wasm from core/src/cmd/wasm-lsp or set GCSS_LSP_WASM_PATH.`,
  );
}

let nodeLspReady: Promise<void> | undefined;

/**
 * Loads Go's `wasm_exec.js` and `gcss-lsp.wasm` in Node.js without requiring
 * a native LSP binary or the compiler WASM artifact.
 */
export async function initNodeLsp(options: NodeLspInitOptions = {}): Promise<void> {
  if (isLspInitialized()) return;
  if (nodeLspReady) return nodeLspReady;

  nodeLspReady = (async () => {
    const g = globalThis as {
      Go?: unknown;
      require?: NodeRequire;
    };

    if (typeof g.Go !== "function") {
      const wasmExecPath = resolveLocalAsset("wasm/wasm_exec.js", options.wasmExecPath);
      const script = readFileSync(wasmExecPath, "utf8");
      g.require ??= createRequire(import.meta.url);
      vm.runInThisContext(script, { filename: wasmExecPath });
    }

    const wasmPath = resolveLocalAsset(
      "wasm/gcss-lsp.wasm",
      options.wasmPath ?? process.env.GCSS_LSP_WASM_PATH,
    );
    const wasmBytes = readFileSync(wasmPath);
    await initLsp({ wasm: wasmBytes });
  })().catch((err) => {
    nodeLspReady = undefined;
    throw err;
  });

  return nodeLspReady;
}

function writeMessage(output: NodeJS.WritableStream, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.from(`Content-Length: ${body.byteLength}\r\n\r\n`, "ascii");
  output.write(Buffer.concat([header, body]));
}

function publishDiagnostics(output: NodeJS.WritableStream, uri: string, text: string): void {
  writeMessage(output, {
    jsonrpc: "2.0",
    method: "textDocument/publishDiagnostics",
    params: {
      uri,
      diagnostics: diagnostics(uri, text),
    },
  });
}

function getTextDoc(params: Record<string, unknown> | undefined): { uri: string; text: string } {
  const td = (params?.textDocument ?? {}) as { uri?: string; text?: string };
  return { uri: td.uri ?? "", text: td.text ?? "" };
}

function getPosition(params: Record<string, unknown> | undefined): LspPosition {
  const pos = (params?.position ?? {}) as { line?: number; character?: number };
  return { line: pos.line ?? 0, character: pos.character ?? 0 };
}

/**
 * Starts a Content-Length-framed JSON-RPC 2.0 GCSS Language Server backed by `gcss-lsp.wasm`.
 */
export async function startLspServer(options: StartLspServerOptions = {}): Promise<void> {
  await initNodeLsp({
    wasmPath: options.wasmPath,
    wasmExecPath: options.wasmExecPath,
  });

  const input: NodeJS.ReadableStream = options.input ?? process.stdin;
  const output: NodeJS.WritableStream = options.output ?? process.stdout;
  const shouldExit = options.exitProcess ?? false;
  const docs = new Map<string, string>();
  let shutdownRequested = false;
  let buffer = Buffer.alloc(0);
  let closed = false;

  const handleMessage = (msg: RpcMessage): void => {
    const hasId = msg.id !== undefined && msg.id !== null;
    const reply = (result: unknown) => {
      if (hasId) {
        writeMessage(output, { jsonrpc: "2.0", id: msg.id, result });
      }
    };

    switch (msg.method) {
      case "initialize":
        reply({
          capabilities: {
            textDocumentSync: 1,
            completionProvider: { triggerCharacters: TRIGGER_CHARACTERS },
            hoverProvider: true,
            definitionProvider: true,
            documentSymbolProvider: true,
            documentFormattingProvider: true,
            colorProvider: true,
          },
          serverInfo: {
            name: "gcss-lsp",
            version: getLspVersion(),
          },
        });
        return;

      case "initialized":
        return;

      case "shutdown":
        shutdownRequested = true;
        reply(null);
        return;

      case "exit":
        closed = true;
        if (shouldExit) {
          process.exit(shutdownRequested ? 0 : 1);
        }
        return;

      case "textDocument/didOpen": {
        const { uri, text } = getTextDoc(msg.params);
        if (uri) {
          docs.set(uri, text);
          publishDiagnostics(output, uri, text);
        }
        return;
      }

      case "textDocument/didChange": {
        const { uri } = getTextDoc(msg.params);
        const changes = (msg.params?.contentChanges ?? []) as Array<{ text?: string }>;
        if (uri && changes.length > 0) {
          const text = changes[changes.length - 1].text ?? "";
          docs.set(uri, text);
          publishDiagnostics(output, uri, text);
        }
        return;
      }

      case "textDocument/didClose": {
        const { uri } = getTextDoc(msg.params);
        if (uri) {
          docs.delete(uri);
          writeMessage(output, {
            jsonrpc: "2.0",
            method: "textDocument/publishDiagnostics",
            params: { uri, diagnostics: [] },
          });
        }
        return;
      }

      case "textDocument/completion": {
        const { uri } = getTextDoc(msg.params);
        reply(complete(uri, docs.get(uri) ?? "", getPosition(msg.params)));
        return;
      }

      case "textDocument/hover": {
        const { uri } = getTextDoc(msg.params);
        reply(hover(docs.get(uri) ?? "", getPosition(msg.params)));
        return;
      }

      case "textDocument/definition": {
        const { uri } = getTextDoc(msg.params);
        reply(definition(uri, docs.get(uri) ?? "", getPosition(msg.params)));
        return;
      }

      case "textDocument/documentSymbol": {
        const { uri } = getTextDoc(msg.params);
        reply(symbols(docs.get(uri) ?? ""));
        return;
      }

      case "textDocument/documentColor": {
        const { uri } = getTextDoc(msg.params);
        reply(colors(docs.get(uri) ?? ""));
        return;
      }

      case "textDocument/colorPresentation":
        // gcss-lsp.wasm does not currently export gcssLspColorPresentation.
        reply([]);
        return;

      case "textDocument/formatting": {
        const { uri } = getTextDoc(msg.params);
        reply(format(docs.get(uri) ?? ""));
        return;
      }

      case "gcss/previewDoc": {
        const { uri } = getTextDoc(msg.params);
        reply({ markdown: previewDoc(docs.get(uri) ?? "") });
        return;
      }

      default:
        reply(null);
    }
  };

  await new Promise<void>((resolve) => {
    const finish = () => {
      if (!closed) {
        closed = true;
      }
      resolve();
    };

    const drain = () => {
      while (!closed) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd < 0) return;

        const headerText = buffer.subarray(0, headerEnd).toString("ascii");
        let contentLength = -1;
        for (const line of headerText.split("\r\n")) {
          if (line.toLowerCase().startsWith("content-length:")) {
            const raw = line.slice("content-length:".length).trim();
            const parsed = Number.parseInt(raw, 10);
            if (Number.isFinite(parsed) && parsed >= 0) {
              contentLength = parsed;
            }
          }
        }
        if (contentLength < 0) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }

        const totalLength = headerEnd + 4 + contentLength;
        if (buffer.byteLength < totalLength) return;

        const body = buffer.subarray(headerEnd + 4, totalLength).toString("utf8");
        buffer = buffer.subarray(totalLength);

        try {
          const msg = JSON.parse(body) as RpcMessage;
          handleMessage(msg);
          if (closed) {
            resolve();
            return;
          }
        } catch {
          // Ignore malformed JSON-RPC payloads.
        }
      }
    };

    input.on("data", (chunk: Buffer | string) => {
      const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
      buffer = Buffer.concat([buffer, part]);
      drain();
    });
    input.once("end", finish);
    input.once("close", finish);
  });
}
