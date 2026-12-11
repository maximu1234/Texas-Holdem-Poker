import { describe, expect, it } from "vitest";
import { cardKey, parseCards, type Card } from "../../src/domain/card.js";
import { standardDeck } from "../../src/domain/deck.js";
import { compareHands, evaluate } from "../../src/domain/hand.js";
import type { RandomSource } from "../../src/domain/random.js";
import { Hand, type HandConfig, type PlayerAction } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import { buildPots, refundUncalled, splitAmount } from "../../src/engine/pots.js";

function scriptedRandom(dealtFirst: readonly Card[]): RandomSource {
  const used = new Set(dealtFirst.map(cardKey));
  const target = [...dealtFirst, ...standardDeck().filter((card) => !used.has(cardKey(card)))];
  if (target.length !== 52 || used.size !== dealtFirst.length) throw new Error("В сценарии повторяется карта");
  const deck = standardDeck();
  const swaps: number[] = [];
  for (let index = deck.length - 1; index >= 1; index -= 1) {
    const want = target[index];
    const swapWith = deck.findIndex((card) => card.rank === want.rank && card.suit === want.suit);
    if (swapWith < 0 || swapWith > index) throw new Error("Карта сценария уже стоит дальше по колоде");
    swaps.push(swapWith);
    const current = deck[index];
    deck[index] = deck[swapWith];
    deck[swapWith] = current;
  }
  let cursor = 0;
  return {
    nextInt(maxExclusive: number) {
      const swapWith = swaps[cursor];
      if (swapWith === undefined || swapWith >= maxExclusive) throw new Error("Сценарий колоды разошёлся с тасовкой");
      cursor += 1;
      return swapWith;
    },
  };
}

function dealtOrder(playerCount: number, button: number, holes: readonly (readonly Card[])[], board: readonly Card[]): Card[] {
  const pending = holes.map((cards) => [...cards]);
  const dealt: Card[] = [];
  let seat = (button + 1) % playerCount;
  for (let round = 0; round < 2; round += 1) {
    for (let step = 0; step < playerCount; step += 1) {
      const card = pending[seat].shift();
      if (!card) throw new Error("Не хватает карманной карты в сценарии");
      dealt.push(card);
      seat = (seat + 1) % playerCount;
    }
  }
  return [...dealt, ...board];
}

function create(overrides: Partial<HandConfig> = {}): Hand {
  return new Hand({
    stacks: overrides.stacks ?? [100, 100, 100],
    button: overrides.button ?? 0,
    smallBlind: overrides.smallBlind ?? 1,
    bigBlind: overrides.bigBlind ?? 2,
    random: overrides.random,
  });
}

function act(hand: Hand, action: PlayerAction): void {
  hand.act(action);
}

function chips(hand: Hand, seats: number[]): number {
  return seats.reduce((sum, seat) => sum + hand.stack(seat) + hand.streetBet(seat), hand.pot());
}

function cards(text: string): Card[] {
  return parseCards(text);
}

describe("расчёт слоёв", () => {
  it("три разных вклада дают основной банк и два сайд-пота", () => {
    expect(
      buildPots([
        { seat: 0, contributed: 10, folded: false },
        { seat: 1, contributed: 30, folded: false },
        { seat: 2, contributed: 60, folded: false },
        { seat: 3, contributed: 60, folded: false },
      ]),
    ).toEqual([
      { amount: 40, eligible: [0, 1, 2, 3] },
      { amount: 60, eligible: [1, 2, 3] },
      { amount: 60, eligible: [2, 3] },
    ]);
  });

  it("неуравненная верхушка возвращается и не увеличивает банк", () => {
    const players = [
      { seat: 0, contributed: 100, folded: false },
      { seat: 1, contributed: 40, folded: false },
    ];
    expect(refundUncalled(players)).toEqual({ seat: 0, amount: 60 });
    players[0].contributed = 40;
    expect(buildPots(players)).toEqual([{ amount: 80, eligible: [0, 1] }]);
  });

  it("фишки сбросившего остаются в банке, права на банк у него нет", () => {
    expect(
      buildPots([
        { seat: 0, contributed: 10, folded: true },
        { seat: 1, contributed: 10, folded: false },
      ]),
    ).toEqual([{ amount: 20, eligible: [1] }]);
  });

  it("лишняя фишка достаётся ближайшему слева от баттона", () => {
    expect(splitAmount(5, [0, 2], 0, 3)).toEqual([
      { seat: 0, amount: 2 },
      { seat: 2, amount: 3 },
    ]);
    expect(splitAmount(5, [0, 1], 2, 4)).toEqual([
      { seat: 0, amount: 3 },
      { seat: 1, amount: 2 },
    ]);
    expect(splitAmount(16, [0, 1, 3], 0, 4)).toEqual([
      { seat: 0, amount: 5 },
      { seat: 1, amount: 6 },
      { seat: 3, amount: 5 },
    ]);
  });
});

