import { describe, expect, it } from "vitest";
import {
  assertNoGtoClaimUnlessSolverGto,
  allowedBaselineWording,
  evidenceCannotBeBaselineLabel,
  resolveQualityLabel,
} from "../../src/strategy/provenance.js";
import { OWNER_LICENSE_CHECKLIST } from "../../src/strategy/import.js";
import { OD4_OWNER_THRESHOLDS, UNRESOLVED_GRADING_POLICY } from "../../src/strategy/types.js";

describe("A0 provenance / governance", () => {
  it("study authorization alone cannot set solver-gto", () => {
    const label = resolveQualityLabel({
      requested: "solver-gto",
      studyAuthorization: { allowed: true, note: "owner said ok" },
      hasOwnerConfirmedLicenseMaterials: false,
      hasDocumentedToolVersion: true,
      hasConvergenceMetadata: true,
      validationPassed: true,
    });
    expect(label).toBe("solver-approximation");
  });

  it("population-prior / personal-stats are evidence kinds, not baseline labels", () => {
    expect(evidenceCannotBeBaselineLabel("population-prior")).toBe(true);
    expect(evidenceCannotBeBaselineLabel("personal-stats")).toBe(true);
  });

  it("wording matrix: only solver-gto may say GTO", () => {
    expect(allowedBaselineWording("solver-gto").maySayGto).toBe(true);
    expect(allowedBaselineWording("educational-chart").maySayGto).toBe(false);
    expect(allowedBaselineWording("heuristic").maySayGto).toBe(false);
    expect(() => assertNoGtoClaimUnlessSolverGto("this is GTO", "heuristic")).toThrow();
    expect(() => assertNoGtoClaimUnlessSolverGto("this is GTO", "solver-gto")).not.toThrow();
  });

  it("records OD-4 thresholds without applying them to the active grade", () => {
    expect(OD4_OWNER_THRESHOLDS).toEqual({
      epsilonNumBb: 0.01,
      deltaIndiffBb: 0.05,
      epsilonFreq: 0.05,
      blunderEvLossBb: 0.25,
      exploitabilityMaxBbPer100: 0.1,
    });
    expect(UNRESOLVED_GRADING_POLICY.epsilonFreq).toBeNull();
    expect(UNRESOLVED_GRADING_POLICY.epsilonNum).toBeNull();
    expect(UNRESOLVED_GRADING_POLICY.deltaIndiff).toBeNull();
    expect(UNRESOLVED_GRADING_POLICY.blunderEvLoss).toBeNull();
  });

  it("owner license checklist is present and non-empty", () => {
    expect(OWNER_LICENSE_CHECKLIST.length).toBeGreaterThan(3);
    expect(OWNER_LICENSE_CHECKLIST.some((l) => /solver-gto/i.test(l))).toBe(true);
  });
});
