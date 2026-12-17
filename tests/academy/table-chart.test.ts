import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chartComparableAction, reviewTableChart } from "../../src/academy/table-chart.js";
import { isMastered } from "../../src/academy/curriculum.js";
import { heroActionFromUi } from "../../src/academy/table-bridge.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand, type PlayerAction } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { heroHandClass } from "../../src/strategy/hand-key.js";
import { StrategyStore } from "../../src/strategy/store.js";
import type { HeroActionTaken } from "../../src/strategy/types.js";
import { reachHand, reachSession } from "./chart-table-reach.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

const chart = store();

function taken(type: "fold" | "check" | "call" | "bet" | "raise", to?: number): HeroActionTaken {
  if (type === "call") return heroActionFromUi("call", { callAmount: to });
  if (type === "bet" || type === "raise") return heroActionFromUi(type, { to });
  return heroActionFromUi(type);
}

function review(observation: PlayerObservation, action: HeroActionTaken) {
  return reviewTableChart({
    observation,
    heroAction: action,
    format: "6max-cash",
    store: chart,
  });
}

function logOf(observation: PlayerObservation): string[] {
  return observation.actions.map((entry) => `${entry.seat}:${entry.action.type}`);
}

function expectState(
  observation: PlayerObservation,
  expected: {
    line: string;
    position: string;
    hand: string;
    toCall: number;
    legal: string[];
    log: string[];
  },
) {
  const spot = classifySpotKey(observation, { format: "6max-cash", objective: "chip-ev" });
  expect(spot.line).toBe(expected.line);
  expect(spot.heroPosition).toBe(expected.position);
  expect(spot.effectiveStackBb).toBe(100);
  expect(observation.toCall).toBe(expected.toCall);
  expect(observation.street).toBe("preflop");
  expect(observation.board).toEqual([]);
  expect(observation.holeCards).toHaveLength(2);
  expect(heroHandClass(observation.holeCards)).toBe(expected.hand);
  expect(observation.legalActions.map((action) => action.type)).toEqual(expected.legal);
  expect(logOf(observation)).toEqual(expected.log);
  expect(observation.seats.find((seat) => seat.isSmallBlind)?.seat).toBe(1);
  expect(observation.seats.find((seat) => seat.isBigBlind)?.seat).toBe(2);
  expect(JSON.stringify(observation).match(/"holeCards"/g)).toHaveLength(1);
}

function expectSameState(hand: PlayerObservation, session: PlayerObservation) {
  expect(logOf(session)).toEqual(logOf(hand));
  expect(session.toCall).toBe(hand.toCall);
  expect(session.legalActions.map((action) => action.type)).toEqual(
    hand.legalActions.map((action) => action.type),
  );
  expect(heroHandClass(session.holeCards)).toBe(heroHandClass(hand.holeCards));
  expect(session.seat).toBe(hand.seat);
}

function play(
  hero: number,
  patch: Partial<Record<number, [string, string]>>,
  script: readonly PlayerAction[],
  heroActionsToPlay = 0,
) {
  const hand = reachHand(hero, patch, script, heroActionsToPlay);
  const session = reachSession(hero, patch, script, heroActionsToPlay);
  expectSameState(hand, session.observation);
  const snap = session.session.snapshot();
  for (const seat of snap.seats) {
    if (seat.role === "bot") expect(seat.holeCards).toBeNull();
  }
  session.session.dispose();
  return hand;
}

