import type { Card } from "../domain/card.js";
import { evaluate } from "../domain/hand.js";

export type MadeBand = 0 | 1 | 2 | 3 | 4 | 5;

function sameCard(left: Card, right: Card): boolean {
  return left.rank === right.rank && left.suit === right.suit;
}

function holeInCards(hole: readonly Card[], cards: readonly Card[]): boolean {
  return hole.some((card) => cards.some((combo) => sameCard(card, combo)));
}

/**
 * Полоса сделанной руки по варианту 3 раздела 10.8.
 * В оценщик уходят только свои карты и открытый борд.
 */
export function madeBand(hole: readonly Card[], board: readonly Card[]): MadeBand {
  const value = evaluate([...hole, ...board]);
  const hasRank = (rank: number) => hole.some((card) => card.rank === rank);
  const topBoard = Math.max(...board.map((card) => card.rank));

  switch (value.category) {
    case "royal-flush":
    case "straight-flush":
      return holeInCards(hole, value.cards) ? 5 : 0;
    case "quads":
      return hasRank(value.rank[1]) ? 5 : 0;
    case "full-house":
      return hasRank(value.rank[1]) || hasRank(value.rank[2]) ? 5 : 0;
    case "flush":
    case "straight":
      return holeInCards(hole, value.cards) ? 4 : 0;
    case "trips":
      return hasRank(value.rank[1]) ? 4 : 0;
    case "two-pair":
      return hasRank(value.rank[1]) || hasRank(value.rank[2]) ? 3 : 0;
    case "pair": {
      const pairRank = value.rank[1];
      const holeHas = hole.filter((card) => card.rank === pairRank).length;
      if (holeHas === 2 && pairRank > topBoard) return 2;
      if (holeHas === 1 && pairRank === topBoard) return 2;
      if (holeHas === 2 && pairRank < topBoard) return 1;
      if (holeHas === 1 && pairRank < topBoard) return 1;
      return 0;
    }
    default:
      return 0;
  }
}

/** Ровно четыре карты одной масти на флопе или тёрне, и хотя бы одна из них карманная. */
export function flushDraw(hole: readonly Card[], board: readonly Card[]): boolean {
  if (board.length !== 3 && board.length !== 4) return false;
  const cards = [...hole, ...board];
  const suits = new Set(cards.map((card) => card.suit));
  for (const suit of suits) {
    const ofSuit = cards.filter((card) => card.suit === suit);
    if (ofSuit.length !== 4) continue;
    if (ofSuit.some((card) => hole.some((own) => sameCard(own, card)))) return true;
  }
  return false;
}

/**
 * Сухой старший флоп раздела 10.4.
 * As Kd 7c остаётся сухим: единственная соседняя пара — туз и король.
 * As Kd Qc сухим не является: король соседствует и с тузом, и с дамой.
 */
export function isDryHighFlop(board: readonly Card[]): boolean {
  if (board.length !== 3) return false;
  const suits = new Set(board.map((card) => card.suit));
  const ranks = [...new Set(board.map((card) => card.rank))].sort((left, right) => left - right);
  if (suits.size !== 3 || ranks.length !== 3 || ranks[2] < 12) return false;
  const adjacent: Array<[number, number]> = [];
  for (let left = 0; left < ranks.length; left += 1) {
    for (let right = left + 1; right < ranks.length; right += 1) {
      if (ranks[right] - ranks[left] === 1) adjacent.push([ranks[left], ranks[right]]);
    }
  }
  if (adjacent.length === 0) return true;
  return adjacent.length === 1 && adjacent[0][0] === 13 && adjacent[0][1] === 14;
}
