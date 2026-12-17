/**
 * Доводит реальную раздачу Hand и BotSession до хода героя.
 * Колода задаётся обратной перестановкой Фишера–Йетса, без ручной сборки PlayerObservation.
 */
import type { Decision } from "../../src/ai/types.js";
import { parseCards, type Card } from "../../src/domain/card.js";
import { standardDeck } from "../../src/domain/deck.js";
import { seededRandomSource, type RandomSource } from "../../src/domain/random.js";
import { Hand, type PlayerAction } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { BotSession, type SeatRecord } from "../../src/ui/table/bot-session.js";

const FILL: Record<number, [string, string]> = {
  0: ["9c", "8d"],
  1: ["6c", "5d"],
  2: ["4c", "3d"],
  3: ["Qc", "Jd"],
  4: ["Tc", "9d"],
  5: ["8c", "7d"],
};

export function holes(patch: Partial<Record<number, [string, string]>>): Record<number, [string, string]> {
  const dealt: Record<number, [string, string]> = { ...FILL };
  for (const [seat, pair] of Object.entries(patch)) {
    if (pair) dealt[Number(seat)] = pair;
  }
  return dealt;
}

function cardId(card: Card): string {
  return `${card.rank}${card.suit}`;
}

/** Колода после тасовки: первая карта уходит месту слева от баттона. */
export function deckFor(dealt: Record<number, [string, string]>): Card[] {
  const order = [1, 2, 3, 4, 5, 0];
  const front: Card[] = [];
  for (let round = 0; round < 2; round += 1) {
    for (const seat of order) {
      const pair = dealt[seat];
      if (!pair) throw new Error(`нет карт места ${seat}`);
      front.push(parseCards(pair[round]!)[0]!);
    }
  }
  const used = new Set(front.map(cardId));
  const rest = standardDeck().filter((card) => !used.has(cardId(card)));
  return [...front, ...rest];
}

export function riggedRandom(target: Card[]): RandomSource {
  const cards = standardDeck();
  const swaps: number[] = [];
  for (let index = cards.length - 1; index > 0; index -= 1) {
    const wanted = target[index]!;
    const from = cards.findIndex((card) => card.rank === wanted.rank && card.suit === wanted.suit);
    if (from < 0 || from > index) throw new Error(`колода не собирается на ${index}`);
    swaps.push(from);
    const current = cards[index]!;
    cards[index] = cards[from]!;
    cards[from] = current;
  }
  let cursor = 0;
  return {
    nextInt(maxExclusive: number) {
      const next = swaps[cursor];
      if (next == null || next >= maxExclusive) {
        throw new Error(`лишний или неверный nextInt(${maxExclusive}) на шаге ${cursor}`);
      }
      cursor += 1;
      return next;
    },
  };
}

export function seatsWithHero(hero: number): SeatRecord[] {
  return [0, 1, 2, 3, 4, 5].map((id) => ({
    id,
    stack: 200,
    role: id === hero ? "hero" : "bot",
    archetype: id === hero ? null : "nit",
  }));
}

/** Ходы ботов из сценария, в том порядке, в котором их вызовет стол. */
export function scriptedBots(script: readonly PlayerAction[], hero: number): Decision {
  const queue = script.filter((action) => action.seat !== hero);
  return () => {
    const next = queue.shift();
    if (!next) throw new Error("сценарий ботов закончился раньше раздачи");
    if (next.type === "bet" || next.type === "raise") return { type: next.type, to: next.to };
    return { type: next.type };
  };
}

export function reachHand(
  hero: number,
  patch: Partial<Record<number, [string, string]>>,
  script: readonly PlayerAction[],
  heroActionsToPlay = 0,
): PlayerObservation {
  const hand = new Hand({
    stacks: [200, 200, 200, 200, 200, 200],
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    random: riggedRandom(deckFor(holes(patch))),
  });
  let played = 0;
  for (const action of script) {
    if (hand.actor() === hero) {
      if (played >= heroActionsToPlay) break;
      if (action.seat !== hero) throw new Error(`герой ходит, а сценарий ждёт место ${action.seat}`);
      hand.act(action);
      played += 1;
      continue;
    }
    if (hand.actor() !== action.seat) {
      throw new Error(`ждал место ${action.seat}, ходит ${String(hand.actor())}`);
    }
    hand.act(action);
  }
  if (hand.actor() !== hero) {
    throw new Error(`герой ${hero} не получил ход, ходит ${String(hand.actor())}`);
  }
  return observe(hand, hero, { frame: hand.frameCount() - 1 });
}

export function reachSession(
  hero: number,
  patch: Partial<Record<number, [string, string]>>,
  script: readonly PlayerAction[],
  heroActionsToPlay = 0,
): { session: BotSession; observation: PlayerObservation } {
  const heroActs = script.filter((action) => action.seat === hero).slice(0, heroActionsToPlay);
  const session = new BotSession({
    seats: seatsWithHero(hero),
    difficulty: "teaching",
    buttonId: 0,
    smallBlind: 1,
    bigBlind: 2,
    createDeckRandom: () => riggedRandom(deckFor(holes(patch))),
    decisionRandom: seededRandomSource(1),
    decideFn: scriptedBots(script, hero),
    botPauseMs: 0,
  });
  for (const action of heroActs) {
    if (action.type === "bet" || action.type === "raise") {
      session.actHero({ type: action.type, to: action.to });
    } else {
      session.actHero({ type: action.type });
    }
  }
  const error = session.errorMessage();
  if (error) throw new Error(error);
  const observation = session.observationForTrainer();
  if (!observation || session.snapshot().isHeroToAct !== true) {
    throw new Error(`сессия не дошла до хода героя ${hero}`);
  }
  return { session, observation };
}
