import { describe, expect, it } from "vitest";
import { parseCard, parseCards } from "../../src/domain/card.js";
import { compareHands, evaluate, type HandCategory } from "../../src/domain/hand.js";

function hand(text: string) {
  return evaluate(parseCards(text));
}

describe("категории", () => {
  const ladder: { category: HandCategory; cards: string }[] = [
    { category: "high-card", cards: "As Kd Qh Jc 9s" },
    { category: "pair", cards: "As Ah Ks Qd Jc" },
    { category: "two-pair", cards: "As Ah Ks Kd Qc" },
    { category: "trips", cards: "As Ah Ad Ks Qd" },
    { category: "straight", cards: "9s 8d 7h 6c 5s" },
    { category: "flush", cards: "As Ks Qs Js 9s" },
    { category: "full-house", cards: "As Ah Ad Ks Kd" },
    { category: "quads", cards: "As Ah Ad Ac Kd" },
    { category: "straight-flush", cards: "Ks Qs Js Ts 9s" },
    { category: "royal-flush", cards: "As Ks Qs Js Ts" },
  ];

  it("распознаёт все десять категорий", () => {
    for (const entry of ladder) {
      expect(hand(entry.cards).category).toBe(entry.category);
    }
  });

  it("старшая категория бьёт младшую", () => {
    for (let index = 1; index < ladder.length; index += 1) {
      const better = hand(ladder[index].cards);
      const worse = hand(ladder[index - 1].cards);
      expect(compareHands(better, worse)).toBeGreaterThan(0);
    }
  });
});

describe("стрит и туз", () => {
  it("колесо младше стрита с шестёрки", () => {
    const wheel = hand("As 2c 3d 4h 5s");
    const six = hand("6c 5d 4h 3s 2c");
    expect(wheel.category).toBe("straight");
    expect(wheel.rank[1]).toBe(5);
    expect(six.rank[1]).toBe(6);
    expect(compareHands(six, wheel)).toBeGreaterThan(0);
  });

  it("туз бывает младшей и старшей картой стрита", () => {
    const wheel = hand("As 2c 3d 4h 5s");
    const broadway = hand("As Kd Qh Jc Ts");
    expect(wheel.rank[1]).toBe(5);
    expect(broadway.rank[1]).toBe(14);
    expect(compareHands(broadway, wheel)).toBeGreaterThan(0);
  });

  it("младший стрит-флеш бьёт каре и проигрывает старшему стрит-флешу", () => {
    const steelWheel = hand("Ah 2h 3h 4h 5h");
    const quads = hand("As Ad Ac Ah Kd");
    const sixHigh = hand("6h 5h 4h 3h 2h");
    expect(steelWheel.category).toBe("straight-flush");
    expect(compareHands(steelWheel, quads)).toBeGreaterThan(0);
    expect(compareHands(sixHigh, steelWheel)).toBeGreaterThan(0);
  });
});

describe("кикеры", () => {
  it("фулл-хаус сравнивает сначала тройку, потом пару", () => {
    const acesFull = hand("As Ah Ad Ks Kd");
    const kingsFull = hand("Ks Kh Kd As Ad");
    const acesAndQueens = hand("As Ah Ad Qs Qd");
    expect(compareHands(acesFull, kingsFull)).toBeGreaterThan(0);
    expect(compareHands(acesFull, acesAndQueens)).toBeGreaterThan(0);
  });

  it("флеш сравнивается по всем пяти картам", () => {
    const jack = hand("Ah Kh Qh Jh 9h");
    const ten = hand("Ah Kh Qh Th 9h");
    const nine = hand("Ah Kh Qh Jh 8h");
    const kingHigh = hand("Kh Qh Jh 9h 7h");
    expect(compareHands(jack, ten)).toBeGreaterThan(0);
    expect(compareHands(jack, nine)).toBeGreaterThan(0);
    expect(compareHands(jack, kingHigh)).toBeGreaterThan(0);
  });

  it("масть не разбивает ничью", () => {
    const hearts = hand("Ah Kh Qh Jh 9h");
    const diamonds = hand("Ad Kd Qd Jd 9d");
    expect(compareHands(hearts, diamonds)).toBe(0);
  });

  it("из семи карт берёт лучшего кикера каре", () => {
    const value = hand("As Ah Ad Ac Kd Qs 2c");
    expect(value.category).toBe("quads");
    expect(value.rank[1]).toBe(14);
    expect(value.rank[2]).toBe(13);
  });
});

describe("борд", () => {
  it("одинаковый роял-флеш на борде делит банк", () => {
    const board = parseCards("As Ks Qs Js Ts");
    const hero = evaluate([...parseCards("2c 3d"), ...board]);
    const villain = evaluate([...parseCards("4c 5d"), ...board]);
    expect(hero.category).toBe("royal-flush");
    expect(compareHands(hero, villain)).toBe(0);
  });

  it("две пары на борде играют, если кикер в руке слабее", () => {
    const board = parseCards("Ah Ad Kh Kd Qc");
    const hero = evaluate([...parseCards("2c 3d"), ...board]);
    const villain = evaluate([...parseCards("4c 5h"), ...board]);
    expect(hero.category).toBe("two-pair");
    expect(compareHands(hero, villain)).toBe(0);
  });

  it("карманный кикер старше борда забирает банк", () => {
    const board = parseCards("Ah Ad Kh Kd 2c");
    const hero = evaluate([...parseCards("3c 4d"), ...board]);
    const villain = evaluate([...parseCards("Qc 5h"), ...board]);
    expect(compareHands(villain, hero)).toBeGreaterThan(0);
    expect(villain.rank[3]).toBe(12);
  });
});

describe("отказ от некорректной руки", () => {
  it("не принимает повтор карты и руку короче пяти карт", () => {
    expect(() => parseCards("As As")).toThrow();
    expect(() => hand("As Kd Qh Jc")).toThrow();
  });

  it("не принимает восемь карт", () => {
    expect(() => hand("As Kd Qh Jc 9s 8d 7c 6h")).toThrow(/5, 6 или 7/);
  });

  it("не принимает неизвестную масть", () => {
    expect(() => parseCard("Ax")).toThrow(/Некорректная карта: Ax/);
  });
});

describe("выбор лучшей пятёрки", () => {
  it("из шести карт оставляет старший флеш и отбрасывает лишнюю", () => {
    const value = hand("As Ks Qs Js 9s 8s");
    expect(value.category).toBe("flush");
    expect(value.rank.slice(1, 6)).toEqual([14, 13, 12, 11, 9]);
  });

  it("две тройки собирает в фулл-хаус со старшей тройкой", () => {
    const value = hand("As Ah Ad Ks Kh Kd Qc");
    expect(value.category).toBe("full-house");
    expect(value.rank[1]).toBe(14);
    expect(value.rank[2]).toBe(13);
    expect(value.nameRu).toBe("Фулл-хаус, тузы и короли");
  });

  it("из трёх пар берёт две старшие и лучший кикер", () => {
    const value = hand("As Ah Ks Kd Qs Qd 2c");
    expect(value.category).toBe("two-pair");
    expect(value.rank[1]).toBe(14);
    expect(value.rank[2]).toBe(13);
    expect(value.rank[3]).toBe(12);
    expect(value.nameRu).toBe("Две пары, тузы и короли");
  });
});
