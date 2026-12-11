import type { Card } from "../../domain/card.js";
import type { HandCategory } from "../../domain/hand.js";
import type { EquityInput, EquityOptions } from "../../math/equity.js";
import {
  bluffEv,
  callBreakdown,
  callEv,
  potOdds,
  potOddsFromBet,
  semibluffEv,
  type OutcomeEvResult,
} from "../../math/odds.js";
import { outsToCategory, ruleOfTwoAndFour } from "../../math/outs.js";
import type { CategoryOutsResult, HeuristicHitResult, PotOddsResult } from "../../math/types.js";
import { potEquity } from "../../math/validate.js";
import { readNumber, readPercent } from "../parse.js";

export const TARGETS: readonly { id: HandCategory; label: string }[] = [
  { id: "flush", label: "флеш" },
  { id: "straight", label: "стрит" },
  { id: "trips", label: "сет" },
  { id: "two-pair", label: "две пары" },
  { id: "full-house", label: "фулл-хаус" },
];

export function handEquityInput(groups: {
  hero: readonly Card[];
  villain: readonly Card[];
  villainExtra: readonly Card[];
  board: readonly Card[];
  dead: readonly Card[];
}): EquityInput {
  const opponents = [groups.villain];
  if (groups.villainExtra.length === 2) opponents.push(groups.villainExtra);
  return { hero: groups.hero, opponents, board: groups.board, dead: groups.dead };
}

export function handEquityOptions(method: "auto" | "enumerated" | "monte_carlo", seedText: string): EquityOptions {
  const options: EquityOptions = { method };
  const seed = readNumber(seedText, "Зерно");
  if (seed === null) return options;
  if (!Number.isInteger(seed)) throw new Error("Зерно должно быть целым");
  return { ...options, seed };
}

export function runHit(hero: readonly Card[], board: readonly Card[], target: HandCategory): CategoryOutsResult {
  return outsToCategory(hero, board, target);
}

export interface OutsView {
  exact: CategoryOutsResult;
  heuristic: HeuristicHitResult;
  nextGap: number;
  riverGap: number | null;
}

export function runOuts(hero: readonly Card[], board: readonly Card[], target: HandCategory): OutsView {
  const exact = outsToCategory(hero, board, target);
  const heuristic = ruleOfTwoAndFour(exact.outs);
  return {
    exact,
    heuristic,
    nextGap: exact.nextCard - heuristic.oneCard,
    riverGap: exact.twoCards === null ? null : exact.twoCards - heuristic.twoCards,
  };
}

export interface PotView {
  odds: PotOddsResult;
  call: ReturnType<typeof callEv> | null;
}

export function runPot(input: {
  mode: "before" | "after";
  potBefore: string;
  bet: string;
  potAfter: string;
  toCall: string;
  equityPercent: string;
}): PotView | null {
  const toCall = readNumber(input.toCall, "Колл");
  if (toCall === null) return null;
  const equity = readPercent(input.equityPercent, "Эквити");
  const odds =
    input.mode === "before"
      ? readPair(input.potBefore, "Банк до ставки", input.bet, "Ставка соперника", (pot, bet) =>
          potOddsFromBet(pot, bet, toCall),
        )
      : readSingle(input.potAfter, "Банк", (pot) => potOdds(pot, toCall));
  if (!odds) return null;
  const call = equity === null ? null : callEv(potEquity(equity), odds.pot, odds.toCall);
  return { odds, call };
}

export type EvPreset = "call" | "bluff" | "semibluff";

export function runEv(preset: EvPreset, fields: { pot: string; toCall: string; equity: string; fold: string; loss: string; potWon: string }): OutcomeEvResult | null {
  if (preset === "call") {
    const pot = readNumber(fields.pot, "Банк");
    const toCall = readNumber(fields.toCall, "Колл");
    const equity = readPercent(fields.equity, "Эквити");
    if (pot === null || toCall === null || equity === null) return null;
    return callBreakdown(potEquity(equity), pot, toCall);
  }
  if (preset === "bluff") {
    const fold = readPercent(fields.fold, "Частота фолда");
    const pot = readNumber(fields.pot, "Банк при фолде");
    const loss = readNumber(fields.loss, "Потеря при колле");
    if (fold === null || pot === null || loss === null) return null;
    return bluffEv(fold, pot, loss);
  }
  const fold = readPercent(fields.fold, "Частота фолда");
  const potWon = readNumber(fields.potWon, "Банк при фолде");
  const equity = readPercent(fields.equity, "Эквити при колле");
  const pot = readNumber(fields.pot, "Банк после колла");
  const toCall = readNumber(fields.toCall, "Колл");
  if (fold === null || potWon === null || equity === null || pot === null || toCall === null) return null;
  return semibluffEv(fold, potWon, potEquity(equity), pot, toCall);
}

function readSingle<T>(text: string, label: string, build: (value: number) => T): T | null {
  const value = readNumber(text, label);
  if (value === null) return null;
  return build(value);
}

function readPair<T>(
  leftText: string,
  leftLabel: string,
  rightText: string,
  rightLabel: string,
  build: (left: number, right: number) => T,
): T | null {
  const left = readNumber(leftText, leftLabel);
  const right = readNumber(rightText, rightLabel);
  if (left === null || right === null) return null;
  return build(left, right);
}
