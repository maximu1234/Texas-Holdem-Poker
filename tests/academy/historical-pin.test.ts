import { describe, expect, it } from "vitest";
import { LocalStorageAdapter } from "../../src/persist/local.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import type { AcademyBackup, HandArchiveEntry } from "../../src/persist/types.js";
import type { DecisionRecord, DecisionSnapshot } from "../../src/strategy/types.js";

const record = {
  id: "dec-1",
  grading: { grade: "mixed-ok", evLossAvailable: false },
} as DecisionRecord;

describe("historical records stay pinned", () => {
  it("refuses a different body for the same decision and snapshot", async () => {
    const adapter = new MemoryStorageAdapter();
    await adapter.appendDecision(record);
    await adapter.appendDecision(record);
    expect(await adapter.listDecisions()).toHaveLength(1);
    await expect(
      adapter.appendDecision({ ...record, grading: { ...record.grading, grade: "blunder" } }),
    ).rejects.toThrow(/pinned/);
    expect((await adapter.listDecisions())[0]?.grading.grade).toBe("mixed-ok");

    const snapshot = { id: "snap-1", frame: 1 } as DecisionSnapshot;
    await adapter.saveSnapshot(snapshot);
    await adapter.saveSnapshot(snapshot);
    await expect(adapter.saveSnapshot({ ...snapshot, frame: 2 })).rejects.toThrow(/pinned/);
    expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);
  });

  it("allows a later archive frame and refuses a changed earlier one", async () => {
    const adapter = new MemoryStorageAdapter();
    const entry = {
      id: "hand-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      format: "hu-cash",
      frames: [{ frame: 0, observation: { kind: "player-observation", frame: 0, board: [] } }],
      decisionSnapshotIds: [],
    } as unknown as HandArchiveEntry;
    await adapter.saveArchive(entry);
    await adapter.saveArchive({
      ...entry,
      frames: [
        ...entry.frames,
        { frame: 1, observation: { kind: "player-observation", frame: 1, board: ["Ah", "Kd", "2c"] } },
      ],
    } as unknown as HandArchiveEntry);
    expect((await adapter.getArchive("hand-1"))?.frames).toHaveLength(2);
    await expect(
      adapter.saveArchive({
        ...entry,
        frames: [{ frame: 0, observation: { kind: "player-observation", frame: 0, board: ["4c"] } }],
      } as unknown as HandArchiveEntry),
    ).rejects.toThrow(/pinned/);
    expect((await adapter.getArchive("hand-1"))?.frames[0]?.observation.board).toEqual([]);
  });
});

const observation = { kind: "player-observation" as const, frame: 0, board: [] as [] };

function pinnedRecord(id = "dec-1"): DecisionRecord {
  return {
    id,
    grading: { grade: "mixed-ok", evLossAvailable: false },
  } as DecisionRecord;
}

function pinnedSnapshot(frame = 1): DecisionSnapshot {
  return { id: "snap-1", frame, observation: { ...observation, frame } } as unknown as DecisionSnapshot;
}

function pinnedArchive(board: string[] = []): HandArchiveEntry {
  return {
    id: "hand-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    format: "hu-cash",
    frames: [{ frame: 0, observation: { ...observation, board } }],
    decisionSnapshotIds: ["snap-1"],
  } as unknown as HandArchiveEntry;
}

async function storedHistory(): Promise<{ adapter: MemoryStorageAdapter; backup: AcademyBackup }> {
  const adapter = new MemoryStorageAdapter();
  await adapter.appendDecision(pinnedRecord());
  await adapter.saveSnapshot(pinnedSnapshot(1));
  await adapter.saveArchive(pinnedArchive());
  return { adapter, backup: await adapter.exportBackup() };
}

