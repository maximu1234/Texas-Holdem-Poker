import { cardKey, type Card } from "../domain/card.js";
import { cryptoRandomSource, seededRandomSource, type RandomSource } from "../domain/random.js";
import {
  DEFAULT_ENUMERATION_BUDGET,
  DEFAULT_MONTE_CARLO_TRIALS,
  RELIABLE_MONTE_CARLO_TRIALS,
} from "./budget.js";
import { combinations, sampleWithoutReplacement, withoutCards } from "./combine.js";
import { CalculationCancelled } from "./cancellation.js";
import { equity, equityAsync, type EquityOptions } from "./equity.js";
import { COMBO_COUNT, allCombos, blockRange, type RangeModel } from "./range.js";
import type { EquityInterval, PotEquity } from "./types.js";
import { assertBoard, assertCard, assertDistinct, assertHole, assertInteger, potEquity } from "./validate.js";

export interface RangeEquityResult {
  kind: "range-equity";
  /** heuristic, если веса взяты из учебного шаблона. Иначе способ расчёта досок. */
  method: "exact" | "enumerated" | "monte_carlo" | "heuristic";
  /** Как посчитаны доски. Учебный шаблон не делает этот расчёт выборкой сам по себе. */
  calculation: "exact" | "enumerated" | "monte_carlo";
  equity: PotEquity;
  win: number;
  tie: number;
  loss: number;
  cases: number;
  population: number;
  standardError: number | null;
  interval95: EquityInterval | null;
  reliable: boolean;
  weightModel: RangeModel["weightModel"];
  liveCombos: number;
  totalWeight: number;
  blockedCombos: number;
  zeroWeightCombos: number;
}

const Z95 = 1.96 as const;

function unitInterval(value: number): number {
  if (value < 0 && value > -1e-12) return 0;
  if (value > 1 && value < 1 + 1e-12) return 1;
  return value;
}

/**
 * Эквити конкретной руки против диапазона.
 * Каждая живая комбинация считается функцией equity(), затем усредняется по её эффективному весу.
 */
export function equityAgainstRange(
  hero: readonly Card[],
  range: RangeModel,
  board: readonly Card[],
  options: EquityOptions & { blockers?: readonly Card[] } = {},
): RangeEquityResult {
  const hole = assertHole(hero, "Рука героя");
  const street = assertBoard(board ?? []);
  const extra = options.blockers ?? [];
  if (!Array.isArray(extra)) throw new Error("Блокеры должны быть списком карт");
  extra.forEach(assertCard);
  const known = [hole[0], hole[1], ...street, ...extra];
  assertDistinct(known, "Одна и та же карта указана дважды");
  const blocked = blockRange(range, known);
  const live = blocked.liveComboIds();
  if (live.length === 0 || blocked.totalEffectiveWeight() === 0) {
    throw new Error("В диапазоне не осталось живых комбинаций");
  }

  const equityOptions = equityOptionsFrom(options);
  const parts = live.map((comboId) => {
    const combo = allCombos()[comboId];
    return {
      weight: blocked.effectiveWeight(comboId),
      result: equity({ hero: hole, opponents: [combo.cards], board: street, dead: extra }, equityOptions),
    };
  });
  return summarize(parts, range, countWeightGaps(range, known), live.length);
}

/**
 * Эквити одного диапазона против другого.
 * Пара комбинаций с общей картой в среднее не входит, веса остальных не растут.
 */
export function equityBetweenRanges(
  heroRange: RangeModel,
  villainRange: RangeModel,
  board: readonly Card[],
  options: EquityOptions & { blockers?: readonly Card[] } = {},
): RangeEquityResult {
  const street = assertBoard(board ?? []);
  const extra = options.blockers ?? [];
  if (!Array.isArray(extra)) throw new Error("Блокеры должны быть списком карт");
  extra.forEach(assertCard);
  assertDistinct([...street, ...extra], "Одна и та же карта указана дважды");
  const known = [...street, ...extra];
  const hero = blockRange(heroRange, known);
  const villain = blockRange(villainRange, known);
  const equityOptions = equityOptionsFrom(options);
  const parts: WeightedPart[] = [];
  for (const heroId of hero.liveComboIds()) {
    const heroCombo = allCombos()[heroId];
    for (const villainId of villain.liveComboIds()) {
      const villainCombo = allCombos()[villainId];
      if (sharesCard(heroCombo.cards, villainCombo.cards)) continue;
      const weight = hero.effectiveWeight(heroId) * villain.effectiveWeight(villainId);
      if (weight === 0) continue;
      parts.push({
        weight,
        result: equity({ hero: heroCombo.cards, opponents: [villainCombo.cards], board: street, dead: extra }, equityOptions),
      });
    }
  }
  if (parts.length === 0) throw new Error("В диапазоне не осталось живых комбинаций");
  const model = heroRange.weightModel === "heuristic" || villainRange.weightModel === "heuristic" ? "heuristic" : "specified";
  return summarize(parts, { ...villainRange, weightModel: model }, countWeightGaps(villainRange, known), parts.length);
}

