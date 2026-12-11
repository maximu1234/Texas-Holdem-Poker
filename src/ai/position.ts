import type { PlayerObservation } from "../observation/types.js";

export type SeatPosition = "EP" | "MP" | "CO" | "BTN" | "SB" | "BB" | "HU_SB" | "HU_BB";

/** Имя места по разделу 10.2. Считает все места сдачи, а не тех, кто ещё не сбросил. */
export function seatPosition(view: PlayerObservation): SeatPosition {
  const place = view.seats.find((seat) => seat.seat === view.seat);
  if (!place) throw new Error("Места актора нет в наблюдении");
  const count = view.seats.length;
  if (count === 2 && place.seatsFromButton === 0) return "HU_SB";
  if (count === 2 && place.seatsFromButton === 1) return "HU_BB";
  if (place.isButton) return "BTN";
  if (place.isSmallBlind) return "SB";
  if (place.isBigBlind) return "BB";
  if (count >= 5 && place.seatsFromButton === count - 1) return "CO";
  if (count >= 6 && place.seatsFromButton >= 4 && place.seatsFromButton <= count - 2) return "MP";
  return "EP";
}
