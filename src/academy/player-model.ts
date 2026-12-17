import type { DecisionRecord } from "../strategy/types.js";
import {
  emptyPlayerModel,
  type PlayerModel,
  type SkillAxisState,
  type SkillLayer,
} from "../persist/types.js";

/** Minimum n before an axis estimate is treated as known (not OD-11 mastery law). */
const MIN_N_FOR_ESTIMATE = 3;

export type EvidenceKindLayer = Extract<
  SkillLayer,
  "knowledge" | "recognition" | "application" | "application-timed" | "retention"
>;

/**
 * Apply one graded table/review decision to the Player Model.
 * Keeps the decision evidence id and the axis. Does not grant a curriculum
 * layer: application is committed only when that node's practice coverage is
 * complete. Idempotent on DecisionRecord.id. Already stored layers are left
 * as they are; this function does not migrate or clear them.
 */
export function applyDecisionToPlayerModel(
  model: PlayerModel,
  record: DecisionRecord,
): PlayerModel {
  // Only the 6-max chart has curriculum axes. HU stays in the decision log.
  if (record.spot.format !== "6max-cash") return model;
  return applyLayerEvidence(model, {
    evidenceId: `decision:${record.id}:application`,
    nodeId: curriculumNodeHint(record),
    layer: "application",
    success: isSuccessfulGrade(record),
    at: record.at,
    axisHint: axisIdFromRecord(record),
    grantLayer: false,
  });
}

/**
 * Record a single skill-layer evidence event (practice coverage, retention).
 * One evidenceId is applied at most once. Success=false never adds a mastery layer.
 * grantLayer=false still stores the evidence id and updates the axis.
 */
export function applyLayerEvidence(
  model: PlayerModel,
  input: {
    evidenceId: string;
    nodeId: string;
    layer: EvidenceKindLayer;
    success: boolean;
    at?: string;
    axisHint?: string;
    /** When false, the curriculum layer is not added. Default true. */
    grantLayer?: boolean;
  },
): PlayerModel {
  const next = structuredClone(model);
  ensureEvidenceIds(next);
  if (next.appliedEvidenceIds!.includes(input.evidenceId)) {
    return next;
  }
  next.appliedEvidenceIds!.push(input.evidenceId);

  const at = input.at ?? new Date().toISOString();
  const axisId = input.axisHint ?? `${input.nodeId}|${input.layer}`;
  const prev = next.axes[axisId] ?? {
    axisId,
    layer: input.layer,
    estimate: null,
    confidence: 0,
    n: 0,
    lastUpdatedAt: at,
  };

  if (!input.success) {
    // Failure / ungraded path: count opportunity on axis only when it was a real graded fail.
    // Do not add mastery layers.
    next.axes[axisId] = { ...prev, lastUpdatedAt: at };
    return next;
  }

  const n = prev.n + 1;
  const prevEst = prev.estimate ?? 0.5;
  const est = prev.estimate == null ? 1 : prevEst + (1 - prevEst) / n;
  const updated: SkillAxisState = {
    ...prev,
    layer: input.layer,
    n,
    estimate: n >= MIN_N_FOR_ESTIMATE ? est : null,
    confidence: Math.min(1, n / 20),
    lastUpdatedAt: at,
  };
  next.axes[axisId] = updated;

  if (input.grantLayer === false) return next;

  const ev = next.evidenceByNode[input.nodeId] ?? { layers: [], updatedAt: at };
  const layers = new Set(ev.layers);
  layers.add(input.layer);
  next.evidenceByNode[input.nodeId] = { layers: [...layers], updatedAt: at };

  return next;
}

/**
 * Remember that a specific check was passed.
 * Does not add a mastery layer. The layer is committed only when every
 * required check for that layer is present.
 */
export function recordCheckpoint(model: PlayerModel, evidenceId: string): PlayerModel {
  const next = structuredClone(ensurePlayerModel(model));
  ensureEvidenceIds(next);
  if (!next.appliedEvidenceIds!.includes(evidenceId)) {
    next.appliedEvidenceIds!.push(evidenceId);
  }
  return next;
}

export function isSuccessfulGrade(record: DecisionRecord): boolean {
  const g = record.grading.grade;
  if (g === "ungraded") return false;
  if (record.grading.method === "none" || record.grading.method === "heuristic-scoring") {
    // Heuristic / no-baseline path is not mastery evidence for curriculum nodes.
    return false;
  }
  return g === "optimal" || g === "mixed-ok";
}

function ensureEvidenceIds(model: PlayerModel): void {
  if (!model.appliedEvidenceIds) model.appliedEvidenceIds = [];
}

function axisIdFromRecord(record: DecisionRecord): string {
  const line =
    typeof record.spot.line === "string"
      ? record.spot.line
      : record.spot.line.potType;
  return `${record.spot.format}|${record.spot.street}|${record.spot.heroPosition}|${line}|application`;
}

export function curriculumNodeHint(record: DecisionRecord): string {
  if (record.spot.format !== "6max-cash") return "out-of-curriculum";
  if (record.spot.street === "preflop" && typeof record.spot.line === "string") {
    return `cash6-preflop-${record.spot.line}`;
  }
  return `cash6-${record.spot.street}`;
}

export function ensurePlayerModel(model: PlayerModel | null): PlayerModel {
  const m = model ?? emptyPlayerModel();
  ensureEvidenceIds(m);
  if (!m.masteredNodeIds) m.masteredNodeIds = [];
  if (!m.misconceptions) m.misconceptions = [];
  if (!m.sessionNotes) m.sessionNotes = [];
  return m;
}