function equityOptionsFrom(options: EquityOptions & { blockers?: readonly Card[] }): EquityOptions {
  const { blockers: _blockers, ...equityOptions } = options;
  return equityOptions;
}

function sharesCard(left: readonly [Card, Card], right: readonly [Card, Card]): boolean {
  const keys = new Set([cardKey(left[0]), cardKey(left[1])]);
  return keys.has(cardKey(right[0])) || keys.has(cardKey(right[1]));
}

interface WeightedPart {
  weight: number;
  result: ReturnType<typeof equity>;
}

function countWeightGaps(range: RangeModel, known: readonly Card[]): { blockedCombos: number; zeroWeightCombos: number } {
  let blockedCombos = 0;
  let zeroWeightCombos = 0;
  const blockedKeys = new Set(known.map(cardKey));
  for (let id = 0; id < COMBO_COUNT; id += 1) {
    const raw = range.weights[id];
    if (raw === 0) {
      zeroWeightCombos += 1;
      continue;
    }
    const combo = allCombos()[id];
    if (blockedKeys.has(cardKey(combo.cards[0])) || blockedKeys.has(cardKey(combo.cards[1]))) blockedCombos += 1;
  }
  return { blockedCombos, zeroWeightCombos };
}

function summarize(
  parts: readonly WeightedPart[],
  range: RangeModel,
  gaps: { blockedCombos: number; zeroWeightCombos: number },
  liveCombos: number,
): RangeEquityResult {
  const totalWeight = parts.reduce((sum, part) => sum + part.weight, 0);
  let equitySum = 0;
  let winSum = 0;
  let tieSum = 0;
  let lossSum = 0;
  let cases = 0;
  let population = 0;
  let variance = 0;
  let sawMonteCarlo = false;
  let sawEnumerated = false;
  let reliable = true;
  let standardErrorKnown = true;
  for (const part of parts) {
    const share = part.weight / totalWeight;
    equitySum += share * part.result.equity;
    winSum += share * part.result.win;
    tieSum += share * part.result.tie;
    lossSum += share * part.result.loss;
    cases += part.result.cases;
    population += part.result.population;
    if (part.result.method === "monte_carlo") {
      sawMonteCarlo = true;
      if (part.result.standardError === null) standardErrorKnown = false;
      else variance += share * share * part.result.standardError * part.result.standardError;
    } else if (part.result.method === "enumerated") sawEnumerated = true;
    if (!part.result.reliable) reliable = false;
  }
  const calculation = sawMonteCarlo ? "monte_carlo" : sawEnumerated ? "enumerated" : "exact";
  const standardError = calculation === "monte_carlo" && standardErrorKnown ? Math.sqrt(variance) : null;
  const interval95 =
    standardError === null
      ? null
      : { low: equitySum - Z95 * standardError, high: equitySum + Z95 * standardError, z: Z95 };
  return {
    kind: "range-equity",
    method: range.weightModel === "heuristic" ? "heuristic" : calculation,
    calculation,
    equity: potEquity(unitInterval(equitySum)),
    win: winSum,
    tie: tieSum,
    loss: lossSum,
    cases,
    population,
    standardError,
    interval95,
    reliable: calculation === "monte_carlo" ? reliable && standardError !== null : true,
    weightModel: range.weightModel,
    liveCombos,
    totalWeight,
    blockedCombos: gaps.blockedCombos,
    zeroWeightCombos: gaps.zeroWeightCombos,
  };
}

/** Участник общего расчёта: две карты или модель диапазона, без отдельной формулы. */
export type MatchupSeat =
  | { kind: "hand"; cards: readonly Card[] }
  | { kind: "range"; range: RangeModel };

