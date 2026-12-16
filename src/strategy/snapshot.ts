import type { PlayerObservation, ShowdownView } from "../observation/types.js";
import { classifySpotKey } from "./classify.js";
import type { PostflopLibrary } from "./postflop.js";
import {
  DECISION_SNAPSHOT_SCHEMA,
  type DecisionSnapshot,
  type PermittedDecisionConfig,
} from "./types.js";

let snapshotSeq = 0;

function newSnapshotId(): string {
  snapshotSeq += 1;
  return `snap-${Date.now()}-${snapshotSeq}`;
}

/**
 * Build a DecisionSnapshot from a frame-bound PlayerObservation.
 * Rejects ShowdownView and non-observation kinds (R5).
 */
export function buildDecisionSnapshot(
  observation: PlayerObservation,
  permittedConfig: PermittedDecisionConfig,
  options?: {
    handArchiveId?: string;
    frame?: number;
    id?: string;
    createdAt?: string;
    library?: PostflopLibrary | null;
  },
): DecisionSnapshot {
  assertPlayerObservation(observation);
  const frame = options?.frame ?? observation.frame;
  if (frame !== observation.frame) {
    throw new Error("frame cursor must match observation.frame (R5)");
  }
  const spot = classifySpotKey(observation, permittedConfig, options?.library ?? null);
  return {
    kind: "decision-snapshot",
    id: options?.id ?? newSnapshotId(),
    handArchiveId: options?.handArchiveId ?? "unarchived",
    frame,
    observation: structuredCloneObservation(observation),
    spot,
    permittedConfig: { ...permittedConfig },
    createdAt: options?.createdAt ?? new Date().toISOString(),
    schemaVersion: DECISION_SNAPSHOT_SCHEMA,
  };
}

export function assertPlayerObservation(
  value: PlayerObservation | ShowdownView | { kind: string },
): asserts value is PlayerObservation {
  if (!value || value.kind !== "player-observation") {
    throw new Error("R5: требуется PlayerObservation; Showdown/Hand запрещены");
  }
}

export function assertNotShowdown(value: { kind: string }): void {
  if (value.kind === "showdown-view") {
    throw new Error("R5: ShowdownView не допускается в grading/snapshot/model update");
  }
}

/** Deep-ish clone without leaking references to engine Hand. */
function structuredCloneObservation(obs: PlayerObservation): PlayerObservation {
  return JSON.parse(JSON.stringify(obs)) as PlayerObservation;
}

/**
 * Guard used by graders / model updates: only the snapshot's observation may be read.
 */
export function readSnapshotObservation(snapshot: DecisionSnapshot): PlayerObservation {
  if (snapshot.kind !== "decision-snapshot") {
    throw new Error("R5: ожидался DecisionSnapshot");
  }
  assertPlayerObservation(snapshot.observation);
  return snapshot.observation;
}
