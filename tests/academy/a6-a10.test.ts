import { describe, expect, it } from "vitest";
import { aggregateDecisions, attemptRegrade, detectLeaks, OD5_OWNER_MIN_OPPORTUNITIES } from "../../src/academy/analytics.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { processDecision } from "../../src/academy/learning-loop.js";
import { blindLevelAt, bountyValue, eliminatedSeatIds, separateEconomicDisplays } from "../../src/academy/mtt.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { exploitFromDecisions, populationPrior } from "../../src/academy/exploit.js";
import {
  addSessionNote,
  noteMisconception,
  recordImportedHands,
  transferReport,
} from "../../src/academy/teaching.js";
import { Hand } from "../../src/engine/hand.js";
import { icmEquities } from "../../src/math/icm.js";
import { parseCards } from "../../src/domain/card.js";
import { seededRandomSource } from "../../src/domain/random.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { observe } from "../../src/observation/observe.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import { mix, validateAndBuildDataset } from "../../src/strategy/import.js";
import { canonicalBoardKey } from "../../src/strategy/postflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import type { DecisionRecord, DatasetManifest, PostflopLine, SpotKey } from "../../src/strategy/types.js";
import { CONFIG_6MAX } from "./fixtures.js";

function srpFlop(): PlayerObservation {
  const [a, k] = parseCards("Ah Kh");
  const board = parseCards("As Kd 2c");
  return {
    kind: "player-observation",
    seat: 0,
    frame: 4,
    street: "flop",
    phase: "betting",
    board,
    holeCards: [a!, k!],
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor: 0,
    pot: 12,
    toCall: 0,
    activeCount: 2,
    seats: [0, 1].map((seat) => ({
      seat,
      stack: 190,
      streetBet: 0,
      contributed: 6,
      folded: false,
      allIn: false,
      isButton: seat === 0,
      isSmallBlind: seat === 0,
      isBigBlind: seat === 1,
      seatsFromButton: seat,
    })),
    pots: [],
    actions: [
      {
        seat: 0,
        street: "preflop",
        action: { seat: 0, type: "raise", to: 6 },
        checkWasAvailable: false,
      },
    ],
    legalActions: [
      { type: "check" },
      { type: "bet", minTo: 2, maxTo: 190 },
    ],
  };
}

const library = {
  lineTags: ["srp-ip-cbet"],
  potTypes: ["srp"] as PostflopLine["potType"][],
  streets: ["flop"] as Array<"flop" | "turn" | "river">,
  boardPolicy: "suit-isomorphism-v1" as const,
  conflict: false,
};

function manifestFor(spot: SpotKey, objective: DatasetManifest["objective"] = "chip-ev"): DatasetManifest {
  return {
    datasetId: "postflop-test",
    datasetVersion: "1",
    schemaVersion: 1,
    nodeCount: 1,
    contentHashes: ["*"],
    format: spot.format,
    objective,
    limitations: ["test fixture, not a solver"],
    coverage: {
      stacksBbNominal: 100,
      stackMethod: "hu-min",
      positions: ["BTN"],
      lines: [],
      actionsDeclared: ["bet", "check"],
    },
    postflopCoverage: {
      lineTags: ["srp-ip-cbet"],
      potTypes: ["srp"],
      streets: ["flop"],
      boardPolicy: "suit-isomorphism-v1",
    },
    provenance: {
      id: "prov-postflop-test",
      datasetId: "postflop-test",
      datasetVersion: "1",
      qualityLabel: "educational-chart",
      studyAuthorization: { allowed: true },
      source: "test-fixture",
      params: {},
      licenseNote: "test only",
      format: spot.format,
      objective,
      coverageSummary: "one flop node",
      contentHash: "test",
      validationStatus: "passed-with-warnings",
    },
  };
}

