import { Hand } from "../engine/hand.js";
import type { ObservationCursor, ObservedStreet, PlayerObservation } from "./types.js";

/**
 * Фишки, уже стоящие в раздаче на этом кадре.
 * Движок держит собранный банк отдельно от ставок текущей улицы.
 */
export function chipsInPlay(observation: Pick<PlayerObservation, "pot" | "seats">): number {
  return observation.pot + observation.seats.reduce((sum, seat) => sum + seat.streetBet, 0);
}

/** Снимок одного места на выбранный кадр. Чужие карты в результат не входят. */
export function observe(state: Hand, seat: number, cursor: ObservationCursor): PlayerObservation {
  return state.readObservation(seat, cursor);
}

/** Первый кадр улицы: борд этой улицы уже открыт, ходов на ней ещё нет. */
export function cursorAtStreet(state: Hand, street: ObservedStreet): ObservationCursor {
  for (let frame = 0; frame < state.frameCount(); frame += 1) {
    const summary = state.frameSummary(frame);
    if (summary.street === street) return { frame };
  }
  throw new Error("Такой улицы в раздаче нет");
}
