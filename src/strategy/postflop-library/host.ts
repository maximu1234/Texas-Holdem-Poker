/**
 * Read-only library host. It binds to 127.0.0.1 and opens only
 * library/packages/<datasetId>/<version> under the configured root.
 * Study lookup does not open a solver save.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { SpotKey, StrategyLookupMissReason, StrategyLookupResult } from "../types.js";
import { closeLibrary, lookupHand, openLibrary, type OpenedLibrary } from "./reader.js";

const SAFE_NAME = /^[A-Za-z0-9._+-]+$/;

export function defaultLibraryRoot(): string {
  return join(homedir(), "Library", "Application Support", "Personal Poker Academy", "library");
}

export interface LibraryHost {
  url: string;
  port: number;
  close(): Promise<void>;
}

interface FailedPackage {
  datasetId: string;
  datasetVersion: string;
  detail: string;
}

interface HostState {
  root: string;
  libraries: OpenedLibrary[];
  failed: FailedPackage[];
}

function miss(reason: StrategyLookupMissReason, detail?: string): StrategyLookupResult {
  return detail ? { kind: "miss", reason, detail } : { kind: "miss", reason };
}

function insideRoot(root: string, dir: string): boolean {
  const base = resolve(root);
  const target = resolve(dir);
  return target === base || target.startsWith(base + sep);
}

function packageDirs(root: string): Array<{ id: string; version: string; dir: string }> {
  const packages = join(root, "packages");
  if (!insideRoot(root, packages)) return [];
  let ids: string[] = [];
  try {
    if (!statSync(packages).isDirectory()) return [];
    ids = readdirSync(packages);
  } catch {
    return [];
  }
  const found: Array<{ id: string; version: string; dir: string }> = [];
  for (const id of ids) {
    if (!SAFE_NAME.test(id)) continue;
    const idDir = join(packages, id);
    if (!insideRoot(packages, idDir)) continue;
    let versions: string[] = [];
    try {
      if (!statSync(idDir).isDirectory()) continue;
      versions = readdirSync(idDir);
    } catch {
      continue;
    }
    for (const version of versions) {
      if (!SAFE_NAME.test(version)) continue;
      const dir = join(idDir, version);
      if (!insideRoot(idDir, dir)) continue;
      try {
        if (!statSync(dir).isDirectory()) continue;
      } catch {
        continue;
      }
      found.push({ id, version, dir });
    }
  }
  return found;
}

export function openLibraryRoot(root: string): HostState {
  const state: HostState = { root, libraries: [], failed: [] };
  for (const entry of packageDirs(root)) {
    try {
      const library = openLibrary(entry.dir);
      if (library.manifest.datasetId !== entry.id || library.manifest.datasetVersion !== entry.version) {
        closeLibrary(library);
        state.failed.push({ datasetId: entry.id, datasetVersion: entry.version, detail: "identity" });
        continue;
      }
      state.libraries.push(library);
    } catch {
      state.failed.push({ datasetId: entry.id, datasetVersion: entry.version, detail: "package" });
    }
  }
  return state;
}

export function closeLibraryRoot(state: HostState): void {
  for (const library of state.libraries) closeLibrary(library);
  state.libraries = [];
}

function libraryFor(state: HostState, datasetId: string, datasetVersion: string): OpenedLibrary | undefined {
  return state.libraries.find(
    (library) => library.manifest.datasetId === datasetId && library.manifest.datasetVersion === datasetVersion,
  );
}

export function queryLibrary(state: HostState, body: unknown): StrategyLookupResult {
  if (!body || typeof body !== "object") return miss("unknown-required-field", "request");
  const record = body as Record<string, unknown>;
  if ("path" in record || "file" in record || "root" in record || "gto" in record) {
    return miss("unknown-required-field", "path");
  }
  const datasetId = record.datasetId;
  const datasetVersion = record.datasetVersion;
  const handKey = record.handKey;
  const spot = record.spot;
  if (typeof datasetId !== "string" || !datasetId) return miss("unknown-required-field", "dataset-id");
  if (typeof datasetVersion !== "string" || !datasetVersion) return miss("unknown-required-field", "dataset-version");
  if (typeof handKey !== "string") return miss("unknown-required-field", "hand-key");
  if (!spot || typeof spot !== "object") return miss("unknown-required-field", "spot");
  const failed = state.failed.find((item) => item.datasetId === datasetId && item.datasetVersion === datasetVersion);
  if (failed) return miss("validation-failed", failed.detail);
  const knownId = state.libraries.some((library) => library.manifest.datasetId === datasetId)
    || state.failed.some((item) => item.datasetId === datasetId);
  const library = libraryFor(state, datasetId, datasetVersion);
  if (!library) {
    if (!knownId && state.libraries.length === 0 && state.failed.length === 0) {
      return miss("no-dataset", "package-missing");
    }
    if (!knownId) return miss("no-dataset", "package-missing");
    return miss("unknown-required-field", "dataset-version");
  }
  try {
    return lookupHand(library, spot as SpotKey, handKey);
  } catch {
    return miss("validation-failed", "block-read");
  }
}

function health(state: HostState) {
  const packages = [
    ...state.libraries.map((library) => ({
      datasetId: library.manifest.datasetId,
      datasetVersion: library.manifest.datasetVersion,
      qualityLabel: library.provenance.qualityLabel,
      validationStatus: library.provenance.validationStatus,
      nodeCount: library.manifest.nodeCount,
      available: true,
    })),
    ...state.failed.map((item) => ({
      datasetId: item.datasetId,
      datasetVersion: item.datasetVersion,
      qualityLabel: "unavailable",
      validationStatus: "failed",
      nodeCount: 0,
      available: false,
    })),
  ];
  return { ok: true, bind: "127.0.0.1", packages };
}

function cors(origin: string | undefined): Record<string, string> {
  if (!origin || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "Origin",
  };
}

function send(res: ServerResponse, status: number, body: unknown, origin: string | undefined): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...cors(origin),
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    size += bytes.byteLength;
    if (size > 65_536) throw new Error("size");
    chunks.push(bytes);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(body);
  if (!text.trim()) return {};
  return JSON.parse(text) as unknown;
}

function loopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export function listenLibraryHost(options?: { port?: number; root?: string }): Promise<LibraryHost> {
  const root = options?.root ?? defaultLibraryRoot();
  const port = options?.port ?? 0;
  const state = openLibraryRoot(root);
  const server: Server = createServer((req, res) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    if (!loopback(req.socket.remoteAddress)) {
      send(res, 403, miss("no-dataset", "helper-unavailable"), origin);
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors(origin));
      res.end();
      return;
    }
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && path === "/v1/health") {
      send(res, 200, health(state), origin);
      return;
    }
    if (req.method === "POST" && path === "/v1/lookup") {
      void readJson(req)
        .then((body) => send(res, 200, queryLibrary(state, body), origin))
        .catch(() => send(res, 200, miss("unknown-required-field", "request"), origin));
      return;
    }
    send(res, 200, miss("unknown-required-field", "route"), origin);
  });
  return new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      resolveListen({
        url: `http://127.0.0.1:${bound}`,
        port: bound,
        close: () =>
          new Promise((done, fail) => {
            closeLibraryRoot(state);
            server.close((error) => (error ? fail(error) : done()));
          }),
      });
    });
  });
}
