import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { resolveSizeMapStatus } from "../../src/strategy/grade.js";
import { validateAndBuildDataset, mix } from "../../src/strategy/import.js";
import { coverageMap, postflopLibraryIsComplete } from "../../src/strategy/postflop.js";
import { StrategyStore, nodeKey } from "../../src/strategy/store.js";
import type { DatasetManifest, PostflopLine, SpotKey, StrategyNode } from "../../src/strategy/types.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import { CONFIG_6MAX, unopenedUtgAa } from "../academy/fixtures.js";

const line: PostflopLine = {
  potType: "other",
  lineTag: "fixture-kh8d3c-root",
  preflopAggressorSeat: null,
  streetAggressorSeat: null,
  hasInitiative: false,
  heroIsIp: false,
  heroIsOop: true,
  isMultiway: false,
};

function spot(overrides: Partial<SpotKey> = {}): SpotKey {
  return {
    format: "hu-cash",
    objective: "chip-ev",
    street: "flop",
    heroPosition: "HU_BB",
    participants: 2,
    activeCount: 2,
    line,
    stacksBb: [100, 100],
    effectiveStackBb: 100,
    effectiveStackMethod: "hu-min",
    stackBucket: "start:100",
    boardKey: "exact:Kh8d3c",
    board: ["Kh", "8d", "3c"],
    actionHistoryKey: "flop",
    sizingSetId: "hu-b50-r100-d50-cap1-ai100",
    rakeModelId: "rake-0",
    anteBb: null,
    tournamentContextId: null,
    unknownFlags: [],
    ...overrides,
  };
}

function manifest(node: SpotKey, version = "v1", status: DatasetManifest["provenance"]["validationStatus"] = "passed"): DatasetManifest {
  return {
    datasetId: "fixture-hu",
    datasetVersion: version,
    schemaVersion: 1,
    nodeCount: 1,
    contentHashes: ["abc"],
    format: "hu-cash",
    objective: "chip-ev",
    limitations: ["import-scope:listed-paths", "not-a-full-tree"],
    coverage: {
      stacksBbNominal: 100,
      stackMethod: "hu-min",
      positions: ["HU_BB", "HU_BTN"],
      lines: [],
      actionsDeclared: ["check", "bet"],
    },
    postflopCoverage: {
      lineTags: ["fixture-kh8d3c-root"],
      potTypes: ["other"],
      streets: ["flop"],
      boardPolicy: "exact-board",
    },
    provenance: {
      id: `prov-${version}`,
      datasetId: "fixture-hu",
      datasetVersion: version,
      qualityLabel: "solver-approximation",
      studyAuthorization: { allowed: false },
      source: "test",
      params: { importScope: "listed-paths" },
      licenseNote: "test",
      format: "hu-cash",
      objective: "chip-ev",
      coverageSummary: "listed-paths",
      contentHash: `hash-${version}`,
      validationStatus: status,
    },
  };
}

function publishable(nodeSpot: SpotKey, version = "v1", handKey = "AcKc") {
  const built = validateAndBuildDataset({
    manifest: { ...manifest(nodeSpot, version), contentHashes: ["*"] },
    nodes: [
      {
        spot: nodeSpot,
        handKey,
        mix: mix(["check", 0.25], ["bet", 0.75, "50%"]),
        dataCompleteness: "freqs-without-ev",
      },
    ],
  });
  if (!built.ok) throw new Error(built.errors.join("; "));
  const bet = built.dataset.nodes.get(nodeKey(nodeSpot, handKey));
  if (bet) {
    bet.mix.actions = [
      { type: "check", frequency: 0.25 },
      { type: "bet", sizeTag: "50%", toChips: 5, frequency: 0.75 },
    ];
  }
  return built.dataset;
}

