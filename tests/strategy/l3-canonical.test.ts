import { describe, expect, it } from "vitest";
import { openStoredReview } from "../../src/academy/review-open.js";
import { processDecision } from "../../src/academy/learning-loop.js";
import { parseCards } from "../../src/domain/card.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { comboHandKey } from "../../src/strategy/canonical.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import { resolveSizeMapStatus } from "../../src/strategy/grade.js";
import { mix, validateAndBuildDataset } from "../../src/strategy/import.js";
import { postflopLibraryIsComplete } from "../../src/strategy/postflop.js";
import { nodeKey, StrategyStore } from "../../src/strategy/store.js";
import type { PlayerObservation as Observed } from "../../src/observation/types.js";
import type {
  DatasetManifest,
  PermittedDecisionConfig,
  SpotKey,
  StrategyMix,
} from "../../src/strategy/types.js";

const DATASET = "hu-postflop";
const V200 = "gtopen-1.48.5+e3f8a3912-dcfr-iter200-f32-l3-schema1-aaa";
const V1000 = "gtopen-1.48.5+e3f8a3912-dcfr-iter1000-f32-l3-schema1-bbb";
const V1000_OTHER = "gtopen-1.48.5+deadbeef-dcfr-iter1000-f32-l3-schema1-ccc";

function seat(
  id: number,
  fromButton: number,
  stack: number,
): Observed["seats"][number] {
  return {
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
  };
}

/** Hero is the big blind. buttonSeat 0 keeps the button on seat 0; 1 swaps the chairs. */
function huFlop(buttonSeat: 0 | 1, board = "Kh 8d 3c", stacks = { btn: 100, bb: 95 }): Observed {
  const bbSeat = buttonSeat === 0 ? 1 : 0;
  const btnStack = stacks.btn;
  const bbStack = stacks.bb;
  const seats =
    buttonSeat === 0
      ? [seat(0, 0, btnStack), seat(1, 1, bbStack)]
      : [seat(0, 1, bbStack), seat(1, 0, btnStack)];
  return {
    kind: "player-observation",
    seat: bbSeat,
    frame: 8,
    street: "flop",
    phase: "betting",
    board: parseCards(board),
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
        seat: buttonSeat,
        street: "preflop",
        action: { seat: buttonSeat, type: "raise", to: 5 },
        checkWasAvailable: false,
      },
      {
        seat: bbSeat,
        street: "preflop",
        action: { seat: bbSeat, type: "call" },
        checkWasAvailable: false,
      },
      {
        seat: bbSeat,
        street: "flop",
        action: { seat: bbSeat, type: "check" },
        checkWasAvailable: true,
      },
    ],
    legalActions: [{ type: "check" }, { type: "bet", minTo: 1, maxTo: bbStack }],
  };
}

const config = (version: string): PermittedDecisionConfig => ({
  format: "hu-cash",
  objective: "chip-ev",
  datasetPrefs: [DATASET],
  datasetVersion: version,
  rakeModelId: "rake-0",
});

function manifest(version: string, hash: string, status: DatasetManifest["provenance"]["validationStatus"], nodeCount: number): DatasetManifest {
  return {
    datasetId: DATASET,
    datasetVersion: version,
    schemaVersion: 1,
    nodeCount,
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
      source: "l3-test",
      params: { importScope: "listed-paths", iteration: version.includes("iter200") ? 200 : 1000 },
      licenseNote: "local test, not a purchased database",
      format: "hu-cash",
      objective: "chip-ev",
      coverageSummary: "listed-paths",
      contentHash: hash,
      validationStatus: status,
    },
  };
}

function publishNode(store: StrategyStore, version: string, hash: string, spot: SpotKey, row: StrategyMix) {
  const built = validateAndBuildDataset({
    manifest: manifest(version, hash, "passed", 1),
    nodes: [
      {
        spot,
        handKey: "AcKc",
        mix: row,
        dataCompleteness: "freqs-without-ev",
      },
    ],
  });
  if (!built.ok) throw new Error(built.errors.join("; "));
  store.publish(built.dataset);
  return built.dataset;
}

