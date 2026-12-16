import { describe, expect, it } from "vitest";
import { parseCards } from "../../src/domain/card.js";
import { parseBackupText } from "../../src/persist/backup.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import type { AcademyBackup, HandArchiveEntry } from "../../src/persist/types.js";
import { buildDecisionSnapshot } from "../../src/strategy/snapshot.js";
import type { DecisionRecord } from "../../src/strategy/types.js";
import { CONFIG_6MAX, facingOpenBb } from "./fixtures.js";

function recordFor(id: string, snapshotId: string): DecisionRecord {
  return {
    id,
    at: "2026-06-01T00:00:00.000Z",
    source: "table",
    decideFirst: true,
    snapshotRef: snapshotId,
    spot: buildDecisionSnapshot(facingOpenBb(), CONFIG_6MAX).spot,
    heroHandClass: "AKs",
    legalActions: [],
    heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
    sizeMapStatus: "n/a",
    grading: {
      grade: "ungraded",
      method: "none",
      inMix: null,
      evLossAvailable: false,
      unavailableReason: "no-baseline",
      policyId: "od4-unresolved",
      policyVersion: "0",
    },
    gradingRevision: 1,
  };
}

async function storedCopy(): Promise<{ adapter: MemoryStorageAdapter; backup: AcademyBackup }> {
  const observation = facingOpenBb();
  const folded = observation.seats.find((seat) => seat.folded);
  (folded as { holeCards?: unknown }).holeCards = parseCards("2c 7d");
  (observation as { seed?: string }).seed = "secret-seed";
  const snapshot = buildDecisionSnapshot(facingOpenBb(), CONFIG_6MAX, { handArchiveId: "hand-copy" });
  const archive: HandArchiveEntry = {
    id: "hand-copy",
    createdAt: "2026-06-01T00:00:00.000Z",
    format: "6max-cash",
    frames: [{ frame: observation.frame, observation }],
    decisionSnapshotIds: [snapshot.id],
  };
  const adapter = new MemoryStorageAdapter();
  await adapter.saveSnapshot(snapshot);
  await adapter.saveArchive(archive);
  await adapter.appendDecision(recordFor("dec-copy", snapshot.id));
  return { adapter, backup: await adapter.exportBackup() };
}

describe("копия архива Academy", () => {
  it("экспортирует архив без seed и закрытых карт и не двоит повторный импорт", async () => {
    const { backup } = await storedCopy();
    const json = JSON.stringify(backup);
    expect(json).not.toContain("secret-seed");
    expect(json).not.toContain('"seed"');
    const folded = backup.archives[0]?.frames[0]?.observation.seats.find((seat) => seat.folded);
    expect(folded).not.toHaveProperty("holeCards");
    expect(backup.archives[0]?.frames[0]?.observation.holeCards).toHaveLength(2);

    const restored = new MemoryStorageAdapter();
    const first = await restored.importBackup(backup, "merge");
    const second = await restored.importBackup(backup, "merge");
    expect(first.imported).toBe(1);
    expect(second.skipped).toBe(1);
    expect(second.imported).toBe(0);
    expect(await restored.listDecisions()).toHaveLength(1);
    expect(await restored.listArchives()).toHaveLength(1);
  });

  it("отклоняет более новую схему и испорченный файл, не меняя архив", async () => {
    const { backup } = await storedCopy();
    const restored = new MemoryStorageAdapter();
    await restored.importBackup(backup, "merge");
    const newer = { ...backup, schemaVersion: 2 };
    await expect(restored.importBackup(newer, "merge")).rejects.toThrow(/более новой схемой/);
    expect(() => parseBackupText("{")).toThrow(/не является JSON/);
    const leaked = structuredClone(backup);
    (leaked.decisions[0] as { seed?: string }).seed = "secret-seed";
    await expect(restored.importBackup(leaked, "merge")).rejects.toThrow(/seed или закрытые карты/);
    expect(await restored.listDecisions()).toHaveLength(1);
    expect(await restored.listArchives()).toHaveLength(1);
  });
});
