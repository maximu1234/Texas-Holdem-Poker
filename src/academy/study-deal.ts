import { standardDeck } from "../domain/deck.js";
import { parseCards, type Card } from "../domain/card.js";

export const STUDY_DEAL_ID = "hu-srp-ahkd2c";

export const STUDY_DEAL_TITLE =
  "Учебная раздача: HU, SRP, 100bb, флоп Ah Kd 2c. Префлоп зафиксирован по дереву солвера: баттон рейз до 2.5bb, большой блайнд колл.";

/** BB 2h2d, BTN AsKs, flop Ah Kd 2c. Deal order is BB, BTN, BB, BTN, then the flop. */
export function studyDeck(): Card[] {
  const prefix = parseCards("2h As 2d Ks Ah Kd 2c");
  const used = new Set(prefix.map((card) => `${card.rank}${card.suit}`));
  const rest = standardDeck().filter((card) => !used.has(`${card.rank}${card.suit}`));
  return [...prefix, ...rest];
}