export interface MatchupEquityInput {
  hero: MatchupSeat;
  opponents: readonly MatchupSeat[];
  board?: readonly Card[];
  dead?: readonly Card[];
}

export interface MatchupEquityResult {
  kind: "table-equity";
  /** Способ расчёта раскладов. Учебные веса сюда не подмешиваются. */
  method: "exact" | "enumerated" | "monte_carlo";
  /** specified, если ни один использованный диапазон не учебный. */
  weightModel: "specified" | "heuristic";
  players: number;
  equity: PotEquity;
  win: number;
  tie: number;
  loss: number;
  /** Успешные полные раздачи: перебранные расклады или принятые испытания. */
  cases: number;
  /** Попытки Монте-Карло вместе с отклонёнными наборами. У перебора нет. */
  attempts: number | null;
  population: number | null;
  standardError: number | null;
  interval95: EquityInterval | null;
  reliable: boolean;
}

interface SeatOption {
  cards: readonly [Card, Card];
  weight: number;
  keys: readonly [string, string];
}

interface SeatPlan {
  options: SeatOption[];
  weightModel: RangeModel["weightModel"] | null;
}

interface HandTuple {
  hands: readonly (readonly [Card, Card])[];
  weight: number;
}

const SCAN_LIMIT = 100_000;
const MAX_ATTEMPT_FACTOR = 80;
/** Сколько шагов обхода или попыток выборки делать подряд, прежде чем отдать очередь событий. */
const YIELD_EVERY_ATTEMPTS = 200;

type MatchupPlan = ReturnType<typeof planMatchup>;

type MatchupRun =
  | { kind: "sample"; plan: MatchupPlan; options: EquityOptions; deals: number | null }
  | { kind: "combine"; plan: MatchupPlan; tuples: HandTuple[]; deals: number };

/**
 * Эквити героя против списка оппонентов.
 * Герой и каждый оппонент — рука или диапазон. Вес набора — произведение исходных весов.
 * Конкретная рука имеет вес 1. Исключённые комбинации свой вес никому не отдают.
 */
export function equityMatchup(input: MatchupEquityInput, options: EquityOptions = {}): MatchupEquityResult {
  const run = beginMatchup(input, options);
  if (run.kind === "sample") return sampleMatchup(run.plan, run.options, run.deals);
  return combineTuples(run.tuples, run.plan, run.deals);
}

/**
 * Тот же расчёт, что у equityMatchup.
 * Порции отдают очередь событий, чтобы запасной путь без Worker можно было остановить.
 * Остановка не возвращает среднее по уже собранным испытаниям.
 */
export async function equityMatchupAsync(
  input: MatchupEquityInput,
  options: EquityOptions = {},
  shouldStop?: () => boolean,
): Promise<MatchupEquityResult> {
  await yieldToEventLoop();
  if (shouldStop?.()) throw new CalculationCancelled();
  const run = await beginMatchupAsync(input, options, shouldStop);
  if (shouldStop?.()) throw new CalculationCancelled();
  if (run.kind === "sample") return sampleMatchupAsync(run.plan, run.options, run.deals, shouldStop);
  return combineTuplesAsync(run.tuples, run.plan, run.deals, shouldStop);
}

function beginMatchup(input: MatchupEquityInput, options: EquityOptions): MatchupRun {
  const plan = planMatchup(input);
  const request = readRequest(options);
  const scan = scanTuples(seatOptions(plan), keepLimit(plan, request.budget));
  return finishScan(plan, options, scan, request);
}

async function beginMatchupAsync(
  input: MatchupEquityInput,
  options: EquityOptions,
  shouldStop?: () => boolean,
): Promise<MatchupRun> {
  const plan = planMatchup(input);
  const request = readRequest(options);
  const scan = await scanTuplesAsync(seatOptions(plan), keepLimit(plan, request.budget), shouldStop);
  if (shouldStop?.()) throw new CalculationCancelled();
  return finishScan(plan, options, scan, request);
}

function readRequest(options: EquityOptions): { budget: number; requested: "auto" | "enumerated" | "monte_carlo" } {
  const budget = options.budget === undefined ? DEFAULT_ENUMERATION_BUDGET : assertInteger(options.budget, "Бюджет перебора");
  if (budget < 1) throw new Error("Бюджет перебора должен быть не меньше 1");
  const requested = options.method ?? "auto";
  if (requested !== "auto" && requested !== "enumerated" && requested !== "monte_carlo") {
    throw new Error("Неизвестный метод эквити");
  }
  return { budget, requested };
}

