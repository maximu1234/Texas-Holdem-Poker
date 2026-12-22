import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { spotFingerprint } from "../../src/strategy/store.js";
import { lookupLibraryHand, normalizeLookupResponse, readLibraryHost } from "../../src/strategy/postflop-library/client.js";
import { listenLibraryHost, type LibraryHost } from "../../src/strategy/postflop-library/host.js";
import {
  PILOT_DATASET_ID,
  PILOT_DATASET_VERSION,
  pilotRootSpot,
  pilotTurnDonkSpot,
} from "../../src/strategy/postflop-library/pilot.js";
import { closeLibrary, openLibrary, spotFor } from "../../src/strategy/postflop-library/reader.js";
import type { DecisionRecord, StrategyLookupResult } from "../../src/strategy/types.js";

const FULL_ROOT = join(homedir(), "Library", "Application Support", "Personal Poker Academy", "library");
const FIXTURE = fileURLToPath(new URL("./fixtures/plib-ahkd2c", import.meta.url));
const ROOT_CHECK = 0.967959463596344;

function copyFixture(dest: string, mutate?: (dir: string) => void): void {
  mkdirSync(dest, { recursive: true });
  cpSync(FIXTURE, dest, { recursive: true });
  mutate?.(dest);
}

describe("library host", () => {
  const scratch = mkdtempSync(join(tmpdir(), "plib-host-"));
  let full: LibraryHost;
  let empty: LibraryHost;
  let damaged: LibraryHost;
  let fixtureSpot = pilotRootSpot();

  beforeAll(async () => {
    const clean = openLibrary(FIXTURE);
    const root = clean.records.find((record) => record.path === "flop");
    if (!root) throw new Error("fixture root missing");
    fixtureSpot = spotFor(clean, root);
    closeLibrary(clean);
    full = await listenLibraryHost({ port: 0, root: FULL_ROOT });
    empty = await listenLibraryHost({ port: 0, root: join(scratch, "empty") });
    const damagedRoot = join(scratch, "damaged");
    copyFixture(join(damagedRoot, "packages", PILOT_DATASET_ID, "broken-magic"), (dir) => {
      const index = readFileSync(join(dir, "index.plib"));
      index[0] = 0;
      writeFileSync(join(dir, "index.plib"), index);
    });
    copyFixture(join(damagedRoot, "packages", PILOT_DATASET_ID, "iter640-fixture"), (dir) => {
      const blocks = readFileSync(join(dir, "blocks.bin"));
      for (let i = 0; i < blocks.length; i += 64) blocks[i] ^= 0x5a;
      writeFileSync(join(dir, "blocks.bin"), blocks);
    });
    copyFixture(join(damagedRoot, "packages", PILOT_DATASET_ID, PILOT_DATASET_VERSION));
    damaged = await listenLibraryHost({ port: 0, root: damagedRoot });
  }, 60_000);

  afterAll(async () => {
    await full.close();
    await empty.close();
    await damaged.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  it("opens the copied package and names its version", async () => {
    const status = await readLibraryHost(full.url);
    expect(status?.ok).toBe(true);
    const pilot = status?.packages.find(
      (item) => item.datasetId === PILOT_DATASET_ID && item.datasetVersion === PILOT_DATASET_VERSION,
    );
    expect(pilot).toMatchObject({
      datasetId: PILOT_DATASET_ID,
      datasetVersion: PILOT_DATASET_VERSION,
      qualityLabel: "solver-approximation",
      validationStatus: "passed-with-warnings",
      available: true,
    });
    expect(pilot?.decisionNodes).toBe(335_460);
    expect(pilot?.presentHands).toBe(317_817_398);
    expect(pilot?.absentHandSlots).toBe(76_683_562);
    expect(pilot).not.toHaveProperty("nodeCount");
    const sibling = status?.packages.find(
      (item) => item.datasetId === "hu-cash-srp-9s8s6h-b50" && item.datasetVersion === "iter640",
    );
    expect(sibling).toMatchObject({
      datasetId: "hu-cash-srp-9s8s6h-b50",
      datasetVersion: "iter640",
      qualityLabel: "solver-approximation",
      validationStatus: "passed-with-warnings",
      available: true,
    });
    expect(sibling?.decisionNodes).toBe(335_460);
    expect(sibling?.presentHands).toBe(305_806_712);
    expect(sibling?.absentHandSlots).toBe(88_694_248);
  });

  it("returns the root hand through HTTP with the same node the reader builds", async () => {
    const direct = openLibrary(join(FULL_ROOT, "packages", PILOT_DATASET_ID, PILOT_DATASET_VERSION));
    try {
      const root = direct.records.find((record) => record.path === "flop");
      const turn = direct.records.find(
        (record) => record.path === "flop/HU_BB:check/HU_BTN:bet:5/HU_BB:call/turn:3c",
      );
      expect(root).toBeTruthy();
      expect(turn).toBeTruthy();
      expect(spotFingerprint(pilotRootSpot())).toBe(spotFingerprint(spotFor(direct, root!)));
      expect(spotFingerprint(pilotTurnDonkSpot())).toBe(spotFingerprint(spotFor(direct, turn!)));
    } finally {
      closeLibrary(direct);
    }

    const hit = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION, handKey: "2h2d", spot: pilotRootSpot() },
      full.url,
    );
    expect(hit.kind).toBe("hit");
    if (hit.kind !== "hit") return;
    expect(hit.provenance.datasetVersion).toBe(PILOT_DATASET_VERSION);
    expect(hit.provenance.qualityLabel).toBe("solver-approximation");
    expect(hit.provenance.studyAuthorization.allowed).toBe(false);
    expect(hit.node.dataCompleteness).toBe("freqs-without-ev");
    expect(hit.node.evByAction).toBeUndefined();
    const check = hit.node.mix.actions.find((action) => action.type === "check");
    const bet = hit.node.mix.actions.find((action) => action.type === "bet");
    expect(check?.frequency).toBeCloseTo(ROOT_CHECK, 6);
    expect(bet?.toChips).toBe(5);
    const frequencies = hit.node.mix.actions.map((action) => action.frequency);
    expect(frequencies.every((frequency) => frequency === 0)).toBe(false);
    expect(new Set(frequencies).size).toBeGreaterThan(1);
  });

  it("misses an absent hand and does not invent frequencies", async () => {
    const miss = await lookupLibraryHand(
      {
        datasetId: PILOT_DATASET_ID,
        datasetVersion: PILOT_DATASET_VERSION,
        handKey: "3c2d",
        spot: pilotTurnDonkSpot(),
      },
      full.url,
    );
    expect(miss).toEqual({ kind: "miss", reason: "hand-key-missing", detail: "absent-strategy" });
    expect(JSON.stringify(miss)).not.toContain("frequency");
  });

  it("misses a version that was not requested instead of serving iter640", async () => {
    const miss = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: "iter999", handKey: "2h2d", spot: pilotRootSpot() },
      full.url,
    );
    expect(miss).toEqual({ kind: "miss", reason: "unknown-required-field", detail: "dataset-version" });
  });

  it("reports a missing package from an empty catalog", async () => {
    const status = await readLibraryHost(empty.url);
    expect(status?.packages).toEqual([]);
    const miss = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION, handKey: "2h2d", spot: pilotRootSpot() },
      empty.url,
    );
    expect(miss).toEqual({ kind: "miss", reason: "no-dataset", detail: "package-missing" });
  });

  it("keeps a stopped process as a miss", async () => {
    const miss = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION, handKey: "2h2d", spot: pilotRootSpot() },
      "http://127.0.0.1:39991",
    );
    expect(miss).toEqual({ kind: "miss", reason: "no-dataset", detail: "helper-unavailable" });
  });

  it("answers a Chromium preflight for a lookup", async () => {
    const response = await fetch(`${full.url}/v1/lookup`, {
      method: "OPTIONS",
      headers: {
        origin: "http://127.0.0.1:4188",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:4188");
    expect(response.headers.get("access-control-allow-headers")).toBe("content-type");
  });

  it("rejects a path, a bad body, and a route without reading a strategy", async () => {
    const path = await fetch(`${full.url}/v1/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        datasetId: PILOT_DATASET_ID,
        datasetVersion: PILOT_DATASET_VERSION,
        handKey: "2h2d",
        spot: pilotRootSpot(),
        path: "/tmp/postflop-library/srp-ahkd2c/hu-srp-ahkd2c-iter640.gto",
      }),
    }).then((response) => response.json() as Promise<StrategyLookupResult>);
    expect(path).toEqual({ kind: "miss", reason: "unknown-required-field", detail: "path" });

    const bad = await fetch(`${full.url}/v1/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    }).then((response) => response.json() as Promise<StrategyLookupResult>);
    expect(bad).toEqual({ kind: "miss", reason: "unknown-required-field", detail: "request" });

    const route = await fetch(`${full.url}/v1/files`).then((response) => response.json() as Promise<StrategyLookupResult>);
    expect(route).toEqual({ kind: "miss", reason: "unknown-required-field", detail: "route" });
  });

  it("reports a damaged package, a damaged block, and a version that does not match the folder", async () => {
    const magic = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: "broken-magic", handKey: "2h2d", spot: pilotRootSpot() },
      damaged.url,
    );
    expect(magic).toEqual({ kind: "miss", reason: "validation-failed", detail: "integrity" });

    const block = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
      damaged.url,
    );
    expect(block).toEqual({ kind: "miss", reason: "validation-failed", detail: "block-read" });

    const identity = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION, handKey: "2h2d", spot: pilotRootSpot() },
      damaged.url,
    );
    expect(identity).toEqual({ kind: "miss", reason: "validation-failed", detail: "identity" });
    expect(JSON.stringify(identity)).not.toContain("0.9679");
  });

  it("leaves learning history in place when the library misses", async () => {
    const store = new MemoryStorageAdapter();
    const record = {
      id: "dec-library-independent",
      at: "2026-12-18T00:00:00.000Z",
      source: "table",
      decideFirst: true,
      snapshotRef: "snap-library-independent",
      spot: pilotRootSpot(),
      heroHandClass: "22",
      legalActions: [],
      heroAction: { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      sizeMapStatus: "n/a",
      grading: {
        grade: "ungraded",
        method: "none",
        inMix: null,
        evLossAvailable: false,
        unavailableReason: "no-baseline",
        policyId: "od4-unresolved",
        policyVersion: "0",
      },
      gradingRevision: 1,
    } satisfies DecisionRecord;
    await store.appendDecision(record);
    await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION, handKey: "2h2d", spot: pilotRootSpot() },
      "http://127.0.0.1:39991",
    );
    await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: "iter999", handKey: "2h2d", spot: pilotRootSpot() },
      full.url,
    );
    const listed = await store.listDecisions();
    expect(listed.map((item) => item.id)).toEqual(["dec-library-independent"]);
    expect(listed[0]?.datasetVersion).toBeUndefined();
  });

  it("drops frequencies if a miss body still carries them", () => {
    const cleaned = normalizeLookupResponse({
      kind: "miss",
      reason: "hand-key-missing",
      detail: "absent-strategy",
      node: { mix: { actions: [{ type: "check", frequency: 0.5 }, { type: "bet", frequency: 0.5 }] } },
    });
    expect(cleaned).toEqual({ kind: "miss", reason: "hand-key-missing", detail: "absent-strategy" });
  });

  it("does not name a solver save in the host", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../../src/strategy/postflop-library/host.ts", import.meta.url)),
      "utf8",
    );
    const reader = readFileSync(
      fileURLToPath(new URL("../../src/strategy/postflop-library/reader.ts", import.meta.url)),
      "utf8",
    );
    expect(source.includes(".gto")).toBe(false);
    expect(source.includes("PokerData")).toBe(false);
    expect(reader.includes("readFileSync(library.source.gtoPath)")).toBe(false);
    expect(reader.includes("openSync(library.source.gtoPath)")).toBe(false);
  });

  it("canonicalizes a swapped combo and rejects a class label", async () => {
    const swapped = await fetch(`${full.url}/v1/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        datasetId: PILOT_DATASET_ID,
        datasetVersion: PILOT_DATASET_VERSION,
        handKey: "2d2h",
        spot: pilotRootSpot(),
      }),
    }).then((response) => response.json() as Promise<StrategyLookupResult>);
    expect(swapped.kind).toBe("hit");
    if (swapped.kind !== "hit") return;
    expect(swapped.node.handKey).toBe("2h2d");
    const label = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION, handKey: "22", spot: pilotRootSpot() },
      full.url,
    );
    expect(label).toEqual({ kind: "miss", reason: "hand-key-missing", detail: "unknown-hand" });
  });

  it("rejects a zero mix and keeps an even mix", () => {
    const provenance = { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION };
    const zero = normalizeLookupResponse({
      kind: "hit",
      node: { mix: { actions: [{ type: "check", frequency: 0 }, { type: "bet", frequency: 0 }] } },
      provenance,
    });
    expect(zero).toEqual({ kind: "miss", reason: "validation-failed", detail: "response" });
    const even = normalizeLookupResponse(
      {
        kind: "hit",
        node: { mix: { actions: [{ type: "check", frequency: 0.5 }, { type: "bet", frequency: 0.5 }] } },
        provenance,
      },
      { datasetId: PILOT_DATASET_ID, datasetVersion: PILOT_DATASET_VERSION },
    );
    expect(even.kind).toBe("hit");
    const other = normalizeLookupResponse(
      {
        kind: "hit",
        node: { mix: { actions: [{ type: "check", frequency: 1 }] } },
        provenance: { ...provenance, datasetVersion: "iter999" },
      },
      { datasetVersion: PILOT_DATASET_VERSION },
    );
    expect(other).toEqual({ kind: "miss", reason: "validation-failed", detail: "response" });
  });

  it("labels a malformed spot separately from a block read", async () => {
    const response = await fetch(`${full.url}/v1/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        datasetId: PILOT_DATASET_ID,
        datasetVersion: PILOT_DATASET_VERSION,
        handKey: "2h2d",
        spot: {},
      }),
    });
    expect(await response.json()).toEqual({ kind: "miss", reason: "unknown-required-field", detail: "spot" });
  });

  it("withholds CORS from a non-loopback origin", async () => {
    const denied = await fetch(`${full.url}/v1/health`, { headers: { origin: "https://example.com" } });
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
    const dotted = await fetch(`${full.url}/v1/health`, { headers: { origin: "http://127.0.0.1.evil.com" } });
    expect(dotted.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("serves two versions and does not substitute one for the other", async () => {
    const root = join(scratch, "two");
    const older = join(root, "packages", PILOT_DATASET_ID, "iter640-fixture");
    const newerDir = join(root, "packages", PILOT_DATASET_ID, "iter641-fixture");
    copyFixture(older);
    copyFixture(newerDir);
    const manifest = JSON.parse(readFileSync(join(newerDir, "manifest.json"), "utf8")) as {
      datasetVersion: string;
      provenance: { datasetVersion: string; id: string };
    };
    const provenance = {
      ...manifest.provenance,
      datasetVersion: "iter641-fixture",
      id: `${manifest.provenance.id}-iter641`,
    };
    manifest.datasetVersion = "iter641-fixture";
    manifest.provenance = provenance;
    writeFileSync(join(newerDir, "manifest.json"), JSON.stringify(manifest));
    writeFileSync(join(newerDir, "provenance.json"), JSON.stringify(provenance));
    const integrity = JSON.parse(readFileSync(join(newerDir, "integrity.json"), "utf8")) as {
      files: Record<string, { bytes: number; sha256: string }>;
    };
    for (const name of ["manifest.json", "provenance.json"]) {
      const bytes = readFileSync(join(newerDir, name));
      integrity.files[name] = {
        bytes: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    }
    writeFileSync(join(newerDir, "integrity.json"), JSON.stringify(integrity));
    const host = await listenLibraryHost({ port: 0, root });
    try {
      const status = await readLibraryHost(host.url);
      expect(status?.packages.filter((item) => item.available)).toHaveLength(2);
      const first = await lookupLibraryHand(
        { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
        host.url,
      );
      const second = await lookupLibraryHand(
        { datasetId: PILOT_DATASET_ID, datasetVersion: "iter641-fixture", handKey: "2d2h", spot: fixtureSpot },
        host.url,
      );
      expect(first.kind).toBe("hit");
      expect(second.kind).toBe("hit");
      if (first.kind !== "hit" || second.kind !== "hit") return;
      expect(first.provenance.datasetVersion).toBe("iter640-fixture");
      expect(second.provenance.datasetVersion).toBe("iter641-fixture");
      expect(second.node.handKey).toBe("2h2d");
      const missing = await lookupLibraryHand(
        { datasetId: PILOT_DATASET_ID, datasetVersion: "iter999", handKey: "2h2d", spot: fixtureSpot },
        host.url,
      );
      expect(missing).toEqual({ kind: "miss", reason: "unknown-required-field", detail: "dataset-version" });
    } finally {
      await host.close();
    }
  });

  it("does not open a package symlink that leaves the root", async () => {
    const root = join(scratch, "symlink-root");
    const outside = join(scratch, "outside-package");
    copyFixture(outside);
    mkdirSync(join(root, "packages", PILOT_DATASET_ID), { recursive: true });
    symlinkSync(outside, join(root, "packages", PILOT_DATASET_ID, "iter640-fixture"));
    const host = await listenLibraryHost({ port: 0, root });
    try {
      const status = await readLibraryHost(host.url);
      expect(status?.packages.find((item) => item.datasetVersion === "iter640-fixture")?.available).toBe(false);
      const miss = await lookupLibraryHand(
        { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
        host.url,
      );
      expect(miss).toEqual({ kind: "miss", reason: "validation-failed", detail: "path" });
      expect(JSON.stringify(miss)).not.toContain("frequency");
    } finally {
      await host.close();
    }
  });

  it("misses while the process is stopped and answers after it starts again", async () => {
    const root = join(scratch, "restart");
    copyFixture(join(root, "packages", PILOT_DATASET_ID, "iter640-fixture"));
    const first = await listenLibraryHost({ port: 0, root });
    const before = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
      first.url,
    );
    expect(before.kind).toBe("hit");
    const url = first.url;
    await first.close();
    const down = await lookupLibraryHand(
      { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
      url,
    );
    expect(down).toEqual({ kind: "miss", reason: "no-dataset", detail: "helper-unavailable" });
    const second = await listenLibraryHost({ port: 0, root });
    try {
      const up = await lookupLibraryHand(
        { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
        second.url,
      );
      expect(up.kind).toBe("hit");
      if (before.kind === "hit" && up.kind === "hit") {
        expect(up.node.mix).toEqual(before.node.mix);
        expect(up.provenance.contentHash).toBe(before.provenance.contentHash);
      }
    } finally {
      await second.close();
    }
  });

  it("rejects a package whose manifest no longer matches its integrity hash", async () => {
    const root = join(scratch, "tamper");
    const dir = join(root, "packages", PILOT_DATASET_ID, "iter640-fixture");
    copyFixture(dir);
    const manifest = readFileSync(join(dir, "manifest.json"));
    manifest[manifest.length - 2] = manifest[manifest.length - 2]! ^ 1;
    writeFileSync(join(dir, "manifest.json"), manifest);
    const host = await listenLibraryHost({ port: 0, root });
    try {
      const status = await readLibraryHost(host.url);
      expect(status?.packages[0]?.available).toBe(false);
      const missed = await lookupLibraryHand(
        { datasetId: PILOT_DATASET_ID, datasetVersion: "iter640-fixture", handKey: "2h2d", spot: fixtureSpot },
        host.url,
      );
      expect(missed).toEqual({ kind: "miss", reason: "validation-failed", detail: "integrity" });
    } finally {
      await host.close();
    }
  });
});
