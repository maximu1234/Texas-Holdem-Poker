import type { GameFormat } from "./types.js";

const POS_6MAX = ["BTN", "SB", "BB", "UTG", "HJ", "CO"] as const;
const POS_9MAX = [
  "BTN",
  "SB",
  "BB",
  "UTG",
  "UTG+1",
  "MP",
  "MP+1",
  "HJ",
  "CO",
] as const;

/**
 * Normalize button-relative seat index to Academy position id.
 * seatsFromButton: 0 = button, increasing clockwise to blinds.
 */
export function normalizePosition(
  format: GameFormat,
  seatsFromButton: number,
  seatCount: number,
): { position: string; ambiguous: boolean } {
  if (!Number.isInteger(seatsFromButton) || seatsFromButton < 0 || seatsFromButton >= seatCount) {
    return { position: "unknown", ambiguous: true };
  }

  if (format === "hu-cash") {
    if (seatCount !== 2) return { position: "unknown", ambiguous: true };
    if (seatsFromButton === 0) return { position: "HU_BTN", ambiguous: false };
    if (seatsFromButton === 1) return { position: "HU_BB", ambiguous: false };
    return { position: "unknown", ambiguous: true };
  }

  if (format === "6max-cash" || format === "6max-mtt") {
    if (seatCount !== 6) {
      // Allow dealing with fewer seated players if button-relative still maps uniquely.
      if (seatCount < 2 || seatCount > 6) return { position: "unknown", ambiguous: true };
    }
    const mapped = mapFixedRing(POS_6MAX, seatsFromButton, Math.max(seatCount, 6));
    return mapped;
  }

  if (format === "9max-cash" || format === "9max-mtt") {
    if (seatCount < 2 || seatCount > 9) return { position: "unknown", ambiguous: true };
    return mapFixedRing(POS_9MAX, seatsFromButton, Math.max(seatCount, 9));
  }

  return { position: "unknown", ambiguous: true };
}

function mapFixedRing(
  fullOrder: readonly string[],
  seatsFromButton: number,
  ringSize: number,
): { position: string; ambiguous: boolean } {
  // fullOrder[0] = BTN, then SB, BB, then earliest positions toward CO.
  if (seatsFromButton >= ringSize) return { position: "unknown", ambiguous: true };
  const id = fullOrder[seatsFromButton];
  if (!id) return { position: "unknown", ambiguous: true };
  return { position: id, ambiguous: false };
}

export function academyPositionsFor(format: GameFormat): readonly string[] {
  switch (format) {
    case "hu-cash":
      return ["HU_BTN", "HU_BB"];
    case "6max-cash":
    case "6max-mtt":
      return ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
    case "9max-cash":
    case "9max-mtt":
      return ["UTG", "UTG+1", "MP", "MP+1", "HJ", "CO", "BTN", "SB", "BB"];
  }
}
