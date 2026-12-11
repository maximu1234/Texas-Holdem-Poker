import { describe, expect, it } from "vitest";
import { cardKey, parseCards, type Card } from "../../src/domain/card.js";
import { equity, type EquityInput } from "../../src/math/equity.js";
import { fullDeck } from "../../src/math/combine.js";
import { CalculationCancelled } from "../../src/math/cancellation.js";
import { equityMatchup, equityMatchupAsync, type MatchupEquityInput, type MatchupSeat } from "../../src/math/range-equity.js";
import { allCombos, emptyRange, openingRange, withComboWeight, type RangeModel } from "../../src/math/range.js";
import { handleEquityMessage } from "../../src/workers/equity-handler.js";
import { closeEquityWorker, requestEquityMatchup, type EquityPort } from "../../src/workers/equity-client.js";
import type { EquityJob, EquityJobResponse } from "../../src/workers/equity-handler.js";

const RIVER = parseCards("8c 4h 5s 9d 3c");
const DRY = parseCards("2c 3d 4h 5s 9c");

function hand(text: string): MatchupSeat {
  return { kind: "hand", cards: parseCards(text) };
}

function weighed(pairs: readonly (readonly [string, number])[]): { kind: "range"; range: RangeModel } {
  let range = emptyRange();
  for (const [text, weight] of pairs) {
    const [left, right] = parseCards(text);
    range = withComboWeight(range, left, right, weight);
  }
  return { kind: "range", range };
}

function matchup(hero: MatchupSeat, opponents: readonly MatchupSeat[], board: readonly Card[] = RIVER, dead?: readonly Card[]): MatchupEquityInput {
  return { hero, opponents, board, dead };
}

