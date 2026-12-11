import { compareHands, evaluate } from "../domain/hand.js";
import type { Card } from "../domain/card.js";
import { cryptoRandomSource, seededRandomSource, type RandomSource } from "../domain/random.js";
import { combinations, forEachCombination, sampleWithoutReplacement, withoutCards } from "./combine.js";
import type { EquityResult, PotEquity } from "./types.js";
import {
  DEFAULT_ENUMERATION_BUDGET,
  DEFAULT_MONTE_CARLO_TRIALS,
  RELIABLE_MONTE_CARLO_TRIALS,
} from "./budget.js";
import { assertBoard, assertCard, assertDistinct, assertHole, assertInteger, potEquity } from "./validate.js";

export { DEFAULT_ENUMERATION_BUDGET, DEFAULT_MONTE_CARLO_TRIALS, RELIABLE_MONTE_CARLO_TRIALS };

const Z95 = 1.96 as const;

export interface EquityInput {
  hero: readonly Card[];
  opponents: readonly (readonly Card[])[];
  board: readonly Card[];
  /** Карт нет в колоде. В руку и на борд они не попадают. */
  dead?: readonly Card[];
}

export interface EquityOptions {
  /** auto выбирает перебор или выборку по бюджету. */
  method?: "auto" | "enumerated" | "monte_carlo";
  budget?: number;
  trials?: number;
  seed?: number;
}

interface Tally {
  shares: number;
  wins: number;
  ties: number;
  losses: number;
  cases: number;
  mean: number;
  m2: number;
}

export function equity(input: EquityInput, options: EquityOptions = {}): EquityResult {
  const prepared = prepareEquity(input);
  const { hero, opponents, board, deck, missing, population } = prepared;

  const budget = options.budget === undefined ? DEFAULT_ENUMERATION_BUDGET : assertInteger(options.budget, "Бюджет перебора");
  if (budget < 1) throw new Error("Бюджет перебора должен быть не меньше 1");
  const requested = options.method ?? "auto";
  if (requested !== "auto" && requested !== "enumerated" && requested !== "monte_carlo") {
    throw new Error("Неизвестный метод эквити");
  }

  if (missing === 0 || population === 1) {
    return finish(scoreFixed(hero, opponents, board), population, "exact");
  }
  const enumerate = requested === "enumerated" || (requested === "auto" && population <= budget);
  if (enumerate) {
    return finish(enumerateBoards(hero, opponents, board, deck, missing), population, "enumerated");
  }
  const trials = options.trials === undefined ? DEFAULT_MONTE_CARLO_TRIALS : assertInteger(options.trials, "Число испытаний");
  if (trials < 1) throw new Error("Число испытаний должно быть не меньше 1");
  if (options.seed !== undefined) assertInteger(options.seed, "Сид");
  const random = options.seed === undefined ? cryptoRandomSource() : seededRandomSource(options.seed);
  return finishMonteCarlo(sampleBoards(hero, opponents, board, deck, missing, trials, random), population, trials);
}

/**
 * Тот же расчёт, что у equity.
 * Длинный полный перебор периодически отдаёт цикл событий, чтобы вызывающий поток мог дышать.
 */
export async function equityAsync(input: EquityInput, options: EquityOptions = {}): Promise<EquityResult> {
  if ((options.method ?? "auto") !== "enumerated") return equity(input, options);
  const { hero, opponents, board, deck, missing } = prepareEquity(input);
  if (missing < 2) return equity(input, options);
  const population = combinations(deck.length, missing);
  const tally = await enumerateBoardsYielding(hero, opponents, board, deck, missing);
  return finish(tally, population, "enumerated");
}

function prepareEquity(input: EquityInput): {
  hero: readonly [Card, Card];
  opponents: (readonly [Card, Card])[];
  board: readonly Card[];
  deck: readonly Card[];
  missing: number;
  population: number;
} {
  const hero = assertHole(input.hero, "Рука героя");
  if (!Array.isArray(input.opponents) || input.opponents.length < 1) {
    throw new Error("Нужна хотя бы одна известная рука соперника");
  }
  const opponents = input.opponents.map((hole, index) => assertHole(hole, `Рука соперника ${index + 1}`));
  const board = assertBoard(input.board ?? []);
  const dead = input.dead ?? [];
  if (!Array.isArray(dead)) throw new Error("Мёртвые карты должны быть списком");
  dead.forEach(assertCard);
  const known = [hero[0], hero[1], ...opponents.flat(), ...board, ...dead];
  assertDistinct(known, "Одна и та же карта указана дважды");
  const deck = withoutCards(known);
  const missing = 5 - board.length;
  if (deck.length < missing) throw new Error("В колоде недостаточно карт для борда");
  const population = combinations(deck.length, missing);
  if (population < 1) throw new Error("Нет ни одного допустимого расклада");
  return { hero, opponents, board, deck, missing, population };
}

function scoreFixed(hero: readonly [Card, Card], opponents: readonly (readonly [Card, Card])[], board: readonly Card[]): Tally {
  const tally = emptyTally();
  const hands = buffers(hero, opponents, board.length);
  writeBoard(hands, board, 0);
  addOutcome(tally, hands);
  return tally;
}

