import { describe, expect, it } from "vitest";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import {
  gradeAgainstBaseline,
  gradingMethodForLabel,
  resolveSizeMapStatus,
} from "../../src/strategy/grade.js";
import { StrategyStore, nodeKey } from "../../src/strategy/store.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import type { SpotKey, StrategyProvenance } from "../../src/strategy/types.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

describe("A3 store exact match / no fuzzy stack", () => {
  it("hits exact 100bb educational node", () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const spot = classifySpotKey(unopenedUtgAa(), CONFIG_6MAX);
    expect(spot.effectiveStackBb).toBe(100);
    const hit = store.getBaseline(spot, "AA", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(hit.kind).toBe("hit");
  });

  it("misses 112bb vs 100bb chart (no ±15 fuzzy)", () => {
    const store = new StrategyStore();
    const ds = buildEducational6maxPreflopDataset();
    store.publish(ds);
    const spot = classifySpotKey(unopenedUtgAa(), CONFIG_6MAX);
    const wide: SpotKey = { ...spot, effectiveStackBb: 112 };
    expect(store.getBaseline(wide, "AA", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION).kind).toBe(
      "miss",
    );
    // fingerprint differs
    expect(nodeKey(wide, "AA")).not.toBe(nodeKey(spot, "AA"));
  });
});

describe("grading method provenance", () => {
  it("educational-chart uses baseline-frequency, not solver-frequency", () => {
    expect(gradingMethodForLabel("educational-chart", "frequency")).toBe("baseline-frequency");
    expect(gradingMethodForLabel("heuristic", "frequency")).toBe("baseline-frequency");
    expect(gradingMethodForLabel("solver-gto", "frequency")).toBe("solver-frequency");
    expect(gradingMethodForLabel("solver-approximation", "frequency")).toBe("solver-frequency");
  });

  it("grades educational node with baseline-frequency method", () => {
    const ds = buildEducational6maxPreflopDataset();
    const node = [...ds.nodes.values()].find((n) => n.handKey === "AA")!;
    const result = gradeAgainstBaseline({
      heroAction: { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
      node,
      provenance: ds.provenance,
      sizeMapStatus: "mapped",
    });
    expect(result.method).toBe("baseline-frequency");
    expect(result.method).not.toBe("solver-frequency");
  });

  it("solver-gto provenance yields solver-frequency", () => {
    const ds = buildEducational6maxPreflopDataset();
    const node = [...ds.nodes.values()].find((n) => n.handKey === "AA")!;
    const prov: StrategyProvenance = {
      ...ds.provenance,
      qualityLabel: "solver-gto",
      validationStatus: "passed",
      tool: "OwnerSolver",
      toolVersion: "1",
    };
    const result = gradeAgainstBaseline({
      heroAction: { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
      node,
      provenance: prov,
      sizeMapStatus: "mapped",
    });
    expect(result.method).toBe("solver-frequency");
  });
});

describe("sizeMapStatus", () => {
  it("fold/check/call with type in mix → mapped", () => {
    expect(
      resolveSizeMapStatus(
        { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
        { actions: [{ type: "fold", frequency: 1 }] },
      ),
    ).toBe("mapped");
  });

  it("raise when all mix branches have sizeTag and no untagged → unmapped (OD-10 off)", () => {
    expect(
      resolveSizeMapStatus(
        { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
        { actions: [{ type: "raise", frequency: 1, sizeTag: "2.5x" }] },
      ),
    ).toBe("unmapped");
  });

  it("raise when mix has untagged raise → mapped", () => {
    expect(
      resolveSizeMapStatus(
        { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
        { actions: [{ type: "raise", frequency: 1 }] },
      ),
    ).toBe("mapped");
  });
});
