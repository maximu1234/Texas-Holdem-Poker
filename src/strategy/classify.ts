import type { ObservedLogEntry, PlayerObservation } from "../observation/types.js";
import { canonicalHuActionHistory, canonicalHuStackOrder } from "./canonical.js";
import { PILOT_RAKE_MODEL_ID, PILOT_SIZING_SET_ID, PILOT_STACK_BUCKET } from "./postflop-library/pilot.js";
import { applyPostflopLibrary, type PostflopLibrary } from "./postflop.js";
import { normalizePosition } from "./position.js";
import type {
  PermittedDecisionConfig,
  PostflopLine,
  PotType,
  PreflopLine,
  SpotKey,
} from "./types.js";

function streetActions(view: PlayerObservation): ObservedLogEntry[] {
  return view.actions.filter((a) => a.street === view.street);
}

function aggressionCount(view: PlayerObservation): number {
  return streetActions(view).filter(
    (e) => e.action.type === "bet" || e.action.type === "raise",
  ).length;
}

function limpCount(view: PlayerObservation): number {
  if (view.street !== "preflop") return 0;
  return streetActions(view).filter((e) => {
    if (e.action.type !== "call") return false;
    // Limp ≈ voluntary call into unopened pot (no prior aggression on street).
    return true;
  }).length;
}

function preflopAggressionsBeforeHero(view: PlayerObservation): number {
  return aggressionCount(view);
}

function isHeroBb(view: PlayerObservation): boolean {
  const seat = view.seats.find((s) => s.seat === view.seat);
  return Boolean(seat?.isBigBlind);
}

function hasCheckAvailable(view: PlayerObservation): boolean {
  return view.legalActions.some((a) => a.type === "check");
}

const SHELF_OPEN_BB = 2.5;
const SHELF_THREE_BET_BB = 10;
const SHELF_FOUR_BET_BB = 40;

function exactBb(to: number, bigBlind: number, sizeBb: number): boolean {
  return Number.isFinite(to) && Number.isFinite(bigBlind) && bigBlind > 0 && to === sizeBb * bigBlind;
}

function seatPosition(view: PlayerObservation, seat: number): string | null {
  const found = view.seats.find((item) => item.seat === seat);
  if (!found) return null;
  const named = normalizePosition("hu-cash", found.seatsFromButton, 2);
  return named.ambiguous ? null : named.position;
}

/**
 * Exact preflop node of hu-cash-preflop-shelf1.
 * The key matches the published node. Any other price or sequence returns null.
 */
export function matchHuPreflopShelf(view: PlayerObservation): string | null {
  if (view.street !== "preflop" || view.seats.length !== 2 || view.bigBlind <= 0) return null;
  if (view.actor !== view.seat) return null;
  const hero = seatPosition(view, view.seat);
  if (!hero) return null;
  const pre = view.actions.filter((entry) => entry.street === "preflop");
  const raiseTo = (entry: ObservedLogEntry, sizeBb: number) =>
    (entry.action.type === "raise" || entry.action.type === "bet") &&
    exactBb(entry.action.to, view.bigBlind, sizeBb);

  if (pre.length === 0) {
    if (hero !== "HU_BTN" || view.toCall <= 0 || view.activeCount !== 2) return null;
    return "hu-preflop:unopened:HU_BTN";
  }
  if (
    pre.length === 1 &&
    raiseTo(pre[0]!, SHELF_OPEN_BB) &&
    seatPosition(view, pre[0]!.seat) === "HU_BTN" &&
    hero === "HU_BB"
  ) {
    return "hu-preflop:facing-open:HU_BB";
  }
  if (
    pre.length === 2 &&
    raiseTo(pre[0]!, SHELF_OPEN_BB) &&
    seatPosition(view, pre[0]!.seat) === "HU_BTN" &&
    raiseTo(pre[1]!, SHELF_THREE_BET_BB) &&
    seatPosition(view, pre[1]!.seat) === "HU_BB" &&
    hero === "HU_BTN"
  ) {
    return "hu-preflop:facing-3bet:HU_BTN";
  }
  if (
    pre.length === 3 &&
    raiseTo(pre[0]!, SHELF_OPEN_BB) &&
    seatPosition(view, pre[0]!.seat) === "HU_BTN" &&
    raiseTo(pre[1]!, SHELF_THREE_BET_BB) &&
    seatPosition(view, pre[1]!.seat) === "HU_BB" &&
    raiseTo(pre[2]!, SHELF_FOUR_BET_BB) &&
    seatPosition(view, pre[2]!.seat) === "HU_BTN" &&
    hero === "HU_BB"
  ) {
    return "hu-preflop:facing-4bet-plus:HU_BB";
  }
  return null;
}

/**
 * Preflop line classification from observation only — does not call decide().
 */