describe("раздача банков", () => {
  it("два олл-ина с разными стеками: лишнее возвращается, короткий может забрать только общий банк", () => {
    const holes = [cards("As Ah"), cards("Ks Kh")];
    const board = cards("2c 3d 7h 8s 9c");
    const hand = create({
      stacks: [50, 100],
      random: scriptedRandom(dealtOrder(2, 0, holes, board)),
    });
    expect(observe(hand, 0, { frame: 0 }).holeCards).toEqual(holes[0]);
    expect(observe(hand, 1, { frame: 0 }).holeCards).toEqual(holes[1]);
    act(hand, { seat: 0, type: "raise", to: 50 });
    expect(chips(hand, [0, 1])).toBe(150);
    act(hand, { seat: 1, type: "raise", to: 100 });
    expect(hand.phase()).toBe("showdown");
    expect(hand.board()).toEqual(board);
    expect(hand.pots()).toEqual([
      { amount: 100, eligible: [0, 1], winners: [0], shares: [{ seat: 0, amount: 100 }] },
    ]);
    expect(hand.stack(0)).toBe(100);
    expect(hand.stack(1)).toBe(50);
    expect(hand.revealed().map((item) => item.seat)).toEqual([0, 1]);
  });

  it("три олл-ина с разными стеками: короткий забирает основной и не получает сайд-пот", () => {
    const holes = [cards("As Ah"), cards("Ks Kh"), cards("Qs Qh")];
    const board = cards("2c 3d 7h 8s 9c");
    const hand = create({
      stacks: [30, 80, 200],
      random: scriptedRandom(dealtOrder(3, 0, holes, board)),
    });
    const seats = [0, 1, 2];
    act(hand, { seat: 0, type: "raise", to: 30 });
    act(hand, { seat: 1, type: "raise", to: 80 });
    expect(hand.board()).toEqual([]);
    act(hand, { seat: 2, type: "call" });
    expect(hand.phase()).toBe("showdown");
    expect(hand.street()).toBe("river");
    expect(hand.board()).toEqual(board);
    expect(hand.pots()).toEqual([
      { amount: 90, eligible: [0, 1, 2], winners: [0], shares: [{ seat: 0, amount: 90 }] },
      { amount: 100, eligible: [1, 2], winners: [1], shares: [{ seat: 1, amount: 100 }] },
    ]);
    expect(hand.stack(0)).toBe(90);
    expect(hand.stack(1)).toBe(100);
    expect(hand.stack(2)).toBe(120);
    expect(chips(hand, seats)).toBe(310);
    expect(hand.revealed().map((item) => item.value.category)).toEqual(["pair", "pair", "pair"]);
  });

  it("два сайд-пота делятся только между теми, кто их покрыл", () => {
    const holes = [cards("As Ah"), cards("Ks Kh"), cards("Qs Qh"), cards("Js Jh")];
    const board = cards("2c 3d 7h 8s 9c");
    const hand = create({
      stacks: [10, 30, 60, 100],
      random: scriptedRandom(dealtOrder(4, 0, holes, board)),
    });
    const seats = [0, 1, 2, 3];
    const watch = () => expect(chips(hand, seats)).toBe(200);
    act(hand, { seat: 3, type: "call" });
    watch();
    act(hand, { seat: 0, type: "raise", to: 10 });
    watch();
    act(hand, { seat: 1, type: "raise", to: 30 });
    watch();
    act(hand, { seat: 2, type: "raise", to: 60 });
    expect(hand.phase()).toBe("betting");
    expect(hand.board()).toEqual([]);
    watch();
    act(hand, { seat: 3, type: "call" });
    expect(hand.phase()).toBe("showdown");
    expect(hand.board()).toHaveLength(5);
    expect(hand.pots()).toEqual([
      { amount: 40, eligible: [0, 1, 2, 3], winners: [0], shares: [{ seat: 0, amount: 40 }] },
      { amount: 60, eligible: [1, 2, 3], winners: [1], shares: [{ seat: 1, amount: 60 }] },
      { amount: 60, eligible: [2, 3], winners: [2], shares: [{ seat: 2, amount: 60 }] },
    ]);
    expect(hand.stack(0)).toBe(40);
    expect(hand.stack(1)).toBe(60);
    expect(hand.stack(2)).toBe(60);
    expect(hand.stack(3)).toBe(40);
    const dealt = seats.flatMap((seat) => [...observe(hand, seat, { frame: 0 }).holeCards]);
    expect(new Set(hand.board().concat(dealt).map(cardKey)).size).toBe(13);
  });

  it("ничья в основном и сайд-поте отдаёт лишнюю фишку слева от баттона", () => {
    const holes = [cards("8c 9d"), cards("2c 3d"), cards("4c 5d"), cards("6c 7d")];
    const board = cards("As Ks Qs Js Ts");
    const hand = create({
      stacks: [4, 100, 100, 100],
      random: scriptedRandom(dealtOrder(4, 0, holes, board)),
    });
    act(hand, { seat: 3, type: "call" });
    act(hand, { seat: 0, type: "raise", to: 4 });
    act(hand, { seat: 1, type: "call" });
    act(hand, { seat: 2, type: "call" });
    act(hand, { seat: 3, type: "call" });
    expect(hand.street()).toBe("flop");
    expect(hand.board()).toHaveLength(3);
    act(hand, { seat: 1, type: "bet", to: 5 });
    act(hand, { seat: 2, type: "call" });
    act(hand, { seat: 3, type: "call" });
    expect(hand.street()).toBe("turn");
    act(hand, { seat: 1, type: "check" });
    act(hand, { seat: 2, type: "fold" });
    act(hand, { seat: 3, type: "check" });
    act(hand, { seat: 1, type: "check" });
    act(hand, { seat: 3, type: "check" });
    expect(hand.phase()).toBe("showdown");
    expect(hand.board()).toEqual(board);
    expect(hand.pots()).toEqual([
      {
        amount: 16,
        eligible: [0, 1, 3],
        winners: [0, 1, 3],
        shares: [
          { seat: 0, amount: 5 },
          { seat: 1, amount: 6 },
          { seat: 3, amount: 5 },
        ],
      },
      {
        amount: 15,
        eligible: [1, 3],
        winners: [1, 3],
        shares: [
          { seat: 1, amount: 8 },
          { seat: 3, amount: 7 },
        ],
      },
    ]);
    expect(hand.stack(0)).toBe(5);
    expect(hand.stack(1)).toBe(105);
    expect(hand.stack(2)).toBe(91);
    expect(hand.stack(3)).toBe(103);
    expect(hand.revealed().map((item) => item.seat)).toEqual([0, 1, 3]);
    expect(hand.revealed().every((item) => item.value.category === "royal-flush")).toBe(true);
  });

  it("фолд на флопе не добирает борд и возвращает неколл", () => {
    const hand = create({ stacks: [100, 100] });
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "check" });
    expect(hand.board()).toHaveLength(3);
    act(hand, { seat: 1, type: "bet", to: 10 });
    act(hand, { seat: 0, type: "fold" });
    expect(hand.phase()).toBe("uncontested");
    expect(hand.board()).toHaveLength(3);
    expect(hand.street()).toBe("flop");
    expect(hand.stack(0)).toBe(98);
    expect(hand.stack(1)).toBe(102);
    expect(hand.pot()).toBe(0);
    expect(hand.revealed()).toEqual([]);
    expect(hand.pots()).toEqual([{ amount: 4, eligible: [1], winners: [1], shares: [{ seat: 1, amount: 4 }] }]);
  });

  it("олл-ин на флопе сам открывает тёрн и ривер", () => {
    const hand = create({ stacks: [100, 100] });
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "check" });
    act(hand, { seat: 1, type: "bet", to: 98 });
    expect(hand.board()).toHaveLength(3);
    expect(hand.phase()).toBe("betting");
    act(hand, { seat: 0, type: "call" });
    expect(hand.phase()).toBe("showdown");
    expect(hand.board()).toHaveLength(5);
    expect(hand.street()).toBe("river");
    expect(hand.stack(0) + hand.stack(1)).toBe(200);
    expect(hand.pot()).toBe(0);
    const board = hand.board();
    for (const shown of hand.revealed()) {
      expect(compareHands(shown.value, evaluate([...shown.holeCards, ...board]))).toBe(0);
    }
  });

  it("лишний чип большого блайнда возвращается, если малый блайнд короче", () => {
    const board = cards("2c 3d 7h 8s 9c");
    const hand = create({
      stacks: [1, 100],
      random: scriptedRandom(dealtOrder(2, 0, [cards("As Ah"), cards("Ks Kh")], board)),
    });
    expect(hand.phase()).toBe("showdown");
    expect(hand.pots()).toEqual([
      { amount: 2, eligible: [0, 1], winners: [0], shares: [{ seat: 0, amount: 2 }] },
    ]);
    expect(hand.stack(0)).toBe(2);
    expect(hand.stack(1)).toBe(99);
  });

  it("при ничьей на блайндах лишний чип тоже не остаётся в банке", () => {
    const hand = create({
      stacks: [1, 100],
      random: scriptedRandom(dealtOrder(2, 0, [cards("4c 5d"), cards("2c 3d")], cards("As Ks Qs Js Ts"))),
    });
    expect(hand.pots()).toEqual([
      {
        amount: 2,
        eligible: [0, 1],
        winners: [0, 1],
        shares: [
          { seat: 0, amount: 1 },
          { seat: 1, amount: 1 },
        ],
      },
    ]);
    expect(hand.stack(0)).toBe(1);
    expect(hand.stack(1)).toBe(100);
  });

  it("победитель каждого банка совпадает с оценщиком комбинаций", () => {
    const hand = create({ stacks: [40, 70, 120], random: scriptedRandom(dealtOrder(3, 0, [cards("As Ah"), cards("Ks Kh"), cards("Qs Qh")], cards("2c 3d 7h 8s 9c"))) });
    act(hand, { seat: 0, type: "raise", to: 40 });
    act(hand, { seat: 1, type: "raise", to: 70 });
    act(hand, { seat: 2, type: "call" });
    const board = hand.board();
    const shown = new Map(hand.revealed().map((handView) => [handView.seat, handView.holeCards]));
    for (const pot of hand.pots()) {
      const ranked = pot.eligible.map((seat) => evaluate([...(shown.get(seat) ?? []), ...board]));
      const best = ranked.reduce((winner, value) => (compareHands(value, winner) > 0 ? value : winner));
      const expected = pot.eligible.filter((_, index) => compareHands(ranked[index], best) === 0);
      expect(pot.winners).toEqual(expected);
      expect(pot.shares.reduce((sum, share) => sum + share.amount, 0)).toBe(pot.amount);
      for (const share of pot.shares) expect(pot.eligible).toContain(share.seat);
    }
    expect(hand.pots()[1].eligible).not.toContain(0);
    expect(hand.stack(0)).toBe(hand.pots()[0].amount);
  });
});
