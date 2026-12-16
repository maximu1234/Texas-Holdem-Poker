import type { PlayerObservation } from "../observation/types.js";
import { buildFacts } from "./facts.js";
import { pickRecommended, scoreLegalActions } from "./scoring.js";
import { assertNoGtoClaim, renderAdviceRu } from "./templates.js";
import {
  DEFAULT_ADVICE_CONTEXT,
  type AdviceBundle,
  type AdviceContext,
} from "./types.js";

export type {
  AdviceBundle,
  AdviceContext,
  AdviceLevel,
  AdviceMode,
  ActionScore,
  FactSnapshot,
} from "./types.js";
export { DEFAULT_ADVICE_CONTEXT } from "./types.js";
export { buildFacts } from "./facts.js";
export { classifySpot, scoreLegalActions, sortWithinGroup } from "./scoring.js";

/**
 * Совет только из PlayerObservation (+ явный контекст без секретов).
 * ShowdownView / Hand / Deck сюда не подходят по типу аргумента.
 */
export function advise(view: PlayerObservation, context: AdviceContext = DEFAULT_ADVICE_CONTEXT): AdviceBundle {
  if (view.kind !== "player-observation") {
    throw new Error("Совет принимается только по PlayerObservation");
  }
  const facts = buildFacts(view);
  const scores = scoreLegalActions(facts);
  const recommended = pickRecommended(scores, facts);
  const explanationRu = renderAdviceRu(facts, scores, recommended, context.level);
  const bundle: AdviceBundle = {
    kind: "advice-bundle",
    context: { ...context },
    facts,
    scores,
    recommended,
    explanationRu,
  };
  const blob = JSON.stringify(bundle);
  assertNoGtoClaim(blob);
  return bundle;
}
