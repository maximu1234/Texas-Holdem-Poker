export const SUITS = ["c", "d", "h", "s"] as const;
export type Suit = (typeof SUITS)[number];

export const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;
export type Rank = (typeof RANKS)[number];

export interface Card {
  rank: Rank;
  suit: Suit;
}

const RANK_FROM_TOKEN: Record<string, Rank> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  t: 10,
  j: 11,
  q: 12,
  k: 13,
  a: 14,
};

export function cardKey(card: Card): string {
  return `${card.rank}${card.suit}`;
}

export function parseCard(token: string): Card {
  const text = token.trim();
  const suitChar = text.slice(-1).toLowerCase();
  const rankToken = text.slice(0, -1).toLowerCase();
  const rank = RANK_FROM_TOKEN[rankToken];
  if (!rank || !SUITS.includes(suitChar as Suit)) {
    throw new Error(`Некорректная карта: ${token}`);
  }
  return { rank, suit: suitChar as Suit };
}

export function parseCards(text: string): Card[] {
  const cards = text.split(/\s+/).filter(Boolean).map(parseCard);
  const seen = new Set<string>();
  for (const card of cards) {
    const key = cardKey(card);
    if (seen.has(key)) throw new Error(`Карта повторяется: ${text}`);
    seen.add(key);
  }
  return cards;
}

export function assertDistinct(cards: readonly Card[]): void {
  const seen = new Set<string>();
  for (const card of cards) {
    const key = cardKey(card);
    if (seen.has(key)) throw new Error("В руке повторяется карта");
    seen.add(key);
  }
}
