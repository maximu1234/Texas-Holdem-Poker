/**
 * A10 teaching behaviors that do not invent solver frequencies.
 * Quantitative real-play transfer stays unavailable until OD-12.
 */
import type { PlayerModel } from "../persist/types.js";
import { applyLayerEvidence } from "./player-model.js";

export interface TransferReport {
  quantitative: "unavailable";
  reason: "od-12-no-import";
  noteCount: number;
}

export function noteMisconception(
  model: PlayerModel,
  input: { id: string; pattern: string; at?: string },
): PlayerModel {
  const next = structuredClone(model);
  if (!next.misconceptions) next.misconceptions = [];
  const at = input.at ?? new Date().toISOString();
  const found = next.misconceptions.find((item) => item.id === input.id);
  if (found) {
    found.n += 1;
    found.pattern = input.pattern;
    found.updatedAt = at;
  } else {
    next.misconceptions.push({ id: input.id, pattern: input.pattern, n: 1, updatedAt: at });
  }
  return next;
}

export function addSessionNote(model: PlayerModel, text: string, at?: string): PlayerModel {
  const trimmed = text.trim();
  if (!trimmed) return model;
  const next = structuredClone(model);
  if (!next.sessionNotes) next.sessionNotes = [];
  next.sessionNotes.push({ at: at ?? new Date().toISOString(), text: trimmed });
  return next;
}

export function transferReport(model: PlayerModel): TransferReport {
  return {
    quantitative: "unavailable",
    reason: "od-12-no-import",
    noteCount: model.sessionNotes?.length ?? 0,
  };
}

/** OD-12 is open. This refuses to mark imported hands. */
export function recordImportedHands(): never {
  throw new Error("OD-12: импорт раздач не реализован");
}

export function recordRetentionAnswer(
  model: PlayerModel,
  input: { evidenceId: string; nodeId: string; correct: boolean; at?: string },
): PlayerModel {
  return applyLayerEvidence(model, {
    evidenceId: input.evidenceId,
    nodeId: input.nodeId,
    layer: "retention",
    success: input.correct,
    at: input.at,
  });
}

export function reassessmentSchedule(): {
  scheduled: false;
  reason: "od-11-interval-unset";
} {
  return { scheduled: false, reason: "od-11-interval-unset" };
}

export function drillsForLeaks(): { drills: []; reason: "od-5-no-leak-clusters" } {
  return { drills: [], reason: "od-5-no-leak-clusters" };
}