function seatOptions(plan: MatchupPlan): (readonly SeatOption[])[] {
  return plan.seats.map((seat) => seat.options);
}

function keepLimit(plan: MatchupPlan, budget: number): number {
  return plan.boards > budget ? 0 : Math.floor(budget / plan.boards);
}

function finishScan(
  plan: MatchupPlan,
  options: EquityOptions,
  scan: { tuples: HandTuple[]; complete: boolean },
  request: { budget: number; requested: "auto" | "enumerated" | "monte_carlo" },
): MatchupRun {
  if (scan.complete && scan.tuples.length === 0) {
    throw new Error("Нет совместимых наборов: карты участников пересекаются");
  }
  const deals = scan.complete ? scan.tuples.length * plan.boards : null;
  const withinBudget = deals !== null && deals <= request.budget;
  const sample = !withinBudget || (request.requested === "monte_carlo" && plan.missing > 0 && (deals ?? 2) > 1);
  if (sample) {
    if (request.requested === "enumerated") {
      throw new Error("Полный перебор не выполнен: объём больше бюджета в 20000 раскладов. Диапазон не обрезается");
    }
    return { kind: "sample", plan, options, deals };
  }
  return { kind: "combine", plan, tuples: scan.tuples, deals: deals ?? 0 };
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const timer = (globalThis as { setTimeout?: (fn: () => void, delay: number) => void }).setTimeout;
    if (!timer) {
      resolve();
      return;
    }
    timer(resolve, 0);
  });
}

function planMatchup(input: MatchupEquityInput): {
  seats: SeatPlan[];
  board: readonly Card[];
  dead: readonly Card[];
  boards: number;
  missing: number;
  weightModel: "specified" | "heuristic";
  players: number;
} {
  if (!input || typeof input !== "object") throw new Error("Нет данных для эквити");
  if (!Array.isArray(input.opponents) || input.opponents.length < 1) {
    throw new Error("Нужен хотя бы один оппонент");
  }
  if (input.opponents.length > 9) throw new Error("Оппонентов не больше девяти");
  const board = assertBoard(input.board ?? []);
  const dead = input.dead ?? [];
  if (!Array.isArray(dead)) throw new Error("Мёртвые карты должны быть списком");
  dead.forEach(assertCard);

  const roster = [input.hero, ...input.opponents];
  const concrete: Card[] = [...board, ...dead];
  const holes: (readonly [Card, Card] | null)[] = roster.map((seat, index) => {
    const label = `Игрок ${index + 1}`;
    if (!seat || (seat.kind !== "hand" && seat.kind !== "range")) throw new Error(`${label}: не задан тип участия`);
    if (seat.kind === "hand") {
      const hole = assertHole(seat.cards, label);
      concrete.push(hole[0], hole[1]);
      return hole;
    }
    if (!seat.range || !Array.isArray(seat.range.weights)) throw new Error(`${label}: диапазон не задан`);
    return null;
  });
  assertDistinct(concrete, "Одна и та же карта указана дважды");

  const seats = roster.map((seat, index) => {
    const label = `игрока ${index + 1}`;
    if (seat.kind === "hand") {
      const hole = holes[index];
      if (!hole) throw new Error(`Игрок ${index + 1}: рука не собрана`);
      return { options: [seatOption(hole, 1)], weightModel: null };
    }
    return { options: rangeOptions(seat.range, concrete, label), weightModel: seat.range.weightModel };
  });

  const missing = 5 - board.length;
  const unseen = 52 - roster.length * 2 - board.length - dead.length;
  if (unseen < missing) throw new Error("В колоде недостаточно карт для борда");
  const boards = missing === 0 ? 1 : combinations(unseen, missing);
  if (boards < 1) throw new Error("Нет ни одного допустимого расклада");
  const weightModel = seats.some((seat) => seat.weightModel === "heuristic") ? "heuristic" : "specified";
  return { seats, board, dead, boards, missing, weightModel, players: roster.length };
}

function seatOption(cards: readonly [Card, Card], weight: number): SeatOption {
  return { cards, weight, keys: [cardKey(cards[0]), cardKey(cards[1])] };
}