describe("четыре линии через Hand и BotSession", () => {
  it("unopened: UTG с AA, рейз в строке, фолд вне строки", () => {
    const observation = play(3, { 3: ["As", "Ah"] }, []);
    expectState(observation, {
      line: "unopened",
      position: "UTG",
      hand: "AA",
      toCall: 2,
      legal: ["fold", "call", "raise"],
      log: [],
    });
    const inside = review(observation, taken("raise", 6));
    expect(inside.kind).toBe("supported");
    expect(inside.nodeId).toBe("cash6-preflop-unopened");
    expect(inside.grade).toBe("mixed-ok");
    expect(inside.inMix).toBe(true);
    expect(inside.explanationRu).toContain("UTG, AA");
    expect(inside.explanationRu).toContain("Ход «рейз» входит в строку учебного чарта: рейз.");
    expect(inside.explanationRu).not.toContain("сопоставлен");
    const outside = review(observation, taken("fold"));
    expect(outside.grade).toBe("ungraded");
    expect(outside.inMix).toBe(false);
    expect(outside.explanationRu).toContain("Хода «фолд» нет в строке");
  });

  it("facing-open: BB с AKs после рейза UTG", () => {
    const observation = play(2, { 2: ["As", "Ks"] }, [
      { seat: 3, type: "raise", to: 6 },
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 0, type: "fold" },
      { seat: 1, type: "fold" },
    ]);
    expectState(observation, {
      line: "facing-open",
      position: "BB",
      hand: "AKs",
      toCall: 4,
      legal: ["fold", "call", "raise"],
      log: ["3:raise", "4:fold", "5:fold", "0:fold", "1:fold"],
    });
    const inside = review(observation, taken("call", 4));
    expect(inside.nodeId).toBe("cash6-preflop-facing-open");
    expect(inside.grade).toBe("mixed-ok");
    expect(inside.explanationRu).toContain("BB, AKs");
    expect(inside.explanationRu).toContain("колл, рейз");
    const outside = review(observation, taken("fold"));
    expect(outside.grade).toBe("ungraded");
    expect(outside.inMix).toBe(false);
    expect(outside.explanationRu).toContain("Хода «фолд» нет в строке");
  });

  it("facing-3bet: BTN с AA после своего открытия и рейза BB", () => {
    const script: PlayerAction[] = [
      { seat: 3, type: "fold" },
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 0, type: "raise", to: 6 },
      { seat: 1, type: "fold" },
      { seat: 2, type: "raise", to: 18 },
    ];
    const observation = play(0, { 0: ["As", "Ah"] }, script, 1);
    expectState(observation, {
      line: "facing-3bet",
      position: "BTN",
      hand: "AA",
      toCall: 12,
      legal: ["fold", "call", "raise"],
      log: ["3:fold", "4:fold", "5:fold", "0:raise", "1:fold", "2:raise"],
    });
    const inside = review(observation, taken("call", 12));
    expect(inside.nodeId).toBe("cash6-preflop-facing-3bet");
    expect(inside.grade).toBe("mixed-ok");
    expect(inside.explanationRu).toContain("BTN, AA");
    expect(inside.explanationRu).toContain("колл, рейз");
    const outside = review(observation, taken("fold"));
    expect(outside.grade).toBe("ungraded");
    expect(outside.inMix).toBe(false);
    expect(outside.explanationRu).toContain("Хода «фолд» нет в строке");
  });

  it("BB option: бет стола сопоставляется с рейзом чарта, чек остаётся чеком", () => {
    const script: PlayerAction[] = [
      { seat: 3, type: "call" },
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 0, type: "fold" },
      { seat: 1, type: "fold" },
    ];
    const aces = play(2, { 2: ["As", "Ah"] }, script);
    const offsuit = play(2, { 2: ["7c", "2d"] }, script);
    for (const observation of [aces, offsuit]) {
      expect(observation.toCall).toBe(0);
      expect(observation.legalActions.map((action) => action.type)).toEqual(["fold", "check", "bet"]);
      expect(logOf(observation)).toEqual(["3:call", "4:fold", "5:fold", "0:fold", "1:fold"]);
      expect(classifySpotKey(observation, { format: "6max-cash", objective: "chip-ev" }).line).toBe(
        "bb-option",
      );
      expect(classifySpotKey(observation, { format: "6max-cash", objective: "chip-ev" }).heroPosition).toBe(
        "BB",
      );
    }
    expect(heroHandClass(aces.holeCards)).toBe("AA");
    expect(heroHandClass(offsuit.holeCards)).toBe("72o");

    const bet = taken("bet", 6);
    expect(chartComparableAction("bb-option", aces, bet).type).toBe("raise");
    expect(bet.type).toBe("bet");
    expect(chartComparableAction("bb-option", aces, taken("check")).type).toBe("check");
    expect(chartComparableAction("unopened", aces, bet).type).toBe("bet");

    const raised = review(aces, bet);
    expect(raised.nodeId).toBe("cash6-preflop-bb-option");
    expect(raised.grade).toBe("mixed-ok");
    expect(raised.inMix).toBe(true);
    expect(raised.explanationRu).toContain("BB, AA");
    expect(raised.explanationRu).toContain("Ход стола «бет» сопоставлен с «рейз» и входит в строку учебного чарта: рейз.");
    expect(raised.explanationRu).toContain("Сохранённая оценка: mixed-ok.");

    const checkedOff = review(offsuit, taken("check"));
    expect(checkedOff.grade).toBe("mixed-ok");
    expect(checkedOff.inMix).toBe(true);
    expect(checkedOff.explanationRu).toContain("BB, 72o");
    expect(checkedOff.explanationRu).toContain("Ход «чек» входит в строку учебного чарта: чек.");
    expect(checkedOff.explanationRu).not.toContain("сопоставлен");

    const betOff = review(offsuit, bet);
    expect(betOff.grade).toBe("ungraded");
    expect(betOff.inMix).toBe(false);
    expect(betOff.explanationRu).toContain("сопоставлен с «рейз»");
    expect(betOff.explanationRu).toContain("нет в строке учебного чарта: чек");
    expect(betOff.explanationRu).not.toContain("mixed-ok");

    const foldAces = review(aces, taken("fold"));
    expect(foldAces.grade).toBe("ungraded");
    expect(foldAces.inMix).toBe(false);
    expect(JSON.stringify([raised, checkedOff, betOff, foldAces])).not.toMatch(/0\.\d+/);
  });

  it("рука вне чарта, лимп и флоп не получают оценку и не переименовывают бет", () => {
    const unknown = play(3, { 3: ["5s", "4s"] }, []);
    expect(heroHandClass(unknown.holeCards)).toBe("54s");
    const unknownReview = review(unknown, taken("raise", 6));
    expect(unknownReview.kind).toBe("unsupported");
    expect(unknownReview.grade).toBeNull();
    expect(unknownReview.explanationRu).toMatch(/пока не поддерживается/);
    expect(unknownReview.explanationRu).not.toMatch(/фолд|рейз|колл|чек|бет/);

    const limped = play(4, { 4: ["As", "Ah"] }, [{ seat: 3, type: "call" }]);
    expect(classifySpotKey(limped, { format: "6max-cash", objective: "chip-ev" }).line).toBe("limped");
    const limpReview = review(limped, taken("raise", 8));
    expect(limpReview.kind).toBe("unsupported");
    expect(limpReview.grade).toBeNull();

    const flop = reachHand(
      2,
      { 2: ["As", "Ks"] },
      [
        { seat: 3, type: "raise", to: 6 },
        { seat: 4, type: "fold" },
        { seat: 5, type: "fold" },
        { seat: 0, type: "fold" },
        { seat: 1, type: "fold" },
        { seat: 2, type: "call" },
      ],
      1,
    );
    expect(flop.street).toBe("flop");
    expect(flop.board).toHaveLength(3);
    expect(flop.legalActions.some((action) => action.type === "bet")).toBe(true);
    const flopBet = taken("bet", 6);
    expect(chartComparableAction("bb-option", flop, flopBet).type).toBe("bet");
    const flopReview = review(flop, flopBet);
    expect(flopReview.kind).toBe("unsupported");
    expect(flopReview.grade).toBeNull();
    expect(flopReview.row).toBeNull();
    expect(flopReview.explanationRu).not.toContain("сопоставлен");
    expect(isMastered(emptyPlayerModel(), "cash6-preflop-unopened")).toBe(false);
  });

  it("не подключает чарт к heads-up и не меняет экран ручного стола", () => {
    const hand = new Hand({
      stacks: [200, 200],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(1),
    });
    const actor = hand.actor();
    expect(actor).not.toBeNull();
    const observation = observe(hand, actor!, { frame: hand.frameCount() - 1 });
    const hu = reviewTableChart({
      observation,
      heroAction: taken("fold"),
      format: "hu-cash",
      store: chart,
    });
    expect(hu.kind).toBe("not-6max");
    expect(hu.grade).toBeNull();
    expect(hu.explanationRu).toBe("");
    const screen = readFileSync("src/ui/table/TableScreen.tsx", "utf8");
    expect(screen).not.toMatch(/review6maxTableDecision|table-chart-review/);
  });
});
