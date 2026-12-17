import { describe, expect, it } from "vitest";
import { lookupRecordedStrategy } from "../../src/academy/record-lookup.js";
import { parseCards } from "../../src/domain/card.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import {
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { validateAndBuildDataset } from "../../src/strategy/import.js";
import { canonicalBoardKey, postflopLibraryIsComplete } from "../../src/strategy/postflop.js";
import {
  closeLibrary,
  lookupHand,
  materializePresent,
  normalizeWeights,
  openLibrary,
  PostflopLibraryCatalog,
  spotFor,
  verifySealed,
} from "../../src/strategy/postflop-library/reader.js";
import { nodeKey, spotFingerprint, StrategyStore } from "../../src/strategy/store.js";
import type { DecisionRecord, DecisionSnapshot, StrategyNode } from "../../src/strategy/types.js";

const FIXTURE = decodeURIComponent(new URL("./fixtures/plib-ahkd2c/", import.meta.url).pathname);
const FULL = "/tmp/postflop-library/storage-v1/hu-srp-ahkd2c-iter640";

function observation(hole: string): PlayerObservation {
  return {
    kind: "player-observation",
    seat: 1,
    frame: 4,
    street: "flop",
    phase: "betting",
    board: parseCards("Ah Kd 2c"),
    holeCards: parseCards(hole),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor: 1,
    pot: 10,
    toCall: 0,
    activeCount: 2,
    seats: [],
    pots: [],
    actions: [],
    legalActions: [],
  };
}

function snapshot(id: string, hole: string): DecisionSnapshot {
  return {
    kind: "decision-snapshot",
    id,
    handArchiveId: "hand-1",
    frame: 4,
    observation: observation(hole),
    spot: observation(hole) as unknown as DecisionSnapshot["spot"],
    permittedConfig: {
      format: "hu-cash",
      objective: "chip-ev",
      datasetVersion: "iter640-fixture",
    },
    createdAt: "2026-12-18T00:00:00.000Z",
    schemaVersion: 1,
  };
}

