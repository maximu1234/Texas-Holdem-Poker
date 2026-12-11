import type { Card, Rank } from "../../domain/card.js";
import { blockRange, combosOfClass, type RangeModel } from "../../math/range.js";

export const AXIS: readonly Rank[] = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];

const TOKEN: Record<Rank, string> = {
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

export function axisLabel(rank: Rank): string {
  return TOKEN[rank];
}

/** Клетка сетки — класс комбинаций. Верхний треугольник одномастный, нижний разномастный. */
export function classNotation(row: number, column: number): string {
  const left = AXIS[row];
  const right = AXIS[column];
  if (left === right) return `${TOKEN[left]}${TOKEN[right]}`;
  const high = Math.max(left, right) as Rank;
  const low = Math.min(left, right) as Rank;
  return `${TOKEN[high]}${TOKEN[low]}${column > row ? "s" : "o"}`;
}

export interface CellSnapshot {
  notation: string;
  weight: number;
  rawSum: number;
  effectiveSum: number;
  live: number;
  combos: number;
  share: number | null;
  blocked: boolean;
}

/** Снимок клетки из RangeModel и blockRange. Отдельных весов сетка не хранит. */
export function cellSnapshot(range: RangeModel, blockers: readonly Card[], notation: string): CellSnapshot {
  const blocked = blockRange(range, blockers);
  const report = blocked.classReport(notation);
  const total = blocked.totalEffectiveWeight();
  const weight = range.weights[combosOfClass(notation)[0].id] ?? 0;
  return {
    notation: report.classId,
    weight,
    rawSum: report.rawWeightSum,
    effectiveSum: report.effectiveWeightSum,
    live: report.liveCombos,
    combos: report.combos,
    share: total === 0 ? null : report.effectiveWeightSum / total,
    blocked: report.rawWeightSum > 0 && report.liveCombos < report.combos,
  };
}