describe("общий расчёт эквити", () => {
  it("две конкретные руки оппонентов дают ту же долю банка, что equity()", () => {
    const input = matchup(hand("As Ah"), [hand("Kd Kh"), hand("Qd Qh")], DRY);
    const result = equityMatchup(input);
    const direct = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh"), parseCards("Qd Qh")], board: DRY });
    expect(result.players).toBe(3);
    expect(result.equity).toBe(direct.equity);
    expect(result.win).toBe(direct.win);
    expect(result.method).toBe("exact");
    expect(result.weightModel).toBe("specified");
  });

  it("смешивает конкретную руку и диапазон одним средним", () => {
    const result = equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh"), weighed([["Qd Qh", 0.25], ["Jd Jh", 0.75]])], DRY));
    const kings = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh"), parseCards("Qd Qh")], board: DRY });
    const jacks = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh"), parseCards("Jd Jh")], board: DRY });
    expect(result.equity).toBeCloseTo((0.25 * kings.equity + 0.75 * jacks.equity) / 1, 12);
    expect(result.players).toBe(3);
  });

  it("усредняет два диапазона произведением весов", () => {
    const result = equityMatchup(
      matchup(hand("As Ah"), [weighed([["Kd Kh", 0.5]]), weighed([["Qd Qh", 0.4], ["Jd Jh", 0.2]])], DRY),
    );
    const queens = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh"), parseCards("Qd Qh")], board: DRY });
    const jacks = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh"), parseCards("Jd Jh")], board: DRY });
    const expected = (0.5 * 0.4 * queens.equity + 0.5 * 0.2 * jacks.equity) / (0.5 * 0.4 + 0.5 * 0.2);
    expect(result.equity).toBeCloseTo(expected, 12);
  });

  it("считает три диапазона и конфликт первой руки с третьей", () => {
    const hero = hand("As Ah");
    const first = weighed([["Ks Kh", 1]]);
    const second = weighed([["2c 2d", 1]]);
    const third = weighed([
      ["7c 7d", 0.2],
      ["8d 8h", 0.6],
      ["Ks Qh", 0.9],
    ]);
    const result = equityMatchup(matchup(hero, [first, second, third]));
    const win = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh"), parseCards("2c 2d"), parseCards("7c 7d")],
      board: RIVER,
    });
    const lose = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh"), parseCards("2c 2d"), parseCards("8d 8h")],
      board: RIVER,
    });
    expect(win.equity).toBe(1);
    expect(lose.equity).toBe(0);
    expect(result.equity).toBeCloseTo((0.2 * 1 + 0.6 * 0) / 0.8, 12);
    expect(result.players).toBe(4);
  });

  it("диапазон героя против конкретной руки сохраняет веса героя", () => {
    const result = equityMatchup(matchup(weighed([["As Ah", 0.25], ["7c 7d", 0.75]]), [hand("Ks Kh")]));
    const aces = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Ks Kh")], board: RIVER });
    const sevens = equity({ hero: parseCards("7c 7d"), opponents: [parseCards("Ks Kh")], board: RIVER });
    expect(aces.equity).toBe(1);
    expect(sevens.equity).toBe(0);
    expect(result.equity).toBeCloseTo(0.25, 12);
  });

  it("диапазон героя против двух диапазонов перемножает три веса", () => {
    const result = equityMatchup(
      matchup(weighed([["As Ah", 0.8]]), [weighed([["Kd Kh", 0.5]]), weighed([["Qd Qh", 0.25]])], DRY),
    );
    const direct = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Kd Kh"), parseCards("Qd Qh")],
      board: DRY,
    });
    expect(result.equity).toBeCloseTo(direct.equity, 12);
    expect(0.8 * 0.5 * 0.25).toBeCloseTo(0.1, 12);
  });

  it("исключает конфликт первого диапазона со вторым", () => {
    const result = equityMatchup(
      matchup(hand("As Ah"), [weighed([["Ks Kh", 1], ["Qd Qh", 1]]), weighed([["Ks Qd", 1], ["Jd Jh", 1]])], DRY),
    );
    const only = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Qd Qh"), parseCards("Jd Jh")],
      board: DRY,
    });
    const other = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh"), parseCards("Jd Jh")],
      board: DRY,
    });
    expect(result.equity).toBeCloseTo((only.equity + other.equity) / 2, 12);
  });

  it("не переносит вес заблокированной комбинации на оставшиеся", () => {
    const range = weighed([
      ["7c 7d", 0.2],
      ["8d 8h", 0.6],
      ["8c 6c", 0.5],
    ]);
    const before = range.range.weights.slice();
    const result = equityMatchup(matchup(hand("As Ah"), [hand("Ks Kh"), hand("2c 2d"), range]));
    expect(result.equity).toBeCloseTo(0.25, 12);
    expect(range.range.weights).toEqual(before);
  });

  it("отличает нулевые веса от полной блокировки и от конфликта наборов", () => {
    expect(() => equityMatchup(matchup(hand("As Ah"), [weighed([])]))).toThrow(/нулевые веса/);
    expect(() =>
      equityMatchup(matchup(hand("Kd Kh"), [weighed([["As Ah", 1], ["Ad Ac", 1]])], DRY, parseCards("As Ah Ad"))),
    ).toThrow(/заблокированы/);
    expect(() => equityMatchup(matchup(hand("As Ah"), [weighed([["Ks Kh", 1]]), weighed([["Ks Kh", 1]])], DRY))).toThrow(
      /Нет совместимых наборов/,
    );
    expect(() => equityMatchup(matchup(hand("As Ah"), [hand("As Kd")]))).toThrow(/дважды/);
    expect(() => equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh")], parseCards("As 3d 4h 5s 9c")))).toThrow(/дважды/);
    expect(() => equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh")], DRY, parseCards("Kd")))).toThrow(/дважды/);
  });

  it("при равных весах совпадает с невзвешенным средним", () => {
    const result = equityMatchup(matchup(hand("As Ah"), [hand("Ks Kh"), hand("2c 2d"), weighed([["7c 7d", 1], ["8d 8h", 1]])]));
    const win = lineup(["Ks Kh", "2c 2d", "7c 7d"]);
    const lose = lineup(["Ks Kh", "2c 2d", "8d 8h"]);
    expect(result.equity).toBeCloseTo((win.equity + lose.equity) / 2, 12);
  });

  it("изменение одного веса меняет эквити на его вклад", () => {
    const even = equityMatchup(matchup(hand("As Ah"), [weighed([["7c 7d", 1], ["8d 8h", 1]])]));
    const shifted = equityMatchup(matchup(hand("As Ah"), [weighed([["7c 7d", 0.2], ["8d 8h", 0.6]])]));
    expect(even.equity).toBeCloseTo(0.5, 12);
    expect(shifted.equity).toBeCloseTo(0.25, 12);
  });

  it("умножение весов одного диапазона на 10 не меняет эквити", () => {
    const small = equityMatchup(matchup(hand("As Ah"), [weighed([["7c 7d", 0.02], ["8d 8h", 0.06]])]));
    const scaled = equityMatchup(matchup(hand("As Ah"), [weighed([["7c 7d", 0.2], ["8d 8h", 0.6]])]));
    expect(scaled.equity).toBeCloseTo(small.equity, 12);
  });

  it("разные положительные множители нескольких диапазонов сокращаются", () => {
    const base = equityMatchup(
      matchup(weighed([["As Ah", 0.2], ["7c 7d", 0.2]]), [weighed([["Kd Kh", 0.1]]), weighed([["Qd Qh", 0.25]])], DRY),
    );
    const scaled = equityMatchup(
      matchup(weighed([["As Ah", 0.4], ["7c 7d", 0.4]]), [weighed([["Kd Kh", 0.5]]), weighed([["Qd Qh", 1]])], DRY),
    );
    expect(scaled.equity).toBeCloseTo(base.equity, 12);
  });

  it("ручной знаменатель совпадает с перебором на малом ривере", () => {
    const win = lineup(["Ks Kh", "2c 2d", "7c 7d"]);
    const lose = lineup(["Ks Kh", "2c 2d", "8d 8h"]);
    const numerator = 0.2 * win.equity + 0.6 * lose.equity;
    const denominator = 0.2 + 0.6;
    const result = equityMatchup(
      matchup(hand("As Ah"), [weighed([["Ks Kh", 1]]), weighed([["2c 2d", 1]]), weighed([["7c 7d", 0.2], ["8d 8h", 0.6], ["Ks Qh", 0.9]])]),
    );
    expect(result.equity).toBeCloseTo(numerator / denominator, 12);
    expect(result.cases).toBe(2);
  });

  it("делит банк пополам, на три и на четыре и ставит нуль проигравшему герою", () => {
    const royal = parseCards("As Ks Qs Js Ts");
    const half = equityMatchup(matchup(hand("As Kd"), [hand("Ah Kc"), hand("Tc Td")], DRY));
    const third = equityMatchup(matchup(hand("2c 3d"), [hand("4c 5d"), hand("6c 7d")], royal));
    const quarter = equityMatchup(matchup(hand("2c 3d"), [hand("4c 5d"), hand("6c 7d"), hand("8c 9d")], royal));
    const lost = equityMatchup(matchup(hand("8d 7c"), [hand("As Kd")], DRY));
    expect(half.equity).toBeCloseTo(1 / 2, 12);
    expect(half.tie).toBe(1);
    expect(third.equity).toBeCloseTo(1 / 3, 12);
    expect(quarter.equity).toBeCloseTo(1 / 4, 12);
    expect(lost.equity).toBe(0);
    expect(lost.loss).toBe(1);
    expect(half.method).toBe("exact");
  });

  it("на ривере остаётся точным расчётом, даже если запрошена выборка", () => {
    const result = equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh")], DRY), { method: "monte_carlo", trials: 50, seed: 1 });
    expect(result.method).toBe("exact");
    expect(result.standardError).toBeNull();
    expect(result.cases).toBe(1);
  });

  it("повторяет выборку при том же зерне и ставит погрешность по долям банка", () => {
    const board = parseCards("Kc 9d 9h 8s 3c");
    const input = matchup(
      hand("As Ah"),
      [weighed([["9s 2d", 0.9], ["4c 5d", 0.1]]), weighed([["2d 4h", 0.9], ["6c 7h", 0.1]])],
      board,
    );
    const options = { method: "auto" as const, budget: 1, trials: 4000, seed: 11 };
    const first = equityMatchup(input, options);
    const second = equityMatchup(input, options);
    expect(first).toEqual(second);
    expect(first.method).toBe("monte_carlo");
    expect(first.cases).toBe(4000);
    expect(first.attempts).toBeGreaterThan(first.cases);
    const kingsLow = lineupOf("As Ah", ["9s 2d", "6c 7h"], board);
    const junkKing = lineupOf("As Ah", ["4c 5d", "2d 4h"], board);
    const junkJunk = lineupOf("As Ah", ["4c 5d", "6c 7h"], board);
    const exact = (0.09 * kingsLow.equity + 0.09 * junkKing.equity + 0.01 * junkJunk.equity) / 0.19;
    const sequential = 0.9 * kingsLow.equity + 0.09 * junkKing.equity + 0.01 * junkJunk.equity;
    expect(first.equity).toBeCloseTo(exact, 1);
    expect(Math.abs(first.equity - sequential)).toBeGreaterThan(0.2);
    expect(first.standardError).not.toBeNull();
    expect(first.interval95).toEqual({
      low: first.equity - 1.96 * (first.standardError ?? 0),
      high: first.equity + 1.96 * (first.standardError ?? 0),
      z: 1.96,
    });
    const mean = exact;
    const variance = mean * (1 - mean);
    expect(first.standardError ?? 0).toBeCloseTo(Math.sqrt(variance / 4000), 2);
    expect(exact).toBeGreaterThanOrEqual((first.interval95?.low ?? 0) - 1e-9);
    expect(exact).toBeLessThanOrEqual((first.interval95?.high ?? 1) + 1e-9);
  });

  it("сходится к полному перебору, когда карты борда ещё не открыты", () => {
    const board = parseCards("2c 3d 4h 5s");
    const input = matchup(hand("As Ah"), [hand("Kd Kh")], board);
    const exact = equityMatchup(input);
    const sampled = equityMatchup(input, { method: "monte_carlo", trials: 3000, seed: 5 });
    expect(exact.method).toBe("enumerated");
    expect(exact.population).toBe(44);
    expect(sampled.method).toBe("monte_carlo");
    expect(sampled.equity).toBeCloseTo(exact.equity, 1);
    expect(sampled.cases).toBe(3000);
    expect(sampled.attempts).toBe(3000);
  });

  it("останавливает выборку при слишком частых конфликтах и не называет это пустым набором", () => {
    const heroCards = new Set(parseCards("9c 9d").map(cardKey));
    const light = parseCards("2c 3d");
    const other = parseCards("4h 5s");
    const reserved = new Set([...heroCards, ...light.map(cardKey), ...other.map(cardKey)]);
    const partners = fullDeck()
      .filter((card) => card.rank !== 14 || card.suit !== "s")
      .filter((card) => !reserved.has(cardKey(card)))
      .slice(0, 30)
      .map((card) => `${"23456789TJQKA"[card.rank - 2]}${card.suit}`);
    const left = heavyAce(partners, "2c 3d", 0.0001);
    const right = heavyAce(partners, "4h 5s", 0.0001);
    expect(() =>
      equityMatchup(matchup(hand("9c 9d"), [{ kind: "range", range: left }, { kind: "range", range: right }], []), {
        trials: 20,
      }),
    ).toThrow(/допустимых испытаний/);
    try {
      equityMatchup(matchup(hand("9c 9d"), [{ kind: "range", range: left }, { kind: "range", range: right }], []), {
        trials: 20,
      });
    } catch (error) {
      expect(error instanceof Error ? error.message : "").not.toMatch(/Нет совместимых наборов/);
    }
  });

  it("переходит к выборке выше бюджета и перебирает всё, что внутри бюджета", () => {
    const flop = matchup(hand("As Ah"), [hand("Kd Kh")], parseCards("2c 3d 4h"));
    const under = equityMatchup(flop);
    const over = equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh")], []), { trials: 30, seed: 2 });
    const refused = () => equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh")], []), { method: "enumerated" });
    expect(under.method).toBe("enumerated");
    expect(under.population).toBe(990);
    expect(over.method).toBe("monte_carlo");
    expect(over.cases).toBe(30);
    expect(refused).toThrow(/не обрезается/);
  });

  it("не подменяет широкий диапазон первой комбинацией", () => {
    const input = matchup(hand("As Ah"), [weighed([["7c 7d", 0.2], ["8d 8h", 0.6]])]);
    const sampled = equityMatchup(input, { budget: 1, trials: 4000, seed: 9 });
    expect(sampled.method).toBe("monte_carlo");
    expect(sampled.equity).toBeCloseTo(0.25, 1);
    expect(sampled.equity).not.toBeCloseTo(1, 1);
    expect(sampled.equity).not.toBeCloseTo(0, 1);
  });

  it("принимает одного оппонента и девять, десятого отвергает", () => {
    const alone = equityMatchup(matchup(hand("As Ah"), [hand("Kd Kh")], DRY));
    const holes = ["Kd Kh", "Qd Qh", "Jd Jh", "7d 7h", "5d 5h", "4d 4s", "6d 5c", "4c 6s", "7c 5s"];
    const quiet = parseCards("2c 3d 8h 9s Tc");
    const crowd = equityMatchup(matchup(hand("As Ah"), holes.map(hand), quiet));
    expect(alone.players).toBe(2);
    expect(alone.equity).toBe(1);
    expect(crowd.players).toBe(10);
    expect(crowd.equity).toBe(1);
    expect(crowd.method).toBe("exact");
    expect(() => equityMatchup(matchup(hand("As Ah"), [...holes, "5d 5h"].map(hand), DRY))).toThrow(/девяти/);
    expect(() => equityMatchup({ hero: hand("As Ah"), opponents: [], board: DRY })).toThrow(/оппонент/);
  });

  it("помечает учебный шаблон отдельно от метода расчёта", () => {
    const result = equityMatchup(matchup(hand("As Ah"), [{ kind: "range", range: openingRange("UTG") }], DRY));
    expect(result.weightModel).toBe("heuristic");
    expect(result.method).toBe("exact");
  });

  it("порционный расчёт совпадает с прямым и не отдаёт часть выборки после остановки", async () => {
    const sampled = matchup(hand("As Ah"), [hand("Kd Kh")], []);
    const options = { method: "monte_carlo" as const, trials: 400, seed: 11 };
    const direct = equityMatchup(sampled, options);
    await expect(equityMatchupAsync(sampled, options)).resolves.toEqual(direct);

    const flop = matchup(hand("As Ah"), [hand("Kd Kh")], parseCards("2c 3d 4h"));
    await expect(equityMatchupAsync(flop)).resolves.toEqual(equityMatchup(flop));

    let stop = false;
    const started = Date.now();
    const pending = equityMatchupAsync(sampled, { method: "monte_carlo", trials: 40_000, seed: 11 }, () => stop);
    await new Promise((resolve) => setTimeout(resolve, 25));
    stop = true;
    await expect(pending).rejects.toBeInstanceOf(CalculationCancelled);
    expect(Date.now() - started).toBeLessThan(1_000);
    await expect(pending).rejects.toEqual(expect.not.objectContaining({ equity: expect.anything(), cases: expect.anything() }));

    let generation = 1;
    const stale = equityMatchupAsync(sampled, { method: "monte_carlo", trials: 20_000, seed: 1 }, () => generation !== 1);
    const fresh = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      generation = 2;
      return equityMatchupAsync(sampled, { method: "monte_carlo", trials: 200, seed: 4 }, () => generation !== 2);
    })();
    await expect(stale).rejects.toBeInstanceOf(CalculationCancelled);
    const completed = await fresh;
    expect(completed.cases).toBe(200);
    expect(completed).toEqual(equityMatchup(sampled, { method: "monte_carlo", trials: 200, seed: 4 }));
  });

  it("останавливает предварительный обход наборов и не возвращает часть", async () => {
    const blocked = new Set(parseCards("Kd Kh 8c 4h 5s 9d 3c").map(cardKey));
    let range = emptyRange();
    let added = 0;
    for (const combo of allCombos()) {
      const [left, right] = combo.cards;
      if (blocked.has(cardKey(left)) || blocked.has(cardKey(right))) continue;
      range = withComboWeight(range, left, right, 1);
      added += 1;
      if (added === 250) break;
    }
    const input = matchup(hand("Kd Kh"), [{ kind: "range", range }]);
    const direct = equityMatchup(input);
    await expect(equityMatchupAsync(input)).resolves.toEqual(direct);

    let checks = 0;
    let timers = 0;
    const original = globalThis.setTimeout;
    globalThis.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) => {
      timers += 1;
      return original(fn, delay, ...args);
    }) as typeof setTimeout;
    try {
      const pending = equityMatchupAsync(input, {}, () => {
        checks += 1;
        return checks > 1;
      });
      const outcome = await pending.then(
        (value) => ({ kind: "value" as const, value }),
        (error: unknown) => ({ kind: "error" as const, error, timers, checks }),
      );
      expect(outcome.kind).toBe("error");
      if (outcome.kind === "error") {
        expect(outcome.error).toBeInstanceOf(CalculationCancelled);
        expect(outcome.error).not.toHaveProperty("cases");
        expect(outcome.error).not.toHaveProperty("equity");
        expect(outcome.checks).toBe(2);
        expect(outcome.timers).toBeGreaterThanOrEqual(2);
      }
    } finally {
      globalThis.setTimeout = original;
    }
  });

  it("воркер считает тот же расклад и закрытие отклоняет ожидание", async () => {
    const input = matchup(hand("As Ah"), [hand("Kd Kh")], DRY);
    const direct = equityMatchup(input);
    const port = new LoopPort();
    await expect(requestEquityMatchup(port, input)).resolves.toEqual(direct);
    const hung = new HangPort();
    const pending = requestEquityMatchup(hung, input);
    closeEquityWorker(hung);
    await expect(pending).rejects.toThrow(/закрыт/);
    expect(hung.terminated).toBe(true);
  });
});

