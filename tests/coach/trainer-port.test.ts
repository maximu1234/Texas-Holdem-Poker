import { describe, expect, it } from "vitest";
import { studyDeck } from "../../src/academy/study-deal.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import { TrainerPort } from "../../src/ui/table/trainer-port.js";
import { BotSession, createSeededDeckFactory } from "../../src/ui/table/bot-session.js";
import { HeadsUpTable } from "../../src/ui/table/session.js";
import { presetById } from "../../src/ui/table/bot-presets.js";

function facingView() {
  const hand = new Hand({
    stacks: [200, 200],
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    random: seededRandomSource(7),
  });
  hand.act({ seat: 0, type: "raise", to: 6 });
  return observe(hand, 1, { frame: hand.frameCount() - 1 });
}

describe("TrainerPort режимы и выключение", () => {
  it("decide-first скрывает рекомендацию до хода и открывает после", () => {
    const port = new TrainerPort();
    port.setMode("decide-first");
    const view = facingView();
    const before = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(before.phase).toBe("waiting-decision");
    expect(before.recommendationRu).toBeNull();
    expect(before.show).toBe(true);

    port.captureHeroDecisionPoint(view, "t1");
    const after = port.build({
      observation: view,
      isHeroToAct: false,
      handKey: "t1",
      logLength: view.actions.length + 1,
    });
    expect(after.phase).toBe("advice");
    expect(after.recommendationRu).toBeTruthy();
  });

  it("immediate показывает рекомендацию на ходе героя", () => {
    const port = new TrainerPort();
    port.setMode("immediate");
    const view = facingView();
    const panel = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(panel.phase).toBe("advice");
    expect(panel.recommendationRu).toBeTruthy();
  });

  it("6-max скрывает рекомендацию до хода и не подменяет её после", () => {
    const port = new TrainerPort();
    port.setMode("immediate");
    const view = facingView();
    const before = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t6",
      logLength: view.actions.length,
      withholdRecommendation: true,
    });
    expect(before.recommendationRu).toBeNull();
    expect(before.statusRu).toMatch(/после хода/);
    expect(before.factLines.join(" ")).not.toMatch(/Модель предлагает/);

    port.captureHeroDecisionPoint(view, "t6");
    const after = port.build({
      observation: view,
      isHeroToAct: false,
      handKey: "t6",
      logLength: view.actions.length + 1,
      withholdRecommendation: true,
    });
    expect(after.recommendationRu).toBeNull();
    expect(after.alternativeLines).toEqual([]);
    expect(after.statusRu).not.toMatch(/Модель предлагает/);

    const closed = port.build({
      observation: null,
      isHeroToAct: false,
      handKey: "t6",
      logLength: view.actions.length + 1,
      withholdRecommendation: true,
    });
    expect(closed.recommendationRu).toBeNull();
    expect(closed.factLines.join(" ")).not.toMatch(/Модель предлагает/);
  });

  it("не выдаёт эвристику за стратегию, пока библиотечный ход ещё текущий", () => {
    const hand = new Hand({
      stacks: [200, 200],
      button: 1,
      smallBlind: 1,
      bigBlind: 2,
      deck: studyDeck(),
    });
    hand.act({ seat: 1, type: "raise", to: 5 });
    hand.act({ seat: 0, type: "call" });
    const view = observe(hand, 0, { frame: hand.frameCount() - 1 });
    const port = new TrainerPort();
    port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "lib",
      logLength: view.actions.length,
      withholdRecommendation: true,
      withholdKind: "library",
    });
    port.captureHeroDecisionPoint(view, "lib");
    const still = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "lib",
      logLength: view.actions.length,
      withholdRecommendation: true,
      withholdKind: "library",
    });
    expect(still.recommendationRu).toBeNull();
    expect(still.alternativeLines).toEqual([]);
    expect(still.statusRu).toMatch(/библиотека HU/);

    const plain = new TrainerPort();
    plain.build({
      observation: view,
      isHeroToAct: true,
      handKey: "plain",
      logLength: view.actions.length,
    });
    plain.captureHeroDecisionPoint(view, "plain");
    const kept = plain.build({
      observation: view,
      isHeroToAct: true,
      handKey: "plain",
      logLength: view.actions.length,
    });
    expect(kept.recommendationRu).toBeTruthy();
  });

  it("facts-only никогда не даёт recommendationRu", () => {
    const port = new TrainerPort();
    port.setMode("facts-only");
    const view = facingView();
    const panel = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(panel.phase).toBe("facts");
    expect(panel.recommendationRu).toBeNull();
    expect(panel.factLines.length).toBeGreaterThan(0);
  });

  it("выключенный порт: show=false и пустой контент", () => {
    const port = new TrainerPort();
    port.setEnabled(false);
    const view = facingView();
    const panel = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: 0,
    });
    expect(panel.show).toBe(false);
    expect(panel.recommendationRu).toBeNull();
    expect(panel.factLines).toEqual([]);
  });

  it("один порт обслуживает HU и bots observation", () => {
    const port = new TrainerPort();
    port.setMode("immediate");
    const hu = new HeadsUpTable(seededRandomSource(3));
    const huObs = hu.observationForTrainer();
    const huPanel = port.build({
      observation: huObs,
      isHeroToAct: huObs.actor === huObs.seat,
      handKey: "hu",
      logLength: huObs.actions.length,
    });
    expect(huPanel.show).toBe(true);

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
    const botPanel = port.build({
      observation: botObs,
      isHeroToAct: bots.snapshot().isHeroToAct,
      handKey: `deal-${bots.snapshot().dealSerial}`,
      logLength: bots.snapshot().logLength,
    });
    expect(botPanel.show).toBe(true);
    bots.dispose();
  });
});

