import type { BotAction } from "../ai/types.js";
import { standardDeck } from "../domain/deck.js";
import { parseCards, type Card } from "../domain/card.js";
import type { PlayerObservation } from "../observation/types.js";
import { canonicalHuActionHistory } from "../strategy/canonical.js";

export const STUDY_DEAL_ID = "hu-srp-ahkd2c";

export const STUDY_DEAL_TITLE =
  "Учебная раздача: HU, SRP, 100bb, флоп Ah Kd 2c, терн 3c, ривер 4c. Префлоп зафиксирован: баттон рейз до 2.5bb, большой блайнд колл. Бот на этой линии чекает после чека героя, чтобы решение попало в уже посчитанный узел.";

/**
 * Bot checks that stay on visited nodes of iter640 after the fixed preflop.
 * Any other path returns null and the ordinary bot policy continues the hand.
 */
const STUDY_BOT_CHECK_PATHS = new Set([
  "flop/HU_BB:check",
  "flop/HU_BB:check/HU_BTN:check/turn:3c/HU_BB:check",
  "flop/HU_BB:check/HU_BTN:check/turn:3c/HU_BB:check/HU_BTN:check/river:4c/HU_BB:check",
]);

/** BB 2h2d, BTN AsKs, flop Ah Kd 2c. Deal order is BB, BTN, BB, BTN, then the flop. */
export function studyDeck(): Card[] {
  const prefix = parseCards("2h As 2d Ks Ah Kd 2c");
  const used = new Set(prefix.map((card) => `${card.rank}${card.suit}`));
  const rest = standardDeck().filter((card) => !used.has(`${card.rank}${card.suit}`));
  return [...prefix, ...rest];
}

export function studyBotCheck(view: PlayerObservation): BotAction | null {
  const path = canonicalHuActionHistory(view);
  if (!path || !STUDY_BOT_CHECK_PATHS.has(path)) return null;
  if (!view.legalActions.some((action) => action.type === "check")) return null;
  return { type: "check" };
}
