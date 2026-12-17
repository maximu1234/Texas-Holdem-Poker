import { describe, expect, it } from "vitest";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { validateAndBuildDataset, mix } from "../../src/strategy/import.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import { handKeyFromObservation } from "../../src/strategy/hand-key.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

describe("A3 strategy store / import", () => {
  it("publishes educational-chart dataset and hits AA UTG unopened", () => {
    const store = new StrategyStore();
    const ds = buildEducational6maxPreflopDataset();
    expect(ds.provenance.qualityLabel).toBe("educational-chart");
    store.publish(ds);
    const spot = classifySpotKey(unopenedUtgAa(), CONFIG_6MAX);
    const handKey = handKeyFromObservation(unopenedUtgAa());
    expect(handKey).toBe("AA");
    const hit = store.getBaseline(spot, handKey, undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(hit.kind).toBe("hit");
    if (hit.kind === "hit") {
      expect(hit.provenance.qualityLabel).not.toBe("solver-gto");
      expect(hit.node.mix.actions.some((a) => a.type === "raise" && a.frequency === 1)).toBe(true);
    }
  });

  it("misses unknown hands instead of inventing frequencies", () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const spot = classifySpotKey(unopenedUtgAa(), CONFIG_6MAX);
    const miss = store.getBaseline(spot, "32o", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(miss.kind).toBe("miss");
  });

  it("format/objective mismatch → miss", () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const spot = classifySpotKey(unopenedUtgAa(), {
      ...CONFIG_6MAX,
      format: "hu-cash",
    });
    expect(store.getBaseline(spot, "AA", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION).kind).toBe(
      "miss",
    );
    const spotIcm = classifySpotKey(unopenedUtgAa(), {
      ...CONFIG_6MAX,
      objective: "icm-monetary",
    });
    expect(
      store.getBaseline(spotIcm, "AA", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION).kind,
    ).toBe("miss");
  });

  it("rejects corrupt import (bad frequencies / fake solver-gto chart)", () => {
    const base = buildEducational6maxPreflopDataset();
    const bad = validateAndBuildDataset({
      manifest: {
        ...base.manifest,
        provenance: {
          ...base.provenance,
          qualityLabel: "solver-gto",
          source: "educational-chart-json",
          validationStatus: "passed",
          studyAuthorization: { allowed: true },
          tool: undefined,
        },
        nodeCount: 1,
      },
      nodes: [
        {
          spot: base.nodes.values().next().value!.spot,
          handKey: "AA",
          mix: mix(["raise", 0.5], ["fold", 0.1]),
          dataCompleteness: "freqs-without-ev",
        },
      ],
    });
    expect(bad.ok).toBe(false);
  });

  it("rejects population-prior as baseline quality label", () => {
    const base = buildEducational6maxPreflopDataset();
    const bad = validateAndBuildDataset({
      manifest: {
        ...base.manifest,
        provenance: {
          ...base.provenance,
          qualityLabel: "population-prior" as never,
        },
        nodeCount: 0,
      },
      nodes: [],
    });
    expect(bad.ok).toBe(false);
  });
});
