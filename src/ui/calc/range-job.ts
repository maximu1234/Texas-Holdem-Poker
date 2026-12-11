import type { Card } from "../../domain/card.js";
import { DEFAULT_ENUMERATION_BUDGET } from "../../math/budget.js";
import { combinations } from "../../math/combine.js";
import type { EquityOptions } from "../../math/equity.js";
import type { RangeEquityResult } from "../../math/range-equity.js";
import { blockRange, type RangeModel } from "../../math/range.js";
import {
  createEquityWorker,
  requestEquityAgainstRange,
  requestEquityBetweenRanges,
  type EquityPort,
} from "../../workers/equity-client.js";

const WORKER_MISSING = "Браузерный Worker недоступен";

export function planRangeWork(
  pairs: number,
  boardLength: number,
  blockerCount: number,
): EquityOptions | { blocked: string } {
  if (pairs < 1) return { blocked: "В диапазоне не осталось живых комбинаций" };
  const cardsToCome = 5 - boardLength;
  const unseen = 52 - 4 - boardLength - blockerCount;
  const boards =
    cardsToCome <= 0 ? 1 : unseen < cardsToCome ? Number.POSITIVE_INFINITY : combinations(unseen, cardsToCome);
  if (pairs * boards <= DEFAULT_ENUMERATION_BUDGET) return { method: "auto" };
  const trials = Math.floor(DEFAULT_ENUMERATION_BUDGET / pairs);
  if (trials < 50) {
    return { blocked: "Живых пар слишком много для одного расчёта. Оставьте меньше классов или укажите борд." };
  }
  return { method: "monte_carlo", trials, seed: 20261211 };
}

export function planAgainstRange(
  range: RangeModel,
  hero: readonly Card[],
  board: readonly Card[],
  dead: readonly Card[],
): EquityOptions | { blocked: string } {
  const live = blockRange(range, [...hero, ...board, ...dead]).liveComboIds().length;
  return planRangeWork(live, board.length, dead.length);
}

export function planBetweenRanges(
  heroRange: RangeModel,
  villainRange: RangeModel,
  board: readonly Card[],
  blockers: readonly Card[],
): EquityOptions | { blocked: string } {
  const known = [...board, ...blockers];
  const pairs =
    blockRange(heroRange, known).liveComboIds().length * blockRange(villainRange, known).liveComboIds().length;
  return planRangeWork(pairs, board.length, blockers.length);
}

export async function calculateAgainstRange(
  hero: readonly Card[],
  range: RangeModel,
  board: readonly Card[],
  dead: readonly Card[],
  report: (port: EquityPort) => void,
): Promise<RangeEquityResult> {
  const plan = planAgainstRange(range, hero, board, dead);
  if ("blocked" in plan) throw new Error(plan.blocked);
  const options = { ...plan, blockers: dead };
  try {
    const port = createEquityWorker();
    report(port);
    return await requestEquityAgainstRange(port, hero, range, board, options);
  } catch (error) {
    if (error instanceof Error && error.message === WORKER_MISSING) {
      const { equityAgainstRange } = await import("../../math/range-equity.js");
      return equityAgainstRange(hero, range, board, options);
    }
    throw error;
  }
}

export async function calculateBetweenRanges(
  heroRange: RangeModel,
  villainRange: RangeModel,
  board: readonly Card[],
  blockers: readonly Card[],
  report: (port: EquityPort) => void,
  onFallback?: () => void,
): Promise<RangeEquityResult> {
  const plan = planBetweenRanges(heroRange, villainRange, board, blockers);
  if ("blocked" in plan) throw new Error(plan.blocked);
  const options = { ...plan, blockers };
  try {
    const port = createEquityWorker();
    report(port);
    return await requestEquityBetweenRanges(port, heroRange, villainRange, board, options);
  } catch (error) {
    if (error instanceof Error && error.message === WORKER_MISSING) {
      onFallback?.();
      const { equityBetweenRanges } = await import("../../math/range-equity.js");
      return equityBetweenRanges(heroRange, villainRange, board, options);
    }
    throw error;
  }
}
