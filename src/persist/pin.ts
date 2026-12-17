import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type { HandArchiveEntry } from "./types.js";

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** A second write of the same decision is a no-op. A different body is refused. */
export function pinDecision(existing: readonly DecisionRecord[], record: DecisionRecord): "append" | "same" {
  const prior = existing.find((item) => item.id === record.id);
  if (!prior) return "append";
  if (!sameJson(prior, record)) throw new Error("historical decision is pinned");
  return "same";
}

/** A snapshot id keeps the first body. Repeating that body is a no-op. */
export function pinSnapshot(
  existing: DecisionSnapshot | null | undefined,
  snapshot: DecisionSnapshot,
): "save" | "same" {
  if (!existing) return "save";
  if (!sameJson(existing, snapshot)) throw new Error("historical snapshot is pinned");
  return "same";
}

/**
 * An archive may gain later frames and snapshot ids.
 * An earlier frame, its observation, the format, and the showdown note stay.
 */
export function assertArchiveGrowth(existing: HandArchiveEntry, next: HandArchiveEntry): void {
  if (existing.format !== next.format || existing.createdAt !== next.createdAt) {
    throw new Error("historical archive is pinned");
  }
  if (!sameJson(existing.showdownSummary ?? null, next.showdownSummary ?? null)) {
    throw new Error("historical archive is pinned");
  }
  for (const frame of existing.frames) {
    const kept = next.frames.find((item) => item.frame === frame.frame);
    if (!kept || !sameJson(kept.observation, frame.observation)) {
      throw new Error("historical frame is pinned");
    }
  }
  for (const id of existing.decisionSnapshotIds) {
    if (!next.decisionSnapshotIds.includes(id)) throw new Error("historical archive is pinned");
  }
}

export interface HistoricalState {
  decisions: DecisionRecord[];
  snapshots: Map<string, DecisionSnapshot>;
  archives: Map<string, HandArchiveEntry>;
}

/**
 * Applies a backup onto a copy of the historical records.
 * An identical body is skipped. A different body throws before the caller commits.
 */
export function stageHistoricalMerge(
  current: HistoricalState,
  incoming: {
    decisions: readonly DecisionRecord[];
    snapshots: readonly DecisionSnapshot[];
    archives: readonly HandArchiveEntry[];
  },
): HistoricalState & { imported: number; skipped: number } {
  const decisions = structuredClone(current.decisions);
  const snapshots = new Map<string, DecisionSnapshot>();
  for (const [id, snapshot] of current.snapshots) snapshots.set(id, structuredClone(snapshot));
  const archives = new Map<string, HandArchiveEntry>();
  for (const [id, archive] of current.archives) archives.set(id, structuredClone(archive));

  let imported = 0;
  let skipped = 0;
  for (const record of incoming.decisions) {
    const pin = pinDecision(decisions, record);
    if (pin === "same") {
      skipped += 1;
      continue;
    }
    decisions.push(structuredClone(record));
    imported += 1;
  }
  for (const snapshot of incoming.snapshots) {
    if (pinSnapshot(snapshots.get(snapshot.id), snapshot) === "same") continue;
    snapshots.set(snapshot.id, structuredClone(snapshot));
  }
  for (const archive of incoming.archives) {
    const existing = archives.get(archive.id);
    if (existing) assertArchiveGrowth(existing, archive);
    archives.set(archive.id, structuredClone(archive));
  }
  return { decisions, snapshots, archives, imported, skipped };
}