function enumerateBoards(
  hero: readonly [Card, Card],
  opponents: readonly (readonly [Card, Card])[],
  board: readonly Card[],
  deck: readonly Card[],
  missing: number,
): Tally {
  const tally = emptyTally();
  const hands = buffers(hero, opponents, 5);
  forEachCombination(deck, missing, (extra) => {
    placeExtra(hands, board, extra);
    addOutcome(tally, hands);
  });
  return tally;
}

async function enumerateBoardsYielding(
  hero: readonly [Card, Card],
  opponents: readonly (readonly [Card, Card])[],
  board: readonly Card[],
  deck: readonly Card[],
  missing: number,
): Promise<Tally> {
  const tally = emptyTally();
  const hands = buffers(hero, opponents, 5);
  const extra: Card[] = new Array(missing);
  const lastFirst = deck.length - missing;
  for (let first = 0; first <= lastFirst; first += 1) {
    extra[0] = deck[first];
    const rest = deck.slice(first + 1);
    forEachCombination(rest, missing - 1, (tail) => {
      for (let index = 0; index < tail.length; index += 1) extra[index + 1] = tail[index];
      placeExtra(hands, board, extra);
      addOutcome(tally, hands);
    });
    await yieldToEventLoop();
  }
  return tally;
}

function placeExtra(hands: Card[][], board: readonly Card[], extra: readonly Card[]): void {
  writeBoard(hands, board, extra.length);
  for (let index = 0; index < extra.length; index += 1) {
    const card = extra[index];
    for (const hand of hands) hand[2 + board.length + index] = card;
  }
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

function sampleBoards(
  hero: readonly [Card, Card],
  opponents: readonly (readonly [Card, Card])[],
  board: readonly Card[],
  deck: readonly Card[],
  missing: number,
  trials: number,
  random: RandomSource,
): Tally {
  const tally = emptyTally();
  const hands = buffers(hero, opponents, 5);
  for (let trial = 0; trial < trials; trial += 1) {
    placeExtra(hands, board, sampleWithoutReplacement(deck, missing, random));
    addOutcome(tally, hands);
  }
  return tally;
}

function buffers(hero: readonly [Card, Card], opponents: readonly (readonly [Card, Card])[], boardLength: number): Card[][] {
  const make = (hole: readonly [Card, Card]) => {
    const hand: Card[] = [hole[0], hole[1]];
    for (let index = 0; index < boardLength; index += 1) hand.push(hand[0]);
    return hand;
  };
  return [make(hero), ...opponents.map((hole) => make(hole))];
}

function writeBoard(hands: Card[][], board: readonly Card[], extra: number): void {
  for (const hand of hands) {
    for (let index = 0; index < board.length; index += 1) hand[2 + index] = board[index];
    hand.length = 2 + board.length + extra;
  }
}

function addOutcome(tally: Tally, hands: readonly Card[][]): void {
  const values = hands.map((hand) => evaluate(hand));
  let best = values[0];
  for (let index = 1; index < values.length; index += 1) {
    if (compareHands(values[index], best) > 0) best = values[index];
  }
  let winners = 0;
  for (const value of values) {
    if (compareHands(value, best) === 0) winners += 1;
  }
  const heroBest = compareHands(values[0], best) === 0;
  const share = heroBest ? 1 / winners : 0;
  tally.cases += 1;
  tally.shares += share;
  if (!heroBest) tally.losses += 1;
  else if (winners === 1) tally.wins += 1;
  else tally.ties += 1;
  const delta = share - tally.mean;
  tally.mean += delta / tally.cases;
  tally.m2 += delta * (share - tally.mean);
}

function emptyTally(): Tally {
  return { shares: 0, wins: 0, ties: 0, losses: 0, cases: 0, mean: 0, m2: 0 };
}

function finish(tally: Tally, population: number, method: "exact" | "enumerated"): EquityResult {
  const cases = tally.cases;
  if (cases !== population) throw new Error("Перебор рассмотрел не все расклады");
  return {
    kind: "equity",
    method,
    equity: share(tally.shares / cases),
    win: tally.wins / cases,
    tie: tally.ties / cases,
    loss: tally.losses / cases,
    cases,
    population,
    standardError: null,
    interval95: null,
    reliable: true,
  };
}

function finishMonteCarlo(tally: Tally, population: number, trials: number): EquityResult {
  if (tally.cases !== trials) throw new Error("Выборка собрала не все испытания");
  const equity = share(tally.shares / trials);
  const variance = trials > 1 ? tally.m2 / (trials - 1) : 0;
  const standardError = trials > 1 ? Math.sqrt(variance / trials) : null;
  const interval95 =
    standardError === null
      ? null
      : {
          low: equity - Z95 * standardError,
          high: equity + Z95 * standardError,
          z: Z95,
        };
  return {
    kind: "equity",
    method: "monte_carlo",
    equity,
    win: tally.wins / trials,
    tie: tally.ties / trials,
    loss: tally.losses / trials,
    cases: trials,
    population,
    standardError,
    interval95,
    reliable: trials >= RELIABLE_MONTE_CARLO_TRIALS && standardError !== null,
  };
}

function share(value: number): PotEquity {
  return potEquity(value);
}
