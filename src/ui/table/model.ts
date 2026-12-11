import type { Card } from "../../domain/card.js";

export type TableStreet = "preflop" | "flop" | "turn" | "river";
export type TablePhase = "betting" | "uncontested" | "showdown";

export interface PublicSeat {
  seat: number;
  stack: number;
  streetBet: number;
  folded: boolean;
  allIn: boolean;
  isButton: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
}

export interface ShownHand {
  seat: number;
  cards: Card[];
  nameRu: string;
}

export type SeatCards = { kind: "back" } | { kind: "open"; cards: Card[]; nameRu: string | null };

export interface SeatPicture {
  seat: number;
  stack: number;
  streetBet: number;
  folded: boolean;
  allIn: boolean;
  isButton: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  acting: boolean;
  cards: SeatCards;
}

export interface TablePicture {
  street: TableStreet;
  board: Card[];
  visiblePot: number;
  hero: SeatPicture;
  opponent: SeatPicture;
}

export interface SizeSpec {
  kind: "bet" | "raise";
  minTo: number;
  maxTo: number;
}

export interface EngineFace {
  phase: TablePhase;
  street: TableStreet;
  actor: number | null;
  frame: number;
  stacks: [number, number];
  visiblePot: number;
  toCall: number;
  streetBet: number;
  canFold: boolean;
  canCheck: boolean;
  callAmount: number | null;
  sizing: SizeSpec | null;
}

export interface HandResult {
  phase: "uncontested" | "showdown";
  winners: number[];
  mainAmount: number;
  shares: { seat: number; amount: number }[];
  sideAmounts: number[];
}

export interface TableSnapshot {
  viewedSeat: 0 | 1;
  behind: boolean;
  engineFrame: number;
  shownFrame: number;
  engine: EngineFace;
  picture: TablePicture;
  result: HandResult | null;
}

export function seatName(seat: number): string {
  return `Место ${seat + 1}`;
}

export function visiblePot(pot: number, seats: readonly { streetBet: number }[]): number {
  return pot + seats.reduce((sum, seat) => sum + seat.streetBet, 0);
}

function seatPicture(
  seat: PublicSeat,
  actor: number | null,
  cards: SeatCards,
): SeatPicture {
  return {
    seat: seat.seat,
    stack: seat.stack,
    streetBet: seat.streetBet,
    folded: seat.folded,
    allIn: seat.allIn,
    isButton: seat.isButton,
    isSmallBlind: seat.isSmallBlind,
    isBigBlind: seat.isBigBlind,
    acting: actor === seat.seat,
    cards,
  };
}

/** Картинка места строится только из переданных открытых карт. Чужие карты сюда не добавляются. */
export function assemblePicture(input: {
  viewedSeat: number;
  street: TableStreet;
  board: Card[];
  pot: number;
  actor: number | null;
  seats: PublicSeat[];
  heroCards: Card[];
  shownHands: ShownHand[];
}): TablePicture {
  const hero = input.seats.find((seat) => seat.seat === input.viewedSeat);
  const opponent = input.seats.find((seat) => seat.seat !== input.viewedSeat);
  if (!hero || !opponent) throw new Error("На столе должно быть два места");
  const heroShown = input.shownHands.find((hand) => hand.seat === hero.seat);
  const opponentShown = input.shownHands.find((hand) => hand.seat === opponent.seat);
  return {
    street: input.street,
    board: input.board.map((card) => ({ ...card })),
    visiblePot: visiblePot(input.pot, input.seats),
    hero: seatPicture(hero, input.actor, {
      kind: "open",
      cards: input.heroCards.map((card) => ({ ...card })),
      nameRu: heroShown?.nameRu ?? null,
    }),
    opponent: seatPicture(
      opponent,
      input.actor,
      opponentShown
        ? { kind: "open", cards: opponentShown.cards.map((card) => ({ ...card })), nameRu: opponentShown.nameRu }
        : { kind: "back" },
    ),
  };
}