describe("L2 fingerprint", () => {
  const base = spot();

  it("separates sizing, rake, bucket, participants and action path", () => {
    expect(nodeKey(base, "AcKc")).not.toBe(nodeKey(spot({ sizingSetId: "other-tree" }), "AcKc"));
    expect(nodeKey(base, "AcKc")).not.toBe(nodeKey(spot({ rakeModelId: "rake-5" }), "AcKc"));
    expect(nodeKey(base, "AcKc")).not.toBe(nodeKey(spot({ stackBucket: "start:40" }), "AcKc"));
    expect(nodeKey(base, "AcKc")).not.toBe(nodeKey(spot({ participants: 6, activeCount: 6 }), "AcKc"));
    expect(nodeKey(base, "AcKc")).not.toBe(
      nodeKey(spot({ actionHistoryKey: "flop/HU_BB:bet:50%" }), "AcKc"),
    );
  });

  it("does not collapse distinct stacks through rounding", () => {
    expect(nodeKey(base, "AcKc")).not.toBe(nodeKey(spot({ effectiveStackBb: 100.4 }), "AcKc"));
    expect(nodeKey(base, "AcKc")).not.toBe(
      nodeKey(spot({ stacksBb: [100, 95], effectiveStackBb: 95 }), "AcKc"),
    );
    expect(nodeKey(spot({ stacksBb: [100, 95], effectiveStackBb: 95 }), "AcKc")).not.toBe(
      nodeKey(spot({ stacksBb: [95, 100], effectiveStackBb: 95 }), "AcKc"),
    );
  });

  it("keeps the preflop chart match when the live log is not the edu label", () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const live = classifySpotKey(unopenedUtgAa(), CONFIG_6MAX);
    expect(live.actionHistoryKey).not.toBe("edu:unopened:UTG");
    const hit = store.getBaseline(live, "AA", [EDUCATIONAL_6MAX_PREFLOP_ID], EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(hit.kind).toBe("hit");
  });
});

describe("L2 lookup and publication", () => {
  it("returns hand-key-missing when the spot exists and the combo does not", () => {
    const store = new StrategyStore();
    const node = spot();
    store.publish(publishable(node));
    expect(store.getBaseline(node, "2c2d", ["fixture-hu"], "v1")).toMatchObject({
      kind: "miss",
      reason: "hand-key-missing",
    });
    const emptyHand = store.getBaseline(node, "", ["fixture-hu"], "v1");
    expect(emptyHand.kind).toBe("miss");
    if (emptyHand.kind === "miss") expect(emptyHand.reason).toBe("hand-key-missing");
  });

  it("blocks every unknown flag before lookup, including big-blind-unknown", () => {
    const store = new StrategyStore();
    const node = spot();
    store.publish(publishable(node));
    expect(
      store.getBaseline({ ...node, unknownFlags: ["big-blind-unknown"] }, "AcKc", ["fixture-hu"], "v1"),
    ).toMatchObject({ kind: "miss", reason: "unknown-required-field", detail: "big-blind-unknown" });
    expect(
      store.getBaseline({ ...node, unknownFlags: ["position-ambiguous"] }, "AcKc", ["fixture-hu"], "v1")
        .kind,
    ).toBe("miss");
  });

  it("does not return another version or a draft", () => {
    const store = new StrategyStore();
    const node = spot();
    store.publish(publishable(node, "v1"));
    const second = publishable(node, "v2");
    second.provenance = { ...second.provenance, contentHash: "hash-v2" };
    second.manifest = {
      ...second.manifest,
      datasetVersion: "v2",
      provenance: { ...second.manifest.provenance, datasetVersion: "v2", contentHash: "hash-v2" },
    };
    store.publish(second);

    expect(store.getBaseline(node, "AcKc", ["fixture-hu"], "v1").kind).toBe("hit");
    expect(store.getBaseline(node, "AcKc", ["fixture-hu"], "v2").kind).toBe("hit");
    expect(store.getBaseline(node, "AcKc", ["fixture-hu"], "v9")).toMatchObject({
      kind: "miss",
      reason: "unknown-required-field",
      detail: "dataset-version",
    });
    expect(store.getBaseline(node, "AcKc", ["fixture-hu"]).kind).toBe("miss");
    expect(store.get("fixture-hu", "v1")?.manifest.datasetVersion).toBe("v1");
    expect(store.get("fixture-hu", "v2")?.manifest.datasetVersion).toBe("v2");
  });

  it("refuses a draft and a different body of the same version", () => {
    const store = new StrategyStore();
    const node = spot();
    const first = publishable(node, "v1");
    store.publish(first);
    const draft = publishable(node, "v1");
    draft.manifest = {
      ...draft.manifest,
      provenance: { ...draft.manifest.provenance, validationStatus: "requires-external-validation" },
    };
    draft.provenance = draft.manifest.provenance;
    expect(() => store.publish(draft)).toThrow(/requires-external-validation/);
    expect(store.getBaseline(node, "AcKc", ["fixture-hu"], "v1").kind).toBe("hit");

    const replacement = publishable(node, "v1");
    replacement.provenance = { ...replacement.provenance, contentHash: "other-body" };
    replacement.manifest = {
      ...replacement.manifest,
      provenance: replacement.provenance,
    };
    expect(() => store.publish(replacement)).toThrow(/Cannot replace/);
    expect(store.get("fixture-hu", "v1")?.provenance.contentHash).toBe(first.provenance.contentHash);
  });

  it("does not treat listed-paths as a complete library", () => {
    const node = spot();
    const ds = publishable(node);
    const store = new StrategyStore();
    store.publish(ds);
    expect(postflopLibraryIsComplete(ds.manifest)).toBe(false);
    expect(coverageMap(store)[0]?.libraryComplete).toBe(false);

    const full = {
      ...ds.manifest,
      limitations: ["full tree"],
      provenance: {
        ...ds.manifest.provenance,
        params: { importScope: "all-visited-decision-nodes" },
      },
    };
    expect(postflopLibraryIsComplete(full)).toBe(true);
    expect(postflopLibraryIsComplete({ ...full, limitations: ["single-board:AhKd2c", "not-published"] })).toBe(true);
    expect(
      postflopLibraryIsComplete({
        ...full,
        limitations: [],
        provenance: { ...full.provenance, params: { importScope: "listed-paths" } },
      }),
    ).toBe(false);
    const presentOnly = {
      ...ds.manifest,
      limitations: [],
      provenance: { ...ds.manifest.provenance, params: {} },
    };
    expect(postflopLibraryIsComplete(presentOnly)).toBe(false);
  });
});

