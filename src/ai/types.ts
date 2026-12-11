import type { PlayerObservation } from "../observation/types.js";

export type ArchetypeId =
  | "nit"
  | "tight-passive"
  | "tag"
  | "tight-aggressive"
  | "lag"
  | "calling-station"
  | "maniac"
  | "balanced";

export type Difficulty = "teaching" | "medium" | "high";

/** Один метод. Сида колоды, колоды и чужих карт здесь нет. */
export interface DecisionRandom {
  nextInt(maxExclusive: number): number;
}

export interface DecisionContext {
  archetype: ArchetypeId;
  difficulty: Difficulty;
  random: DecisionRandom;
}

export type BotAction =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | { type: "bet"; to: number }
  | { type: "raise"; to: number };

export type Decision = (view: PlayerObservation, context: DecisionContext) => BotAction;
