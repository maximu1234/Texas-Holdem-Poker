import { describe, expect, it } from "vitest";
import { parseCard, parseCards } from "../../src/domain/card.js";
import { equity } from "../../src/math/equity.js";
import { equityAgainstRange, equityBetweenRanges } from "../../src/math/range-equity.js";
import {
  COMBO_COUNT,
  HAND_CLASS_COUNT,
  allCombos,
  blockRange,
  combosOfClass,
  emptyRange,
  fullRange,
  handClasses,
  openingNotations,
  openingRange,
  rangeFromClasses,
  withClassWeight,
  withComboWeight,
  type Position,
} from "../../src/math/range.js";

const POSITIONS: readonly Position[] = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];

describe("1326 комбинаций", () => {
  it("содержит каждую пару карт ровно один раз", () => {
    const combos = allCombos();
    expect(combos).toHaveLength(COMBO_COUNT);
    expect(new Set(combos.map((combo) => `${combo.cards[0].rank}${combo.cards[0].suit}|${combo.cards[1].rank}${combo.cards[1].suit}`)).size).toBe(1326);
    expect(handClasses()).toHaveLength(HAND_CLASS_COUNT);
  });

  it("даёт паре 6 комбинаций, одномастной 4 и разномастной 12", () => {
    expect(combosOfClass("AA")).toHaveLength(6);
    expect(combosOfClass("AKs").every((combo) => combo.shape === "suited")).toBe(true);
    expect(combosOfClass("AKs")).toHaveLength(4);
    expect(combosOfClass("AKo")).toHaveLength(12);
    const shapes = { pair: 0, suited: 0, offsuit: 0 };
    for (const combo of allCombos()) shapes[combo.shape] += 1;
    expect(shapes).toEqual({ pair: 13 * 6, suited: 78 * 4, offsuit: 78 * 12 });
  });
});

describe("веса и блокеры", () => {
  it("туз в руке оставляет 3 комбинации AA, не увеличивая их вес", () => {
    const range = rangeFromClasses(["AA", "AKo"], 1);
    const raw = range.weights.slice();
    const blocked = blockRange(range, parseCards("As"));
    const report = blocked.classReport("AA");
    expect(report.combos).toBe(6);
    expect(report.liveCombos).toBe(3);
    expect(report.rawWeightSum).toBe(6);
    expect(report.effectiveWeightSum).toBe(3);
    expect(range.weights).toEqual(raw);
    for (const combo of combosOfClass("AA")) {
      const usesAce = combo.cards.some((card) => card.rank === 14 && card.suit === "s");
      expect(blocked.effectiveWeight(combo.id)).toBe(usesAce ? 0 : 1);
    }
  });

  it("доля живого веса считается отдельно и не переписывает сырой вес", () => {
    const range = withClassWeight(emptyRange(), "AA", 0.5);
    const open = blockRange(range, []);
    const blocked = blockRange(range, parseCards("As"));
    const survivor = combosOfClass("AA").find((combo) => combo.cards.every((card) => card.suit !== "s"));
    expect(survivor).toBeDefined();
    expect(open.shareOfLiveWeight(survivor!.id)).toBeCloseTo(0.5 / 3, 12);
    expect(blocked.shareOfLiveWeight(survivor!.id)).toBeCloseTo(0.5 / 1.5, 12);
    expect(blocked.effectiveWeight(survivor!.id)).toBe(0.5);
    expect(range.weights[survivor!.id]).toBe(0.5);
  });

  it("не оживляет комбинацию с нулевым весом", () => {
    const dead = combosOfClass("AA").find((combo) => combo.cards.every((card) => card.suit !== "s"))!;
    const range = withComboWeight(rangeFromClasses(["AA"], 1), dead.cards[0], dead.cards[1], 0);
    const blocked = blockRange(range, parseCards("As"));
    expect(range.weights[dead.id]).toBe(0);
    expect(blocked.effectiveWeight(dead.id)).toBe(0);
    expect(blocked.classReport("AA").liveCombos).toBe(2);
    expect(blocked.liveComboIds()).not.toContain(dead.id);
  });

  it("вычёркивает конфликт с бордом и повтор блокера", () => {
    const range = rangeFromClasses(["AA", "KK"], 1);
    const blocked = blockRange(range, parseCards("Kc"));
    expect(blocked.classReport("KK").liveCombos).toBe(3);
    expect(blocked.classReport("AA").liveCombos).toBe(6);
    expect(() => blockRange(range, parseCards("As As"))).toThrow(/повторяется/);
    expect(() => withClassWeight(range, "AA", 1.01)).toThrow(/от 0 до 1/);
    expect(() => withClassWeight(range, "AA", -0.01)).toThrow(/от 0 до 1/);
    expect(() => withComboWeight(range, parseCard("As"), parseCard("Ah"), Number.NaN)).toThrow(/конечн/);
    expect(() => withComboWeight(range, parseCard("As"), parseCard("Ah"), Number.POSITIVE_INFINITY)).toThrow(/конечн/);
    expect(withComboWeight(range, parseCard("As"), parseCard("Ah"), 0).weights.filter((weight) => weight === 0).length).toBeGreaterThan(0);
    expect(fullRange(0).weights.every((weight) => weight === 0)).toBe(true);
    expect(fullRange(1).weights.every((weight) => weight === 1)).toBe(true);
  });
});