function record(node: StrategyNode, version: string, provenanceId: string): DecisionRecord {
  return {
    id: "rec-1",
    at: "2026-12-18T00:00:00.000Z",
    source: "review",
    decideFirst: false,
    snapshotRef: "snap-1",
    spot: node.spot,
    heroHandClass: "22",
    legalActions: [],
    heroAction: { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
    sizeMapStatus: "n/a",
    provenanceId,
    datasetVersion: version,
    grading: {
      grade: "ungraded",
      method: "none",
      inMix: null,
      evLossAvailable: false,
      policyId: "od4-unresolved",
      policyVersion: "0",
    },
    gradingRevision: 0,
  };
}

describe("postflop library storage v1", () => {
  it("keeps the educational preflop chart on its published id", () => {
    expect(EDUCATIONAL_6MAX_PREFLOP_ID).toBe("edu-6max-cash-preflop-100bb");
    expect(EDUCATIONAL_6MAX_PREFLOP_VERSION).toBe("1.0.0");
  });

  it("normalizes stored weights and rejects a negative or empty vector", () => {
    expect(normalizeWeights([0, 0])).toBe("absent");
    expect(normalizeWeights([-1, 2])).toBe("frequency");
    expect(normalizeWeights([Number.NaN, 1])).toBe("frequency");
    const mix = normalizeWeights([207.3048095703125, 6.862026691436768]);
    expect(Array.isArray(mix)).toBe(true);
    if (!Array.isArray(mix)) return;
    expect(mix[0]).toBeCloseTo(0.967959463596344, 5);
    expect(mix[0]! + mix[1]!).toBeCloseTo(1, 5);
  });

  it("reads the five-node fixture through Academy contracts", () => {
    const library = openLibrary(FIXTURE);
    try {
      verifySealed(library);
      expect(library.manifest.provenance.qualityLabel).toBe("solver-approximation");
      expect(library.manifest.provenance.validationStatus).toBe("passed-with-warnings");
      expect(postflopLibraryIsComplete(library.manifest)).toBe(false);
      expect(library.integrity.regretsCopied).toBe(0);
      expect(library.records).toHaveLength(5);

      const root = library.records[0]!;
      expect(root.path).toBe("flop");
      const spot = spotFor(library, root);
      expect(spot.boardKey).toBe(`suit-isomorphism-v1:${canonicalBoardKey(parseCards("Ah Kd 2c"))}`);
      expect(spot.street).toBe("flop");
      expect(spot.heroPosition).toBe("HU_BB");
      expect(spot.stacksBb).toEqual([97.5, 97.5]);
      expect(spotFingerprint(spot)).toBe(spotFingerprint(spot));

      const before = library.bytesRead;
      const hit = lookupHand(library, spot, "2h2d");
      expect(hit.kind).toBe("hit");
      if (hit.kind !== "hit") return;
      expect(library.bytesRead - before).toBeLessThan(library.integrity.files["blocks.bin"]!.bytes + 1);
      expect(hit.node.dataCompleteness).toBe("freqs-without-ev");
      expect(hit.node.evByAction).toBeUndefined();
      expect(hit.node.evUnit).toBeUndefined();
      expect(hit.node.provenanceId).toBe(library.provenance.id);
      expect(hit.node.mix.actions.map((action) => action.type)).toEqual(["check", "bet"]);
      expect(hit.node.mix.actions[1]).toMatchObject({ sizeTag: "50%", toChips: 5 });
      expect(hit.node.mix.actions[0]!.frequency).toBeCloseTo(0.967959463596344, 6);
      expect(hit.node.mix.actions[1]!.frequency).toBeCloseTo(0.032040566205978394, 6);

      const turn = library.records.find((item) => item.path.endsWith("turn:3c"))!;
      const absent = lookupHand(library, spotFor(library, turn), "3c2d");
      expect(absent).toMatchObject({ kind: "miss", reason: "hand-key-missing", detail: "absent-strategy" });
      expect(lookupHand(library, spot, "ZzZz")).toMatchObject({
        kind: "miss",
        reason: "hand-key-missing",
        detail: "unknown-hand",
      });
      expect(lookupHand(library, { ...spot, actionHistoryKey: "flop/missing" }, "2h2d")).toMatchObject({
        kind: "miss",
        reason: "node-missing",
      });
      expect(lookupHand(library, { ...spot, format: "6max-cash" }, "2h2d")).toMatchObject({
        kind: "miss",
        reason: "format-mismatch",
      });

      const nodes = materializePresent(library);
      expect(nodes).toHaveLength(library.manifest.nodeCount);
      expect(nodes.every((node) => node.dataCompleteness === "freqs-without-ev")).toBe(true);
      expect(nodes.some((node) => node.handKey === "3c2d" && node.spot.actionHistoryKey.endsWith("turn:3c"))).toBe(false);
      const built = validateAndBuildDataset({ manifest: library.manifest, nodes });
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const store = new StrategyStore();
      store.publish(built.dataset);
      expect(store.getBaseline(spot, "2h2d", [library.manifest.datasetId], library.manifest.datasetVersion).kind).toBe("hit");
      expect(store.getBaseline(spot, "2h2d", [library.manifest.datasetId])).toMatchObject({
        kind: "miss",
        detail: "dataset-version",
      });

      const changed = nodes.filter((node) => nodeKey(node.spot, node.handKey) === nodeKey(spot, "2h2d"));
      expect(changed).toHaveLength(1);
      const newerNodes = nodes.map((node) =>
        node.handKey === "2h2d" && node.spot.actionHistoryKey === "flop"
          ? {
              ...node,
              mix: {
                actions: [
                  { type: "check" as const, frequency: 0.5 },
                  { type: "bet" as const, sizeTag: "50%", toChips: 5, frequency: 0.5 },
                ],
              },
            }
          : node,
      );
      const newerHash = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
      const newerManifest = {
        ...library.manifest,
        datasetVersion: "iter641-fixture",
        contentHashes: [newerHash],
        provenance: {
          ...library.manifest.provenance,
          id: "prov-plib-v1-ahkd2c-iter641-fixture",
          datasetVersion: "iter641-fixture",
          contentHash: newerHash,
        },
      };
      const newer = validateAndBuildDataset({ manifest: newerManifest, nodes: newerNodes });
      expect(newer.ok).toBe(true);
      if (!newer.ok) return;
      store.publish(newer.dataset);
      const saved = snapshot("snap-1", "2h 2d");
      saved.spot = spot;
      const oldRecord = record(hit.node, "iter640-fixture", library.provenance.id);
      const found = lookupRecordedStrategy({ record: oldRecord, snapshot: saved, store });
      expect(found.kind).toBe("hit");
      if (found.kind !== "hit") return;
      expect(found.datasetVersion).toBe("iter640-fixture");
      expect(found.node.mix.actions[0]!.frequency).toBeCloseTo(0.967959463596344, 6);
      const fresh = lookupRecordedStrategy({
        record: record(hit.node, "iter641-fixture", newerManifest.provenance.id),
        snapshot: saved,
        store,
      });
      expect(fresh.kind).toBe("hit");
      if (fresh.kind !== "hit") return;
      expect(fresh.node.mix.actions[0]!.frequency).toBe(0.5);

      const catalog = new PostflopLibraryCatalog();
      catalog.add(library);
      expect(catalog.getBaseline(spot, "2h2d", "iter640")).toMatchObject({
        kind: "miss",
        detail: "dataset-version",
      });
      const fromCatalog = catalog.getBaseline(spot, "2h2d", "iter640-fixture");
      expect(fromCatalog.kind).toBe("hit");
      if (fromCatalog.kind !== "hit") return;
      expect(fromCatalog.node.mix.actions[0]!.frequency).toBeCloseTo(0.967959463596344, 6);
      expect(catalog.getBaseline(spotFor(library, turn), "3c2d", "iter640-fixture")).toMatchObject({
        kind: "miss",
        reason: "hand-key-missing",
        detail: "absent-strategy",
      });
    } finally {
      closeLibrary(library);
    }
  });

  it("reads one hand from the full package without a tree", () => {
    const library = openLibrary(FULL);
    try {
      expect(library.records).toHaveLength(335_460);
      expect(library.manifest.nodeCount).toBe(317_817_398);
      expect(library.integrity.absentHands).toBe(76_683_562);
      expect(postflopLibraryIsComplete(library.manifest)).toBe(true);
      expect(library.manifest.provenance.qualityLabel).toBe("solver-approximation");
      expect(() => materializePresent(library)).toThrow(/не материализуется/);
      const root = library.records[0]!;
      const before = library.bytesRead;
      const hit = lookupHand(library, spotFor(library, root), "2h2d");
      const read = library.bytesRead - before;
      expect(hit.kind).toBe("hit");
      expect(read).toBeGreaterThan(0);
      expect(read).toBeLessThan(300_000);
      expect(read).toBeLessThan(library.integrity.files["blocks.bin"]!.bytes);
      if (hit.kind !== "hit") return;
      expect(hit.node.dataCompleteness).toBe("freqs-without-ev");
      expect(hit.node.mix.actions[0]!.frequency).toBeCloseTo(0.967959463596344, 6);
      const turn = library.byPath.get("flop/HU_BB:check/HU_BTN:bet:5/HU_BB:call/turn:3c");
      expect(turn).toBeTypeOf("number");
      const absent = lookupHand(library, spotFor(library, library.records[turn!]!), "3c2d");
      expect(absent).toMatchObject({ kind: "miss", reason: "hand-key-missing", detail: "absent-strategy" });
    } finally {
      closeLibrary(library);
    }
  });
});
