import type { Card } from "../domain/card.js";
import type { PlayerObservation } from "../observation/types.js";
import { isLegalSize, quotePreset, type SizeLimits } from "../ui/table/presets.js";
import { flushDraw, isDryHighFlop, madeBand } from "./postflop.js";
import { seatPosition, type SeatPosition } from "./position.js";
import { startingTier, type StartingTier } from "./starting-hand.js";
import type { ArchetypeId, BotAction, DecisionContext, DecisionRandom, Difficulty } from "./types.js";

type Intent =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | { type: "wager"; as: "bet" | "raise" };

const PASSIVE = new Set<ArchetypeId>(["tight-passive", "calling-station"]);

const OPEN_MIN: Record<ArchetypeId, Partial<Record<SeatPosition, number>>> = {
  nit: { EP: 4, MP: 4, CO: 4, BTN: 3, SB: 3, HU_SB: 3 },
  "tight-passive": { EP: 3, MP: 3, CO: 2, BTN: 2, SB: 2, HU_SB: 2 },
  tag: { EP: 3, MP: 3, CO: 2, BTN: 2, SB: 3, HU_SB: 2 },
  "tight-aggressive": { EP: 4, MP: 4, CO: 3, BTN: 3, SB: 4, HU_SB: 3 },
  lag: { EP: 2, MP: 1, CO: 1, BTN: 1, SB: 1, HU_SB: 1 },
  "calling-station": { EP: 2, MP: 1, CO: 1, BTN: 1, SB: 1, HU_SB: 0 },
  maniac: { EP: 1, MP: 1, CO: 0, BTN: 0, SB: 0, HU_SB: 0 },
  balanced: { EP: 3, MP: 3, CO: 2, BTN: 2, SB: 3, HU_SB: 2 },
};

const WIDE = new Set<SeatPosition>(["CO", "BTN", "SB", "BB", "HU_SB", "HU_BB"]);
const TAG_THREE_BET_CALL = new Set<SeatPosition>(["BTN", "BB", "HU_SB", "HU_BB"]);
const LAG_THREE_BET_CALL = new Set<SeatPosition>(["BTN", "SB", "BB", "HU_SB", "HU_BB"]);
const LAG_RAISE_CALL = new Set<SeatPosition>(["BTN", "BB", "HU_SB", "HU_BB"]);
const LATE_BLUFF = new Set<SeatPosition>(["BTN", "HU_SB"]);

const ALL_IN = -1;

function holePair(view: PlayerObservation): [Card, Card] {
  if (view.holeCards.length !== 2) throw new Error("Нужны две карманные карты");
  return [view.holeCards[0], view.holeCards[1]];
}

function pocketRank(hole: readonly [Card, Card]): number | null {
  return hole[0].rank === hole[1].rank ? hole[0].rank : null;
}

function isExactPocket(hole: readonly [Card, Card], rank: number): boolean {
  return pocketRank(hole) === rank;
}

function isSuited(hole: readonly [Card, Card]): boolean {
  return hole[0].suit === hole[1].suit;
}

function aggressionCount(view: PlayerObservation): number {
  return view.actions.filter((entry) => {
    if (entry.street !== view.street) return false;
    return entry.action.type === "bet" || entry.action.type === "raise";
  }).length;
}

function mix(
  random: DecisionRandom,
  percent: number,
  taken: Intent,
  missed: Intent,
): Intent {
  if (percent <= 0) return missed;
  if (percent >= 100) return taken;
  return random.nextInt(100) < percent ? taken : missed;
}

function wager(as: "bet" | "raise"): Intent {
  return { type: "wager", as };
}

const FOLD: Intent = { type: "fold" };
const CHECK: Intent = { type: "check" };
const CALL: Intent = { type: "call" };

function hasType(view: PlayerObservation, type: BotAction["type"]): boolean {
  return view.legalActions.some((action) => action.type === type);
}

function visiblePot(view: PlayerObservation): number {
  return view.pot + view.seats.reduce((sum, seat) => sum + seat.streetBet, 0);
}

function limitsOf(view: PlayerObservation, kind: "bet" | "raise"): SizeLimits | null {
  const action = view.legalActions.find((item) => item.type === kind);
  const seat = view.seats.find((item) => item.seat === view.seat);
  if (!action || (action.type !== "bet" && action.type !== "raise") || !seat) return null;
  return {
    kind,
    minTo: action.minTo,
    maxTo: action.maxTo,
    toCall: view.toCall,
    streetBet: seat.streetBet,
  };
}