describe("TrainerPort смена уровня", () => {
  it("decide-first: смена уровня до хода сбрасывает pending и не показывает устаревший совет", () => {
    const port = new TrainerPort();
    port.setMode("decide-first");
    port.setLevel("beginner");
    const view = facingView();
    const waiting = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(waiting.phase).toBe("waiting-decision");
    expect(waiting.recommendationRu).toBeNull();

    port.setLevel("advanced");
    const afterLevel = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(afterLevel.phase).toBe("waiting-decision");
    expect(afterLevel.recommendationRu).toBeNull();
    expect(afterLevel.level).toBe("advanced");
    // До хода нет текста рекомендации прежнего уровня
    expect(afterLevel.statusRu).not.toMatch(/Модель предлагает/i);

    port.captureHeroDecisionPoint(view, "t1");
    const revealed = port.build({
      observation: view,
      isHeroToAct: false,
      handKey: "t1",
      logLength: view.actions.length + 1,
    });
    expect(revealed.phase).toBe("advice");
    expect(revealed.recommendationRu).toBeTruthy();
    expect(revealed.level).toBe("advanced");
    expect(revealed.recommendationRu).toMatch(/учебн|не эквити против диапазона|не расчёт эквити против диапазона|балл/i);
    expect(revealed.factLines.some((line) => /метод|не эквити против диапазона/i.test(line))).toBe(true);
  });

  it("decide-first: смена уровня после revealed убирает старую рекомендацию", () => {
    const port = new TrainerPort();
    port.setMode("decide-first");
    port.setLevel("beginner");
    const view = facingView();
    port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    port.captureHeroDecisionPoint(view, "t1");
    const revealed = port.build({
      observation: view,
      isHeroToAct: false,
      handKey: "t1",
      logLength: view.actions.length + 1,
    });
    expect(revealed.recommendationRu).toMatch(/Модель предлагает/i);
    const stale = revealed.recommendationRu;

    port.setLevel("intermediate");
    const cleared = port.build({
      observation: view,
      isHeroToAct: false,
      handKey: "t1",
      logLength: view.actions.length + 1,
    });
    expect(cleared.recommendationRu).toBeNull();
    expect(cleared.recommendationRu).not.toBe(stale);
    expect(cleared.phase).toBe("idle");
  });

  it("после смены уровня следующее обновление observation даёт текст нового уровня", () => {
    const port = new TrainerPort();
    port.setMode("immediate");
    port.setLevel("beginner");
    const view = facingView();
    const beginner = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(beginner.recommendationRu).toMatch(/Модель предлагает/i);
    expect(beginner.recommendationRu).toMatch(/не солверный эталон/);
    expect(beginner.recommendationRu).not.toMatch(/\bGTO\b/);

    port.setLevel("advanced");
    const advanced = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    });
    expect(advanced.level).toBe("advanced");
    expect(advanced.recommendationRu).toBeTruthy();
    expect(advanced.recommendationRu).not.toMatch(/Модель предлагает/i);
    expect(advanced.recommendationRu).toMatch(/учебн|балл|не расчёт эквити против диапазона/i);
    expect(advanced.factLines.join(" ")).toMatch(/не эквити против диапазона/i);
  });

  it("три режима остаются корректными после смены уровня", () => {
    const view = facingView();
    const input = {
      observation: view,
      isHeroToAct: true,
      handKey: "t1",
      logLength: view.actions.length,
    } as const;

    const decide = new TrainerPort();
    decide.setMode("decide-first");
    decide.setLevel("beginner");
    decide.build(input);
    decide.setLevel("advanced");
    const decideView = decide.build(input);
    expect(decideView.phase).toBe("waiting-decision");
    expect(decideView.recommendationRu).toBeNull();

    const immediate = new TrainerPort();
    immediate.setMode("immediate");
    immediate.setLevel("beginner");
    immediate.build(input);
    immediate.setLevel("intermediate");
    const immediateView = immediate.build(input);
    expect(immediateView.phase).toBe("advice");
    expect(immediateView.recommendationRu).toBeTruthy();

    const facts = new TrainerPort();
    facts.setMode("facts-only");
    facts.setLevel("advanced");
    facts.build(input);
    facts.setLevel("beginner");
    const factsView = facts.build(input);
    expect(factsView.phase).toBe("facts");
    expect(factsView.recommendationRu).toBeNull();
    expect(factsView.factLines.length).toBeGreaterThan(0);
  });
});
