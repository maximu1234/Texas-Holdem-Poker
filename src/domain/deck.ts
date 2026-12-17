import { RANKS, SUITS, type Card } from "./card.js";
import { cryptoRandomSource, type RandomSource } from "./random.js";

/**
 * Остаток колоды хранится в закрытом поле.
 * Наружу выходят только уже сданные карты и число оставшихся.
 * Порядок и состав остатка нельзя передать боту или тренеру: такого метода нет.
 */
export function standardDeck(): Card[] {
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) cards.push({ rank, suit });
  }
  return cards;
}

/** Фишер–Йетс. j выбирается равномерно из диапазона 0..i включительно. */
export function shuffleInPlace<T>(items: T[], random: RandomSource): void {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapWith = random.nextInt(index + 1);
    const current = items[index];
    items[index] = items[swapWith];
    items[swapWith] = current;
  }
}

export class Deck {
  #cards: Card[];

  private constructor(cards: Card[]) {
    this.#cards = cards;
  }

  static shuffled(random: RandomSource = cryptoRandomSource()): Deck {
    const cards = standardDeck();
    shuffleInPlace(cards, random);
    return new Deck(cards);
  }

  /** A full deck in caller order. Used by a labeled study hand, not by a normal deal. */
  static ordered(cards: readonly Card[]): Deck {
    if (cards.length !== 52) throw new Error("Учебная колода должна содержать 52 карты");
    const seen = new Set<string>();
    for (const card of cards) {
      const key = `${card.rank}${card.suit}`;
      if (seen.has(key)) throw new Error("Учебная колода содержит повтор карты");
      seen.add(key);
    }
    return new Deck(cards.map((card) => ({ rank: card.rank, suit: card.suit })));
  }

  remainingCount(): number {
    return this.#cards.length;
  }

  deal(count: number): Card[] {
    if (!Number.isInteger(count) || count <= 0) {
      throw new Error("Число карт для раздачи должно быть положительным целым");
    }
    if (count > this.#cards.length) {
      throw new Error("В колоде недостаточно карт");
    }
    return this.#cards.splice(0, count).map((card) => ({ rank: card.rank, suit: card.suit }));
  }
}