function sizePercents(archetype: ArchetypeId, asBet: boolean, dry: boolean): number[] {
  switch (archetype) {
    case "nit":
    case "tight-aggressive":
    case "maniac":
      return [100, ALL_IN];
    case "tight-passive":
    case "calling-station":
      return [33, 66, 100, ALL_IN];
    case "tag":
    case "lag":
      return [66, 100, 33, ALL_IN];
    case "balanced": {
      const first = asBet && dry ? 33 : 66;
      return [first, 100, first === 33 ? 66 : 33, ALL_IN];
    }
  }
}

function pickTo(view: PlayerObservation, kind: "bet" | "raise", percents: readonly number[]): number | null {
  const limits = limitsOf(view, kind);
  if (!limits) return null;
  const visible = visiblePot(view);
  for (const percent of percents) {
    if (percent === ALL_IN) {
      const chips = limits.maxTo - limits.streetBet;
      if (isLegalSize(limits, limits.maxTo, chips)) return limits.maxTo;
      continue;
    }
    const quote = quotePreset(percent, visible, limits);
    if (quote.legal) return quote.to;
  }
  return null;
}

function resolve(
  view: PlayerObservation,
  intent: Intent,
  archetype: ArchetypeId,
  dry: boolean,
  orFold = false,
): BotAction {
  if (intent.type === "fold") return { type: "fold" };
  if (intent.type === "check") return hasType(view, "check") ? { type: "check" } : { type: "fold" };
  if (intent.type === "call") {
    if (hasType(view, "call")) return { type: "call" };
    if (hasType(view, "check")) return { type: "check" };
    return { type: "fold" };
  }
  const kind = hasType(view, "raise") ? "raise" : hasType(view, "bet") ? "bet" : null;
  if (kind) {
    const to = pickTo(view, kind, sizePercents(archetype, intent.as === "bet", dry));
    if (to !== null) return { type: kind, to };
  }
  if (orFold) return { type: "fold" };
  if (hasType(view, "call")) return { type: "call" };
  if (hasType(view, "check")) return { type: "check" };
  return { type: "fold" };
}

function isAceKing(hole: readonly [Card, Card]): boolean {
  const high = Math.max(hole[0].rank, hole[1].rank);
  const low = Math.min(hole[0].rank, hole[1].rank);
  return high === 14 && low === 13;
}

function balancedOpenPercent(difficulty: Difficulty, position: SeatPosition): number {
  if (difficulty === "high") return 25;
  if (difficulty === "teaching" && position === "BTN") return 100;
  return 50;
}

function balancedThreeBetPercent(difficulty: Difficulty): number {
  if (difficulty === "high") return 15;
  if (difficulty === "medium") return 30;
  return 0;
}

function balancedStabPercent(difficulty: Difficulty): number {
  return difficulty === "high" ? 25 : 50;
}

function balancedBluffRaisePercent(difficulty: Difficulty): number {
  if (difficulty === "high") return 15;
  if (difficulty === "medium") return 30;
  return 0;
}

function loosenedOpen(
  difficulty: Difficulty,
  archetype: ArchetypeId,
  tier: StartingTier,
  position: SeatPosition,
  random: DecisionRandom,
): Intent | null {
  if (difficulty === "high") return null;
  if (archetype === "tag" && tier === 2 && (position === "MP" || (difficulty === "teaching" && position === "EP"))) {
    return wager("raise");
  }
  if (archetype === "tight-aggressive") {
    if (position === "CO" && tier === 2) return wager("raise");
    if (difficulty === "teaching" && position === "SB" && tier === 3) return wager("raise");
  }
  if (archetype === "lag" && position === "BTN" && tier === 0) {
    return mix(random, difficulty === "teaching" ? 100 : 50, wager("raise"), FOLD);
  }
  if (archetype === "maniac" && position === "EP" && tier === 0) return wager("raise");
  return null;
}

