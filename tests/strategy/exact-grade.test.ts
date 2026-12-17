import { describe, expect, it } from "vitest";
import { gradeAgainstBaseline, resolveSizeMapStatus } from "../../src/strategy/grade.js";
import type { HeroActionTaken, SpotKey, StrategyNode, StrategyProvenance } from "../../src/strategy/types.js";

const spot = {
  format: "hu-cash",
  objective: "chip-ev",
  street: "flop",
  heroPosition: "HU_BB",
  participants: 2,
  activeCount: 2,
  line: "srp",
  stacksBb: [100, 100],
  effectiveStackBb: 100,
  effectiveStackMethod: "hu-min",
  actionHistoryKey: "flop",
  unknownFlags: [],
} as unknown as SpotKey;

const provenance: StrategyProvenance = {
  id: "prov-test",
  datasetId: "dataset",
  datasetVersion: "v1",
  qualityLabel: "solver-approximation",
  studyAuthorization: { allowed: false },
  source: "test",
  params: {},
  licenseNote: "test",
  format: "hu-cash",
  objective: "chip-ev",
  coverageSummary: "test",
  contentHash: "abc",
  validationStatus: "passed-with-warnings",
};

function bet(toChips: number): HeroActionTaken {
  return { type: "bet", toChips, amountAdded: toChips, unit: "chips", allIn: false };
}

function node(ev?: Record<string, number>): StrategyNode {
  return {
    spot,
    handKey: "2h2d",
    mix: {
      actions: [
        { type: "check", frequency: 0.25 },
        { type: "bet", sizeTag: "50%", toChips: 5, frequency: 0.2 },
        { type: "bet", sizeTag: "100%", toChips: 10, frequency: 0.55 },
      ],
    },
    ...(ev ? { evByAction: ev, evUnit: "chips" as const, dataCompleteness: "complete" as const } : { dataCompleteness: "freqs-without-ev" as const }),
    provenanceId: provenance.id,
  };
}

describe("exact size and comparable EV", () => {
  it("uses the matching size and refuses a nearby chip amount", () => {
    const mix = node().mix;
    expect(resolveSizeMapStatus(bet(5), mix)).toBe("mapped");
    expect(resolveSizeMapStatus(bet(5.005), mix)).toBe("unmapped");
    expect(resolveSizeMapStatus(bet(10), mix)).toBe("mapped");
    expect(resolveSizeMapStatus(bet(8), mix)).toBe("unmapped");
    const mapped = gradeAgainstBaseline({
      heroAction: bet(5),
      node: node(),
      provenance,
      sizeMapStatus: "mapped",
    });
    expect(mapped.grade).toBe("mixed-ok");
    expect(mapped.frequencySelected).toBe(0.2);
    expect(mapped.evLossAvailable).toBe(false);
    expect(mapped.unavailableReason).toBe("missing-ev");
    expect(mapped.evLoss).toBeUndefined();
    const other = gradeAgainstBaseline({
      heroAction: bet(10),
      node: node(),
      provenance,
      sizeMapStatus: "mapped",
    });
    expect(other.frequencySelected).toBe(0.55);
    const rare = node();
    rare.mix.actions[1] = { ...rare.mix.actions[1]!, frequency: 0.02 };
    const quietSize = gradeAgainstBaseline({
      heroAction: bet(5),
      node: rare,
      provenance,
      sizeMapStatus: "mapped",
    });
    expect(quietSize.grade).toBe("mixed-ok");
    expect(quietSize.frequencySelected).toBe(0.02);
    expect(quietSize.grade).not.toBe("inaccurate");
  });

  it("does not treat a zero-frequency size as mixed because another size is present", () => {
    const quiet = node();
    quiet.mix.actions[1] = { ...quiet.mix.actions[1]!, frequency: 0 };
    quiet.mix.actions[2] = { ...quiet.mix.actions[2]!, frequency: 1 };
    const result = gradeAgainstBaseline({
      heroAction: bet(5),
      node: quiet,
      provenance,
      sizeMapStatus: resolveSizeMapStatus(bet(5), quiet.mix),
    });
    expect(result.grade).toBe("ungraded");
    expect(result.inMix).toBe(false);
    expect(result.frequencySelected).toBe(0);
    expect(result.grade).not.toBe("mixed-ok");
  });

  it("reports numeric EV loss from stored values and does not invent a class", () => {
    const priced = node({ check: 1.5, "bet:5": 1, "bet:10": 0.4 });
    const check = gradeAgainstBaseline({
      heroAction: { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      node: priced,
      provenance,
      sizeMapStatus: "mapped",
    });
    expect(check.grade).toBe("mixed-ok");
    expect(check.evLossAvailable).toBe(true);
    expect(check.evLoss).toBe(0);
    expect(check.evUnit).toBe("chips");
    expect(check.grade).not.toBe("optimal");
    const sized = gradeAgainstBaseline({
      heroAction: bet(5),
      node: priced,
      provenance,
      sizeMapStatus: "mapped",
    });
    expect(sized.grade).toBe("mixed-ok");
    expect(sized.evLoss).toBeCloseTo(0.5);
    expect(sized.unavailableReason).toBe("policy-thresholds-unresolved");
    expect(sized.grade).not.toBe("blunder");
    expect(sized.grade).not.toBe("inaccurate");
  });

  it("drops EV loss when the table is incomplete", () => {
    const partial = node({ check: 1 });
    const result = gradeAgainstBaseline({
      heroAction: bet(5),
      node: partial,
      provenance,
      sizeMapStatus: "mapped",
    });
    expect(result.evLossAvailable).toBe(false);
    expect(result.evLoss).toBeUndefined();
    expect(result.unavailableReason).toBe("incomplete-node");
  });
});