describe("A6–A10", () => {
  it("assigns a library line tag and misses outside that library", () => {
    const view = srpFlop();
    const spot = classifySpotKey(view, CONFIG_6MAX, library);
    expect(typeof spot.line).not.toBe("string");
    if (typeof spot.line === "string") return;
    expect(spot.line.lineTag).toBe("srp-ip-cbet");
    expect(spot.boardKey).toMatch(/^suit-isomorphism-v1:/);
    expect(spot.unknownFlags).not.toContain("line-tag-outside-library");

    const outside = classifySpotKey(
      { ...view, actions: [], pot: 4 },
      CONFIG_6MAX,
      library,
    );
    expect(outside.unknownFlags).toContain("line-tag-outside-library");
    const store = new StrategyStore();
    const built = validateAndBuildDataset({
      manifest: manifestFor(spot),
      nodes: [
        {
          spot,
          handKey: "AhKh",
          mix: mix(["bet", 1]),
          dataCompleteness: "freqs-without-ev",
        },
      ],
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    store.publish(built.dataset);
    expect(store.getBaseline(spot, "AhKh", ["postflop-test"], "1").kind).toBe("hit");
    expect(store.getBaseline(spot, "AKs", ["postflop-test"], "1")).toMatchObject({
      kind: "miss",
      reason: "hand-key-missing",
    });
    expect(store.getBaseline(outside, "AKs")).toMatchObject({
      kind: "miss",
      detail: "line-tag-outside-library",
    });
  });

  it("does not treat isomorphic boards as different keys", () => {
    const a = parseCards("Ah Kd 2c");
    const b = parseCards("As Kc 2d");
    expect(canonicalBoardKey(a)).toBe(canonicalBoardKey(b));
  });

  it("rejects a cash postflop library that is not chip-ev", () => {
    const view = srpFlop();
    const spot = classifySpotKey(view, CONFIG_6MAX, library);
    const built = validateAndBuildDataset({
      manifest: manifestFor({ ...spot, objective: "icm-monetary" }, "icm-monetary"),
      nodes: [
        {
          spot: { ...spot, objective: "icm-monetary" },
          handKey: "AhKh",
          mix: mix(["bet", 1]),
          dataCompleteness: "freqs-without-ev",
        },
      ],
    });
    expect(built.ok).toBe(false);
  });

  it("keeps chip EV loss and ICM monetary EV loss apart and ignores a won pot", () => {
    const base = {
      id: "d1",
      at: "2020-01-01T00:00:00.000Z",
      source: "table",
      decideFirst: true,
      snapshotRef: "s",
      heroHandClass: "AKs",
      legalActions: [],
      heroAction: { type: "bet", toChips: 6, amountAdded: 6, unit: "chips", allIn: false },
      sizeMapStatus: "mapped",
      gradingRevision: 1,
    } as const;
    const spot = classifySpotKey(srpFlop(), CONFIG_6MAX, library);
    const records = [
      {
        ...base,
        id: "chip",
        spot: { ...spot, objective: "chip-ev" },
        grading: {
          grade: "inaccurate",
          method: "solver-frequency",
          inMix: false,
          evLoss: 1.5,
          evLossAvailable: true,
          evUnit: "bb",
        },
      },
      {
        ...base,
        id: "icm",
        spot: { ...spot, objective: "icm-monetary", format: "6max-mtt" },
        grading: {
          grade: "inaccurate",
          method: "solver-frequency",
          inMix: false,
          evLoss: 4,
          evLossAvailable: true,
          evUnit: "money",
        },
      },
      {
        ...base,
        id: "heuristic",
        spot,
        grading: {
          grade: "ungraded",
          method: "heuristic-scoring",
          inMix: null,
          evLossAvailable: false,
        },
      },
    ] as unknown as DecisionRecord[];
    const report = aggregateDecisions(records);
    expect(report.unlabeledAccuracy).toBeNull();
    expect(report.chipEvLoss).toEqual({ total: 1.5, samples: 1 });
    expect(report.icmMonetaryEvLoss).toEqual({ total: 4, samples: 1 });
    expect(report.lanes.map((lane) => lane.method).sort()).toEqual([
      "heuristic-scoring",
      "solver-frequency",
    ]);
    expect(OD5_OWNER_MIN_OPPORTUNITIES).toBe(50);
    expect(detectLeaks()).toEqual({ leaks: [], blockedReason: "od-5-unresolved" });
    expect(attemptRegrade()).toEqual({ applied: false, reason: "historical-grade-pinned" });
    const shown = separateEconomicDisplays({ chipEv: 1.5, icmMonetaryEv: 4 });
    expect(shown.combined).toBeNull();
    expect(shown.chipEv).not.toBe(shown.icmMonetaryEv);
  });

  it("does not create leaks from repeated failures while OD-5 is open", () => {
    const model = emptyPlayerModel();
    model.leaks = detectLeaks().leaks;
    const plan = buildNextStudyPlan(model);
    expect(plan.items.every((item) => !item.reason.startsWith("leak"))).toBe(true);
    const withLeak = emptyPlayerModel();
    withLeak.leaks = [
      {
        id: "manual",
        definition: "owner-supplied",
        opportunityCount: 10,
        observationCount: 10,
        reliabilityBand: "high",
        provenanceLane: "solver",
        datasetVersions: [],
        studyNodeId: "foundations-pot-odds",
      },
    ];
    expect(buildNextStudyPlan(withLeak).items.some((item) => item.nodeId === "foundations-pot-odds")).toBe(
      true,
    );
    const outsLeak = emptyPlayerModel();
    outsLeak.leaks = [{ ...withLeak.leaks[0]!, id: "outs", studyNodeId: "foundations-outs" }];
    expect(buildNextStudyPlan(outsLeak).items.some((item) => item.nodeId === "foundations-outs")).toBe(
      false,
    );
  });

  it("computes a known 2-player ICM table and refuses PKO", () => {
    const result = icmEquities([70, 30], [100, 50]);
    expect(result).toMatchObject({ method: "malmuth-harville-exact" });
    if (!("equities" in result)) return;
    expect(result.equities[0]).toBeCloseTo(85);
    expect(result.equities[1]).toBeCloseTo(65);
    expect(result.equities[0]! + result.equities[1]!).toBeCloseTo(150);
    expect(bountyValue()).toEqual({ available: false, reason: "pko-not-ready" });
    expect(eliminatedSeatIds([10, 0, 4])).toEqual([1]);
    const level = blindLevelAt(
      [
        { smallBlind: 1, bigBlind: 2, ante: 0 },
        { smallBlind: 2, bigBlind: 4, ante: 1 },
      ],
      3,
      2,
    );
    expect(level).toMatchObject({ smallBlind: 2, bigBlind: 4, ante: 1 });
  });

  it("posts antes without changing a cash hand that omits them", () => {
    const cash = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(1),
    });
    const withAnte = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      ante: 5,
      random: seededRandomSource(1),
    });
    expect(cash.ante()).toBe(0);
    expect(cash.pot()).toBe(0);
    expect(observe(cash, 0, { frame: 0 }).ante).toBeUndefined();
    expect(withAnte.ante()).toBe(5);
    expect(withAnte.pot()).toBe(10);
    expect(observe(withAnte, 0, { frame: 0 }).ante).toBe(5);
    expect(observe(withAnte, 0, { frame: 0 }).seats[0]?.streetBet).toBe(1);
  });

  it("disables exploit auto-recommend and keeps population priors provenance-gated", () => {
    const panel = exploitFromDecisions([]);
    expect(panel.autoRecommend).toBe(false);
    expect(panel.evidence.kind).toBe("personal-stats");
    expect(panel.reliabilityBand).toBe("insufficient");
    expect(populationPrior(null).accepted).toBe(false);
    expect(
      populationPrior({
        id: "pop",
        kind: "population-prior",
        source: "owner-file",
        licenseNote: "owner verified",
        filters: [],
      }).accepted,
    ).toBe(true);
  });

  it("records a wrong pattern without mastery and keeps transfer unavailable", () => {
    let model = noteMisconception(emptyPlayerModel(), {
      id: "pot-odds-formula",
      pattern: "pot-odds-wrong-number",
    });
    expect(model.evidenceByNode["foundations-pot-odds"]).toBeUndefined();
    expect(model.misconceptions?.[0]?.n).toBe(1);
    model = addSessionNote(model, "играл тайтово");
    expect(transferReport(model)).toEqual({
      quantitative: "unavailable",
      reason: "od-12-no-import",
      noteCount: 1,
    });
    expect(() => recordImportedHands()).toThrow(/OD-12/);
  });

  it("grades a library node through processDecision without future cards", async () => {
    const view = srpFlop();
    const spot = classifySpotKey(view, CONFIG_6MAX, library);
    const built = validateAndBuildDataset({
      manifest: manifestFor(spot),
      nodes: [
        {
          spot,
          handKey: "AhKh",
          mix: mix(["bet", 1]),
          dataCompleteness: "freqs-without-ev",
        },
      ],
    });
    if (!built.ok) throw new Error(built.errors.join("; "));
    const store = new StrategyStore();
    store.publish(built.dataset);
    const adapter = new MemoryStorageAdapter();
    const { record } = await processDecision({
      observation: view,
      config: { ...CONFIG_6MAX, datasetPrefs: ["postflop-test"], datasetVersion: "1" },
      store,
      adapter,
      heroAction: { type: "bet", toChips: 6, amountAdded: 6, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "postflop-1",
    });
    expect(record?.grading.method).toBe("baseline-frequency");
    expect(record?.grading.grade).toBe("mixed-ok");
    expect(JSON.stringify(record)).not.toMatch(/showdown/);
    expect(record?.spot.board?.length).toBe(3);
  });
});
