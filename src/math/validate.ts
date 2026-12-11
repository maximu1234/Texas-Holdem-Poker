import { RANKS, SUITS, cardKey, type Card, type Rank, type Suit } from "../domain/card.js";
import type { HitChance, PotEquity } from "./types.js";

export function assertFiniteNumber(value: number, label: string): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} должно быть конечным числом`);
  }
}

export function assertNonNegative(value: number, label: string): number {
  assertFiniteNumber(value, label);
  if (value < 0) throw new Error(`${label} не может быть отрицательным`);
  return value;
}

export function assertInteger(value: number, label: string): number {
  assertFiniteNumber(value, label);
  if (!Number.isInteger(value)) throw new Error(`${label} должно быть целым`);
  return value;
}

export function potEquity(value: number): PotEquity {
  assertFiniteNumber(value, "Эквити");
  if (value < 0 || value > 1) throw new Error("Эквити должна быть от 0 до 1");
  return value as PotEquity;
}

export function hitChance(value: number): HitChance {
  assertFiniteNumber(value, "Шанс улучшения");
  if (value < 0 || value > 1) throw new Error("Шанс улучшения должен быть от 0 до 1");
  return value as HitChance;
}

export function assertCard(card: Card): void {
  if (!card || !RANKS.includes(card.rank as Rank) || !SUITS.includes(card.suit as Suit)) {
    throw new Error("Некорректная карта");
  }
}

export function assertHole(cards: readonly Card[], label: string): readonly [Card, Card] {
  if (!Array.isArray(cards) || cards.length !== 2) throw new Error(`${label}: нужны ровно две карты`);
  cards.forEach(assertCard);
  if (cardKey(cards[0]) === cardKey(cards[1])) throw new Error(`${label}: карта повторяется`);
  return [cards[0], cards[1]];
}

export function assertBoard(cards: readonly Card[]): readonly Card[] {
  if (!Array.isArray(cards) || ![0, 3, 4, 5].includes(cards.length)) {
    throw new Error("На борде может быть 0, 3, 4 или 5 карт");
  }
  cards.forEach(assertCard);
  assertDistinct(cards, "На борде карта повторяется");
  return cards;
}

export function assertDistinct(cards: readonly Card[], message: string): void {
  const seen = new Set<string>();
  for (const card of cards) {
    const key = cardKey(card);
    if (seen.has(key)) throw new Error(message);
    seen.add(key);
  }
}

export function assertOutCount(outs: number, unseen: number): void {
  assertInteger(outs, "Число аутсов");
  assertInteger(unseen, "Число неизвестных карт");
  if (outs < 0 || unseen < 1) throw new Error("Аутсы и неизвестные карты заданы некорректно");
  if (outs > unseen) throw new Error("Аутсов больше, чем неизвестных карт");
}
