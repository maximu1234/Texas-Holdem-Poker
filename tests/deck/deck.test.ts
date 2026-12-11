import { describe, expect, it, vi } from "vitest";
import { RANKS, SUITS, cardKey, type Card } from "../../src/domain/card.js";
import { Deck, shuffleInPlace, standardDeck } from "../../src/domain/deck.js";
import { seededRandomSource, unbiasedInt, type RandomSource } from "../../src/domain/random.js";

function keys(cards: readonly Card[]): string[] {
  return cards.map(cardKey);
}

describe("состав колоды", () => {
  it("содержит 52 уникальные карты: 13 достоинств и 4 масти", () => {
    const dealt = Deck.shuffled(seededRandomSource(1)).deal(52);
    expect(dealt).toHaveLength(52);
    expect(new Set(keys(dealt)).size).toBe(52);
    for (const suit of SUITS) {
      for (const rank of RANKS) expect(dealt).toContainEqual({ rank, suit });
    }
  });

  it("неполная колода до перемешивания тоже состоит из тех же 52 карт", () => {
    const cards = standardDeck();
    expect(cards).toHaveLength(52);
    expect(new Set(keys(cards)).size).toBe(52);
  });
});

describe("Фишер–Йетс", () => {
  it("меняет местами с концом и запрашивает границы 0..i", () => {
    const items = ["a", "b", "c", "d"];
    const bounds: number[] = [];
    const random: RandomSource = {
      nextInt(maxExclusive: number) {
        bounds.push(maxExclusive);
        return 0;
      },
    };
    shuffleInPlace(items, random);
    expect(bounds).toEqual([4, 3, 2]);
    expect(items).toEqual(["b", "c", "d", "a"]);
  });

  it("отбрасывает значение uint32, которое перекашивает остаток", () => {
    const rejected = 4294967295;
    const values = [rejected, 4];
    const result = unbiasedInt(3, () => values.shift() ?? 0);
    expect(result).toBe(1);
    expect(values).toEqual([]);
  });
});

describe("раздача", () => {
  it("один и тот же сид даёт одну и ту же колоду", () => {
    const first = Deck.shuffled(seededRandomSource(42)).deal(52);
    const second = Deck.shuffled(seededRandomSource(42)).deal(52);
    expect(second).toEqual(first);
  });

  it("другой сид даёт другой порядок", () => {
    const first = Deck.shuffled(seededRandomSource(42)).deal(52);
    const second = Deck.shuffled(seededRandomSource(43)).deal(52);
    expect(second).not.toEqual(first);
  });

  it("последовательная раздача не повторяет карты", () => {
    const deck = Deck.shuffled(seededRandomSource(7));
    const first = deck.deal(10);
    const second = deck.deal(10);
    const all = [...first, ...second];
    expect(new Set(keys(all)).size).toBe(20);
    expect(deck.remainingCount()).toBe(32);
  });

  it("не сдаёт часть карт, если колоды не хватает, и не портит остаток", () => {
    const seed = 99;
    const deck = Deck.shuffled(seededRandomSource(seed));
    const twin = Deck.shuffled(seededRandomSource(seed));
    deck.deal(50);
    twin.deal(50);
    expect(deck.remainingCount()).toBe(2);
    expect(() => deck.deal(3)).toThrow(/недостаточно карт/);
    expect(deck.remainingCount()).toBe(2);
    expect(deck.deal(2)).toEqual(twin.deal(2));
  });

  it("не принимает нулевую и дробную раздачу", () => {
    const deck = Deck.shuffled(seededRandomSource(3));
    expect(() => deck.deal(0)).toThrow(/положительным целым/);
    expect(() => deck.deal(1.5)).toThrow(/положительным целым/);
    expect(deck.remainingCount()).toBe(52);
  });
});

describe("игровая колода", () => {
  it("берёт числа из crypto.getRandomValues и не вызывает Math.random", () => {
    const random = vi.spyOn(Math, "random");
    const cryptoSpy = vi.spyOn(crypto, "getRandomValues");
    const dealt = Deck.shuffled().deal(52);
    expect(new Set(keys(dealt)).size).toBe(52);
    expect(cryptoSpy).toHaveBeenCalled();
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
    cryptoSpy.mockRestore();
  });
});

describe("изоляция колоды", () => {
  it("не показывает наружу порядок и состав остатка", () => {
    const deck = Deck.shuffled(seededRandomSource(5));
    expect(JSON.stringify(deck)).toBe("{}");
    expect(Object.keys(deck)).toEqual([]);
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(deck)).filter(
      (name) => name !== "constructor",
    );
    expect(methods.sort()).toEqual(["deal", "remainingCount"]);
    expect(deck.remainingCount()).toBe(52);
  });
});
