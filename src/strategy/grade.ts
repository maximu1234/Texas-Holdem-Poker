import type {
  BaselineQualityLabel,
  GradingPolicyShape,
  GradingResult,
  HeroActionTaken,
  StrategyAction,
  StrategyMix,
  StrategyNode,
  StrategyProvenance,
} from "./types.js";
import { UNRESOLVED_GRADING_POLICY } from "./types.js";

function mapActionKey(action: HeroActionTaken): string {
  if (action.type === "all-in") return "all-in";
  return action.type;
}

function actionsForHero(mix: StrategyMix, hero: HeroActionTaken): StrategyAction[] {
  const key = mapActionKey(hero);
  const typed = mix.actions.filter((action) => action.type === key);
  if (typed.length === 0) return [];
  if (key === "fold" || key === "check" || key === "call" || key === "all-in") return typed;
  const sized = typed.filter((action) => action.toChips != null && Number.isFinite(action.toChips));
  if (sized.length === 0) return typed;
  if (hero.toChips == null || !Number.isFinite(hero.toChips)) return [];
  return sized.filter((action) => action.toChips === hero.toChips);
}

function findMixFrequency(mix: StrategyMix, hero: HeroActionTaken): number | null {
  const matches = actionsForHero(mix, hero);
  if (matches.length === 0) return null;
  return matches.reduce((sum, action) => sum + action.frequency, 0);
}

function evIdentity(type: string, toChips: number | null | undefined): string {
  if ((type === "bet" || type === "raise") && toChips != null && Number.isFinite(toChips)) {
    return `${type}:${toChips}`;
  }
  return type;
}

/**
 * Numeric EV loss only when every compared action has a finite EV in one unit.
 * A missing table stays missing. Zero is returned only when the chosen action
 * is the best stored EV, which is a real difference, not a placeholder.
 */
function comparableEvLoss(
  node: StrategyNode,
  hero: HeroActionTaken,
  sizeMapStatus: "mapped" | "unmapped" | "fallback" | "n/a",
):
  | { available: false; reason: "missing-ev" | "incomplete-node" | "comparability-failed" }
  | { available: true; evLoss: number; evUnit: "chips" | "bb" | "money" } {
  if (sizeMapStatus !== "mapped" && sizeMapStatus !== "n/a") {
    return { available: false, reason: "comparability-failed" };
  }
  if (node.evByAction == null) return { available: false, reason: "missing-ev" };
  if (node.evUnit == null) return { available: false, reason: "incomplete-node" };
  const selected = evIdentity(mapActionKey(hero), hero.toChips);
  const keys = new Set(node.mix.actions.map((action) => evIdentity(action.type, action.toChips)));
  keys.add(selected);
  const values: number[] = [];
  for (const key of keys) {
    const value = node.evByAction[key];
    if (value == null || !Number.isFinite(value)) return { available: false, reason: "incomplete-node" };
    values.push(value);
  }
  const chosen = node.evByAction[selected];
  if (chosen == null || !Number.isFinite(chosen)) return { available: false, reason: "missing-ev" };
  const loss = Math.max(...values) - chosen;
  if (!Number.isFinite(loss) || loss < 0) return { available: false, reason: "comparability-failed" };
  return { available: true, evLoss: loss, evUnit: node.evUnit };
}

function withComparableEv(
  result: GradingResult,
  node: StrategyNode,
  hero: HeroActionTaken,
  sizeMapStatus: "mapped" | "unmapped" | "fallback" | "n/a",
): GradingResult {
  const ev = comparableEvLoss(node, hero, sizeMapStatus);
  if (!ev.available) {
    return { ...result, evLossAvailable: false, unavailableReason: ev.reason };
  }
  return {
    ...result,
    evLoss: ev.evLoss,
    evUnit: ev.evUnit,
    evLossAvailable: true,
    unavailableReason: "policy-thresholds-unresolved",
  };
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
    (action) => action.toChips != null && Number.isFinite(action.toChips) && action.toChips === heroTo,
  );
  return exact ? "mapped" : "unmapped";
}

/**
 * Grade hero action against a baseline node.
 * Membership is frequency greater than zero. `OD4_OWNER_THRESHOLDS` is not applied:
 * the current packages have no EV, and the 5% frequency is not itself a grade.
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

  const freq = findMixFrequency(input.node.mix, input.heroAction);
  if (input.sizeMapStatus === "unmapped" || freq == null) {
    return {
      ...ungraded(policy, "unmapped-action"),
      method,
      inMix: false,
      provenanceId: input.provenance.id,
      datasetVersion: input.provenance.datasetVersion,
    };
  }

  const epsilonFreq = policy.epsilonFreq;
  if (epsilonFreq == null) {
    const inMix = freq > 0;
    return withComparableEv(
      {
        grade: inMix ? "mixed-ok" : "ungraded",
        method,
        inMix,
        frequencySelected: freq,
        frequencyDeviation: inMix ? undefined : 1 - freq,
        evLossAvailable: false,
        policyId: policy.policyId,
        policyVersion: policy.policyVersion,
        provenanceId: input.provenance.id,
        datasetVersion: input.provenance.datasetVersion,
      },
      input.node,
      input.heroAction,
      input.sizeMapStatus,
    );
  }

  const inMix = freq > epsilonFreq;
  if (inMix) {
    return withComparableEv(
      {
        grade: "mixed-ok",
        method,
        inMix: true,
        frequencySelected: freq,
        evLossAvailable: false,
        policyId: policy.policyId,
        policyVersion: policy.policyVersion,
        provenanceId: input.provenance.id,
        datasetVersion: input.provenance.datasetVersion,
      },
      input.node,
      input.heroAction,
      input.sizeMapStatus,
    );
  }

  return withComparableEv(
    {
      grade: "inaccurate",
      method,
      inMix: false,
      frequencySelected: freq,
      frequencyDeviation: epsilonFreq - freq,
      evLossAvailable: false,
      policyId: policy.policyId,
      policyVersion: policy.policyVersion,
      provenanceId: input.provenance.id,
      datasetVersion: input.provenance.datasetVersion,
    },
    input.node,
    input.heroAction,
    input.sizeMapStatus,
  );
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
