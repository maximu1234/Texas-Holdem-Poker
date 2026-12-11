import { describe, expect, it } from "vitest";
import { parseCards } from "../../src/domain/card.js";
import { equity } from "../../src/math/equity.js";
import { callEv, foldEv, potOdds } from "../../src/math/odds.js";
import { equityBetweenRanges } from "../../src/math/range-equity.js";
import { blockRange, emptyRange, withClassWeight } from "../../src/math/range.js";
import { potEquity } from "../../src/math/validate.js";
import { handleEquityMessage } from "../../src/workers/equity-handler.js";
import { planBetweenRanges, planRangeWork } from "../../src/ui/calc/range-job.js";
import { runEv, runHit, runOuts, runPot } from "../../src/ui/calc/views.js";
import { addCard, emptyGroups, selectionError, type SlotSpec } from "../../src/ui/cards/selection.js";
import { cellSnapshot, classNotation } from "../../src/ui/range/matrix.js";

const HERO = { id: "hero", title: "Карман героя", hint: "", min: 2, max: 2 };
const BOARD: SlotSpec = { id: "board", title: "Борд", hint: "", min: 0, max: 5, counts: [0, 3, 4, 5] };

describe("экраны вызывают ядро", () => {
  it("считает пот-оддсы 25 % и EV колла +10", () => {
    const direct = potOdds(150, 50);
    expect(direct.requiredEquity).toBe(0.25);
    expect(direct.ratio).toEqual({ pot: 3, call: 1 });
    expect(callEv(potEquity(0.3), 150, 50).ev).toBe(10);
    expect(foldEv().ev).toBe(0);

    const after = runPot({ mode: "after", potAfter: "150", potBefore: "", bet: "", toCall: "50", equityPercent: "30" });
    expect(after?.odds.requiredEquity).toBe(0.25);
    expect(after?.call?.ev).toBeCloseTo(10, 10);
    const before = runPot({ mode: "before", potAfter: "", potBefore: "100", bet: "50", toCall: "50", equityPercent: "" });
    expect(before?.odds.pot).toBe(150);
    expect(before?.odds.requiredEquity).toBe(0.25);
    expect(before?.call).toBeNull();
    expect(runPot({ mode: "after", potAfter: "", potBefore: "", bet: "", toCall: "", equityPercent: "" })).toBeNull();
  });

  it("не подставляет частоту фолда", () => {
    expect(runEv("bluff", { pot: "100", toCall: "", equity: "", fold: "", loss: "40", potWon: "" })).toBeNull();
    expect(runEv("semibluff", { pot: "150", toCall: "50", equity: "30", fold: "", loss: "", potWon: "100" })).toBeNull();
    const call = runEv("call", { pot: "150", toCall: "50", equity: "30", fold: "", loss: "", potWon: "" });
    expect(call?.ev).toBeCloseTo(10, 10);
    expect(call?.foldEv).toBe(0);
    expect(call?.outcomes.map((outcome) => outcome.contribution).reduce((sum, item) => sum + item, 0)).toBeCloseTo(10, 10);
  });

  it("даёт 9 аутсов флеша: 34,97 % к риверу и 9/46 на тёрне", () => {
    const flop = runOuts(parseCards("As Ks"), parseCards("Qs Js 2c"), "flush");
    expect(flop.exact.kind).toBe("hit-chance");
    expect(flop.exact.outs).toBe(9);
    expect(flop.exact.unseen).toBe(47);
    expect(flop.exact.nextCard).toBeCloseTo(9 / 47, 12);
    expect(flop.exact.twoCards).toBeCloseTo(1 - 703 / 1081, 12);
    expect(flop.heuristic.method).toBe("heuristic");
    expect(flop.heuristic.oneCard).toBeCloseTo(0.18, 12);
    expect(flop.heuristic.twoCards).toBeCloseTo(0.36, 12);
    expect(flop.riverGap).not.toBe(0);

    const turn = runHit(parseCards("As Ks"), parseCards("Qs Js 2c 9d"), "flush");
    expect(turn.outs).toBe(9);
    expect(turn.unseen).toBe(46);
    expect(turn.nextCard).toBeCloseTo(9 / 46, 12);
    expect(turn.twoCards).toBeNull();
    expect(turn.kind).not.toBe("equity");
  });

  it("убирает мёртвую карту из колоды и не показывает нулевую эквити на пустом вводе", () => {
    const board = parseCards("2c 3d 4h 5s");
    const open = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh")], board });
    const dead = equity({ hero: parseCards("As Ah"), opponents: [parseCards("Qd Qh")], board, dead: parseCards("9c") });
    expect(open.population).toBe(44);
    expect(dead.population).toBe(43);
    expect(() => equity({ hero: parseCards("As Ah"), opponents: [parseCards("Kd Kh")], board, dead: parseCards("As") })).toThrow(/дважды/);
  });

  it("меняет эквити вместе с весом клетки и не оживляет нулевой вес", () => {
    const board = parseCards("Kc Kd 7h 8s 9c");
    const hero = withClassWeight(emptyRange(), "AA", 1);
    const deuces = withClassWeight(emptyRange(), "22", 1);
    const kings = withClassWeight(withClassWeight(emptyRange(), "22", 0), "KK", 1);
    const againstDeuces = equityBetweenRanges(hero, deuces, board);
    const againstKings = equityBetweenRanges(hero, kings, board);
    expect(againstDeuces.equity).toBe(1);
    expect(againstKings.equity).toBe(0);
    expect(againstDeuces.method).toBe("exact");

    const blocked = blockRange(withClassWeight(emptyRange(), "72o", 0), parseCards("As Ah"));
    const report = blocked.classReport("72o");
    expect(report.rawWeightSum).toBe(0);
    expect(report.effectiveWeightSum).toBe(0);
    const aces = cellSnapshot(withClassWeight(emptyRange(), "AA", 1), parseCards("As Ah"), "AA");
    expect(aces.weight).toBe(1);
    expect(aces.live).toBe(1);
    expect(aces.rawSum).toBe(6);
    expect(aces.effectiveSum).toBe(1);
    expect(classNotation(0, 1)).toBe("AKs");
    expect(classNotation(1, 0)).toBe("AKo");
  });

  it("отказывает широкому префлопу двух диапазонов и считает речной случай", () => {
    const wide = planRangeWork(80_000, 0, 0);
    expect("blocked" in wide).toBe(true);
    const river = planBetweenRanges(
      withClassWeight(emptyRange(), "AA", 1),
      withClassWeight(emptyRange(), "22", 1),
      parseCards("Kc Kd 7h 8s 9c"),
      [],
    );
    expect(river).toEqual({ method: "auto" });
  });

  it("воркер диапазонов вызывает ту же функцию", () => {
    const hero = withClassWeight(emptyRange(), "AA", 1);
    const villain = withClassWeight(emptyRange(), "22", 1);
    const board = parseCards("2c 3d 4h 5s 9c");
    const response = handleEquityMessage({ id: 4, kind: "between-ranges", heroRange: hero, villainRange: villain, board });
    const direct = equityBetweenRanges(hero, villain, board);
    expect(response.ok).toBe(true);
    if (response.ok) expect(response.result.equity).toBe(direct.equity);
  });
});

describe("выбор карт", () => {
  it("не даёт взять одну карту дважды и не пускает короткий борд", () => {
    const slots = [HERO, BOARD];
    let groups = emptyGroups(slots);
    const first = addCard(groups, "hero", parseCards("As")[0], HERO);
    expect(first.error).toBeNull();
    groups = first.groups;
    const again = addCard(groups, "board", parseCards("As")[0], BOARD);
    expect(again.error).toMatch(/уже выбрана/);
    groups = { ...groups, hero: parseCards("As Ah"), board: parseCards("2c") };
    expect(selectionError(slots, groups)).toMatch(/Борд/);
  });
});
