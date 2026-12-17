import { startingTier } from "../ai/starting-hand.js";
import { flushDraw, madeBand } from "../ai/postflop.js";
import type { Card } from "../domain/card.js";
import { improvingOuts } from "../math/outs.js";
import { potOdds } from "../math/odds.js";
import { chipsInPlay } from "../observation/observe.js";
import type { PlayerObservation } from "../observation/types.js";
import type { FactSnapshot, OutsFact, PotOddsFact } from "./types.js";

function asHole(cards: readonly Card[]): readonly [Card, Card] | null {
  if (cards.length !== 2) return null;
  return [cards[0], cards[1]];
}

function potOddsFact(pot: number, toCall: number): PotOddsFact | null {
  if (toCall <= 0) return null;
  const odds = potOdds(pot, toCall);
  return {
    pot: odds.pot,
    toCall: odds.toCall,
    requiredEquity: odds.requiredEquity,
    ratioPot: odds.ratio.pot,
    ratioCall: odds.ratio.call,
  };
}

function outsFact(hero: readonly Card[], board: readonly Card[]): OutsFact | null {
  if (board.length !== 3 && board.length !== 4) return null;
  if (hero.length !== 2) return null;
  const result = improvingOuts(hero, board);
  return {
    outs: result.outs,
    unseen: result.unseen,
    nextCard: result.nextCard,
    twoCards: result.twoCards,
    method: "exact",
  };
}

/**
 * Оценка силы только по своим картам и открытому борду.
 * Не использует чужие карты и не обещает эквити против диапазона.
 */
function strengthEstimate(
  view: PlayerObservation,
  outs: OutsFact | null,
): FactSnapshot["strengthEstimate"] {
  const hole = asHole(view.holeCards);
  if (!hole) return { value: 0.5, method: "unavailable" };

  if (view.board.length === 0) {
    const tier = startingTier(hole);
    const value = [0.32, 0.4, 0.5, 0.6, 0.72][tier] ?? 0.45;
    return { value, method: "starting-tier" };
  }

  const band = madeBand(hole, view.board);
  let value = [0.28, 0.38, 0.48, 0.58, 0.72, 0.85][band] ?? 0.4;
  if (outs && outs.outs >= 8) value = Math.min(0.9, value + 0.12);
  else if (outs && outs.outs >= 4) value = Math.min(0.85, value + 0.06);
  if (flushDraw(hole, view.board) && band <= 1) value = Math.max(value, 0.42);
  return { value, method: "made-band-outs" };
}

/** Факты для совета: только observation + math/ai-эвристики по своим картам. */
export function buildFacts(view: PlayerObservation): FactSnapshot {
  if (view.kind !== "player-observation") {
    throw new Error("Факты строятся только из PlayerObservation");
  }
  const heroSeat = view.seats.find((seat) => seat.seat === view.seat);
  const pot = chipsInPlay(view);
  const odds = potOddsFact(pot, view.toCall);
  const outs = outsFact(view.holeCards, view.board);
  return {
    kind: "fact-snapshot",
    street: view.street,
    phase: view.phase,
    pot,
    toCall: view.toCall,
    activeCount: view.activeCount,
    holeCardCount: view.holeCards.length,
    boardCount: view.board.length,
    seatsFromButton: heroSeat?.seatsFromButton ?? null,
    legal: view.legalActions,
    potOdds: odds,
    improvingOuts: outs,
    strengthEstimate: strengthEstimate(view, outs),
  };
}
