import { describe, expect, it } from "vitest";
import {
  applyDecisionToPlayerModel,
  applyLayerEvidence,
  ensurePlayerModel,
  isSuccessfulGrade,
} from "../../src/academy/player-model.js";
import { isMastered } from "../../src/academy/curriculum.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import type { DecisionRecord } from "../../src/strategy/types.js";

function baseRecord(over: Partial<DecisionRecord> & Pick<DecisionRecord, "id" | "grading">): DecisionRecord {
  return {
    at: new Date().toISOString(),
    source: "drill",
    decideFirst: true,
    snapshotRef: "s",
    spot: {
      format: "6max-cash",
      objective: "chip-ev",
      street: "preflop",
      heroPosition: "UTG",
      participants: 6,
      activeCount: 6,
      line: "unopened",
      stacksBb: [100, 100, 100, 100, 100, 100],
      effectiveStackBb: 100,
      effectiveStackMethod: "mw-hero-vs-active-min",
      actionHistoryKey: "",
      unknownFlags: [],
    },
    heroHandClass: "AA",
    legalActions: [],
    heroAction: { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
    sizeMapStatus: "mapped",
    gradingRevision: 1,
    ...over,
  };
}

describe("A1/A2 mastery evidence independence", () => {
  it("incorrect grade does not add mastery layers", () => {
    const record = baseRecord({
      id: "fail-1",
      grading: {
        grade: "inaccurate",
        method: "baseline-frequency",
        inMix: false,
        evLossAvailable: false,
        policyId: "od4-unresolved",
        policyVersion: "0",
      },
    });
    const model = applyDecisionToPlayerModel(emptyPlayerModel(), record);
    expect(isSuccessfulGrade(record)).toBe(false);
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
    expect(model.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
  });

  it("ungraded / heuristic does not add mastery", () => {
    const record = baseRecord({
      id: "ung-1",
      grading: {
        grade: "ungraded",
        method: "heuristic-scoring",
        inMix: null,
        evLossAvailable: false,
        unavailableReason: "no-baseline",
        policyId: "od4-unresolved",
        policyVersion: "0",
      },
    });
    const model = applyDecisionToPlayerModel(emptyPlayerModel(), record);
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
  });

  it("one successful table decision keeps evidence and does not grant application", () => {
    const record = baseRecord({
      id: "ok-1",
      grading: {
        grade: "mixed-ok",
        method: "baseline-frequency",
        inMix: true,
        evLossAvailable: false,
        unavailableReason: "policy-thresholds-unresolved",
        policyId: "od4-unresolved",
        policyVersion: "0",
      },
    });
    const model = applyDecisionToPlayerModel(emptyPlayerModel(), record);
    expect(model.appliedEvidenceIds).toContain("decision:ok-1:application");
    expect(model.axes["6max-cash|preflop|UTG|unopened|application"]?.n).toBe(1);
    expect(model.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
  });

  it("recognition alone does not imply application mastery", () => {
    let model = ensurePlayerModel(null);
    model = applyLayerEvidence(model, {
      evidenceId: "rec-1",
      nodeId: "cash6-preflop-unopened",
      layer: "recognition",
      success: true,
    });
    expect(model.evidenceByNode["cash6-preflop-unopened"]?.layers).toEqual(["recognition"]);
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
  });

  it("two independent evidences can fill different layers → mastery", () => {
    let model = ensurePlayerModel(null);
    model = applyLayerEvidence(model, {
      evidenceId: "rec-2",
      nodeId: "cash6-preflop-unopened",
      layer: "recognition",
      success: true,
    });
    model = applyLayerEvidence(model, {
      evidenceId: "app-2",
      nodeId: "cash6-preflop-unopened",
      layer: "application",
      success: true,
    });
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(true);
  });

  it("reprocessing same evidence id is idempotent", () => {
    let model = ensurePlayerModel(null);
    model = applyLayerEvidence(model, {
      evidenceId: "same",
      nodeId: "foundations-pot-odds",
      layer: "knowledge",
      success: true,
    });
    const n1 = model.axes["foundations-pot-odds|knowledge"]?.n;
    model = applyLayerEvidence(model, {
      evidenceId: "same",
      nodeId: "foundations-pot-odds",
      layer: "knowledge",
      success: true,
    });
    expect(model.axes["foundations-pot-odds|knowledge"]?.n).toBe(n1);
  });
});
