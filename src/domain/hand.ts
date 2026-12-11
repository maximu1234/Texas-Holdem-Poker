import { assertDistinct, type Card, type Rank } from "./card.js";

export type HandCategory =
  | "royal-flush"
  | "straight-flush"
  | "quads"
  | "full-house"
  | "flush"
  | "straight"
  | "trips"
  | "two-pair"
  | "pair"
  | "high-card";

/** Чем больше первое число, тем старше категория. Дальше идут кикеры. */
export interface HandValue {
  category: HandCategory;
  rank: number[];
  cards: Card[];
  nameRu: string;
}

const CATEGORY_CODE: Record<HandCategory, number> = {
  "high-card": 0,
  pair: 1,
  "two-pair": 2,
  trips: 3,
  straight: 4,
  flush: 5,
  "full-house": 6,
  quads: 7,
  "straight-flush": 8,
  "royal-flush": 9,
};

const RANK_RU: Record<Rank, string> = {
  14: "тузы",
  13: "короли",
  12: "дамы",
  11: "валеты",
  10: "десятки",
  9: "девятки",
  8: "восьмёрки",
  7: "семёрки",
  6: "шестёрки",
  5: "пятёрки",
  4: "четвёрки",
  3: "тройки",
  2: "двойки",
};

const RANK_ONE: Record<Rank, string> = {
  14: "туз",
  13: "король",
  12: "дама",
  11: "валет",
  10: "десятка",
  9: "девятка",
  8: "восьмёрка",
  7: "семёрка",
  6: "шестёрка",
  5: "пятёрка",
  4: "четвёрка",
  3: "тройка",
  2: "двойка",
};

function vector(category: HandCategory, parts: number[]): number[] {
  const rank = [CATEGORY_CODE[category], 0, 0, 0, 0, 0];
  parts.forEach((part, index) => {
    rank[index + 1] = part;
  });
  return rank;
}

function byRankDesc(a: Card, b: Card): number {
  return b.rank - a.rank;
}

function rankCounts(cards: readonly Card[]): Map<Rank, number> {
  const counts = new Map<Rank, number>();
  for (const card of cards) counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  return counts;
}

/** Старшая карта стрита. Для колеса A-2-3-4-5 возвращает 5. */
export function straightHigh(ranks: readonly Rank[]): Rank | null {
  const unique = [...new Set(ranks)].sort((a, b) => a - b);
  if (unique.length !== 5) return null;
  const wheel = unique.join(",") === "2,3,4,5,14";
  if (wheel) return 5;
  if (unique[4] - unique[0] === 4) return unique[4];
  return null;
}

function scoreFive(cards: readonly Card[]): HandValue {
  const ordered = [...cards].sort(byRankDesc);
  const counts = rankCounts(ordered);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = ordered.every((card) => card.suit === ordered[0].suit);
  const high = straightHigh(ordered.map((card) => card.rank));

  if (flush && high) {
    const royal = high === 14;
    const category: HandCategory = royal ? "royal-flush" : "straight-flush";
    return {
      category,
      rank: vector(category, [high]),
      cards: ordered,
      nameRu: royal ? "Роял-флеш" : `Стрит-флеш до ${RANK_ONE[high]}`,
    };
  }

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: "quads",
      rank: vector("quads", [quad, kicker]),
      cards: ordered,
      nameRu: `Каре ${RANK_RU[quad]}`,
    };
  }

  if (groups[0][1] === 3 && groups[1]?.[1] === 2) {
    const trips = groups[0][0];
    const pair = groups[1][0];
    return {
      category: "full-house",
      rank: vector("full-house", [trips, pair]),
      cards: ordered,
      nameRu: `Фулл-хаус, ${RANK_RU[trips]} и ${RANK_RU[pair]}`,
    };
  }

  if (flush) {
    const ranks = ordered.map((card) => card.rank);
    return {
      category: "flush",
      rank: vector("flush", ranks),
      cards: ordered,
      nameRu: `Флеш, старшая ${RANK_ONE[ranks[0]]}`,
    };
  }

  if (high) {
    return {
      category: "straight",
      rank: vector("straight", [high]),
      cards: ordered,
      nameRu: `Стрит до ${RANK_ONE[high]}`,
    };
  }

  if (groups[0][1] === 3) {
    const trips = groups[0][0];
    const kickers = groups.slice(1).map(([rank]) => rank);
    return {
      category: "trips",
      rank: vector("trips", [trips, ...kickers]),
      cards: ordered,
      nameRu: `Тройка ${RANK_RU[trips]}`,
    };
  }

  if (groups[0][1] === 2 && groups[1]?.[1] === 2) {
    const highPair = Math.max(groups[0][0], groups[1][0]) as Rank;
    const lowPair = Math.min(groups[0][0], groups[1][0]) as Rank;
    const kicker = groups[2][0];
    return {
      category: "two-pair",
      rank: vector("two-pair", [highPair, lowPair, kicker]),
      cards: ordered,
      nameRu: `Две пары, ${RANK_RU[highPair]} и ${RANK_RU[lowPair]}`,
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map(([rank]) => rank);
    return {
      category: "pair",
      rank: vector("pair", [pair, ...kickers]),
      cards: ordered,
      nameRu: `Пара ${RANK_RU[pair]}`,
    };
  }

  const ranks = ordered.map((card) => card.rank);
  return {
    category: "high-card",
    rank: vector("high-card", ranks),
    cards: ordered,
    nameRu: `Старшая карта, ${RANK_ONE[ranks[0]]}`,
  };
}

function combinationsOfFive(cards: readonly Card[]): Card[][] {
  const out: Card[][] = [];
  const walk = (start: number, picked: Card[]) => {
    if (picked.length === 5) {
      out.push([...picked]);
      return;
    }
    for (let index = start; index < cards.length; index += 1) {
      picked.push(cards[index]);
      walk(index + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  return out;
}

export function compareHands(a: HandValue, b: HandValue): number {
  for (let index = 0; index < a.rank.length; index += 1) {
    const diff = a.rank[index] - b.rank[index];
    if (diff !== 0) return diff;
  }
  return 0;
}

export function evaluate(cards: readonly Card[]): HandValue {
  if (cards.length < 5 || cards.length > 7) {
    throw new Error("Оцениваются только 5, 6 или 7 карт");
  }
  assertDistinct(cards);
  const fives = combinationsOfFive(cards);
  let best = scoreFive(fives[0]);
  for (const five of fives) {
    const scored = scoreFive(five);
    if (compareHands(scored, best) > 0) best = scored;
  }
  return best;
}
