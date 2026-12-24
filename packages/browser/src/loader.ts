import type { GcssWasmGlobals, GoConstructor, WasmSource } from "./types.js";

export function getWasmGlobals(): GcssWasmGlobals {
  return globalThis as unknown as GcssWasmGlobals;
}

const SCRIPT_PROMISES_KEY = Symbol.for("gcss.wasmExecScriptPromises");

function getScriptPromiseMap(): Map<string, Promise<void>> {
  const g = globalThis as Record<symbol, unknown>;
  if (!(g[SCRIPT_PROMISES_KEY] instanceof Map)) {
    g[SCRIPT_PROMISES_KEY] = new Map<string, Promise<void>>();
  }
  return g[SCRIPT_PROMISES_KEY] as Map<string, Promise<void>>;
}

function loadScriptOnce(url: string): Promise<void> {
  const scriptPromises = getScriptPromiseMap();
  const existing = scriptPromises.get(url);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromises.delete(url);
      reject(new Error(`Failed to load Go WASM runtime script: ${url}`));
    };
    document.head.appendChild(script);
  });

  scriptPromises.set(url, promise);
  return promise;
}

export async function ensureGoConstructor(wasmExecUrl?: string | URL): Promise<GoConstructor> {
  const globals = getWasmGlobals();
  if (typeof globals.Go === "function") {
    return globals.Go;
  }

  if (typeof document !== "undefined") {
    const src = wasmExecUrl
      ? String(wasmExecUrl)
      : new URL("../wasm/wasm_exec.js", import.meta.url).href;
    await loadScriptOnce(src);
    if (typeof globals.Go === "function") {
      return globals.Go;
    }
  }

  throw new Error(
    "Go WASM runtime (globalThis.Go) is not loaded. Include @gcss/browser/wasm/wasm_exec.js or pass wasmExecUrl.",
  );
}

function toArrayBuffer(view: ArrayBufferView): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
}

async function instantiateFromResponse(
  response: Response,
  imports: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  if (!response.ok) {
    throw new Error(`Failed to fetch GCSS WASM (${response.status} ${response.statusText})`);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (
    typeof WebAssembly.instantiateStreaming === "function" &&
    contentType.includes("application/wasm")
  ) {
    const { instance } = await WebAssembly.instantiateStreaming(response, imports);
    return instance;
  }

  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, imports);
  return instance;
}

/**
 * Instantiates a Go WebAssembly module from a URL, Response, bytes, or compiled Module
 * and starts its `main()` loop without blocking the caller.
 */
export async function instantiateGoWasm(
  source: WasmSource,
  wasmExecUrl?: string | URL,
): Promise<WebAssembly.Instance> {
  const Go = await ensureGoConstructor(wasmExecUrl);
  const go = new Go();
  let instance: WebAssembly.Instance;

  if (source instanceof WebAssembly.Module) {
    instance = await WebAssembly.instantiate(source, go.importObject);
  } else if (source instanceof Response) {
    instance = await instantiateFromResponse(source, go.importObject);
  } else if (source instanceof ArrayBuffer) {
    const result = await WebAssembly.instantiate(source, go.importObject);
    instance = result.instance;
  } else if (ArrayBuffer.isView(source)) {
    const result = await WebAssembly.instantiate(toArrayBuffer(source), go.importObject);
    instance = result.instance;
  } else {
    const response = await fetch(String(source));
    instance = await instantiateFromResponse(response, go.importObject);
  }

  // Go WASM main() parks forever on `select {}` so do not await go.run().
  void go.run(instance);
  return instance;
}