describe("L2 size match", () => {
  const hero = (toChips: number | null) =>
    ({ type: "bet" as const, toChips, amountAdded: toChips, unit: "chips" as const, allIn: false });

  it("maps the exact tree size and refuses a nearby size", () => {
    const pot10 = {
      actions: [{ type: "bet" as const, sizeTag: "50%", toChips: 5, frequency: 1 }],
    };
    const pot20 = {
      actions: [{ type: "bet" as const, sizeTag: "50%", toChips: 10, frequency: 1 }],
    };
    const raised = {
      actions: [{ type: "raise" as const, sizeTag: "100%", toChips: 25, frequency: 1 }],
    };
    expect(resolveSizeMapStatus(hero(5), pot10)).toBe("mapped");
    expect(resolveSizeMapStatus(hero(5.005), pot10)).toBe("unmapped");
    expect(resolveSizeMapStatus(hero(10), pot20)).toBe("mapped");
    expect(resolveSizeMapStatus(hero(6), pot10)).toBe("unmapped");
    expect(resolveSizeMapStatus(hero(9), pot20)).toBe("unmapped");
    expect(
      resolveSizeMapStatus(
        { type: "raise", toChips: 25, amountAdded: 25, unit: "chips", allIn: false },
        raised,
      ),
    ).toBe("mapped");
    expect(
      resolveSizeMapStatus(
        { type: "raise", toChips: 20, amountAdded: 20, unit: "chips", allIn: false },
        raised,
      ),
    ).toBe("unmapped");
    expect(resolveSizeMapStatus(hero(null), pot10)).toBe("unmapped");
  });
});

describe("L1 package hash gate", () => {
  it("accepts the unchanged package when both digest kinds are present", () => {
    const path = "/tmp/postflop-library/l1/out";
    let manifestText = "";
    let ndjson = "";
    try {
      manifestText = readFileSync(`${path}/manifest.json`, "utf8");
      ndjson = readFileSync(`${path}/nodes.ndjson`, "utf8");
    } catch {
      return;
    }
    const manifestFile = JSON.parse(manifestText) as DatasetManifest;
    expect(manifestFile.provenance.contentHash).toBe("1039cf21781a3d576823f27688540c78");
    expect(manifestFile.contentHashes[0]).toBe(
      "ec0e688a63b641d8e1ecb96591ab28b6d43953cc2b861a20b2ec001970811815",
    );
    const nodes = ndjson
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as StrategyNode);
    const result = validateAndBuildDataset({
      manifest: manifestFile,
      nodes: nodes.map((node) => ({
        spot: node.spot,
        handKey: node.handKey,
        mix: node.mix,
        evByAction: node.evByAction,
        evUnit: node.evUnit,
        dataCompleteness: node.dataCompleteness,
      })),
    });
    expect(result.ok).toBe(true);
  });
});