describe("MemoryStorageAdapter.importBackup keeps historical records", () => {
  it("refuses to replace snapshot frame 1 with frame 9 and leaves the store unchanged", async () => {
    const { adapter, backup } = await storedHistory();
    const before = {
      decisions: await adapter.listDecisions(),
      snapshot: await adapter.getSnapshot("snap-1"),
      archive: await adapter.getArchive("hand-1"),
      model: await adapter.getPlayerModel(),
    };
    const attack = structuredClone(backup);
    attack.snapshots[0] = pinnedSnapshot(9);
    attack.decisions.push(pinnedRecord("dec-new"));
    attack.playerModel.preferences.focusFormat = "hu-cash";
    await expect(adapter.importBackup(attack, "merge")).rejects.toThrow(/historical snapshot is pinned/);
    expect(await adapter.listDecisions()).toEqual(before.decisions);
    expect(await adapter.getSnapshot("snap-1")).toEqual(before.snapshot);
    expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);
    expect(await adapter.getArchive("hand-1")).toEqual(before.archive);
    expect(await adapter.getPlayerModel()).toEqual(before.model);
    await adapter.saveSnapshot(pinnedSnapshot(1));
    await expect(adapter.saveSnapshot(pinnedSnapshot(9))).rejects.toThrow(/historical snapshot is pinned/);
    expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);
  });

  it("refuses to replace an earlier archive frame", async () => {
    const { adapter, backup } = await storedHistory();
    const attack = structuredClone(backup);
    attack.archives[0] = pinnedArchive(["4c"]);
    attack.snapshots.push({ ...pinnedSnapshot(4), id: "snap-extra" });
    await expect(adapter.importBackup(attack, "merge")).rejects.toThrow(/historical frame is pinned/);
    expect((await adapter.getArchive("hand-1"))?.frames[0]?.observation.board).toEqual([]);
    expect(await adapter.getSnapshot("snap-extra")).toBeNull();
    await adapter.saveArchive({
      ...pinnedArchive(),
      frames: [
        ...pinnedArchive().frames,
        { frame: 1, observation: { ...observation, frame: 1, board: ["Ah", "Kd", "2c"] } },
      ],
    } as unknown as HandArchiveEntry);
    expect((await adapter.getArchive("hand-1"))?.frames).toHaveLength(2);
    expect((await adapter.getArchive("hand-1"))?.frames[0]?.observation.board).toEqual([]);
  });

  it("treats an identical backup as an idempotent merge and still accepts new records", async () => {
    const { adapter, backup } = await storedHistory();
    const again = await adapter.importBackup(backup, "merge");
    expect(again.imported).toBe(0);
    expect(again.skipped).toBe(1);
    expect(await adapter.listDecisions()).toHaveLength(1);
    expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);

    const extra = structuredClone(backup);
    extra.decisions.push(pinnedRecord("dec-2"));
    extra.snapshots.push({ ...pinnedSnapshot(3), id: "snap-2" });
    const grown = structuredClone(pinnedArchive());
    grown.frames.push({
      frame: 2,
      observation: { ...observation, frame: 2, board: ["Ah", "Kd", "2c"] },
    } as unknown as HandArchiveEntry["frames"][number]);
    extra.archives[0] = grown;
    const added = await adapter.importBackup(extra, "merge");
    expect(added.imported).toBe(1);
    expect(added.skipped).toBe(1);
    expect((await adapter.listDecisions()).map((item) => item.id).sort()).toEqual(["dec-1", "dec-2"]);
    expect((await adapter.listDecisions())[0]?.grading.grade).toBe("mixed-ok");
    expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);
    expect((await adapter.getSnapshot("snap-2"))?.frame).toBe(3);
    expect((await adapter.getArchive("hand-1"))?.frames).toHaveLength(2);
    expect((await adapter.getArchive("hand-1"))?.frames[0]?.observation.board).toEqual([]);
  });

  it("refuses a different decision body without writing the rest of the backup", async () => {
    const { adapter, backup } = await storedHistory();
    const attack = structuredClone(backup);
    attack.decisions[0] = pinnedRecord();
    attack.decisions[0].grading = { ...attack.decisions[0].grading, grade: "blunder" };
    attack.snapshots.push({ ...pinnedSnapshot(8), id: "snap-late" });
    await expect(adapter.importBackup(attack, "merge")).rejects.toThrow(/historical decision is pinned/);
    expect((await adapter.listDecisions())[0]?.grading.grade).toBe("mixed-ok");
    expect(await adapter.listDecisions()).toHaveLength(1);
    expect(await adapter.getSnapshot("snap-late")).toBeNull();
  });
});

describe("LocalStorageAdapter.importBackup uses the same pin", () => {
  it("refuses a changed snapshot before it writes, and accepts a new decision", async () => {
    const jar = new Map<string, string>();
    const store = {
      getItem: (key: string) => jar.get(key) ?? null,
      setItem: (key: string, value: string) => {
        jar.set(key, value);
      },
      removeItem: (key: string) => {
        jar.delete(key);
      },
      clear: () => jar.clear(),
      key: (index: number) => [...jar.keys()][index] ?? null,
      get length() {
        return jar.size;
      },
    };
    const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
    try {
      const adapter = new LocalStorageAdapter();
      await adapter.appendDecision(pinnedRecord());
      await adapter.saveSnapshot(pinnedSnapshot(1));
      await adapter.saveArchive(pinnedArchive());
      const backup = await adapter.exportBackup();
      const before = [...jar.entries()];
      const attack = structuredClone(backup);
      attack.snapshots[0] = pinnedSnapshot(9);
      attack.decisions.push(pinnedRecord("dec-new"));
      await expect(adapter.importBackup(attack, "merge")).rejects.toThrow(/historical snapshot is pinned/);
      expect([...jar.entries()]).toEqual(before);
      expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);
      expect(await adapter.listDecisions()).toHaveLength(1);

      const extra = structuredClone(backup);
      extra.decisions.push(pinnedRecord("dec-2"));
      const added = await adapter.importBackup(extra, "merge");
      expect(added.imported).toBe(1);
      expect(added.skipped).toBe(1);
      expect(await adapter.listDecisions()).toHaveLength(2);
      expect((await adapter.getSnapshot("snap-1"))?.frame).toBe(1);
      await adapter.saveArchive(pinnedArchive());
    } finally {
      if (previous) Object.defineProperty(globalThis, "localStorage", previous);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });
});