describe("учебные шаблоны", () => {
  it("расширяет открытие от ранней позиции к баттону и не называет его решённым", () => {
    const counts = Object.fromEntries(POSITIONS.map((position) => [position, openingNotations(position).length]));
    expect(counts.UTG).toBeLessThan(counts.HJ);
    expect(counts.HJ).toBeLessThan(counts.CO);
    expect(counts.CO).toBeLessThan(counts.BTN);
    expect(counts.SB).toBeGreaterThan(counts.CO);
    expect(counts.SB).toBeLessThan(counts.BTN);
    for (const notation of openingNotations("UTG")) expect(openingNotations("HJ")).toContain(notation);
    for (const notation of openingNotations("HJ")) expect(openingNotations("CO")).toContain(notation);
    for (const notation of openingNotations("CO")) expect(openingNotations("BTN")).toContain(notation);
    for (const notation of openingNotations("CO")) expect(openingNotations("SB")).toContain(notation);
    expect(openingNotations("BTN").every((notation) => openingNotations("SB").includes(notation))).toBe(false);

    const bands: Record<Exclude<Position, "SB" | "BB">, [number, number]> = {
      UTG: [0.15, 0.18],
      HJ: [0.2, 0.25],
      CO: [0.25, 0.35],
      BTN: [0.4, 0.5],
    };
    for (const position of POSITIONS) {
      const range = openingRange(position);
      const live = blockRange(range, []).liveComboIds().length;
      expect(range.weightModel).toBe("heuristic");
      expect(range.role).toBe(position === "BB" ? "defend" : "open");
      expect(live / COMBO_COUNT).toBeGreaterThan(0);
      if (position !== "SB" && position !== "BB") {
        const [low, high] = bands[position];
        expect(live / COMBO_COUNT).toBeGreaterThanOrEqual(low);
        expect(live / COMBO_COUNT).toBeLessThanOrEqual(high);
      }
    }
    expect(blockRange(openingRange("BB"), []).liveComboIds().length).toBeGreaterThan(
      blockRange(openingRange("UTG"), []).liveComboIds().length,
    );
  });
});

