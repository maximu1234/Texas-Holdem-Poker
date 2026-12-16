import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotSessionSnapshot } from "../../src/ui/table/bot-session.js";
import {
  playSoundsForSnapshotDiff,
  setAllowTableSoundsInTests,
  setTableSoundsMuted,
  tableSoundsMuted,
} from "../../src/ui/table/table-sounds.js";

function baseSnap(over: Partial<BotSessionSnapshot> = {}): BotSessionSnapshot {
  return {
    status: "hand",
    endReason: null,
    errorMessage: null,
    difficulty: "high",
    dealSerial: 1,
    phase: "betting",
    street: "preflop",
    board: [],
    pot: 3,
    visiblePot: 3,
    toCall: 0,
    actorStableId: 0,
    heroStableId: 0,
    isHeroToAct: true,
    logLength: 0,
    lastActionType: null,
    buttonStableId: 0,
    seats: [],
    pots: [],
    legalActions: [],
    canNextDeal: false,
    bigBlind: 2,
    ...over,
  };
}

describe("звуки стола", () => {
  afterEach(() => {
    setTableSoundsMuted(false);
    setAllowTableSoundsInTests(false);
    vi.restoreAllMocks();
  });

  it("mute глушит воспроизведение", () => {
    const play = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "Audio",
      vi.fn(function AudioMock(this: { play: () => Promise<void>; volume: number; pause: () => void }) {
        this.play = play;
        this.volume = 1;
        this.pause = () => undefined;
      }),
    );
    setAllowTableSoundsInTests(true);
    setTableSoundsMuted(true);
    expect(tableSoundsMuted()).toBe(true);
    playSoundsForSnapshotDiff(null, baseSnap());
    expect(play).not.toHaveBeenCalled();
  });

  it("новая раздача даёт shuffle/deal", () => {
    const play = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "Audio",
      vi.fn(function AudioMock(this: { play: () => Promise<void>; volume: number; pause: () => void }) {
        this.play = play;
        this.volume = 1;
        this.pause = () => undefined;
      }),
    );
    setAllowTableSoundsInTests(true);
    vi.useFakeTimers();
    playSoundsForSnapshotDiff(null, baseSnap({ dealSerial: 2 }));
    expect(play).toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(play.mock.calls.length).toBeGreaterThanOrEqual(2);
    vi.useRealTimers();
  });

  it("ход и борд дают отдельные звуки", () => {
    const play = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "Audio",
      vi.fn(function AudioMock(this: { play: () => Promise<void>; volume: number; pause: () => void }) {
        this.play = play;
        this.volume = 1;
        this.pause = () => undefined;
      }),
    );
    setAllowTableSoundsInTests(true);
    vi.useFakeTimers();
    const prev = baseSnap({ logLength: 1, lastActionType: "check", board: [] });
    const next = baseSnap({
      logLength: 2,
      lastActionType: "fold",
      board: [
        { rank: 14, suit: "s" },
        { rank: 13, suit: "h" },
        { rank: 2, suit: "c" },
      ],
    });
    playSoundsForSnapshotDiff(prev, next);
    expect(play).toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(play.mock.calls.length).toBeGreaterThanOrEqual(2);
    vi.useRealTimers();
  });
});
