import type { CallEvResult, FoldEvResult, PotEquity, PotOddsResult } from "./types.js";
import { assertFiniteNumber, assertNonNegative, potEquity } from "./validate.js";

/**
 * Требуемая эквити колла.
 * P — банк после ставки соперника и до нашего колла, C — цена колла.
 * requiredEquity = C / (P + C).
 */
export function potOdds(pot: number, toCall: number): PotOddsResult {
  const bank = assertNonNegative(pot, "Банк");
  const call = assertNonNegative(toCall, "Колл");
  if (bank + call === 0) throw new Error("Нельзя посчитать пот-оддсы при нулевом банке и нулевом колле");
  const divisor = gcd(bank, call);
  return {
    kind: "pot-odds",
    requiredEquity: potEquity(call / (bank + call)),
    pot: bank,
    toCall: call,
    ratio: { pot: bank / divisor, call: call / divisor },
  };
}

/** EV(call) = equity × (P + C) - C. Уже вложенные фишки в формулу не входят. */
export function callEv(equity: PotEquity, pot: number, toCall: number): CallEvResult {
  const share = potEquity(equity);
  const bank = assertNonNegative(pot, "Банк");
  const call = assertNonNegative(toCall, "Колл");
  return {
    kind: "call-ev",
    ev: share * (bank + call) - call,
    equity: share,
    pot: bank,
    toCall: call,
  };
}

/** Фолд относительно текущего решения ничего не выигрывает и не тратит. */
export function foldEv(): FoldEvResult {
  return { kind: "fold-ev", ev: 0 };
}

/**
 * Вариант ввода, где банк ещё не включает ставку соперника.
 * В формулу уходит банк после этой ставки и до нашего колла.
 */
export function potOddsFromBet(potBefore: number, bet: number, toCall: number): PotOddsResult {
  const before = assertNonNegative(potBefore, "Банк до ставки");
  const wager = assertNonNegative(bet, "Ставка соперника");
  return potOdds(before + wager, toCall);
}

export interface OutcomeInput {
  label: string;
  probability: number;
  chips: number;
}

export interface OutcomeRow extends OutcomeInput {
  contribution: number;
}

export interface OutcomeEvResult {
  kind: "outcome-ev";
  ev: number;
  /** EV фолда относительно текущего решения. Уже вложенные фишки сюда не входят. */
  foldEv: 0;
  outcomes: OutcomeRow[];
}

/** EV = сумма (вероятность × фишки). Вероятности задаёт пользователь, сумма должна быть 1. */
export function outcomeEv(outcomes: readonly OutcomeInput[]): OutcomeEvResult {
  if (outcomes.length < 1) throw new Error("Нужен хотя бы один исход");
  let sum = 0;
  let ev = 0;
  const rows = outcomes.map((outcome) => {
    assertFiniteNumber(outcome.probability, "Вероятность");
    assertFiniteNumber(outcome.chips, "Результат в фишках");
    if (outcome.probability < 0 || outcome.probability > 1) throw new Error("Вероятность должна быть от 0 до 1");
    sum += outcome.probability;
    const contribution = outcome.probability * outcome.chips;
    ev += contribution;
    return { label: outcome.label, probability: outcome.probability, chips: outcome.chips, contribution };
  });
  if (Math.abs(sum - 1) > 1e-9) throw new Error("Сумма вероятностей должна быть равна 1");
  return { kind: "outcome-ev", ev, foldEv: foldEv().ev, outcomes: rows };
}

/** Колл двумя исходами. EV совпадает с callEv. Частоту фолда функция не подставляет. */
export function callBreakdown(equity: PotEquity, pot: number, toCall: number): OutcomeEvResult {
  const summary = callEv(equity, pot, toCall);
  const breakdown = outcomeEv([
    { label: "Банк забран", probability: summary.equity, chips: summary.pot },
    { label: "Колл проигран", probability: 1 - summary.equity, chips: -summary.toCall },
  ]);
  return { ...breakdown, ev: summary.ev };
}

/** Чистый блеф. foldProbability обязана прийти от пользователя. */
export function bluffEv(foldProbability: number, potWon: number, lossIfCalled: number): OutcomeEvResult {
  const fold = assertProbability(foldProbability, "Частота фолда");
  const won = assertNonNegative(potWon, "Банк при фолде");
  const loss = assertNonNegative(lossIfCalled, "Потеря при колле");
  return outcomeEv([
    { label: "Соперник сбросил", probability: fold, chips: won },
    { label: "Соперник коллировал", probability: 1 - fold, chips: -loss },
  ]);
}

/**
 * Полублеф: фолд, колл с выигрышем банка и колл с потерей.
 * Эквити при колле и частоту фолда задаёт пользователь.
 */
export function semibluffEv(
  foldProbability: number,
  potWonIfFold: number,
  equityWhenCalled: PotEquity,
  potIfCalled: number,
  toCall: number,
): OutcomeEvResult {
  const fold = assertProbability(foldProbability, "Частота фолда");
  const won = assertNonNegative(potWonIfFold, "Банк при фолде");
  const share = potEquity(equityWhenCalled);
  const bank = assertNonNegative(potIfCalled, "Банк после колла соперника");
  const call = assertNonNegative(toCall, "Колл");
  const called = 1 - fold;
  return outcomeEv([
    { label: "Соперник сбросил", probability: fold, chips: won },
    { label: "Колл и банк забран", probability: called * share, chips: bank },
    { label: "Колл проигран", probability: called * (1 - share), chips: -call },
  ]);
}

function assertProbability(value: number, label: string): number {
  assertFiniteNumber(value, label);
  if (value < 0 || value > 1) throw new Error(`${label} должна быть от 0 до 1`);
  return value;
}

function gcd(left: number, right: number): number {
  if (!Number.isInteger(left) || !Number.isInteger(right)) return 1;
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a === 0 ? 1 : a;
}
