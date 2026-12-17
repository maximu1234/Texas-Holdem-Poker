import { describe, expect, it } from "vitest";
import { advise, buildFacts, scoreLegalActions } from "../../src/coach/advice.js";
import { callEv, foldEv, potOdds } from "../../src/math/odds.js";
import { potEquity } from "../../src/math/validate.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { chipsInPlay, observe } from "../../src/observation/observe.js";

function latest(hand: Hand, seat: number) {
  return observe(hand, seat, { frame: hand.frameCount() - 1 });
}

function heroToActFacingBet(): ReturnType<typeof observe> {
  const hand = new Hand({
    stacks: [200, 200],
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    random: seededRandomSource(42),
  });
  // HU: button=0 — SB, ходит первым. После рейза — ход BB (seat 1).
  const view0 = latest(hand, 0);
  if (view0.actor === 0 && view0.legalActions.some((a) => a.type === "raise")) {
    hand.act({ seat: 0, type: "raise", to: 6 });
  }
  return latest(hand, 1);
}

describe("coach advise / facts / scoring", () => {
  it("potOdds в фактах совпадает с math.potOdds на том же входе", () => {
    const view = heroToActFacingBet();
    const facts = buildFacts(view);
    expect(facts.potOdds).not.toBeNull();
    const math = potOdds(chipsInPlay(view), view.toCall);
    expect(facts.potOdds!.requiredEquity).toBe(math.requiredEquity);
    expect(facts.potOdds!.ratioPot).toBe(math.ratio.pot);
    expect(facts.potOdds!.ratioCall).toBe(math.ratio.call);
  });

  it("EV колла в скоринге совпадает с callEv(strength, pot, toCall)", () => {
    const view = heroToActFacingBet();
    const facts = buildFacts(view);
    const scores = scoreLegalActions(facts);
    const call = scores.find((score) => score.action.type === "call");
    expect(call).toBeDefined();
    const expected = callEv(potEquity(facts.strengthEstimate.value), facts.pot, view.toCall);
    expect(call!.ev).toBeCloseTo(expected.ev, 10);
    expect(foldEv().ev).toBe(0);
  });

  it("advise не содержит GTO и не кладёт чужие карты в bundle", () => {
    const view = heroToActFacingBet();
    const bundle = advise(view, { mode: "immediate", level: "advanced" });
    const blob = JSON.stringify(bundle);
    expect(blob).not.toMatch(/\bGTO\b/i);
    expect(bundle.facts.holeCardCount).toBe(2);
    expect(bundle.recommended).not.toBeNull();
    expect(bundle.explanationRu.recommendation).toBeTruthy();
    // В фактах только счётчики/свои данные — нет массива чужих hole
    expect(bundle.facts).not.toHaveProperty("opponentCards");
  });

  it("три уровня дают текст без GTO; новичок короче продвинутого", () => {
    const view = heroToActFacingBet();
    const beginner = advise(view, { mode: "immediate", level: "beginner" });
    const advanced = advise(view, { mode: "immediate", level: "advanced" });
    expect(beginner.explanationRu.alternatives.length).toBe(0);
    expect(advanced.explanationRu.alternatives.length).toBeGreaterThan(0);
    expect(JSON.stringify(advanced)).not.toMatch(/\bGTO\b/i);
  });

  it("не утверждает полный паритет чисел с math на тех же входах", () => {
    const view = heroToActFacingBet();
    for (const level of ["beginner", "intermediate", "advanced"] as const) {
      const blob = JSON.stringify(advise(view, { mode: "immediate", level }));
      expect(blob).not.toMatch(/совпадают с функциями math/i);
      expect(blob).not.toMatch(/на тех же входах/i);
    }
    const advanced = advise(view, { mode: "immediate", level: "advanced" });
    const text = [
      advanced.explanationRu.summary,
      advanced.explanationRu.recommendation,
      ...advanced.explanationRu.facts,
    ].join(" ");
    expect(text).toMatch(/не эквити против диапазона|не расчёт эквити против диапазона/i);
  });
});
