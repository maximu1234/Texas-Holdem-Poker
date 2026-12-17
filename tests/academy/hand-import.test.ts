import { beforeEach, describe, expect, it } from "vitest";
import { importPlayedHand, resetImportedHandKeys } from "../../src/academy/hand-import.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { StrategyStore } from "../../src/strategy/store.js";

const CLOSED = "http://127.0.0.1:9";

function raiseHand() {
  return {
    id: "import-raise",
    format: "hu-cash",
    smallBlind: 1,
    bigBlind: 2,
    stacks: [200, 200],
    button: 1,
    heroSeat: 1,
    holes: [["2h", "2d"], ["As", "Ks"]],
    board: [],
    actions: [
      { street: "preflop", seat: 1, type: "raise", toChips: 5 },
      { street: "preflop", seat: 0, type: "fold" },
    ],
  };
}

function fourStreetHand() {
  return {
    id: "import-streets",
    format: "hu-cash",
    smallBlind: 1,
    bigBlind: 2,
    stacks: [200, 200],
    button: 1,
    heroSeat: 0,
    holes: [["2h", "2d"], ["As", "Ks"]],
    board: ["Ah", "Kd", "2c", "3c", "4c"],
    actions: [
      { street: "preflop", seat: 1, type: "raise", toChips: 5 },
      { street: "preflop", seat: 0, type: "call" },
      { street: "flop", seat: 0, type: "check" },
      { street: "flop", seat: 1, type: "check" },
      { street: "turn", seat: 0, type: "check" },
      { street: "turn", seat: 1, type: "check" },
      { street: "river", seat: 0, type: "check" },
      { street: "river", seat: 1, type: "check" },
    ],
  };
}

describe("local hand import", () => {
  beforeEach(() => {
    resetImportedHandKeys();
  });

  it("grades a finished heads-up hand and keeps that grade on a second import", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    const first = await importPlayedHand({ hand: raiseHand(), adapter, store, libraryUrl: CLOSED });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.records).toHaveLength(1);
    expect(first.records[0]?.grading.evLossAvailable).toBe(false);
    expect(first.records[0]?.grading.evLoss).toBeUndefined();
    expect(first.records[0]?.source).toBe("external-import");
    expect(first.records[0]?.spot.street).toBe("preflop");
    const frozen = JSON.stringify(first.records[0]);
    const second = await importPlayedHand({ hand: raiseHand(), adapter, store, libraryUrl: CLOSED });
    expect(second.ok).toBe(true);
    expect(JSON.stringify((await adapter.listDecisions())[0])).toBe(frozen);
    expect(await adapter.listDecisions()).toHaveLength(1);
  });

  it("keeps a later board out of the earlier decision", async () => {
    const adapter = new MemoryStorageAdapter();
    const result = await importPlayedHand({
      hand: fourStreetHand(),
      adapter,
      store: new StrategyStore(),
      libraryUrl: CLOSED,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const flop = result.records.find((record) => record.spot.street === "flop");
    const river = result.records.find((record) => record.spot.street === "river");
    expect(flop?.spot.board).toHaveLength(3);
    expect(flop?.spot.actionHistoryKey).not.toMatch(/river/);
    const flopSnap = await adapter.getSnapshot(flop?.snapshotRef ?? "");
    expect(flopSnap?.observation.board).toHaveLength(3);
    expect(flopSnap?.observation.board.some((card) => card.rank === 4)).toBe(false);
    expect(flopSnap?.observation.actions.some((entry) => entry.street === "turn" || entry.street === "river")).toBe(false);
    expect(river?.spot.board).toHaveLength(5);
    const flopAgain = JSON.stringify(flop);
    expect(JSON.stringify((await adapter.listDecisions()).find((record) => record.spot.street === "flop"))).toBe(flopAgain);
  });

  it("stores nothing when the history is unfinished or the format is outside the spec", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    const partial = await importPlayedHand({
      hand: { ...raiseHand(), id: "import-partial", actions: [raiseHand().actions[0]] },
      adapter,
      store,
      libraryUrl: CLOSED,
    });
    expect(partial).toMatchObject({ ok: false, reason: "incomplete" });
    const foreign = await importPlayedHand({
      hand: { ...raiseHand(), id: "import-foreign", format: "9max-cash" },
      adapter,
      store,
      libraryUrl: CLOSED,
    });
    expect(foreign).toMatchObject({ ok: false, reason: "unsupported-format" });
    const illegal = await importPlayedHand({
      hand: {
        ...raiseHand(),
        id: "import-illegal",
        actions: [{ street: "preflop", seat: 1, type: "bet", toChips: 5 }],
      },
      adapter,
      store,
      libraryUrl: CLOSED,
    });
    expect(illegal).toMatchObject({ ok: false, reason: "illegal-action" });
    expect(await adapter.listDecisions()).toEqual([]);
    expect(await adapter.listArchives()).toEqual([]);
  });

  it("does not treat a short id as part of a longer id", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    const longer = await importPlayedHand({ hand: { ...raiseHand(), id: "312" }, adapter, store, libraryUrl: CLOSED });
    const shorter = await importPlayedHand({ hand: { ...raiseHand(), id: "12" }, adapter, store, libraryUrl: CLOSED });
    expect(longer.ok && shorter.ok).toBe(true);
    if (!longer.ok || !shorter.ok) return;
    const frozen = JSON.stringify(longer.records[0]);
    const again = await importPlayedHand({ hand: { ...raiseHand(), id: "12" }, adapter, store, libraryUrl: CLOSED });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.records.map((record) => record.id)).toEqual(shorter.records.map((record) => record.id));
    expect(again.records.map((record) => record.id)).not.toContain(longer.records[0]?.id);
    expect(await adapter.listDecisions()).toHaveLength(2);
    const kept = (await adapter.listDecisions()).find((record) => record.id === longer.records[0]?.id);
    expect(JSON.stringify(kept)).toBe(frozen);
  });

  it("does not treat abc as part of xabcx", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    const nested = await importPlayedHand({ hand: { ...raiseHand(), id: "xabcx" }, adapter, store, libraryUrl: CLOSED });
    const exact = await importPlayedHand({ hand: { ...raiseHand(), id: "abc" }, adapter, store, libraryUrl: CLOSED });
    expect(nested.ok && exact.ok).toBe(true);
    if (!nested.ok || !exact.ok) return;
    const frozen = JSON.stringify(nested.records[0]);
    const again = await importPlayedHand({ hand: { ...raiseHand(), id: "abc" }, adapter, store, libraryUrl: CLOSED });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.records.map((record) => record.id)).toEqual(exact.records.map((record) => record.id));
    expect(again.records.map((record) => record.id)).not.toContain(nested.records[0]?.id);
    expect(await adapter.listDecisions()).toHaveLength(2);
    const kept = (await adapter.listDecisions()).find((record) => record.id === nested.records[0]?.id);
    expect(JSON.stringify(kept)).toBe(frozen);
  });
});
