import { describe, expect, it } from "vitest";
import { processDecision } from "../../src/academy/learning-loop.js";
import { openStoredReview } from "../../src/academy/review-open.js";
import { lookupRecordedStrategy } from "../../src/academy/record-lookup.js";
import { parseCards } from "../../src/domain/card.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import { mix, validateAndBuildDataset } from "../../src/strategy/import.js";
import { postflopLibraryIsComplete } from "../../src/strategy/postflop.js";
import { nodeKey, StrategyStore } from "../../src/strategy/store.js";
import type { DatasetManifest, DecisionRecord, PermittedDecisionConfig, SpotKey, StrategyMix } from "../../src/strategy/types.js";

const DATASET = "hu-l4";
const V200 = "gtopen-1.48.5+e3f8a3912-dcfr-iter200-f32-l4-schema1-aaa";
const V1000 = "gtopen-1.48.5+e3f8a3912-dcfr-iter1000-f32-l4-schema1-bbb";

function huFlop(buttonSeat: 0 | 1): PlayerObservation {
  const bbSeat = buttonSeat === 0 ? 1 : 0;
  const seat = (id: number, fromButton: number, stack: number) => ({
    seat: id,
    stack,
    streetBet: 0,
    contributed: 5,
    folded: false,
    allIn: false,
    isButton: fromButton === 0,
    isSmallBlind: fromButton === 0,
    isBigBlind: fromButton === 1,
    seatsFromButton: fromButton,
  });
  const seats =
    buttonSeat === 0
      ? [seat(0, 0, 100), seat(1, 1, 95)]
      : [seat(0, 1, 95), seat(1, 0, 100)];
  return {
    kind: "player-observation",
    seat: bbSeat,
    frame: 4,
    street: "flop",
    phase: "betting",
    board: parseCards("Kh 8d 3c"),
    holeCards: parseCards("Ac Kc"),
    button: buttonSeat,
    smallBlind: 1,
    bigBlind: 1,
    actor: bbSeat,
    pot: 10,
    toCall: 0,
    activeCount: 2,
    seats,
    pots: [],
    actions: [
      {
        seat: bbSeat,
        street: "flop",
        action: { seat: bbSeat, type: "check" },
        checkWasAvailable: true,
      },
    ],
    legalActions: [{ type: "check" }, { type: "bet", minTo: 1, maxTo: 95 }],
  };
}

function config(version: string): PermittedDecisionConfig {
  return {
    format: "hu-cash",
    objective: "chip-ev",
    datasetPrefs: [DATASET],
    datasetVersion: version,
    rakeModelId: "rake-0",
  };
}

function manifest(version: string, hash: string): DatasetManifest {
  return {
    datasetId: DATASET,
    datasetVersion: version,
    schemaVersion: 1,
    nodeCount: 1,
    contentHashes: ["*"],
    format: "hu-cash",
    objective: "chip-ev",
    limitations: ["import-scope:listed-paths", "not-a-full-tree"],
    coverage: {
      stacksBbNominal: 100,
      stackMethod: "hu-min",
      positions: ["HU_BTN", "HU_BB"],
      lines: [],
      actionsDeclared: ["check", "bet"],
    },
    provenance: {
      id: `prov-${version}`,
      datasetId: DATASET,
      datasetVersion: version,
      qualityLabel: "solver-approximation",
      studyAuthorization: { allowed: false, note: "test" },
      source: "l4-test",
      params: { importScope: "listed-paths" },
      licenseNote: "local test, not a purchased database",
      format: "hu-cash",
      objective: "chip-ev",
      coverageSummary: "listed-paths",
      contentHash: hash,
      validationStatus: "passed",
    },
  };
}

function publish(
  store: StrategyStore,
  version: string,
  hash: string,
  spot: SpotKey,
  row: StrategyMix,
  evByAction?: Record<string, number>,
) {
  const built = validateAndBuildDataset({
    manifest: manifest(version, hash),
    nodes: [
      {
        spot,
        handKey: "AcKc",
        mix: row,
        evByAction,
        dataCompleteness: evByAction ? "complete" : "freqs-without-ev",
      },
    ],
  });
  if (!built.ok) throw new Error(built.errors.join("; "));
  store.publish(built.dataset);
}

