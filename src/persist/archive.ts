import type { PlayerObservation } from "../observation/types.js";
import { buildDecisionSnapshot } from "../strategy/snapshot.js";
import type { GameFormat, PermittedDecisionConfig } from "../strategy/types.js";
import type { StorageAdapter } from "./adapter.js";
import type { HandArchiveEntry, HandArchiveFrame } from "./types.js";

let archiveSeq = 0;

export function createHandArchiveId(): string {
  archiveSeq += 1;
  return `hand-${Date.now()}-${archiveSeq}`;
}

/**
 * Persist frames for replay. Graders must still call observeFrame / snapshotAtFrame
 * and never receive future frames for decision D.
 */
export async function archiveHand(
  adapter: StorageAdapter,
  input: {
    id?: string;
    format: GameFormat;
    frames: PlayerObservation[];
    showdownSummary?: { phase: string; potTotal: number };
  },
): Promise<HandArchiveEntry> {
  const id = input.id ?? createHandArchiveId();
  const frames: HandArchiveFrame[] = input.frames.map((obs) => {
    if (obs.kind !== "player-observation") {
      throw new Error("R5: archive frames must be PlayerObservation");
    }
    return { frame: obs.frame, observation: JSON.parse(JSON.stringify(obs)) };
  });
  // Ensure frames are ordered and non-decreasing.
  for (let i = 1; i < frames.length; i++) {
    if (frames[i]!.frame < frames[i - 1]!.frame) {
      throw new Error("archive frames must be in non-decreasing frame order");
    }
  }
  const entry: HandArchiveEntry = {
    id,
    createdAt: new Date().toISOString(),
    format: input.format,
    frames,
    showdownSummary: input.showdownSummary,
    decisionSnapshotIds: [],
  };
  await adapter.saveArchive(entry);
  return entry;
}

/** R5-safe: returns observation at frame index cursor, never later frames' cards. */
export function observeArchiveFrame(
  entry: HandArchiveEntry,
  frame: number,
): PlayerObservation {
  const hit = entry.frames.find((f) => f.frame === frame);
  if (!hit) throw new Error(`archive ${entry.id}: frame ${frame} not found`);
  // Strip any accidental future board by trusting stored observation only.
  return JSON.parse(JSON.stringify(hit.observation)) as PlayerObservation;
}

export function snapshotAtArchiveFrame(
  entry: HandArchiveEntry,
  frame: number,
  config: PermittedDecisionConfig,
) {
  const observation = observeArchiveFrame(entry, frame);
  return buildDecisionSnapshot(observation, config, {
    handArchiveId: entry.id,
    frame,
  });
}

export async function linkSnapshotToArchive(
  adapter: StorageAdapter,
  archiveId: string,
  snapshotId: string,
): Promise<void> {
  const entry = await adapter.getArchive(archiveId);
  if (!entry) throw new Error(`archive ${archiveId} missing`);
  if (!entry.decisionSnapshotIds.includes(snapshotId)) {
    entry.decisionSnapshotIds.push(snapshotId);
    await adapter.saveArchive(entry);
  }
}