function rangeOptions(range: RangeModel, known: readonly Card[], label: string): SeatOption[] {
  const blocked = new Set(known.map(cardKey));
  const combos = allCombos();
  const options: SeatOption[] = [];
  let positive = 0;
  let blockedPositive = 0;
  for (let id = 0; id < COMBO_COUNT; id += 1) {
    const raw = range.weights[id];
    if (!(raw > 0)) continue;
    positive += 1;
    const combo = combos[id];
    const keys: readonly [string, string] = [cardKey(combo.cards[0]), cardKey(combo.cards[1])];
    if (blocked.has(keys[0]) || blocked.has(keys[1])) {
      blockedPositive += 1;
      continue;
    }
    options.push({ cards: combo.cards, weight: raw, keys });
  }
  if (options.length > 0) return options;
  if (positive === 0) throw new Error(`В диапазоне ${label} остались только нулевые веса`);
  if (blockedPositive === positive) {
    throw new Error(`Все комбинации диапазона ${label} заблокированы известными картами`);
  }
  throw new Error(`В диапазоне ${label} не осталось живых комбинаций`);
}

interface ScanState {
  tuples: HandTuple[];
  chosen: SeatOption[];
  used: Set<string>;
  found: number;
  visits: number;
  complete: boolean;
}

function scanTuples(groups: readonly (readonly SeatOption[])[], maxKeep: number): { tuples: HandTuple[]; complete: boolean } {
  const state = emptyScan();
  walkTuples(state, groups, 0, maxKeep);
  return { tuples: state.tuples, complete: state.complete };
}

async function scanTuplesAsync(
  groups: readonly (readonly SeatOption[])[],
  maxKeep: number,
  shouldStop?: () => boolean,
): Promise<{ tuples: HandTuple[]; complete: boolean }> {
  const state = emptyScan();
  await walkTuplesAsync(state, groups, 0, maxKeep, shouldStop);
  return { tuples: state.tuples, complete: state.complete };
}

function emptyScan(): ScanState {
  return { tuples: [], chosen: [], used: new Set<string>(), found: 0, visits: 0, complete: true };
}

function walkTuples(state: ScanState, groups: readonly (readonly SeatOption[])[], index: number, maxKeep: number): void {
  if (!state.complete) return;
  if (index === groups.length) {
    recordTuple(state, maxKeep);
    return;
  }
  for (const option of groups[index]) {
    if (!state.complete) return;
    if (!noteVisit(state)) return;
    if (optionBlocked(state, option)) continue;
    descend(state, option);
    walkTuples(state, groups, index + 1, maxKeep);
    ascend(state, option);
  }
}

async function walkTuplesAsync(
  state: ScanState,
  groups: readonly (readonly SeatOption[])[],
  index: number,
  maxKeep: number,
  shouldStop?: () => boolean,
): Promise<void> {
  if (!state.complete) return;
  if (index === groups.length) {
    recordTuple(state, maxKeep);
    return;
  }
  for (const option of groups[index]) {
    if (!state.complete) return;
    if (!noteVisit(state)) return;
    if (state.visits % YIELD_EVERY_ATTEMPTS === 0) {
      await yieldToEventLoop();
      if (shouldStop?.()) throw new CalculationCancelled();
    }
    if (optionBlocked(state, option)) continue;
    descend(state, option);
    await walkTuplesAsync(state, groups, index + 1, maxKeep, shouldStop);
    ascend(state, option);
  }
}

function noteVisit(state: ScanState): boolean {
  state.visits += 1;
  if (state.visits > SCAN_LIMIT) {
    state.complete = false;
    return false;
  }
  return true;
}

function optionBlocked(state: ScanState, option: SeatOption): boolean {
  return state.used.has(option.keys[0]) || state.used.has(option.keys[1]);
}

function descend(state: ScanState, option: SeatOption): void {
  state.used.add(option.keys[0]);
  state.used.add(option.keys[1]);
  state.chosen.push(option);
}

function ascend(state: ScanState, option: SeatOption): void {
  state.chosen.pop();
  state.used.delete(option.keys[0]);
  state.used.delete(option.keys[1]);
}

function recordTuple(state: ScanState, maxKeep: number): void {
  state.found += 1;
  if (state.found > maxKeep) {
    state.complete = false;
    return;
  }
  let weight = 1;
  for (const option of state.chosen) weight *= option.weight;
  state.tuples.push({ hands: state.chosen.map((option) => option.cards), weight });
}

interface WeightTotals {
  weightSum: number;
  equitySum: number;
  winSum: number;
  tieSum: number;
  lossSum: number;
  enumerated: boolean;
}