function assertLegal(view: PlayerObservation, action: BotAction): BotAction {
  const legal = view.legalActions.find((item) => item.type === action.type);
  if (!legal) throw new Error("Действие вне списка законных");
  if (action.type !== "bet" && action.type !== "raise") return action;
  if (legal.type !== action.type) throw new Error("Действие вне списка законных");
  if (!Number.isInteger(action.to) || action.to < legal.minTo || action.to > legal.maxTo) {
    throw new Error("Размер вне границ законного действия");
  }
  return action;
}

function blindOption(archetype: ArchetypeId, tier: StartingTier, position: SeatPosition): Intent {
  switch (archetype) {
    case "nit":
    case "tight-aggressive":
      return tier === 4 ? wager("bet") : CHECK;
    case "tight-passive":
      return tier === 4 ? wager("bet") : CHECK;
    case "tag":
    case "balanced":
      return tier >= 3 ? wager("bet") : CHECK;
    case "lag":
      return tier >= (position === "HU_BB" ? 1 : 2) ? wager("bet") : CHECK;
    case "calling-station":
      return CHECK;
    case "maniac":
      return wager("bet");
  }
}

function unopened(
  archetype: ArchetypeId,
  tier: StartingTier,
  position: SeatPosition,
  toCall: number,
  random: DecisionRandom,
  difficulty: Difficulty,
  hole: readonly [Card, Card],
): Intent {
  if (toCall === 0) {
    if (position === "BB" || position === "HU_BB") return blindOption(archetype, tier, position);
    return CHECK;
  }
  if (difficulty === "teaching" && archetype === "nit" && position === "EP" && isAceKing(hole)) return FOLD;
  if (archetype === "balanced" && tier === 1 && LATE_BLUFF.has(position)) {
    return mix(random, balancedOpenPercent(difficulty, position), wager("raise"), FOLD);
  }
  const loosened = loosenedOpen(difficulty, archetype, tier, position, random);
  if (loosened) return loosened;
  const minimum = OPEN_MIN[archetype][position];
  if (minimum === undefined || tier < minimum) return FOLD;
  return PASSIVE.has(archetype) ? CALL : wager("raise");
}

function facingOpen(
  archetype: ArchetypeId,
  tier: StartingTier,
  position: SeatPosition,
  hole: readonly [Card, Card],
  random: DecisionRandom,
  difficulty: Difficulty,
): Intent {
  switch (archetype) {
    case "nit":
      if (isExactPocket(hole, 14) || isExactPocket(hole, 13)) return wager("raise");
      if (tier === 4) return CALL;
      if (difficulty !== "high" && tier === 3 && position === "BTN") return CALL;
      return FOLD;
    case "tight-passive":
      if (tier >= 2) return CALL;
      if (tier === 1 && difficulty === "medium" && position === "BTN") return CALL;
      if (tier === 1 && difficulty === "teaching" && position !== "EP") return CALL;
      return FOLD;
    case "tag":
      if (tier === 4) return wager("raise");
      return tier === 3 && WIDE.has(position) ? CALL : FOLD;
    case "tight-aggressive":
      return tier >= 3 ? wager("raise") : FOLD;
    case "lag":
      if (tier >= 3) return wager("raise");
      if (tier === 1 && isSuited(hole) && LATE_BLUFF.has(position)) {
        return mix(random, 20, wager("raise"), CALL);
      }
      return tier === 2 && WIDE.has(position) ? CALL : FOLD;
    case "calling-station":
      if (tier >= 1) return CALL;
      if (tier === 0 && difficulty === "teaching") return CALL;
      if (tier === 0 && difficulty === "medium" && position === "BTN") return CALL;
      return FOLD;
    case "maniac":
      if (tier === 0 && (position === "EP" || position === "MP")) return FOLD;
      return wager("raise");
    case "balanced":
      if (tier === 4) return wager("raise");
      if (tier === 1 && isSuited(hole) && LATE_BLUFF.has(position)) {
        return mix(random, balancedThreeBetPercent(difficulty), wager("raise"), FOLD);
      }
      return tier === 3 ? CALL : FOLD;
  }
}