export function classifyPreflopLine(view: PlayerObservation): PreflopLine {
  if (view.street !== "preflop") return "other-preflop";

  const aggro = preflopAggressionsBeforeHero(view);
  const limps = limpCount(view);
  const checkOk = hasCheckAvailable(view);
  const toCall = view.toCall;

  // BB option: hero is BB, can check (nobody raised), limps may exist.
  if (isHeroBb(view) && checkOk && aggro === 0) {
    return "bb-option";
  }

  if (aggro === 0 && limps === 0 && toCall > 0) {
    // Facing blinds only — unopened (must not be treated as facing-open chart).
    return "unopened";
  }

  if (aggro === 0 && limps > 0) {
    return "limped";
  }

  if (aggro === 0 && toCall === 0) {
    return "unopened";
  }

  // Squeeze: ≥1 open + ≥1 caller behind open, hero faces the open with callers.
  if (aggro === 1) {
    const callersAfterOpen = countCallersAfterFirstAggression(view);
    if (callersAfterOpen >= 1 && view.legalActions.some((a) => a.type === "raise")) {
      return "squeeze";
    }
    return "facing-open";
  }

  if (aggro === 2) return "facing-3bet";
  if (aggro >= 3) return "facing-4bet-plus";

  return "other-preflop";
}

function countCallersAfterFirstAggression(view: PlayerObservation): number {
  const acts = streetActions(view);
  let seenAggro = false;
  let callers = 0;
  for (const e of acts) {
    if (e.action.type === "bet" || e.action.type === "raise") {
      if (!seenAggro) {
        seenAggro = true;
        continue;
      }
      break;
    }
    if (seenAggro && e.action.type === "call") callers += 1;
  }
  return callers;
}

function derivePotType(view: PlayerObservation): Exclude<PotType, "unopened"> {
  const pre = view.actions.filter((a) => a.street === "preflop");
  const raises = pre.filter((e) => e.action.type === "bet" || e.action.type === "raise").length;
  const limps = pre.filter((e) => e.action.type === "call").length;
  const multi = view.activeCount > 2;

  if (multi) return "multiway";
  if (raises >= 3) return "4bet-pot";
  if (raises === 2) return "3bet-pot";
  if (raises === 1) return "srp";
  if (limps > 0) return "limped";
  return "other";
}

function lastAggressorSeat(view: PlayerObservation, street: PlayerObservation["street"]): number | null {
  const acts = view.actions.filter(
    (a) => a.street === street && (a.action.type === "bet" || a.action.type === "raise"),
  );
  if (acts.length === 0) return null;
  return acts[acts.length - 1]!.seat;
}

function preflopAggressorSeat(view: PlayerObservation): number | null {
  return lastAggressorSeat(view, "preflop");
}

function heroIpOop(
  view: PlayerObservation,
): { heroIsIp: boolean | null; heroIsOop: boolean | null } {
  const active = view.seats.filter((s) => !s.folded);
  if (active.length !== 2) return { heroIsIp: null, heroIsOop: null };
  const hero = active.find((s) => s.seat === view.seat);
  const villain = active.find((s) => s.seat !== view.seat);
  if (!hero || !villain) return { heroIsIp: null, heroIsOop: null };
  // Postflop IP ≈ acts later = higher seatsFromButton among remaining? In our engine,
  // postflop order starts from SB; button acts last → seatsFromButton 0 is IP in HU.
  const heroIp = hero.seatsFromButton < villain.seatsFromButton;
  return { heroIsIp: heroIp, heroIsOop: !heroIp };
}

/**
 * Structural PostflopLine. lineTag stays empty until applyPostflopLibrary
 * matches a tag declared by a dataset coverage map.
 */
export function buildPostflopLine(view: PlayerObservation): PostflopLine {
  const potType = derivePotType(view);
  const preAgg = preflopAggressorSeat(view);
  const streetAgg = lastAggressorSeat(view, view.street);
  const { heroIsIp, heroIsOop } = heroIpOop(view);
  const hasInitiative = preAgg !== null && preAgg === view.seat;
  return {
    potType,
    lineTag: "",
    preflopAggressorSeat: preAgg,
    streetAggressorSeat: streetAgg,
    hasInitiative,
    heroIsIp,
    heroIsOop,
    isMultiway: view.activeCount > 2,
  };
}

export function serializeActionHistory(view: PlayerObservation): string {
  return view.actions
    .map((e) => {
      const a = e.action;
      const detail =
        a.type === "bet" || a.type === "raise"
          ? `${a.type}:${a.to}`
          : a.type;
      return `${e.street}@${e.seat}:${detail}`;
    })
    .join("|");
}

/**
 * Preflop depth is the chips still in the hand: the remaining stack plus the
 * current street bet. A 100bb buy-in therefore stays 100bb after blinds and
 * raises. Postflop depth stays the chips behind, because earlier streets have
 * already left the stack.
 */
function buyInBb(view: PlayerObservation): number | null {
  if (view.bigBlind <= 0) return null;
  const buyIns = view.seats.map((seat) => (seat.stack + seat.contributed) / view.bigBlind);
  if (buyIns.length === 0 || buyIns.some((value) => Math.abs(value - 100) > 1e-9)) return null;
  return 100;
}

function stacksBb(view: PlayerObservation): number[] {
  return view.seats.map((seat) => seatDepthBb(view, seat));
}