describe("L3 canonical key", () => {
  const left = classifySpotKey(huFlop(0), config(V200));
  const right = classifySpotKey(huFlop(1), config(V200));

  it("keeps the same HU node when BTN and BB swap chairs", () => {
    expect(left.actionHistoryKey).toBe("flop/HU_BB:check");
    expect(right.actionHistoryKey).toBe(left.actionHistoryKey);
    expect(left.actionHistoryKey).not.toMatch(/@\d/);
    expect(left.stacksBb).toEqual([100, 95]);
    expect(right.stacksBb).toEqual([100, 95]);
    expect(left.heroPosition).toBe("HU_BB");
    expect(right.heroPosition).toBe("HU_BB");
    const leftLine = left.line;
    const rightLine = right.line;
    expect(typeof leftLine).not.toBe("string");
    expect(typeof rightLine).not.toBe("string");
    if (typeof leftLine === "string" || typeof rightLine === "string") return;
    expect(leftLine.preflopAggressorSeat).not.toBe(rightLine.preflopAggressorSeat);
    expect(nodeKey(left, "AcKc")).toBe(nodeKey(right, "AcKc"));
    expect(comboHandKey(parseCards("Kc Ac"))).toBe("AcKc");
    expect(comboHandKey(parseCards("Ac Kc"))).not.toBe("AKs");
  });

  it("separates board, stack, rake and sizing, and blocks an unknown field first", () => {
    const store = new StrategyStore();
    publishNode(store, V200, "hash-200", left, mix(["check", 1]));
    const hit = store.getBaseline(right, "AcKc", [DATASET], V200);
    expect(hit.kind).toBe("hit");
    if (hit.kind === "hit") expect(hit.node.mix.actions[0]?.type).toBe("check");

    const otherBoard = classifySpotKey(huFlop(0, "Ah Kd Qc"), config(V200));
    expect(nodeKey(otherBoard, "AcKc")).not.toBe(nodeKey(left, "AcKc"));
    expect(store.getBaseline(otherBoard, "AcKc", [DATASET], V200).kind).toBe("miss");

    const shorter = classifySpotKey(huFlop(0, "Kh 8d 3c", { btn: 80, bb: 95 }), config(V200));
    expect(shorter.effectiveStackBb).toBe(80);
    expect(shorter.stackBucket).toBeUndefined();
    expect(nodeKey(shorter, "AcKc")).not.toBe(nodeKey(left, "AcKc"));
    expect(store.getBaseline(shorter, "AcKc", [DATASET], V200)).toMatchObject({
      kind: "miss",
      reason: "node-missing",
    });

    const otherBucket = { ...left, stackBucket: "start:40" };
    const storedBucket = { ...left, stackBucket: "start:100" };
    expect(nodeKey(otherBucket, "AcKc")).not.toBe(nodeKey(storedBucket, "AcKc"));

    const otherRake = { ...left, rakeModelId: "rake-5" };
    const otherSizing = { ...left, sizingSetId: "other-tree" };
    expect(nodeKey(otherRake, "AcKc")).not.toBe(nodeKey(left, "AcKc"));
    expect(nodeKey(otherSizing, "AcKc")).not.toBe(nodeKey(left, "AcKc"));
    expect(store.getBaseline(otherRake, "AcKc", [DATASET], V200).kind).toBe("miss");
    expect(store.getBaseline(otherSizing, "AcKc", [DATASET], V200).kind).toBe("miss");

    expect(store.getBaseline(left, "AhKd", [DATASET], V200)).toMatchObject({
      kind: "miss",
      reason: "hand-key-missing",
    });
    expect(store.getBaseline(left, "AKs", [DATASET], V200)).toMatchObject({
      kind: "miss",
      reason: "hand-key-missing",
    });

    const blocked = store.getBaseline(
      { ...left, unknownFlags: ["big-blind-unknown"] },
      "not-a-combo",
      [DATASET],
      V200,
    );
    expect(blocked).toMatchObject({
      kind: "miss",
      reason: "unknown-required-field",
      detail: "big-blind-unknown",
    });

    expect(
      resolveSizeMapStatus(
        { type: "bet", toChips: 5, amountAdded: 5, unit: "chips", allIn: false },
        { actions: [{ type: "bet", sizeTag: "50%", toChips: 5, frequency: 1 }] },
      ),
    ).toBe("mapped");
    expect(
      resolveSizeMapStatus(
        { type: "bet", toChips: 5.005, amountAdded: 5.005, unit: "chips", allIn: false },
        { actions: [{ type: "bet", sizeTag: "50%", toChips: 5, frequency: 1 }] },
      ),
    ).toBe("unmapped");
    expect(
      resolveSizeMapStatus(
        { type: "bet", toChips: 6, amountAdded: 6, unit: "chips", allIn: false },
        { actions: [{ type: "bet", sizeTag: "50%", toChips: 5, frequency: 1 }] },
      ),
    ).toBe("unmapped");
  });
});

