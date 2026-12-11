import type { Hand } from "../engine/hand.js";
import type { ShowdownView } from "./types.js";

/** Итог законченной раздачи. Сброшенные руки в список не попадают. */
export function showdownView(state: Hand): ShowdownView {
  const phase = state.phase();
  if (phase === "betting") throw new Error("Вскрытие ещё не наступило");
  const view: ShowdownView = {
    kind: "showdown-view",
    phase,
    street: state.street(),
    board: state.board().map((card) => ({ ...card })),
    stacks: Array.from({ length: state.seatCount() }, (_, seat) => state.stack(seat)),
    pots: state.pots().map((pot) => ({
      amount: pot.amount,
      eligible: [...pot.eligible],
      winners: [...pot.winners],
      shares: pot.shares.map((share) => ({ ...share })),
    })),
    revealed:
      phase === "showdown"
        ? state.revealed().map((hand) => ({
            seat: hand.seat,
            holeCards: hand.holeCards.map((card) => ({ ...card })),
            category: hand.value.category,
            nameRu: hand.value.nameRu,
          }))
        : [],
  };
  return freezeDeep(view);
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) freezeDeep(item);
  return value;
}
