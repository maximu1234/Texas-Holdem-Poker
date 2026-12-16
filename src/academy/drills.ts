import { callEv, foldEv, potOdds } from "../math/odds.js";
import { improvingOuts } from "../math/outs.js";
import { potEquity } from "../math/validate.js";
import type { Card } from "../domain/card.js";
import type { StrategyMix } from "../strategy/types.js";

export type DrillKind =
  | "math-pot-odds"
  | "math-outs"
  | "math-call-ev"
  | "spot-decision"
  | "mixed-frequency-awareness"
  | "timed-spot";

export interface MathDrill {
  kind: "math-pot-odds" | "math-outs" | "math-call-ev";
  id: string;
  promptRu: string;
  /** Expected numeric answer from math/* — parity with calculators. */
  expected: number;
  tolerance: number;
}

export interface MixAwarenessDrill {
  kind: "mixed-frequency-awareness";
  id: string;
  promptRu: string;
  handKey: string;
  mix: StrategyMix;
  /** Ask which actions are in-mix above 0. */
  correctInMixActions: string[];
}

export type Drill = MathDrill | MixAwarenessDrill;

export function createPotOddsDrill(pot: number, toCall: number): MathDrill {
  const result = potOdds(pot, toCall);
  return {
    kind: "math-pot-odds",
    id: `pot-odds-${pot}-${toCall}`,
    promptRu: `Банк ${pot}, колл ${toCall}. Какое требуемое эквити?`,
    expected: result.requiredEquity,
    tolerance: 1e-9,
  };
}

export function createCallEvDrill(equity: number, pot: number, toCall: number): MathDrill {
  const result = callEv(potEquity(equity), pot, toCall);
  return {
    kind: "math-call-ev",
    id: `call-ev-${equity}-${pot}-${toCall}`,
    promptRu: `Эквити ${equity}, банк ${pot}, колл ${toCall}. EV колла?`,
    expected: result.ev,
    tolerance: 1e-9,
  };
}

export function createOutsDrill(hole: readonly [Card, Card], board: readonly Card[]): MathDrill {
  const result = improvingOuts(hole, board);
  return {
    kind: "math-outs",
    id: `outs-${result.outs}`,
    promptRu: `Сколько аутсов на улучшение (exact)?`,
    expected: result.outs,
    tolerance: 0,
  };
}

export function createMixAwarenessDrill(input: {
  id: string;
  handKey: string;
  mix: StrategyMix;
  promptRu?: string;
}): MixAwarenessDrill {
  const correctInMixActions = input.mix.actions
    .filter((a) => a.frequency > 0)
    .map((a) => a.type)
    .sort();
  return {
    kind: "mixed-frequency-awareness",
    id: input.id,
    promptRu:
      input.promptRu ??
      `Какие действия входят в микс для ${input.handKey}? (не обязательно модальное)`,
    handKey: input.handKey,
    mix: input.mix,
    correctInMixActions,
  };
}

export function checkMathAnswer(drill: MathDrill, answer: number): boolean {
  return Math.abs(answer - drill.expected) <= drill.tolerance;
}

export function checkMixAwareness(
  drill: MixAwarenessDrill,
  selectedActions: string[],
): boolean {
  const got = [...selectedActions].map((s) => s.toLowerCase()).sort();
  const exp = drill.correctInMixActions.map((s) => s.toLowerCase());
  return got.length === exp.length && got.every((v, i) => v === exp[i]);
}

/**
 * Layer this drill is allowed to record.
 * Math drills test knowledge. Mix drills test recognition.
 * None of them test application, so none of them can close isMastered alone.
 */
export function evidenceLayerForDrill(kind: Drill["kind"]): "knowledge" | "recognition" {
  return kind === "mixed-frequency-awareness" ? "recognition" : "knowledge";
}

/** Fold EV is always 0 — used to prove drill↔math parity. */
export function foldEvParity(): number {
  return foldEv().ev;
}