function lineup(opponents: readonly string[]): ReturnType<typeof equity> {
  return lineupOf("As Ah", opponents, RIVER);
}

function lineupOf(hero: string, opponents: readonly string[], board: readonly Card[]): ReturnType<typeof equity> {
  const input: EquityInput = {
    hero: parseCards(hero),
    opponents: opponents.map((text) => parseCards(text)),
    board,
  };
  return equity(input);
}

function heavyAce(partners: readonly string[], light: string, lightWeight: number): RangeModel {
  const ace = parseCards("As")[0];
  let range = emptyRange();
  for (const partner of partners) {
    range = withComboWeight(range, ace, parseCards(partner)[0], 1);
  }
  const [left, right] = parseCards(light);
  return withComboWeight(range, left, right, lightWeight);
}

class LoopPort implements EquityPort {
  terminated = false;
  private listener: ((event: { data: EquityJobResponse }) => void) | null = null;
  postMessage(message: EquityJob): void {
    const result = handleEquityMessage(message);
    queueMicrotask(() => this.listener?.({ data: result }));
  }
  addEventListener(type: string, listener: (event: { data: EquityJobResponse } & { message?: string }) => void): void {
    if (type === "message") this.listener = listener;
  }
  removeEventListener(): void {
    this.listener = null;
  }
  terminate(): void {
    this.terminated = true;
  }
}

class HangPort implements EquityPort {
  terminated = false;
  postMessage(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
  terminate(): void {
    this.terminated = true;
  }
}