describe("L4 lookup from a saved decision", () => {
  it("reads the saved spot, combo and version, and keeps the old mix", async () => {
    const store = new StrategyStore();
    const observation = huFlop(0);
    const swapped = huFlop(1);
    const spot = classifySpotKey(observation, config(V200));
    const otherSeat = classifySpotKey(swapped, config(V200));
    expect(spot.line).toMatchObject({ potType: "other" });
    expect(otherSeat.line).toMatchObject({ potType: "other" });
    expect(spot.actionHistoryKey).toBe("flop/HU_BB:check");
    expect(nodeKey(spot, "AcKc")).toBe(nodeKey(otherSeat, "AcKc"));
    expect(postflopLibraryIsComplete({ ...manifest(V200, "hash-200"), postflopCoverage: {
      lineTags: ["fixture"],
      potTypes: ["other"],
      streets: ["flop"],
      boardPolicy: "exact-board",
    } })).toBe(false);

    publish(store, V200, "hash-200", spot, mix(["check", 1]), { check: 1.25 });
    const adapter = new MemoryStorageAdapter();
    const saved = await processDecision({
      observation,
      config: config(V200),
      store,
      adapter,
      heroAction: { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "l4-old",
    });
    const oldRecord = saved.record!;
    const found = lookupRecordedStrategy({ record: oldRecord, snapshot: saved.snapshot, store });
    expect(found.kind).toBe("hit");
    if (found.kind === "hit") {
      expect(found.datasetId).toBe(DATASET);
      expect(found.datasetVersion).toBe(V200);
      expect(found.handKey).toBe("AcKc");
      expect(found.node.mix.actions).toEqual([{ type: "check", frequency: 1 }]);
      expect(found.node.evByAction).toEqual({ check: 1.25 });
      expect(found.node.evByAction).not.toHaveProperty("bet");
    }

    const swappedRecord: DecisionRecord = { ...oldRecord, spot: otherSeat };
    const swappedSnapshot = {
      ...saved.snapshot,
      observation: swapped,
    };
    expect(lookupRecordedStrategy({ record: swappedRecord, snapshot: swappedSnapshot, store }).kind).toBe("hit");

    publish(store, V1000, "hash-1000", spot, mix(["bet", 0.321], ["check", 0.679]), { bet: 4.5 });
    const frozen = JSON.stringify(oldRecord);
    expect(JSON.stringify((await adapter.listDecisions())[0])).toBe(frozen);
    const reopened = openStoredReview({
      record: oldRecord,
      snapshot: { ...saved.snapshot, permittedConfig: { ...saved.snapshot.permittedConfig, datasetVersion: V1000 } },
      store,
    }).lines.join("\n");
    expect(reopened).toContain("check 1");
    expect(reopened).toContain("check 1.25");
    expect(reopened).toContain(V200);
    expect(reopened).not.toContain("0.321");
    expect(reopened).not.toContain("4.5");
    expect(reopened).toContain("EV loss недоступен");

    const fresh = await processDecision({
      observation,
      config: config(V1000),
      store,
      adapter,
      heroAction: { type: "bet", toChips: 5, amountAdded: 5, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "l4-new",
    });
    const newer = lookupRecordedStrategy({ record: fresh.record!, snapshot: fresh.snapshot, store });
    expect(newer.kind).toBe("hit");
    if (newer.kind === "hit") {
      expect(newer.datasetVersion).toBe(V1000);
      expect(newer.node.evByAction).toEqual({ bet: 4.5 });
    }
    expect(lookupRecordedStrategy({ record: oldRecord, snapshot: saved.snapshot, store }).kind).toBe("hit");

    const wrongCombo = lookupRecordedStrategy({
      record: oldRecord,
      snapshot: {
        ...saved.snapshot,
        observation: { ...saved.snapshot.observation, holeCards: parseCards("Ah Kd") },
      },
      store,
    });
    expect(wrongCombo).toMatchObject({ kind: "miss", reason: "hand-key-missing", handKey: "AhKd" });

    const wrongRake = lookupRecordedStrategy({
      record: { ...oldRecord, spot: { ...oldRecord.spot, rakeModelId: "rake-5" } },
      snapshot: saved.snapshot,
      store,
    });
    expect(wrongRake).toMatchObject({ kind: "miss", reason: "node-missing" });

    const asSrp = oldRecord.spot.line;
    expect(typeof asSrp).not.toBe("string");
    if (typeof asSrp === "string") return;
    const relabeled = lookupRecordedStrategy({
      record: { ...oldRecord, spot: { ...oldRecord.spot, line: { ...asSrp, potType: "srp" } } },
      snapshot: saved.snapshot,
      store,
    });
    expect(relabeled.kind).toBe("miss");

    store.unpublish(DATASET, V200);
    const gone = lookupRecordedStrategy({ record: oldRecord, snapshot: saved.snapshot, store });
    expect(gone).toMatchObject({ kind: "miss", reason: "unknown-required-field", detail: "dataset-version" });
    const text = openStoredReview({ record: oldRecord, snapshot: saved.snapshot, store }).lines.join("\n");
    expect(text).toContain("Другая опубликованная версия не используется");
    expect(text).toContain("check 1");
    expect(text).not.toContain("0.321");
    expect(text).not.toContain("4.5");
    expect(JSON.stringify(oldRecord)).toBe(frozen);
  });
});
