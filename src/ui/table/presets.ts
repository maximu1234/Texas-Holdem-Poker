/** Проценты пресетов — целые доли от 100, чтобы сумма в фишках не зависела от двоичной дроби. */
export const PRESET_PERCENTS = [
  { percent: 33, label: "33%" },
  { percent: 50, label: "50%" },
  { percent: 66, label: "66%" },
  { percent: 100, label: "100%" },
] as const;

export interface SizeLimits {
  kind: "bet" | "raise";
  minTo: number;
  maxTo: number;
  toCall: number;
  streetBet: number;
}

export interface PresetQuote {
  percent: number;
  chips: number;
  raisePortion: number;
  to: number;
  legal: boolean;
}

export function floorPercent(amount: number, percent: number): number {
  return Math.floor((amount * percent) / 100);
}

/**
 * Ставка законна, если движок примет этот `to`.
 * Для рейза границы уже лежат в minTo и maxTo.
 * Для бета minTo — минимальный размер, а не всегда итоговый уровень:
 * опция большого блайнда уже имеет фишки на улице, и короткий добор отклоняется.
 */
export function isLegalSize(limits: SizeLimits, to: number, chips: number): boolean {
  if (!Number.isInteger(to) || !Number.isInteger(chips) || chips <= 0) return false;
  if (to < limits.minTo || to > limits.maxTo) return false;
  if (limits.kind === "raise") return true;
  if (limits.minTo === limits.maxTo) return true;
  const currentBet = limits.streetBet + limits.toCall;
  if (to !== limits.maxTo && to < currentBet + limits.minTo) return false;
  return true;
}

export function quotePreset(
  percent: number,
  visiblePot: number,
  limits: SizeLimits,
): PresetQuote {
  let chips: number;
  let raisePortion = 0;
  if (limits.toCall > 0) {
    const afterCall = visiblePot + limits.toCall;
    raisePortion = floorPercent(afterCall, percent);
    chips = limits.toCall + raisePortion;
  } else {
    chips = floorPercent(visiblePot, percent);
  }
  const to = limits.streetBet + chips;
  return {
    percent,
    chips,
    raisePortion,
    to,
    legal: isLegalSize(limits, to, chips),
  };
}

export function chipBounds(limits: SizeLimits): { min: number; max: number } | null {
  const max = limits.maxTo - limits.streetBet;
  if (!Number.isInteger(max) || max <= 0) return null;
  for (let chips = 1; chips <= max; chips += 1) {
    if (isLegalSize(limits, limits.streetBet + chips, chips)) return { min: chips, max };
  }
  return null;
}