function combineTuples(tuples: readonly HandTuple[], plan: MatchupPlan, deals: number): MatchupEquityResult {
  const totals = emptyWeights();
  for (const tuple of tuples) addWeighted(totals, tuple, scoreTuple(tuple, plan));
  return finishWeights(totals, plan, deals);
}

async function combineTuplesAsync(
  tuples: readonly HandTuple[],
  plan: MatchupPlan,
  deals: number,
  shouldStop?: () => boolean,
): Promise<MatchupEquityResult> {
  const totals = emptyWeights();
  for (const tuple of tuples) {
    if (shouldStop?.()) throw new CalculationCancelled();
    const scored = plan.missing >= 2 ? await equityAsync(tupleInput(tuple, plan), { method: "enumerated" }) : scoreTuple(tuple, plan);
    addWeighted(totals, tuple, scored);
    await yieldToEventLoop();
  }
  if (shouldStop?.()) throw new CalculationCancelled();
  return finishWeights(totals, plan, deals);
}

function emptyWeights(): WeightTotals {
  return { weightSum: 0, equitySum: 0, winSum: 0, tieSum: 0, lossSum: 0, enumerated: false };
}

function tupleInput(tuple: HandTuple, plan: MatchupPlan) {
  return {
    hero: tuple.hands[0],
    opponents: tuple.hands.slice(1),
    board: plan.board,
    dead: plan.dead,
  };
}

function scoreTuple(tuple: HandTuple, plan: MatchupPlan) {
  return equity(tupleInput(tuple, plan), { method: "enumerated" });
}

function addWeighted(totals: WeightTotals, tuple: HandTuple, result: ReturnType<typeof equity>): void {
  totals.weightSum += tuple.weight;
  totals.equitySum += tuple.weight * result.equity;
  totals.winSum += tuple.weight * result.win;
  totals.tieSum += tuple.weight * result.tie;
  totals.lossSum += tuple.weight * result.loss;
  if (result.method === "enumerated") totals.enumerated = true;
}

function finishWeights(totals: WeightTotals, plan: MatchupPlan, deals: number): MatchupEquityResult {
  if (!(totals.weightSum > 0)) throw new Error("Сумма весов совместимых наборов равна нулю");
  return finishMatchup({
    method: totals.enumerated ? "enumerated" : "exact",
    weightModel: plan.weightModel,
    players: plan.players,
    equity: totals.equitySum / totals.weightSum,
    win: totals.winSum / totals.weightSum,
    tie: totals.tieSum / totals.weightSum,
    loss: totals.lossSum / totals.weightSum,
    cases: deals,
    attempts: null,
    population: deals,
    standardError: null,
  });
}

interface SampleState {
  attempts: number;
  successes: number;
  mean: number;
  m2: number;
  wins: number;
  ties: number;
  losses: number;
}

function sampleMatchup(plan: MatchupPlan, options: EquityOptions, population: number | null): MatchupEquityResult {
  const run = sampleSetup(plan, options);
  while (run.state.successes < run.trials) drawSuccess(run.state, run.groups, plan, run.random, run.maxAttempts);
  return finishSample(run.state, run.trials, plan, population);
}

async function sampleMatchupAsync(
  plan: MatchupPlan,
  options: EquityOptions,
  population: number | null,
  shouldStop?: () => boolean,
): Promise<MatchupEquityResult> {
  const run = sampleSetup(plan, options);
  let chunk = 0;
  while (run.state.successes < run.trials) {
    if (chunk === 0 && shouldStop?.()) throw new CalculationCancelled();
    drawSuccess(run.state, run.groups, plan, run.random, run.maxAttempts);
    chunk += 1;
    if (chunk >= YIELD_EVERY_ATTEMPTS) {
      chunk = 0;
      await yieldToEventLoop();
    }
  }
  if (shouldStop?.()) throw new CalculationCancelled();
  return finishSample(run.state, run.trials, plan, population);
}

function sampleSetup(plan: MatchupPlan, options: EquityOptions) {
  const trials = options.trials === undefined ? DEFAULT_MONTE_CARLO_TRIALS : assertInteger(options.trials, "Число испытаний");
  if (trials < 1) throw new Error("Число испытаний должно быть не меньше 1");
  if (options.seed !== undefined) assertInteger(options.seed, "Сид");
  const random = options.seed === undefined ? cryptoRandomSource() : seededRandomSource(options.seed);
  const state: SampleState = { attempts: 0, successes: 0, mean: 0, m2: 0, wins: 0, ties: 0, losses: 0 };
  return {
    trials,
    random,
    groups: plan.seats.map((seat) => seat.options),
    maxAttempts: trials * MAX_ATTEMPT_FACTOR,
    state,
  };
}