function seatDepthBb(view: PlayerObservation, seat: { stack: number; streetBet: number }): number {
  const bb = view.bigBlind > 0 ? view.bigBlind : 1;
  const chips = view.street === "preflop" ? seat.stack + seat.streetBet : seat.stack;
  return chips / bb;
}

function effectiveStack(
  view: PlayerObservation,
  format: SpotKey["format"],
): Pick<SpotKey, "effectiveStackBb" | "effectiveStackMethod"> {
  const heroSeat = view.seats.find((s) => s.seat === view.seat);
  const hero = heroSeat ? seatDepthBb(view, heroSeat) : undefined;
  if (hero == null || !Number.isFinite(hero)) {
    return { effectiveStackBb: null, effectiveStackMethod: "unknown" };
  }
  if (format === "hu-cash" || view.activeCount === 2) {
    const other = view.seats.find((s) => !s.folded && s.seat !== view.seat);
    if (!other) return { effectiveStackBb: hero, effectiveStackMethod: "hu-min" };
    return { effectiveStackBb: Math.min(hero, seatDepthBb(view, other)), effectiveStackMethod: "hu-min" };
  }
  const actives = view.seats.filter((s) => !s.folded && s.seat !== view.seat);
  if (actives.length === 0) {
    return { effectiveStackBb: hero, effectiveStackMethod: "mw-hero-vs-active-min" };
  }
  const minVill = Math.min(...actives.map((s) => seatDepthBb(view, s)));
  return {
    effectiveStackBb: Math.min(hero, minVill),
    effectiveStackMethod: "mw-hero-vs-active-min",
  };
}

export function classifySpotKey(
  view: PlayerObservation,
  config: PermittedDecisionConfig,
  library: PostflopLibrary | null = null,
): SpotKey {
  if (view.kind !== "player-observation") {
    throw new Error("classifySpotKey принимает только PlayerObservation");
  }

  const unknownFlags: string[] = [];
  const participants = view.seats.length;
  const heroSeat = view.seats.find((s) => s.seat === view.seat);
  const pos = normalizePosition(
    config.format,
    heroSeat?.seatsFromButton ?? -1,
    participants,
  );
  if (pos.ambiguous) unknownFlags.push("position-ambiguous");

  let line: SpotKey["line"] =
    view.street === "preflop" ? classifyPreflopLine(view) : buildPostflopLine(view);
  let boardKey: string | undefined;
  if (view.street !== "preflop" && library && isPostflopLine(line)) {
    const applied = applyPostflopLibrary(view, line, library);
    line = applied.line;
    boardKey = applied.boardKey;
    unknownFlags.push(...applied.unknownFlags);
  }

  const eff = effectiveStack(view, config.format);
  const huPostflop = config.format === "hu-cash" && view.street !== "preflop";
  const shelfPreflop = config.format === "hu-cash" && view.street === "preflop" ? matchHuPreflopShelf(view) : null;
  if (config.format === "hu-cash" && view.street === "preflop" && !shelfPreflop) {
    unknownFlags.push("hu-preflop-price-unconfirmed");
  }
  const canonicalHistory = huPostflop ? canonicalHuActionHistory(view) : null;
  const canonicalStacks = huPostflop
    ? canonicalHuStackOrder(view, (seat) => seatDepthBb(view, seat))
    : null;
  if (huPostflop && canonicalHistory == null && !unknownFlags.includes("position-ambiguous")) {
    unknownFlags.push("position-ambiguous");
  }
  if (huPostflop && view.board.length < (view.street === "flop" ? 3 : view.street === "turn" ? 4 : 5)) {
    unknownFlags.push("board-incomplete");
  }

  if (config.format.endsWith("-mtt") && config.objective === "chip-ev") {
    // Allowed; ante may still be unknown.
  }
  if (view.bigBlind <= 0) unknownFlags.push("big-blind-unknown");

  const pilotTree = huPostflop && buyInBb(view) === 100;

  return {
    format: config.format,
    objective: config.objective,
    street: view.street,
    heroPosition: pos.position,
    participants,
    activeCount: view.activeCount,
    line,
    stacksBb: canonicalStacks ?? stacksBb(view),
    effectiveStackBb: eff.effectiveStackBb,
    effectiveStackMethod: eff.effectiveStackMethod,
    actionHistoryKey: shelfPreflop ?? canonicalHistory ?? serializeActionHistory(view),
    ...(pilotTree
      ? { stackBucket: PILOT_STACK_BUCKET, sizingSetId: PILOT_SIZING_SET_ID, rakeModelId: PILOT_RAKE_MODEL_ID }
      : { rakeModelId: config.rakeModelId ?? null }),
    anteBb:
      view.ante != null && view.bigBlind > 0 ? view.ante / view.bigBlind : null,
    tournamentContextId: config.tournamentContextId ?? null,
    boardKey,
    board:
      view.street === "preflop"
        ? undefined
        : view.board.map((c) => `${c.rank}${c.suit}`),
    unknownFlags,
  };
}

export function isPostflopLine(line: SpotKey["line"]): line is PostflopLine {
  return typeof line === "object" && line !== null && "potType" in line;
}

export function isPreflopLine(line: SpotKey["line"]): line is PreflopLine {
  return typeof line === "string";
}