function facingThreeBet(
  archetype: ArchetypeId,
  tier: StartingTier,
  position: SeatPosition,
  hole: readonly [Card, Card],
): Intent {
  switch (archetype) {
    case "nit":
      if (isExactPocket(hole, 14) || isExactPocket(hole, 13)) return wager("raise");
      return isExactPocket(hole, 12) ? CALL : FOLD;
    case "tight-passive":
      return tier >= 3 ? CALL : FOLD;
    case "tag":
      if (tier === 4) return wager("raise");
      return tier === 3 && TAG_THREE_BET_CALL.has(position) ? CALL : FOLD;
    case "tight-aggressive":
      return tier === 4 ? wager("raise") : FOLD;
    case "lag":
      if (tier === 4) return wager("raise");
      return tier === 3 && LAG_THREE_BET_CALL.has(position) ? CALL : FOLD;
    case "calling-station":
      return tier >= 2 ? CALL : FOLD;
    case "maniac":
      return tier >= 1 ? wager("raise") : FOLD;
    case "balanced":
      if (isExactPocket(hole, 14) || isExactPocket(hole, 13)) return wager("raise");
      if (tier === 4) return CALL;
      return tier === 3 && TAG_THREE_BET_CALL.has(position) ? CALL : FOLD;
  }
}

function facingFourBet(
  archetype: ArchetypeId,
  tier: StartingTier,
  hole: readonly [Card, Card],
  difficulty: Difficulty,
  raiseLegal: boolean,
): Intent {
  switch (archetype) {
    case "nit":
      return isExactPocket(hole, 14) ? CALL : FOLD;
    case "tight-passive":
      return tier === 4 ? CALL : FOLD;
    case "tag":
      if (isExactPocket(hole, 14)) return wager("raise");
      return isExactPocket(hole, 13) || isExactPocket(hole, 12) ? CALL : FOLD;
    case "tight-aggressive":
      if (isExactPocket(hole, 14) || isExactPocket(hole, 13)) return wager("raise");
      return isExactPocket(hole, 12) ? CALL : FOLD;
    case "lag":
      if (isExactPocket(hole, 14)) return wager("raise");
      return tier === 4 ? CALL : FOLD;
    case "calling-station":
      return tier >= 3 ? CALL : FOLD;
    case "maniac":
      if (tier >= 2) return wager("raise");
      if (difficulty === "teaching" && tier === 0 && raiseLegal) return wager("raise");
      return FOLD;
    case "balanced":
      if (isExactPocket(hole, 14)) return wager("raise");
      return isExactPocket(hole, 13) ? CALL : FOLD;
  }
}

function preflopIntent(
  view: PlayerObservation,
  archetype: ArchetypeId,
  random: DecisionRandom,
  difficulty: Difficulty,
): Intent {
  const hole = holePair(view);
  const tier = startingTier(hole);
  const position = seatPosition(view);
  const count = aggressionCount(view);
  if (count === 0) return unopened(archetype, tier, position, view.toCall, random, difficulty, hole);
  if (count === 1) return facingOpen(archetype, tier, position, hole, random, difficulty);
  if (count === 2) return facingThreeBet(archetype, tier, position, hole);
  return facingFourBet(archetype, tier, hole, difficulty, hasType(view, "raise"));
}

function betsFromBandTwo(archetype: ArchetypeId): boolean {
  return archetype === "lag" || archetype === "maniac";
}

function noBet(
  archetype: ArchetypeId,
  band: number,
  position: SeatPosition,
  random: DecisionRandom,
  difficulty: Difficulty,
): Intent {
  switch (archetype) {
    case "nit":
    case "tight-passive":
    case "tight-aggressive":
      return band >= (archetype === "tight-aggressive" ? 3 : 4) ? wager("bet") : CHECK;
    case "tag":
      return band >= 3 ? wager("bet") : CHECK;
    case "lag":
      if (band >= 2 || (band === 1 && LATE_BLUFF.has(position))) return wager("bet");
      return CHECK;
    case "calling-station":
      return CHECK;
    case "maniac":
      return band >= 1 ? wager("bet") : CHECK;
    case "balanced":
      if (band >= 3) return wager("bet");
      if (band === 1 && LATE_BLUFF.has(position)) {
        return mix(random, balancedStabPercent(difficulty), wager("bet"), CHECK);
      }
      return CHECK;
  }
}

