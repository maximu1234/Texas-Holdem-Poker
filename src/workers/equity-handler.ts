import type { Card } from "../domain/card.js";
import { equity, type EquityInput, type EquityOptions } from "../math/equity.js";
import {
  equityAgainstRange,
  equityBetweenRanges,
  equityMatchup,
  type MatchupEquityInput,
  type MatchupEquityResult,
  type RangeEquityResult,
} from "../math/range-equity.js";
import type { RangeModel } from "../math/range.js";
import type { EquityResult } from "../math/types.js";

export type EquityJobRequest =
  | { input: EquityInput; options?: EquityOptions }
  | {
      kind: "against-range";
      hero: readonly Card[];
      range: RangeModel;
      board: readonly Card[];
      options?: EquityOptions & { blockers?: readonly Card[] };
    }
  | {
      kind: "between-ranges";
      heroRange: RangeModel;
      villainRange: RangeModel;
      board: readonly Card[];
      options?: EquityOptions & { blockers?: readonly Card[] };
    }
  | {
      kind: "matchup";
      input: MatchupEquityInput;
      options?: EquityOptions;
    };

export type EquityJob = EquityJobRequest & { id: number };

export type EquityJobResponse =
  | { id: number; ok: true; result: EquityResult | RangeEquityResult | MatchupEquityResult }
  | { id: number; ok: false; message: string };

/** Та же функция, что и прямой вызов. Отдельной математики здесь нет. */
export function handleEquityMessage(message: EquityJob): EquityJobResponse {
  const id = message && typeof message.id === "number" ? message.id : -1;
  try {
    if (!message || typeof message !== "object") return { id, ok: false, message: "Пустое задание для эквити" };
    if ("kind" in message && message.kind === "against-range") {
      return {
        id,
        ok: true,
        result: equityAgainstRange(message.hero, message.range, message.board, message.options),
      };
    }
    if ("kind" in message && message.kind === "between-ranges") {
      return {
        id,
        ok: true,
        result: equityBetweenRanges(message.heroRange, message.villainRange, message.board, message.options),
      };
    }
    if ("kind" in message && message.kind === "matchup") {
      return { id, ok: true, result: equityMatchup(message.input, message.options) };
    }
    if (!("input" in message) || !message.input) return { id, ok: false, message: "Пустое задание для эквити" };
    return { id, ok: true, result: equity(message.input, message.options) };
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "Не удалось посчитать эквити";
    return { id, ok: false, message: messageText };
  }
}
