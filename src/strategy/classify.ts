import type { ObservedLogEntry, PlayerObservation } from "../observation/types.js";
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

  if (config.format.endsWith("-mtt") && config.objective === "chip-ev") {
    // Allowed; ante may still be unknown.
  }
  if (view.bigBlind <= 0) unknownFlags.push("big-blind-unknown");

  return {
    format: config.format,
    objective: config.objective,
    street: view.street,
    heroPosition: pos.position,
    participants,
    activeCount: view.activeCount,
    line,
    stacksBb: stacksBb(view),
    effectiveStackBb: eff.effectiveStackBb,
    effectiveStackMethod: eff.effectiveStackMethod,
    actionHistoryKey: serializeActionHistory(view),
    rakeModelId: config.rakeModelId ?? null,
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
