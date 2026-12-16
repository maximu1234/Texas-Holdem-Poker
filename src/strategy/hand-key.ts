import type { Card } from "../domain/card.js";
import { findCombo } from "../math/range.js";
import type { PlayerObservation } from "../observation/types.js";

/** 169-class id (e.g. AKs, 72o, AA) from hero hole cards. */
export function heroHandClass(holeCards: readonly Card[]): string {
  if (holeCards.length !== 2) return "unknown";
  return findCombo(holeCards[0]!, holeCards[1]!).classId;
}

export function heroComboId(holeCards: readonly Card[]): number | null {
  if (holeCards.length !== 2) return null;
  return findCombo(holeCards[0]!, holeCards[1]!).id;
}

export function handKeyFromObservation(view: PlayerObservation): string {
  return heroHandClass(view.holeCards);
}
