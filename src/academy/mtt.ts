/**
 * MTT session helpers beside the cash engine.
 * Cash hands do not import this module. PKO is not implemented.
 */
export interface BlindLevel {
  smallBlind: number;
  bigBlind: number;
  ante: number;
}

export function blindLevelAt(
  structure: readonly BlindLevel[],
  handIndex: number,
  handsPerLevel: number,
): BlindLevel | { available: false; reason: string } {
  if (structure.length === 0) return { available: false, reason: "empty-structure" };
  if (!Number.isInteger(handsPerLevel) || handsPerLevel < 1) {
    return { available: false, reason: "hands-per-level" };
  }
  if (!Number.isInteger(handIndex) || handIndex < 0) {
    return { available: false, reason: "hand-index" };
  }
  const index = Math.min(structure.length - 1, Math.floor(handIndex / handsPerLevel));
  return structure[index]!;
}

export function eliminatedSeatIds(stacks: readonly number[]): number[] {
  return stacks.flatMap((stack, seat) => (stack <= 0 ? [seat] : []));
}

export const PKO_STATUS = "not-ready" as const;

export function bountyValue(): { available: false; reason: "pko-not-ready" } {
  return { available: false, reason: "pko-not-ready" };
}

/** Chip EV and ICM monetary EV stay in separate fields. Never added together. */
export function separateEconomicDisplays(input: {
  chipEv: number | null;
  icmMonetaryEv: number | null;
}): {
  chipEv: number | null;
  icmMonetaryEv: number | null;
  combined: null;
} {
  return {
    chipEv: input.chipEv,
    icmMonetaryEv: input.icmMonetaryEv,
    combined: null,
  };
}
