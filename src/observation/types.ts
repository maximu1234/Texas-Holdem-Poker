import type { Card } from "../domain/card.js";

export type ObservedStreet = "preflop" | "flop" | "turn" | "river";

export type ObservedPhase = "betting" | "uncontested" | "showdown";

export type ObservedAction =
  | { seat: number; type: "fold" }
  | { seat: number; type: "check" }
  | { seat: number; type: "call" }
  | { seat: number; type: "bet"; to: number }
  | { seat: number; type: "raise"; to: number };

export type ObservedLegalAction =
  | { type: "fold"; checkWasAvailable: boolean }
  | { type: "check" }
  | { type: "call"; amount: number }
  | { type: "bet"; minTo: number; maxTo: number }
  | { type: "raise"; minTo: number; maxTo: number };

export interface ObservedLogEntry {
  seat: number;
  street: ObservedStreet;
  action: ObservedAction;
  checkWasAvailable: boolean;
}

export interface ObservedSeat {
  seat: number;
  stack: number;
  streetBet: number;
  contributed: number;
  folded: boolean;
  allIn: boolean;
  isButton: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  seatsFromButton: number;
}

export interface ObservedPot {
  amount: number;
  eligible: number[];
}

export interface ObservationCursor {
  frame: number;
}

/**
 * Снимок одного места в один момент.
 * Чужих карт, колоды и будущих карт борда здесь нет.
 */
export interface PlayerObservation {
  kind: "player-observation";
  seat: number;
  frame: number;
  street: ObservedStreet;
  phase: ObservedPhase;
  board: Card[];
  holeCards: Card[];
  button: number;
  smallBlind: number;
  bigBlind: number;
  /** Chip ante posted this hand. Absent when the hand has no ante (cash default). */
  ante?: number;
  actor: number | null;
  pot: number;
  toCall: number;
  activeCount: number;
  seats: ObservedSeat[];
  pots: ObservedPot[];
  actions: ObservedLogEntry[];
  legalActions: ObservedLegalAction[];
}

export interface ShownHand {
  seat: number;
  holeCards: Card[];
  category: string;
  nameRu: string;
}

export interface ShowdownPot {
  amount: number;
  eligible: number[];
  winners: number[];
  shares: { seat: number; amount: number }[];
}

/**
 * Итог законченной раздачи.
 * Карты есть только у рук, которые дошли до вскрытия.
 * Этот тип намеренно не совместим с PlayerObservation.
 */
export interface ShowdownView {
  kind: "showdown-view";
  phase: "uncontested" | "showdown";
  street: ObservedStreet;
  board: Card[];
  stacks: number[];
  pots: ShowdownPot[];
  revealed: ShownHand[];
}
