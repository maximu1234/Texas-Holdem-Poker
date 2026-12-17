import { describe, expect, it } from "vitest";
import {
  advise,
  buildFacts,
  classifySpot,
  scoreLegalActions,
  sortWithinGroup,
} from "../../src/coach/advice.js";
import { pickRecommended } from "../../src/coach/scoring.js";
import type { ActionScore, FactSnapshot } from "../../src/coach/types.js";
import { callEv, foldEv, potOdds } from "../../src/math/odds.js";
import { potEquity } from "../../src/math/validate.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { chipsInPlay, observe } from "../../src/observation/observe.js";
import { TrainerPort } from "../../src/ui/table/trainer-port.js";
import { BotSession, createSeededDeckFactory } from "../../src/ui/table/bot-session.js";
import { HeadsUpTable } from "../../src/ui/table/session.js";
import { presetById } from "../../src/ui/table/bot-presets.js";

function latest(hand: Hand, seat: number) {
  return observe(hand, seat, { frame: hand.frameCount() - 1 });
}

function heroFacingRaise(seed = 42) {
  const hand = new Hand({
    stacks: [200, 200],
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    random: seededRandomSource(seed),
  });
  const view0 = latest(hand, 0);
  if (view0.actor === 0 && view0.legalActions.some((a) => a.type === "raise")) {
    hand.act({ seat: 0, type: "raise", to: 6 });
  }
  return latest(hand, 1);
}

function withStrength(facts: FactSnapshot, value: number): FactSnapshot {
  return {
    ...facts,
    strengthEstimate: { value, method: "unavailable" },
  };
}

/** Граничный facing-bet с явными pot/toCall (реальный контракт FactSnapshot). */
function facingBetFacts(pot: number, toCall: number, strength: number): FactSnapshot {
  const odds = potOdds(pot, toCall);
  return {
    kind: "fact-snapshot",
    street: "preflop",
    phase: "betting",
    pot,
    toCall,
    activeCount: 2,
    holeCardCount: 2,
    boardCount: 0,
    seatsFromButton: 1,
    legal: [
      { type: "fold", checkWasAvailable: false },
      { type: "call", amount: toCall },
      { type: "raise", minTo: toCall * 2, maxTo: 200 },
    ],
    potOdds: {
      pot: odds.pot,
      toCall: odds.toCall,
      requiredEquity: odds.requiredEquity,
      ratioPot: odds.ratio.pot,
      ratioCall: odds.ratio.call,
    },
    improvingOuts: null,
    strengthEstimate: { value: strength, method: "unavailable" },
  };
}

