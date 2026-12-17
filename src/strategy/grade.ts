import type {
  BaselineQualityLabel,
  GradingPolicyShape,
  GradingResult,
  HeroActionTaken,
  StrategyMix,
  StrategyNode,
  StrategyProvenance,
} from "./types.js";
import { UNRESOLVED_GRADING_POLICY } from "./types.js";

function mapActionKey(action: HeroActionTaken): string {
  if (action.type === "all-in") return "all-in";
  return action.type;
}

function findMixFrequency(mix: StrategyMix, hero: HeroActionTaken): number | null {
  const key = mapActionKey(hero);
  const matches = mix.actions.filter(
    (a) => a.type === key || (key === "all-in" && a.type === "all-in"),
  );
  if (matches.length === 0) return null;
  return matches.reduce((sum, a) => sum + a.frequency, 0);
}

/** Honest grading method from baseline quality — never call educational "solver-frequency". */
export function gradingMethodForLabel(
  label: BaselineQualityLabel,
  mode: "frequency" | "ev",
): GradingResult["method"] {
  if (mode === "ev") {
    return label === "solver-gto" || label === "solver-approximation"
      ? "solver-ev"
      : "baseline-frequency";
  }
  if (label === "solver-gto" || label === "solver-approximation") {
    return "solver-frequency";
  }
  return "baseline-frequency";
}

/**
 * Map hero action onto mix branches for sizeMapStatus.
 * fold/check/call → n/a when type present (no size); bet/raise require type match;
 * if mix branches of that type all carry sizeTag and none match hero, → unmapped.
 * OD-10 nearest-size fallback stays off.
 */
export function resolveSizeMapStatus(
  hero: HeroActionTaken,
  mix: StrategyMix | null | undefined,
): "mapped" | "unmapped" | "fallback" | "n/a" {
  if (!mix || mix.actions.length === 0) return "n/a";
  const key = mapActionKey(hero);
  const matches = mix.actions.filter((a) => a.type === key);
  if (matches.length === 0) return "unmapped";

  if (key === "fold" || key === "check" || key === "call") {
    return "mapped";
  }

  // bet / raise / all-in
  const tagged = matches.filter((a) => a.sizeTag != null && a.sizeTag !== "");
  if (tagged.length === 0) {
    // Class-level mix without size tags — type match is sufficient.
    return "mapped";
  }
  // A size tag does not block an exact chip match. Nearest size stays off (OD-10).
  const heroTo = hero.toChips;
  if (heroTo == null || !Number.isFinite(heroTo)) return "unmapped";
  const exact = matches.some(
    (action) =>
      action.toChips != null &&
      Number.isFinite(action.toChips) &&
      Math.abs(action.toChips - heroTo) <= 0.01,
  );
  return exact ? "mapped" : "unmapped";
}

/**
 * Grade hero action against a baseline node.
 * Without OD-4 thresholds, frequency membership can yield mixed-ok/ungraded only.
 */
export function gradeAgainstBaseline(input: {
  heroAction: HeroActionTaken;
  node: StrategyNode | null;
  provenance: StrategyProvenance | null;
  policy?: GradingPolicyShape;
  sizeMapStatus: "mapped" | "unmapped" | "fallback" | "n/a";
}): GradingResult {
  const policy = input.policy ?? UNRESOLVED_GRADING_POLICY;

  if (!input.node || !input.provenance) {
    return ungraded(policy, "no-baseline");
  }

  const method = gradingMethodForLabel(input.provenance.qualityLabel, "frequency");

  if (input.sizeMapStatus === "unmapped") {
    return {
      ...ungraded(policy, "unmapped-action"),
      method: "none",
      provenanceId: input.provenance.id,
      datasetVersion: input.provenance.datasetVersion,
    };
  }

  const freq = findMixFrequency(input.node.mix, input.heroAction);
  if (freq == null) {
    return {
      grade: "ungraded",
      method: "none",
      inMix: false,
      evLossAvailable: false,
      unavailableReason: "unmapped-action",
      policyId: policy.policyId,
      policyVersion: policy.policyVersion,
      provenanceId: input.provenance.id,
      datasetVersion: input.provenance.datasetVersion,
    };
  }

  const epsilonFreq = policy.epsilonFreq;
  if (epsilonFreq == null) {
    const inMix = freq > 0;
    return {
      grade: inMix ? "mixed-ok" : "ungraded",
      method,
      inMix,
      frequencySelected: freq,
      frequencyDeviation: inMix ? undefined : 1 - freq,
      evLossAvailable: false,
      unavailableReason: "policy-thresholds-unresolved",
      policyId: policy.policyId,
      policyVersion: policy.policyVersion,
      provenanceId: input.provenance.id,
      datasetVersion: input.provenance.datasetVersion,
    };
  }

  const inMix = freq > epsilonFreq;
  if (inMix) {
    return {
      grade: "mixed-ok",
      method,
      inMix: true,
      frequencySelected: freq,
      evLossAvailable: false,
      unavailableReason:
        input.node.evByAction == null ? "missing-ev" : "policy-thresholds-unresolved",
      policyId: policy.policyId,
      policyVersion: policy.policyVersion,
      provenanceId: input.provenance.id,
      datasetVersion: input.provenance.datasetVersion,
    };
  }

  return {
    grade: "inaccurate",
    method,
    inMix: false,
    frequencySelected: freq,
    frequencyDeviation: epsilonFreq - freq,
    evLossAvailable: false,
    unavailableReason:
      input.node.evByAction == null ? "missing-ev" : "policy-thresholds-unresolved",
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    provenanceId: input.provenance.id,
    datasetVersion: input.provenance.datasetVersion,
  };
}

export function gradeHeuristicOnly(
  policy: GradingPolicyShape = UNRESOLVED_GRADING_POLICY,
): GradingResult {
  return {
    grade: "ungraded",
    method: "heuristic-scoring",
    inMix: null,
    evLossAvailable: false,
    unavailableReason: "no-baseline",
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
  };
}

function ungraded(
  policy: GradingPolicyShape,
  reason: NonNullable<GradingResult["unavailableReason"]>,
): GradingResult {
  return {
    grade: "ungraded",
    method: "none",
    inMix: null,
    evLossAvailable: false,
    unavailableReason: reason,
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
  };
}
