import { describe, expect, it } from "vitest";
import { cardKey } from "../../src/domain/card.js";
import { Deck } from "../../src/domain/deck.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand, type HandConfig, type PlayerAction } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import type { Card } from "../../src/domain/card.js";

function create(overrides: Partial<HandConfig> = {}): Hand {
  return new Hand({
    stacks: overrides.stacks ?? [100, 100, 100, 100],
    button: overrides.button ?? 0,
    smallBlind: overrides.smallBlind ?? 1,
    bigBlind: overrides.bigBlind ?? 2,
    random: overrides.random ?? seededRandomSource(1),
  });
}

function act(hand: Hand, action: PlayerAction): void {
  hand.act(action);
}

describe("посадка и порядок хода", () => {
  it("не сажает меньше двух и больше десяти", () => {
    expect(() => create({ stacks: [100] })).toThrow(/2 до 10/);
    expect(() => create({ stacks: Array(11).fill(100) })).toThrow(/2 до 10/);
  });

  it("при трёх игроках первым ходит место слева от большого блайнда", () => {
    const hand = create({ stacks: [100, 100, 100] });
    expect(hand.actor()).toBe(0);
    expect(hand.streetBet(1)).toBe(1);
    expect(hand.streetBet(2)).toBe(2);
    expect(hand.board()).toEqual([]);
  });

  it("при четырёх игроках первым ходит UTG, а не баттон", () => {
    const hand = create();
    expect(hand.actor()).toBe(3);
    expect(hand.streetBet(0)).toBe(0);
  });

  it("вдвоём баттон ставит малый блайнд и ходит первым до флопа", () => {
    const hand = create({ stacks: [100, 100] });
    expect(hand.streetBet(0)).toBe(1);
    expect(hand.streetBet(1)).toBe(2);
    expect(hand.actor()).toBe(0);
  });

  it("вдвоём после флопа первым ходит большой блайнд, баттон последним", () => {
    const hand = create({ stacks: [100, 100] });
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "check" });
    expect(hand.street()).toBe("flop");
    expect(hand.actor()).toBe(1);
    act(hand, { seat: 1, type: "check" });
    expect(hand.actor()).toBe(0);
  });
});

describe("рейз и неполный олл-ин", () => {
  it("минимальный рейз идёт 2 → 6 → 10, а 9 отклоняется без изменения стека", () => {
    const hand = create();
    act(hand, { seat: 3, type: "raise", to: 6 });
    expect(hand.actor()).toBe(0);
    const stack = hand.stack(0);
    expect(() => act(hand, { seat: 0, type: "raise", to: 9 })).toThrow(/меньше минимального/);
    expect(hand.stack(0)).toBe(stack);
    expect(hand.actor()).toBe(0);
    act(hand, { seat: 0, type: "raise", to: 10 });
    expect(hand.streetBet(0)).toBe(10);
    expect(hand.street()).toBe("preflop");
  });

  it("короткий олл-ин не даёт предыдущему игроку рейзить снова", () => {
    const hand = create({ stacks: [8, 100, 100, 100] });
    act(hand, { seat: 3, type: "raise", to: 6 });
    act(hand, { seat: 0, type: "raise", to: 8 });
    expect(hand.actor()).toBe(1);
    expect(hand.legalActions().some((item) => item.type === "raise")).toBe(true);
    act(hand, { seat: 1, type: "fold" });
    act(hand, { seat: 2, type: "fold" });
    expect(hand.actor()).toBe(3);
    expect(hand.legalActions().map((item) => item.type)).toEqual(["fold", "call"]);
    const stack = hand.stack(3);
    expect(() => act(hand, { seat: 3, type: "raise", to: 20 })).toThrow(/незаконно/);
    expect(hand.stack(3)).toBe(stack);
    act(hand, { seat: 3, type: "call" });
    expect(hand.phase()).toBe("showdown");
    expect(hand.board()).toHaveLength(5);
    expect(hand.pot()).toBe(0);
    expect([0, 1, 2, 3].reduce((sum, seat) => sum + hand.stack(seat), 0)).toBe(308);
  });

  it("два коротких олл-ина, вместе добирающие полный рейз, снова открывают торговлю", () => {
    const hand = create({ stacks: [8, 10, 100, 100] });
    act(hand, { seat: 3, type: "raise", to: 6 });
    act(hand, { seat: 0, type: "raise", to: 8 });
    act(hand, { seat: 1, type: "raise", to: 10 });
    act(hand, { seat: 2, type: "fold" });
    expect(hand.actor()).toBe(3);
    expect(hand.legalActions().some((item) => item.type === "raise")).toBe(true);
  });
});

