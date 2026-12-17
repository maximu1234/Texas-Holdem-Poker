import { parseCard, type Card } from "../domain/card.js";
import type { PlayerObservation } from "../observation/types.js";
import { normalizePosition } from "./position.js";

const RANK_CHAR: Record<number, string> = {
  14: "A",
  13: "K",
  12: "Q",
  11: "J",
  10: "T",
  9: "9",
  8: "8",
  7: "7",
  6: "6",
  5: "5",
  4: "4",
  3: "3",
  2: "2",
};

const SUIT_ORDER: Record<string, number> = { c: 0, d: 1, h: 2, s: 3 };

/** Rank then suit label used in library board and combo keys. Ten is T. */
export function cardLabel(card: Card): string {
  return `${RANK_CHAR[card.rank] ?? "?"}${card.suit}`;
}

/**
 * Postflop hand identity. Higher rank first; equal ranks use suit c<d<h<s.
 * This is the combo, not a 169-class such as AKs.
 */
export function comboHandKey(cards: readonly Card[]): string {
  if (cards.length !== 2) return "";
  const ordered = [...cards].sort((left, right) => {
    if (left.rank !== right.rank) return right.rank - left.rank;
    return (SUIT_ORDER[right.suit] ?? 0) - (SUIT_ORDER[left.suit] ?? 0);
  });
  return `${cardLabel(ordered[0]!)}${cardLabel(ordered[1]!)}`;
}

const COMBO_KEY = /^([2-9TJQKA][cdhs])([2-9TJQKA][cdhs])$/;

/**
 * Catalog order for a two-card key. `2d2h` and `2h2d` are the same combo.
 * A 169-class, a repeated card, or any other text is not a combo.
 */
export function canonicalComboKey(handKey: string): string | null {
  const match = COMBO_KEY.exec(handKey);
  if (!match) return null;
  const left = parseCard(match[1]!);
  const right = parseCard(match[2]!);
  if (left.rank === right.rank && left.suit === right.suit) return null;
  return comboHandKey([left, right]);
}

/**
 * Heads-up postflop action path.
 * Actors are HU_BB and HU_BTN. Seat numbers are not part of the path.
 * A new street appends its dealt card. Bet and raise keep the exact chip target.
 * Returns null when the two seats are not a button and a big blind.
 */
export function canonicalHuActionHistory(view: PlayerObservation): string | null {
  if (view.seats.length !== 2) return null;
  const positionBySeat = new Map<number, string>();
  for (const seat of view.seats) {
    const named = normalizePosition("hu-cash", seat.seatsFromButton, 2);
    if (named.ambiguous) return null;
    positionBySeat.set(seat.seat, named.position);
  }

  const turn = view.board[3] ? cardLabel(view.board[3]) : null;
  const river = view.board[4] ? cardLabel(view.board[4]) : null;
  const tokens: string[] = ["flop"];
  let emitted: "flop" | "turn" | "river" = "flop";

  const advance = (street: "flop" | "turn" | "river") => {
    if (street === "turn" && emitted === "flop") {
      if (turn) tokens.push(`turn:${turn}`);
      emitted = "turn";
    } else if (street === "river" && emitted !== "river") {
      if (emitted === "flop" && turn) tokens.push(`turn:${turn}`);
      if (river) tokens.push(`river:${river}`);
      emitted = "river";
    }
  };

  for (const entry of view.actions) {
    if (entry.street === "preflop") continue;
    if (entry.street !== "flop" && entry.street !== "turn" && entry.street !== "river") continue;
    advance(entry.street);
    const who = positionBySeat.get(entry.seat);
    if (!who) return null;
    const action = entry.action;
    if (action.type === "bet" || action.type === "raise") {
      tokens.push(`${who}:${action.type}:${action.to}`);
    } else {
      tokens.push(`${who}:${action.type}`);
    }
  }
  if (view.street === "turn" || view.street === "river") advance(view.street);
  return tokens.join("/");
}

/** Stacks at the decision, ordered HU_BTN then HU_BB. Null when the seats are not that pair. */
export function canonicalHuStackOrder(
  view: PlayerObservation,
  depthBb: (seat: PlayerObservation["seats"][number]) => number,
): number[] | null {
  if (view.seats.length !== 2) return null;
  const button = view.seats.find((seat) => seat.seatsFromButton === 0);
  const blind = view.seats.find((seat) => seat.seatsFromButton === 1);
  if (!button || !blind) return null;
  return [depthBb(button), depthBb(blind)];
}