describe("двухэтапная модель скоринга", () => {
  it("положительный estimated EV call → recommended call, не raise", () => {
    const facts = facingBetFacts(10, 5, 0.7);
    const scores = scoreLegalActions(facts);
    const call = scores.find((s) => s.action.type === "call")!;
    const expected = callEv(potEquity(0.7), 10, 5);
    expect(expected.ev).toBeGreaterThan(0);
    expect(call.ev).toBeCloseTo(expected.ev, 10);
    expect(call.scoreKind).toBe("estimated-chip-ev");
    expect(call.comparableGroup).toBe("facing-bet-ev");
    const recommended = pickRecommended(scores, facts);
    expect(recommended?.action.type).toBe("call");
    const raise = scores.find((s) => s.action.type === "raise");
    expect(raise?.comparableGroup).toBe("aside-aggression");
    expect(raise?.ev).toBeNull();
  });

  it("отрицательный estimated EV call → recommended fold", () => {
    const facts = facingBetFacts(10, 5, 0.2);
    const scores = scoreLegalActions(facts);
    const call = scores.find((s) => s.action.type === "call")!;
    expect(call.ev!).toBeLessThan(0);
    const recommended = pickRecommended(scores, facts);
    expect(recommended?.action.type).toBe("fold");
    expect(recommended?.scoreKind).toBe("estimated-chip-ev");
    expect(recommended?.ev).toBe(0);
    expect(foldEv().ev).toBe(0);
  });

  it("нулевой estimated EV call: fold и call с score 0, рекомендация из группы EV", () => {
    const need = potOdds(10, 5).requiredEquity;
    const facts = facingBetFacts(10, 5, need);
    const scores = scoreLegalActions(facts);
    const call = scores.find((s) => s.action.type === "call")!;
    expect(Math.abs(call.ev!)).toBeLessThan(1e-9);
    const fold = scores.find((s) => s.action.type === "fold")!;
    expect(fold.ev).toBe(0);
    expect(fold.score).toBe(0);
    expect(call.score).toBeCloseTo(0, 9);
    const recommended = pickRecommended(scores, facts);
    expect(recommended?.comparableGroup).toBe("facing-bet-ev");
    expect(["fold", "call"]).toContain(recommended?.action.type);
  });

  it("raise не участвует в EV-сортировке и без ev", () => {
    const view = heroFacingRaise(7);
    const facts = buildFacts(view);
    expect(classifySpot(facts)).toBe("facing-bet");
    const scores = scoreLegalActions(facts);
    const ranked = scores.filter((s) => s.comparableGroup === "facing-bet-ev");
    expect(ranked.every((s) => s.action.type === "fold" || s.action.type === "call")).toBe(true);
    const raise = scores.find((s) => s.action.type === "raise");
    expect(raise).toBeDefined();
    expect(raise!.comparableGroup).toBe("aside-aggression");
    expect(raise!.ev).toBeNull();
    expect(raise!.scoreKind).toBe("heuristic-quality");
    const sorted = sortWithinGroup(ranked);
    expect(sorted[0]).toEqual(pickRecommended(scores, facts));
  });

  it("sortWithinGroup запрещает смешение групп", () => {
    const view = heroFacingRaise(3);
    const scores = scoreLegalActions(buildFacts(view));
    const mixed = [
      scores.find((s) => s.comparableGroup === "facing-bet-ev")!,
      scores.find((s) => s.comparableGroup === "aside-aggression")!,
    ];
    expect(() => sortWithinGroup(mixed)).toThrow(/разных comparableGroup/);
  });

  it("check не проигрывает fold, когда check доступен", () => {
    const hand = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(99),
    });
    // SB completes? First actor SB can limp call then BB checks — get can-check on flop harder.
    // Preflop BB after limp: seat0 calls, seat1 can check.
    hand.act({ seat: 0, type: "call" });
    const view = latest(hand, 1);
    const facts = buildFacts(view);
    expect(classifySpot(facts)).toBe("can-check");
    expect(facts.legal.some((a) => a.type === "check")).toBe(true);
    const scores = scoreLegalActions(facts);
    const recommended = pickRecommended(scores, facts);
    expect(recommended?.action.type).not.toBe("fold");
    expect(["check", "bet"]).toContain(recommended?.action.type);
    const fold = scores.find((s) => s.action.type === "fold");
    expect(fold?.scoreKind).toBe("policy");
    expect(fold?.comparableGroup).toBe("policy");
    expect(fold?.ev).toBeNull();
  });

  it("check/bet используют только heuristic-quality; bet без ev", () => {
    const hand = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(99),
    });
    hand.act({ seat: 0, type: "call" });
    const facts = withStrength(buildFacts(latest(hand, 1)), 0.8);
    const scores = scoreLegalActions(facts);
    const check = scores.find((s) => s.action.type === "check")!;
    const bet = scores.find((s) => s.action.type === "bet")!;
    expect(check.scoreKind).toBe("heuristic-quality");
    expect(bet.scoreKind).toBe("heuristic-quality");
    expect(check.comparableGroup).toBe("check-bet-quality");
    expect(bet.comparableGroup).toBe("check-bet-quality");
    expect(check.ev).toBeNull();
    expect(bet.ev).toBeNull();
    expect(pickRecommended(scores, facts)?.action.type).toBe("bet");
  });

  it("слабая рука на can-check → check, не bet", () => {
    const hand = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(99),
    });
    hand.act({ seat: 0, type: "call" });
    const facts = withStrength(buildFacts(latest(hand, 1)), 0.2);
    const recommended = pickRecommended(scoreLegalActions(facts), facts);
    expect(recommended?.action.type).toBe("check");
  });

  it("alternatives не сравнивают несопоставимые баллы как одну шкалу", () => {
    const view = heroFacingRaise(42);
    const bundle = advise(view, { mode: "immediate", level: "advanced" });
    const alts = bundle.explanationRu.alternatives.join("\n");
    expect(alts).not.toMatch(/балл \d/);
    if (alts.includes("Рейз") || alts.toLowerCase().includes("рейз")) {
      expect(alts).toMatch(/без EV|не сравнивается/i);
    }
    for (const score of bundle.scores) {
      if (score.action.type === "bet" || score.action.type === "raise") {
        expect(score.ev).toBeNull();
      }
    }
  });

  it("паритет potOdds и callEv с math сохраняется", () => {
    const view = heroFacingRaise(11);
    const facts = buildFacts(view);
    const mathOdds = potOdds(chipsInPlay(view), view.toCall);
    expect(facts.potOdds!.requiredEquity).toBe(mathOdds.requiredEquity);
    const call = scoreLegalActions(facts).find((s) => s.action.type === "call")!;
    const expected = callEv(potEquity(facts.strengthEstimate.value), facts.pot, view.toCall);
    expect(call.ev).toBeCloseTo(expected.ev, 10);
  });

  it("три режима TrainerPort после новой модели", () => {
    const view = heroFacingRaise(5);
    for (const mode of ["decide-first", "immediate", "facts-only"] as const) {
      const port = new TrainerPort();
      port.setMode(mode);
      const panel = port.build({
        observation: view,
        isHeroToAct: true,
        handKey: "t",
        logLength: view.actions.length,
      });
      expect(panel.show).toBe(true);
      if (mode === "decide-first") expect(panel.recommendationRu).toBeNull();
      if (mode === "immediate") expect(panel.recommendationRu).toBeTruthy();
      if (mode === "facts-only") expect(panel.recommendationRu).toBeNull();
    }
  });

  it("HU и Bots: одинаковые правила classify/score на observation", () => {
    const hu = new HeadsUpTable(seededRandomSource(3));
    const huObs = hu.observationForTrainer();
    const huFacts = buildFacts(huObs);
    const huScores = scoreLegalActions(huFacts);

    const preset = presetById("teaching");
    const bots = new BotSession({
      seats: preset.seats,
      difficulty: preset.difficulty,
      buttonId: preset.buttonId,
      createDeckRandom: createSeededDeckFactory(11),
      decisionRandom: seededRandomSource(13),
      botPauseMs: 0,
    });
    const botObs = bots.observationForTrainer();
    expect(botObs).not.toBeNull();
    const botFacts = buildFacts(botObs!);
    const botScores = scoreLegalActions(botFacts);

    for (const scores of [huScores, botScores]) {
      const groups = new Set(scores.map((s) => s.comparableGroup));
      if (groups.has("facing-bet-ev")) {
        const ranked = scores.filter((s) => s.comparableGroup === "facing-bet-ev");
        expect(ranked.every((s) => s.scoreKind === "estimated-chip-ev")).toBe(true);
        expect(ranked.every((s) => s.ev !== null)).toBe(true);
      }
      if (groups.has("check-bet-quality")) {
        const ranked = scores.filter((s) => s.comparableGroup === "check-bet-quality");
        expect(ranked.every((s) => s.scoreKind === "heuristic-quality")).toBe(true);
        expect(ranked.every((s) => s.ev === null)).toBe(true);
      }
      for (const s of scores) {
        if (s.action.type === "bet" || s.action.type === "raise") {
          if (s.comparableGroup === "aside-aggression" || s.comparableGroup === "check-bet-quality") {
            expect(s.ev).toBeNull();
          }
        }
      }
    }
    bots.dispose();
  });

  it("advanced текст разделяет шкалы и не обещает эквити vs range", () => {
    const bundle = advise(heroFacingRaise(42), { mode: "immediate", level: "advanced" });
    const text = [
      bundle.explanationRu.summary,
      bundle.explanationRu.recommendation,
      ...bundle.explanationRu.facts,
      ...bundle.explanationRu.alternatives,
    ].join(" ");
    expect(text).toMatch(/estimated-chip-ev|facing-bet/i);
    expect(text).toMatch(/не эквити против диапазона|учебн/i);
    expect(text).not.toMatch(/совпадают с функциями math/i);
    expect(text).not.toMatch(/\bGTO\b/);
  });
});

describe("инварианты ActionScore", () => {
  it("estimated-chip-ev всегда с ev; heuristic/policy — без ev", () => {
    const samples: ActionScore[] = [
      ...scoreLegalActions(buildFacts(heroFacingRaise(1))),
    ];
    const hand = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(99),
    });
    hand.act({ seat: 0, type: "call" });
    samples.push(...scoreLegalActions(buildFacts(latest(hand, 1))));

    for (const item of samples) {
      if (item.scoreKind === "estimated-chip-ev") expect(item.ev).not.toBeNull();
      else expect(item.ev).toBeNull();
    }
  });
});