describe("улицы и границы", () => {
  it("флоп не открывается, пока ставки не уравнены", () => {
    const hand = create();
    act(hand, { seat: 3, type: "call" });
    expect(hand.street()).toBe("preflop");
    expect(hand.board()).toEqual([]);
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "call" });
    act(hand, { seat: 2, type: "check" });
    expect(hand.street()).toBe("flop");
    expect(hand.board()).toHaveLength(3);
  });

  it("фолд при доступном чеке принимается и помечается", () => {
    const hand = create();
    act(hand, { seat: 3, type: "call" });
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "call" });
    act(hand, { seat: 2, type: "check" });
    expect(hand.actor()).toBe(1);
    act(hand, { seat: 1, type: "fold" });
    expect(hand.log().at(-1)?.checkWasAvailable).toBe(true);
    expect(hand.street()).toBe("flop");
  });

  it("ставка меньше большого блайнда на флопе отклоняется", () => {
    const hand = create({ stacks: [100, 100] });
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "check" });
    expect(hand.street()).toBe("flop");
    expect(hand.actor()).toBe(1);
    const stack = hand.stack(1);
    expect(() => act(hand, { seat: 1, type: "bet", to: 1 })).toThrow(/меньше минимального/);
    expect(hand.stack(1)).toBe(stack);
    expect(hand.street()).toBe("flop");
    act(hand, { seat: 1, type: "bet", to: 2 });
    expect(hand.streetBet(1)).toBe(2);
  });

  it("ставка вместо рейза, когда уже есть ставка, отклоняется", () => {
    const hand = create();
    expect(() => act(hand, { seat: 3, type: "bet", to: 6 })).toThrow(/незаконно/);
    expect(hand.streetBet(3)).toBe(0);
  });

  it("дробный размер ставки не меняет состояние", () => {
    const hand = create();
    expect(() => act(hand, { seat: 3, type: "raise", to: 6.5 })).toThrow(/размер ставки/);
    expect(hand.streetBet(3)).toBe(0);
    expect(hand.actor()).toBe(3);
  });

  it("сумма стеков, банка и ставок улицы не меняется", () => {
    const hand = create();
    const total = () =>
      [0, 1, 2, 3].reduce((sum, seat) => sum + hand.stack(seat) + hand.streetBet(seat), hand.pot());
    expect(total()).toBe(400);
    act(hand, { seat: 3, type: "raise", to: 6 });
    act(hand, { seat: 0, type: "call" });
    expect(total()).toBe(400);
  });

  it("чек против ставки отклоняется", () => {
    const hand = create();
    expect(() => act(hand, { seat: 3, type: "check" })).toThrow(/незаконно/);
    expect(hand.actor()).toBe(3);
  });

  it("ход другого места отклоняется", () => {
    const hand = create();
    expect(() => act(hand, { seat: 0, type: "fold" })).toThrow(/другого игрока/);
    expect(hand.actor()).toBe(3);
  });

  it("после ривера банк уходит в стеки, а сумма фишек сохраняется", () => {
    const hand = create({ stacks: [20, 20, 20, 20] });
    const pay = () => {
      while (hand.phase() === "betting" && hand.street() === "preflop") {
        const seat = hand.actor();
        if (seat === null) break;
        const call = hand.legalActions().find((item) => item.type === "call");
        const check = hand.legalActions().some((item) => item.type === "check");
        if (call && call.type === "call") act(hand, { seat, type: "call" });
        else if (check) act(hand, { seat, type: "check" });
        else break;
      }
      while (hand.phase() === "betting") {
        const seat = hand.actor();
        if (seat === null) break;
        act(hand, { seat, type: "check" });
      }
    };
    pay();
    expect(hand.phase()).toBe("showdown");
    expect(hand.street()).toBe("river");
    expect(hand.board()).toHaveLength(5);
    expect(hand.pot()).toBe(0);
    expect([0, 1, 2, 3].reduce((sum, seat) => sum + hand.stack(seat), 0)).toBe(80);
    expect(hand.revealed()).toHaveLength(4);
  });

  it("если все в олл-ине на блайндах, борд добирается до ривера", () => {
    const hand = create({ stacks: [1, 1], bigBlind: 2 });
    expect(hand.phase()).toBe("showdown");
    expect(hand.board()).toHaveLength(5);
    expect(hand.pot()).toBe(0);
    expect(hand.stack(0) + hand.stack(1)).toBe(2);
  });

  it("если все сбросили, неуравненная ставка возвращается без вскрытия", () => {
    const hand = create({ stacks: [100, 100, 100] });
    act(hand, { seat: 0, type: "raise", to: 6 });
    act(hand, { seat: 1, type: "fold" });
    act(hand, { seat: 2, type: "fold" });
    expect(hand.phase()).toBe("uncontested");
    expect(hand.stack(0)).toBe(103);
    expect(hand.stack(1)).toBe(99);
    expect(hand.stack(2)).toBe(98);
    expect(hand.streetBet(0)).toBe(0);
    expect(hand.pot()).toBe(0);
    expect(hand.board()).toEqual([]);
    expect(hand.revealed()).toEqual([]);
  });
});

describe("карты раздачи", () => {
  it("раздаёт по две карты без повторов и в порядке колоды с тем же сидом", () => {
    const hand = create({ stacks: [100, 100, 100], random: seededRandomSource(5) });
    const deck = Deck.shuffled(seededRandomSource(5));
    const expected: Card[][] = [[], [], []];
    let seat = 1;
    for (let round = 0; round < 2; round += 1) {
      for (let dealt = 0; dealt < 3; dealt += 1) {
        expected[seat].push(...deck.deal(1));
        seat = (seat + 1) % 3;
      }
    }
    const opening = { frame: 0 };
    expect(observe(hand, 0, opening).holeCards).toEqual(expected[0]);
    expect(observe(hand, 1, opening).holeCards).toEqual(expected[1]);
    expect(observe(hand, 2, opening).holeCards).toEqual(expected[2]);
    const keys = [0, 1, 2].flatMap((place) => observe(hand, place, opening).holeCards.map(cardKey));
    expect(new Set(keys).size).toBe(6);
  });

  it("не показывает колоду и будущий борд", () => {
    const hand = create();
    expect(JSON.stringify(hand)).toBe("{}");
    expect(hand.board()).toEqual([]);
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(hand));
    expect(methods).not.toContain("deck");
    expect(methods).not.toContain("holes");
    expect(methods).not.toContain("holeCards");
  });
});