describe("эквити против диапазона", () => {
  const board = parseCards("Kc Kd 7h 8s 9c");
  const hero = parseCards("As Ah");

  it("учитывает веса и не берёт нулевые или конфликтные комбинации", () => {
    let range = emptyRange();
    range = withComboWeight(range, parseCard("Ks"), parseCard("Qh"), 0.25);
    range = withComboWeight(range, parseCard("2s"), parseCard("2d"), 0.75);
    range = withComboWeight(range, parseCard("As"), parseCard("5d"), 1);
    range = withComboWeight(range, parseCard("7s"), parseCard("7d"), 0);
    range = withComboWeight(range, parseCard("Kc"), parseCard("2c"), 1);
    const result = equityAgainstRange(hero, range, board);
    const kings = equity({ hero, opponents: [parseCards("Ks Qh")], board });
    const deuces = equity({ hero, opponents: [parseCards("2s 2d")], board });
    expect(kings.equity).toBe(0);
    expect(deuces.equity).toBe(1);
    expect(result.calculation).toBe("exact");
    expect(result.method).toBe("exact");
    expect(result.equity).toBeCloseTo(0.75, 12);
    expect(result.equity).toBeCloseTo((0.25 * kings.equity + 0.75 * deuces.equity) / 1, 12);
    expect(result.liveCombos).toBe(2);
    expect(result.totalWeight).toBeCloseTo(1, 12);
    expect(result.blockedCombos).toBe(2);
    expect(result.win).toBeCloseTo(0.75, 12);
    expect(result.loss).toBeCloseTo(0.25, 12);
    expect(result.tie).toBe(0);
  });

  it("при одинаковых весах совпадает со средним двух точных эквити", () => {
    let range = emptyRange();
    range = withComboWeight(range, parseCard("Ks"), parseCard("Qh"), 1);
    range = withComboWeight(range, parseCard("2s"), parseCard("2d"), 1);
    const result = equityAgainstRange(hero, range, board);
    const kings = equity({ hero, opponents: [parseCards("Ks Qh")], board });
    const deuces = equity({ hero, opponents: [parseCards("2s 2d")], board });
    expect(result.equity).toBeCloseTo((kings.equity + deuces.equity) / 2, 12);
    expect(result.cases).toBe(2);
  });

  it("одна комбинация повторяет прямой вызов, а выборка остаётся выборкой", () => {
    const pocket = parseCards("Ks Kh");
    const range = withComboWeight(emptyRange(), pocket[0], pocket[1], 1);
    const direct = equity({ hero, opponents: [pocket], board: [] }, { method: "monte_carlo", trials: 300, seed: 5 });
    const sampled = equityAgainstRange(hero, range, [], { method: "monte_carlo", trials: 300, seed: 5 });
    expect(sampled.method).toBe("monte_carlo");
    expect(sampled.calculation).toBe("monte_carlo");
    expect(sampled.equity).toBe(direct.equity);
    expect(sampled.win).toBe(direct.win);
    expect(sampled.tie).toBe(direct.tie);
    expect(sampled.loss).toBe(direct.loss);
    expect(sampled.cases).toBe(300);
    expect(sampled.standardError).toBe(direct.standardError);
    expect(sampled.reliable).toBe(false);
  });

  it("учебный шаблон не подписывает расчёт как точный результат солвера", () => {
    const result = equityAgainstRange(parseCards("2c 3d"), openingRange("UTG"), parseCards("As Ks Qs Js Ts"));
    expect(result.method).toBe("heuristic");
    expect(result.calculation).toBe("exact");
    expect(result.equity).toBeCloseTo(0.5, 12);
    expect(result.liveCombos).toBeGreaterThan(0);
    expect(result.liveCombos).toBeLessThan(blockRange(openingRange("UTG"), []).liveComboIds().length);
  });

  it("два диапазона усредняет пары и вычёркивает общую карту", () => {
    const heroRange = withComboWeight(emptyRange(), parseCard("As"), parseCard("Ah"), 1);
    let villain = emptyRange();
    villain = withComboWeight(villain, parseCard("Ks"), parseCard("Qh"), 0.25);
    villain = withComboWeight(villain, parseCard("2s"), parseCard("2d"), 0.75);
    villain = withComboWeight(villain, parseCard("As"), parseCard("5d"), 1);
    const paired = equityBetweenRanges(heroRange, villain, board);
    const single = equityAgainstRange(hero, villain, board);
    expect(paired.equity).toBeCloseTo(single.equity, 12);
    expect(paired.equity).toBeCloseTo(0.75, 12);
    expect(paired.liveCombos).toBe(2);
    expect(paired.method).toBe("exact");
  });

  it("не возвращает нулевую эквити, когда живых комбинаций нет", () => {
    expect(() => equityAgainstRange(hero, emptyRange(), board)).toThrow(/живых комбинаций/);
    const blockedPocket = withComboWeight(emptyRange(), parseCard("As"), parseCard("Ac"), 1);
    expect(() => equityAgainstRange(hero, blockedPocket, board)).toThrow(/живых комбинаций/);
  });
});