function facingBet(
  archetype: ArchetypeId,
  made: number,
  callAt: number,
  position: SeatPosition,
  raiseLegal: boolean,
  random: DecisionRandom,
  difficulty: Difficulty,
): Intent {
  switch (archetype) {
    case "nit":
      return callAt >= 4 ? CALL : FOLD;
    case "tight-passive":
      return callAt >= 2 ? CALL : FOLD;
    case "tag":
      if (made >= 4) return wager("raise");
      return callAt >= 3 ? CALL : FOLD;
    case "tight-aggressive":
      return made >= 3 ? wager("raise") : FOLD;
    case "lag":
      if (made >= 3 || (made === 1 && LATE_BLUFF.has(position))) return wager("raise");
      return callAt >= 2 ? CALL : FOLD;
    case "calling-station":
      return callAt >= 1 ? CALL : FOLD;
    case "maniac":
      if (made >= 1) return wager("raise");
      return !raiseLegal && callAt >= 1 ? CALL : FOLD;
    case "balanced":
      if (made >= 4) return wager("raise");
      if (made === 1 && LATE_BLUFF.has(position)) {
        return mix(random, balancedBluffRaisePercent(difficulty), wager("raise"), FOLD);
      }
      return callAt >= 3 ? CALL : FOLD;
  }
}

function facingRaise(
  archetype: ArchetypeId,
  made: number,
  callAt: number,
  position: SeatPosition,
  raiseLegal: boolean,
): Intent {
  switch (archetype) {
    case "nit":
      return callAt >= 4 ? CALL : FOLD;
    case "tight-passive":
      return callAt >= 3 ? CALL : FOLD;
    case "tag":
    case "tight-aggressive":
      return made >= 4 ? wager("raise") : FOLD;
    case "lag":
      if (made >= 4) return wager("raise");
      return callAt >= 3 && LAG_RAISE_CALL.has(position) ? CALL : FOLD;
    case "calling-station":
      return callAt >= 2 ? CALL : FOLD;
    case "maniac":
      if (made >= 2) return wager("raise");
      return !raiseLegal && callAt >= 2 ? CALL : FOLD;
    case "balanced":
      if (made >= 5) return wager("raise");
      return callAt >= 4 ? CALL : FOLD;
  }
}

function postflopIntent(
  view: PlayerObservation,
  archetype: ArchetypeId,
  random: DecisionRandom,
  difficulty: Difficulty,
): Intent {
  const hole = holePair(view);
  const made = madeBand(hole, view.board);
  const flush = flushDraw(hole, view.board);
  const position = seatPosition(view);
  const forCall = flush ? Math.max(made, 2) : made;
  const forBet = flush && betsFromBandTwo(archetype) ? Math.max(made, 2) : made;
  const count = aggressionCount(view);
  const raiseLegal = hasType(view, "raise");
  if (count === 0 && view.toCall === 0) return noBet(archetype, forBet, position, random, difficulty);
  if (count >= 2) return facingRaise(archetype, made, forCall, position, raiseLegal);
  return facingBet(archetype, made, forCall, position, raiseLegal, random, difficulty);
}

function teachingManiacFourBetFold(view: PlayerObservation, context: DecisionContext): boolean {
  if (context.difficulty !== "teaching" || context.archetype !== "maniac") return false;
  if (view.street !== "preflop" || aggressionCount(view) < 3) return false;
  return startingTier(holePair(view)) === 0;
}

/**
 * Решение бота. Высокая таблица — основа, средняя и учебная меняют только клетки раздела 11.
 * Читает наблюдение и контекст. Число живых соперников порог не меняет.
 */
export function decide(view: PlayerObservation, context: DecisionContext): BotAction {
  if (view.kind !== "player-observation") {
    throw new Error("Решение бота принимается только по PlayerObservation");
  }
  if (!hasType(view, "fold")) throw new Error("В списке нет фолда");
  if (view.street === "preflop" && view.board.length !== 0) {
    throw new Error("На префлопе борд пуст");
  }
  if (view.street !== "preflop" && (view.board.length < 3 || view.board.length > 5)) {
    throw new Error("На постфлопе борд состоит из 3, 4 или 5 карт");
  }
  const dry = isDryHighFlop(view.board);
  const intent =
    view.street === "preflop"
      ? preflopIntent(view, context.archetype, context.random, context.difficulty)
      : postflopIntent(view, context.archetype, context.random, context.difficulty);
  const orFold = teachingManiacFourBetFold(view, context);
  return assertLegal(view, resolve(view, intent, context.archetype, dry, orFold));
}
