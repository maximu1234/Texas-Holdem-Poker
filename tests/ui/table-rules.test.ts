import { describe, expect, it } from "vitest";
import { formatCard } from "../../src/ui/format.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import { showdownView } from "../../src/observation/showdown.js";
import { ANIMATION_MS, HEADS_UP_BIG_BLIND, HEADS_UP_SMALL_BLIND, HEADS_UP_STACK, HeadsUpTable } from "../../src/ui/table/session.js";
import { isLegalSize, quotePreset, type SizeLimits } from "../../src/ui/table/presets.js";

const SEED = 11;

function twin(seed = SEED): Hand {
  return new Hand({
    stacks: [HEADS_UP_STACK, HEADS_UP_STACK],
    button: 0,
    smallBlind: HEADS_UP_SMALL_BLIND,
    bigBlind: HEADS_UP_BIG_BLIND,
    random: seededRandomSource(seed),
  });
}

function limitsFrom(hand: Hand, seat: number): { visible: number; limits: SizeLimits } {
  const view = observe(hand, seat, { frame: hand.frameCount() - 1 });
  const spec = view.legalActions.find((action) => action.type === "bet" || action.type === "raise");
  if (!spec || (spec.type !== "bet" && spec.type !== "raise")) throw new Error("нет размера");
  return {
    visible: view.pot + view.seats.reduce((sum, item) => sum + item.streetBet, 0),
    limits: {
      kind: spec.type,
      minTo: spec.minTo,
      maxTo: spec.maxTo,
      toCall: view.toCall,
      streetBet: view.seats[seat]?.streetBet ?? 0,
    },
  };
}

describe("пресеты heads-up", () => {
  it("без ставки проценты берутся от банка вместе со ставками улицы", () => {
    const hand = twin();
    hand.act({ seat: 0, type: "call" });
    const { visible, limits } = limitsFrom(hand, 1);
    expect(hand.actor()).toBe(1);
    expect(limits.toCall).toBe(0);
    expect(visible).toBe(4);
    expect(quotePreset(33, visible, limits)).toMatchObject({ chips: 1, raisePortion: 0, to: 3, legal: false });
    expect(quotePreset(50, visible, limits)).toMatchObject({ chips: 2, raisePortion: 0, to: 4, legal: true });
    expect(quotePreset(66, visible, limits)).toMatchObject({ chips: 2, raisePortion: 0, to: 4, legal: true });
    expect(quotePreset(100, visible, limits)).toMatchObject({ chips: 4, raisePortion: 0, to: 6, legal: true });
    const stack = hand.stack(1);
    expect(() => hand.act({ seat: 1, type: "bet", to: 3 })).toThrow(/меньше минимального/);
    expect(hand.stack(1)).toBe(stack);
    hand.act({ seat: 1, type: "bet", to: 4 });
    expect(hand.streetBet(1)).toBe(4);
  });

  it("при toCall больше нуля часть рейза считается от банка после колла", () => {
    const hand = twin();
    const { visible, limits } = limitsFrom(hand, 0);
    expect(limits.toCall).toBe(1);
    expect(visible).toBe(3);
    const afterCall = visible + limits.toCall;
    expect(afterCall).toBe(4);
    expect(Math.floor((afterCall * 50) / 100)).toBe(2);
    expect(quotePreset(50, visible, limits)).toMatchObject({ chips: 3, raisePortion: 2, to: 4, legal: true });
    expect(quotePreset(100, visible, limits)).toMatchObject({ chips: 5, raisePortion: 4, to: 6, legal: true });
    expect(quotePreset(33, visible, limits).legal).toBe(false);
    expect(quotePreset(100, 400, { ...limits, maxTo: 20 }).legal).toBe(false);
  });

  it("незаконный размер через стол не меняет стеки", () => {
    const table = new HeadsUpTable(seededRandomSource(SEED));
    table.actSimple("call");
    table.viewSeat(1);
    const before = table.snapshot().engine.stacks[1];
    table.actSized(3);
    expect(table.snapshot().engine.stacks[1]).toBe(before);
    expect(table.snapshot().engine.phase).toBe("betting");
  });

  it("фолд не кладёт чужие карты в снимок", () => {
    const table = new HeadsUpTable(seededRandomSource(SEED));
    const other = observe(twin(), 1, { frame: 0 });
    table.actSimple("fold");
    table.catchUp();
    const snap = table.snapshot();
    const text = JSON.stringify(snap);
    for (const card of other.holeCards) {
      expect(text).not.toContain(formatCard(card));
      expect(text).not.toContain(`"rank":${card.rank},"suit":"${card.suit}"`);
    }
    expect(snap.result?.phase).toBe("uncontested");
    expect(snap.picture.visiblePot).toBe(snap.result?.mainAmount);
    expect(snap.picture.opponent.cards.kind).toBe("back");
    const folded = twin();
    folded.act({ seat: 0, type: "fold" });
    expect(showdownView(folded).revealed).toEqual([]);
  });

  it("скорости анимации убывают и не нулевые", () => {
    expect(ANIMATION_MS.slow).toBeGreaterThan(ANIMATION_MS.normal);
    expect(ANIMATION_MS.normal).toBeGreaterThan(ANIMATION_MS.fast);
    expect(ANIMATION_MS.fast).toBeGreaterThan(0);
    const sample = { kind: "bet" as const, minTo: 2, maxTo: 2, toCall: 0, streetBet: 0 };
    expect(isLegalSize(sample, 2, 2)).toBe(true);
    expect(isLegalSize(sample, 3, 3)).toBe(false);
  });
});
