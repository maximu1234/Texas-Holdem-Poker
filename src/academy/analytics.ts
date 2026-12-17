/**
 * Analytics v1. Lanes stay split by grading method.
 * The owner minimum for a leak is 50. This module does not count those
 * observations, so it does not create a cluster or a study recommendation.
 * Historical grades stay pinned: silent regrade does not run.
 * ICM monetary EV loss is a separate series from chip EV loss.
 */
import type { LeakCluster } from "../persist/types.js";
import type { DecisionRecord } from "../strategy/types.js";

/** Owner decision OD-5. A confirmed leak needs this many suitable observations. */
export const OD5_OWNER_MIN_OPPORTUNITIES = 50;

/**
 * Runtime gate. Cluster detection does not count opportunities yet, so this
 * stays null and `detectLeaks` does not emit a cluster from the owner number.
 */
export const OD5_MIN_OPPORTUNITIES: null = null;

/** Silent regrade stays off. A new look at the same decision does not replace the stored grade. */
export const OD9_REGRADE_POLICY_ID: null = null;

export interface LaneStats {
  method: string;
  n: number;
  optimal: number;
  mixedOk: number;
  inaccurate: number;
  blunder: number;
  ungraded: number;
  chipEvLoss: number | null;
  chipEvLossSamples: number;
}

export interface AnalyticsReport {
  lanes: LaneStats[];
  /** Deliberately absent: lanes must not be collapsed into one unlabeled rate. */
  unlabeledAccuracy: null;
  byStreet: { street: string; method: string; n: number }[];
  leakGate: { leaks: LeakCluster[]; blockedReason: "od-5-unresolved" };
  regrade: { applied: false; reason: "historical-grade-pinned" };
  calibration: { buckets: []; reason: "confidence-not-on-decision-record" };
  icmMonetaryEvLoss: { total: number | null; samples: number };
  chipEvLoss: { total: number | null; samples: number };
}

function emptyLane(method: string): LaneStats {
  return {
    method,
    n: 0,
    optimal: 0,
    mixedOk: 0,
    inaccurate: 0,
    blunder: 0,
    ungraded: 0,
    chipEvLoss: null,
    chipEvLossSamples: 0,
  };
}

export function aggregateDecisions(records: readonly DecisionRecord[]): AnalyticsReport {
  const lanes = new Map<string, LaneStats>();
  const byStreet: AnalyticsReport["byStreet"] = [];
  let chipTotal = 0;
  let chipSamples = 0;
  let icmTotal = 0;
  let icmSamples = 0;

  for (const record of records) {
    const method = record.grading.method;
    const lane = lanes.get(method) ?? emptyLane(method);
    lane.n += 1;
    if (record.grading.grade === "optimal") lane.optimal += 1;
    else if (record.grading.grade === "mixed-ok") lane.mixedOk += 1;
    else if (record.grading.grade === "inaccurate") lane.inaccurate += 1;
    else if (record.grading.grade === "blunder") lane.blunder += 1;
    else lane.ungraded += 1;

    const streetRow = byStreet.find(
      (row) => row.street === record.spot.street && row.method === method,
    );
    if (streetRow) streetRow.n += 1;
    else byStreet.push({ street: record.spot.street, method, n: 1 });

    if (
      record.grading.evLossAvailable &&
      record.grading.evLoss != null &&
      record.spot.objective === "chip-ev"
    ) {
      chipTotal += record.grading.evLoss;
      chipSamples += 1;
      lane.chipEvLoss = (lane.chipEvLoss ?? 0) + record.grading.evLoss;
      lane.chipEvLossSamples += 1;
    }
    if (
      record.grading.evLossAvailable &&
      record.grading.evLoss != null &&
      record.spot.objective === "icm-monetary"
    ) {
      icmTotal += record.grading.evLoss;
      icmSamples += 1;
    }
    lanes.set(method, lane);
  }

  return {
    lanes: [...lanes.values()],
    unlabeledAccuracy: null,
    byStreet,
    leakGate: detectLeaks(),
    regrade: attemptRegrade(),
    calibration: { buckets: [], reason: "confidence-not-on-decision-record" },
    chipEvLoss: { total: chipSamples > 0 ? chipTotal : null, samples: chipSamples },
    icmMonetaryEvLoss: { total: icmSamples > 0 ? icmTotal : null, samples: icmSamples },
  };
}

/** Won pots are not an input. EV loss is only the graded field. */
export function detectLeaks(): { leaks: LeakCluster[]; blockedReason: "od-5-unresolved" } {
  if (OD5_MIN_OPPORTUNITIES !== null) {
    throw new Error("OD-5 was marked unresolved");
  }
  return { leaks: [], blockedReason: "od-5-unresolved" };
}

export function attemptRegrade(): { applied: false; reason: "historical-grade-pinned" } {
  if (OD9_REGRADE_POLICY_ID !== null) {
    throw new Error("silent regrade is forbidden");
  }
  return { applied: false, reason: "historical-grade-pinned" };
}
