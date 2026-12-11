import { SUITS, RANKS, cardKey, type Card } from "../domain/card.js";
import type { RandomSource } from "../domain/random.js";

export function fullDeck(): Card[] {
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) cards.push({ rank, suit });
  }
  return cards;
}

export function withoutCards(used: readonly Card[]): Card[] {
  const seen = new Set(used.map(cardKey));
  return fullDeck().filter((card) => !seen.has(cardKey(card)));
}

/** C(n, k). Для некорректных границ возвращает 0, кроме отрицательных, которые отвергаются выше. */
export function combinations(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  const take = Math.min(k, n - k);
  let result = 1;
  for (let index = 1; index <= take; index += 1) {
    result = (result * (n - take + index)) / index;
  }
  return Math.round(result);
}

export function forEachCombination(items: readonly Card[], count: number, visit: (picked: readonly Card[]) => void): void {
  if (count === 0) {
    visit([]);
    return;
  }
  const picked: Card[] = new Array(count);
  const walk = (start: number, depth: number) => {
    if (depth === count) {
      visit(picked);
      return;
    }
    const last = items.length - (count - depth);
    for (let index = start; index <= last; index += 1) {
      picked[depth] = items[index];
      walk(index + 1, depth + 1);
    }
  };
  walk(0, 0);
}

/** Равномерная выборка без повторов. Копия колоды, исходный массив не меняется. */
export function sampleWithoutReplacement(deck: readonly Card[], count: number, random: RandomSource): Card[] {
  if (!Number.isInteger(count) || count < 0 || count > deck.length) {
    throw new Error("Нельзя выбрать столько карт из оставшейся колоды");
  }
  const copy = deck.slice();
  for (let index = 0; index < count; index += 1) {
    const swapWith = index + random.nextInt(copy.length - index);
    const current = copy[index];
    copy[index] = copy[swapWith];
    copy[swapWith] = current;
  }
  return copy.slice(0, count);
}