describe("L3 versions and incomplete catalogs", () => {
  it("keeps 200 and 1000 apart, and does not treat the iteration count as the version", () => {
    const store = new StrategyStore();
    const spot = classifySpotKey(huFlop(0), config(V200));
    publishNode(store, V200, "hash-200", spot, mix(["fold", 1]));
    publishNode(store, V1000, "hash-1000", spot, mix(["bet", 0.123], ["check", 0.877]));
    publishNode(store, V1000_OTHER, "hash-other-1000", spot, mix(["call", 1]));

    const iter200 = store.getBaseline(spot, "AcKc", [DATASET], V200);
    const iter1000 = store.getBaseline(spot, "AcKc", [DATASET], V1000);
    const otherCommit = store.getBaseline(spot, "AcKc", [DATASET], V1000_OTHER);
    expect(iter200.kind).toBe("hit");
    expect(iter1000.kind).toBe("hit");
    expect(otherCommit.kind).toBe("hit");
    if (iter200.kind === "hit" && iter1000.kind === "hit" && otherCommit.kind === "hit") {
      expect(iter200.node.mix.actions[0]?.type).toBe("fold");
      expect(iter1000.node.mix.actions[0]?.frequency).toBe(0.123);
      expect(otherCommit.node.mix.actions[0]?.type).toBe("call");
      expect(iter200.provenance.id).not.toBe(iter1000.provenance.id);
      expect(iter200.provenance.contentHash).not.toBe(iter1000.provenance.contentHash);
      expect(iter200.provenance.datasetVersion).toBe(V200);
      expect(iter1000.provenance.datasetVersion).toBe(V1000);
    }
    expect(store.getBaseline(spot, "AcKc", [DATASET], "1000")).toMatchObject({
      kind: "miss",
      reason: "unknown-required-field",
      detail: "dataset-version",
    });
    expect(store.getBaseline(spot, "AcKc", [DATASET], undefined)).toMatchObject({
      kind: "miss",
      detail: "dataset-version",
    });
    expect(() => publishNode(store, V200, "hash-replaced", spot, mix(["bet", 1]))).toThrow(
      /Cannot replace/,
    );
    expect(store.get(DATASET, V200)?.provenance.contentHash).toBe("hash-200");
    expect(store.get(DATASET, V1000)?.provenance.contentHash).toBe("hash-1000");
  });

  it("rejects an unfinished catalog without replacing a published version", () => {
    const store = new StrategyStore();
    const spot = classifySpotKey(huFlop(0), config(V200));
    publishNode(store, V200, "hash-200", spot, mix(["fold", 1]));

    expect(() => {
      const built = validateAndBuildDataset({
        manifest: manifest(V1000, "hash-draft", "requires-external-validation", 1),
        nodes: [
          {
            spot,
            handKey: "AcKc",
            mix: mix(["bet", 1]),
            dataCompleteness: "freqs-without-ev",
          },
        ],
      });
      if (!built.ok) throw new Error(built.errors.join("; "));
      built.dataset.provenance = {
        ...built.dataset.provenance,
        validationStatus: "requires-external-validation",
      };
      built.dataset.manifest.provenance = built.dataset.provenance;
      store.publish(built.dataset);
    }).toThrow(/requires-external-validation/);

    const broken = validateAndBuildDataset({
      manifest: manifest("v-broken", "hash-broken", "passed", 3),
      nodes: [
        {
          spot,
          handKey: "AcKc",
          mix: mix(["fold", 1]),
          dataCompleteness: "freqs-without-ev",
        },
        {
          spot,
          handKey: "AhKd",
          mix: { actions: [{ type: "fold", frequency: 5 }] },
          dataCompleteness: "freqs-without-ev",
        },
        {
          spot,
          handKey: "QhQs",
          mix: mix(["check", 1]),
          dataCompleteness: "freqs-without-ev",
        },
      ],
    });
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.errors.some((error) => error.includes("nodes[1]"))).toBe(true);

    const published = store.get(DATASET, V200)!;
    expect(() =>
      store.publish({
        ...published,
        manifest: { ...published.manifest, nodeCount: published.nodes.size + 2 },
        nodes: new Map([...published.nodes].slice(0, 1)),
      }),
    ).toThrow(/nodeCount/);

    expect(store.get(DATASET, V200)?.provenance.contentHash).toBe("hash-200");
    expect(store.getBaseline(spot, "AcKc", [DATASET], V200).kind).toBe("hit");
    expect(store.get(DATASET, V1000)).toBeUndefined();
    const listed = manifest(V200, "hash-200", "passed", 1);
    listed.postflopCoverage = {
      lineTags: ["fixture-l3"],
      potTypes: ["srp"],
      streets: ["flop"],
      boardPolicy: "exact-board",
    };
    expect(postflopLibraryIsComplete(listed)).toBe(false);
    expect(store.getBaseline(spot, "AcKc", [DATASET], "v-broken")).toMatchObject({
      kind: "miss",
      detail: "dataset-version",
    });
  });
});

