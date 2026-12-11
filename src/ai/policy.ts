import type { PlayerObservation } from "../observation/types.js";

export type PolicyAction = "fold" | "check" | "call";

/**
 * Тестовая политика. Видит только своё наблюдение.
 * Полной стратегии здесь нет: это граница входа для будущих ботов.
 */
export function chooseAction(view: PlayerObservation): PolicyAction {
  if (view.kind !== "player-observation") {
    throw new Error("Решение бота принимается только по PlayerObservation");
  }
  const available = new Set(view.legalActions.map((action) => action.type));
  if (available.has("check")) return "check";
  if (available.has("call")) return "call";
  return "fold";
}
