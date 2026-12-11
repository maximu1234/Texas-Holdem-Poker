import type { Card } from "../domain/card.js";
import { compareHands, evaluate, type HandCategory } from "../domain/hand.js";
import { combinations, withoutCards } from "./combine.js";
import type { CategoryOutsResult, HeuristicHitResult, HitChanceResult, ImprovingOutsResult } from "./types.js";
import { assertBoard, assertDistinct, assertHole, assertOutCount, hitChance } from "./validate.js";

const CATEGORY_ORDER: readonly HandCategory[] = [
  "high-card",
  "pair",
  "two-pair",
  "trips",
  "straight",
  "flush",
  "full-house",
  "quads",
  "straight-flush",
  "royal-flush",
];

/**
 * Точный шанс увидеть хотя бы один аутс.
 * Одна карта: outs / unseen.
 * Две карты: 1 - C(unseen - outs, 2) / C(unseen, 2).
 * Это не эквити против соперника.
 */
export function hitProbability(outs: number, unseen: number): HitChanceResult {
  assertOutCount(outs, unseen);
  const next = outs / unseen;
  const two =
    unseen >= 2 ? 1 - combinations(unseen - outs, 2) / combinations(unseen, 2) : null;
  return {
    kind: "hit-chance",
    method: "exact",
    outs,
    unseen,
    nextCard: hitChance(next),
    twoCards: two === null ? null : hitChance(two),
  };
}

/** Прикидка «умножь на 2 и на 4». Не заменяет точную вероятность. */
export function ruleOfTwoAndFour(outs: number): HeuristicHitResult {
  if (!Number.isInteger(outs) || outs < 0) throw new Error("Число аутсов должно быть целым и не отрицательным");
  return {
    kind: "rule-of-2-and-4",
    method: "heuristic",
    outs,
    oneCard: (outs * 2) / 100,
    twoCards: (outs * 4) / 100,
  };
}

/** Карты, после которых категория руки не ниже заданной. */
export function outsToCategory(hero: readonly Card[], board: readonly Card[], target: HandCategory): CategoryOutsResult {
  const hole = assertHole(hero, "Рука героя");
  const street = assertStreetBoard(board);
  assertDistinct([hole[0], hole[1], ...street], "Одна и та же карта указана дважды");
  if (!CATEGORY_ORDER.includes(target)) throw new Error("Неизвестная категория руки");
  const targetRank = CATEGORY_ORDER.indexOf(target);
  const deck = withoutCards([hole[0], hole[1], ...street]);
  const cards = deck.filter((card) => categoryRank([...hole, ...street, card]) >= targetRank);
  const chance = chanceForStreet(cards.length, deck.length, street.length === 3 ? 2 : 1);
  return { ...chance, target, cards: cards.map((card) => ({ rank: card.rank, suit: card.suit })) };
}

/** Карты, которые делают текущую руку старше. Победа над соперником не обещается. */
export function improvingOuts(hero: readonly Card[], board: readonly Card[]): ImprovingOutsResult {
  const hole = assertHole(hero, "Рука героя");
  const street = assertStreetBoard(board);
  assertDistinct([hole[0], hole[1], ...street], "Одна и та же карта указана дважды");
  const current = evaluate([...hole, ...street]);
  const deck = withoutCards([hole[0], hole[1], ...street]);
  const cards = deck.filter((card) => compareHands(evaluate([...hole, ...street, card]), current) > 0);
  const chance = chanceForStreet(cards.length, deck.length, street.length === 3 ? 2 : 1);
  return { ...chance, cards: cards.map((card) => ({ rank: card.rank, suit: card.suit })) };
}

function chanceForStreet(outs: number, unseen: number, cardsToCome: 1 | 2): HitChanceResult {
  const chance = hitProbability(outs, unseen);
  if (cardsToCome === 1) return { ...chance, twoCards: null };
  return chance;
}

function assertStreetBoard(board: readonly Card[]): readonly Card[] {
  assertBoard(board);
  if (board.length !== 3 && board.length !== 4) {
    throw new Error("Аутсы считаются на флопе или на тёрне");
  }
  return board;
}

function categoryRank(cards: Card[]): number {
  return CATEGORY_ORDER.indexOf(evaluate(cards).category);
}