describe("L3 historical decisions", () => {
  it("keeps the saved mix when a later version is published", async () => {
    const store = new StrategyStore();
    const observation = huFlop(0);
    const spot = classifySpotKey(observation, config(V200));
    publishNode(store, V200, "hash-200", spot, mix(["fold", 1]));
    const adapter = new MemoryStorageAdapter();
    const saved = await processDecision({
      observation,
      config: config(V200),
      store,
      adapter,
      heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "l3-history",
    });
    const record = saved.record!;
    expect(record.datasetVersion).toBe(V200);
    expect(record.provenanceId).toBe(`prov-${V200}`);
    expect(record.baselineMix?.actions[0]).toMatchObject({ type: "fold", frequency: 1 });
    const frozen = JSON.stringify(record);

    publishNode(store, V1000, "hash-1000", spot, mix(["bet", 0.123], ["check", 0.877]));
    const stored = (await adapter.listDecisions()).find((item) => item.id === record.id)!;
    expect(JSON.stringify(stored)).toBe(frozen);

    const laterConfig = {
      ...saved.snapshot,
      permittedConfig: { ...saved.snapshot.permittedConfig, datasetVersion: V1000 },
    };
    const whileBoth = openStoredReview({ record: stored, snapshot: laterConfig, store }).lines.join("\n");
    expect(whileBoth).toContain("fold 1");
    expect(whileBoth).toContain(V200);
    expect(whileBoth).not.toContain("0.123");

    store.unpublish(DATASET, V200);
    const afterRemoval = openStoredReview({ record: stored, snapshot: laterConfig, store }).lines.join("\n");
    expect(afterRemoval).toContain("fold 1");
    expect(afterRemoval).toContain("Другая опубликованная версия не используется");
    expect(afterRemoval).not.toContain("0.123");
    expect(JSON.stringify(stored)).toBe(frozen);
  });
});
