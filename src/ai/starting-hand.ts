import type { Card } from "../domain/card.js";

export type StartingTier = 0 | 1 | 2 | 3 | 4;

/**
 * Первое совпавшее правило раздела 10.1 задаёт ступень.
 * 169 категорий: 13 пар, 78 одномастных, 78 разномастных.
 */
export function startingTier(cards: readonly [Card, Card]): StartingTier {
  const high = Math.max(cards[0].rank, cards[1].rank);
  const low = Math.min(cards[0].rank, cards[1].rank);
  const suited = cards[0].suit === cards[1].suit;
  const pair = high === low;

  if (pair && high >= 12) return 4;
  if (pair && high >= 10) return 3;
  if (pair) return 2;
  if (high === 14 && low === 13) return 4;
  if ((high === 14 && (low === 12 || low === 11)) || (high === 13 && low === 12)) return 3;
  if (suited && high === 14) return 2;
  if (low >= 10) return 2;
  if (suited && high - low === 1 && low >= 7) return 2;
  if (suited || high >= 10) return 1;
  return 0;
}
