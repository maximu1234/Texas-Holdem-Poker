import type { PlayerObservation } from "../observation/types.js";

export interface Advice {
  street: PlayerObservation["street"];
  holeCardCount: number;
  boardCount: number;
}

/**
 * Заготовка совета. Считается только из наблюдения героя.
 * ShowdownView сюда не подходит: у совета другой тип аргумента.
 */
export function advise(view: PlayerObservation): Advice {
  if (view.kind !== "player-observation") {
    throw new Error("Совет принимается только по PlayerObservation");
  }
  return {
    street: view.street,
    holeCardCount: view.holeCards.length,
    boardCount: view.board.length,
  };
}