function drawSuccess(
  state: SampleState,
  groups: readonly (readonly SeatOption[])[],
  plan: MatchupPlan,
  random: RandomSource,
  maxAttempts: number,
): void {
  state.attempts += 1;
  if (state.attempts > maxAttempts) {
    throw new Error(
      "Не удалось набрать достаточно допустимых испытаний: слишком много наборов отклонено из-за пересечения карт. Это не доказательство, что совместимых наборов нет",
    );
  }
  const picked = groups.map((optionsForSeat) => pickWeighted(optionsForSeat, random));
  if (handsConflict(picked)) return;
  const extra = plan.missing === 0 ? [] : sampleWithoutReplacement(remainingDeck(picked, plan.board, plan.dead), plan.missing, random);
  const scored = equity({
    hero: picked[0].cards,
    opponents: picked.slice(1).map((option) => option.cards),
    board: [...plan.board, ...extra],
    dead: plan.dead,
  });
  state.successes += 1;
  const share = scored.equity;
  const delta = share - state.mean;
  state.mean += delta / state.successes;
  state.m2 += delta * (share - state.mean);
  if (scored.win === 1) state.wins += 1;
  else if (scored.loss === 1) state.losses += 1;
  else state.ties += 1;
}

function finishSample(state: SampleState, trials: number, plan: MatchupPlan, population: number | null): MatchupEquityResult {
  if (state.successes !== trials) throw new Error("Выборка собрала не все испытания");
  const variance = state.successes > 1 ? state.m2 / (state.successes - 1) : 0;
  const standardError = state.successes > 1 ? Math.sqrt(variance / state.successes) : null;
  return finishMatchup({
    method: "monte_carlo",
    weightModel: plan.weightModel,
    players: plan.players,
    equity: state.mean,
    win: state.wins / state.successes,
    tie: state.ties / state.successes,
    loss: state.losses / state.successes,
    cases: state.successes,
    attempts: state.attempts,
    population,
    standardError,
  });
}

function pickWeighted(options: readonly SeatOption[], random: RandomSource): SeatOption {
  let total = 0;
  for (const option of options) total += option.weight;
  const ticket = (random.nextInt(0x100000000) / 0x100000000) * total;
  let cursor = 0;
  for (const option of options) {
    cursor += option.weight;
    if (ticket < cursor) return option;
  }
  return options[options.length - 1];
}

function handsConflict(picked: readonly SeatOption[]): boolean {
  const seen = new Set<string>();
  for (const option of picked) {
    if (seen.has(option.keys[0]) || seen.has(option.keys[1])) return true;
    seen.add(option.keys[0]);
    seen.add(option.keys[1]);
  }
  return false;
}

function remainingDeck(picked: readonly SeatOption[], board: readonly Card[], dead: readonly Card[]): readonly Card[] {
  const used: Card[] = [...board, ...dead];
  for (const option of picked) used.push(option.cards[0], option.cards[1]);
  return withoutCards(used);
}

function finishMatchup(result: {
  method: MatchupEquityResult["method"];
  weightModel: MatchupEquityResult["weightModel"];
  players: number;
  equity: number;
  win: number;
  tie: number;
  loss: number;
  cases: number;
  attempts: number | null;
  population: number | null;
  standardError: number | null;
}): MatchupEquityResult {
  const equityValue = unitInterval(result.equity);
  const interval95 =
    result.standardError === null
      ? null
      : {
          low: equityValue - Z95 * result.standardError,
          high: equityValue + Z95 * result.standardError,
          z: Z95,
        };
  return {
    kind: "table-equity",
    method: result.method,
    weightModel: result.weightModel,
    players: result.players,
    equity: potEquity(equityValue),
    win: result.win,
    tie: result.tie,
    loss: result.loss,
    cases: result.cases,
    attempts: result.attempts,
    population: result.population,
    standardError: result.standardError,
    interval95,
    reliable: result.method === "monte_carlo" ? result.cases >= RELIABLE_MONTE_CARLO_TRIALS && result.standardError !== null : true,
  };
}
