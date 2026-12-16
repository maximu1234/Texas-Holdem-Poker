import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotAction } from "../../src/ai/types.js";
import { cardKey } from "../../src/domain/card.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand, type PlayerAction } from "../../src/engine/hand.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { showdownView } from "../../src/observation/showdown.js";
import { ALL_ARCHETYPES, buildManualSeats, presetById } from "../../src/ui/table/bot-presets.js";
import {
  BotSession,
  createCryptoDeckFactory,
  createSeededDeckFactory,
  type SeatRecord,
} from "../../src/ui/table/bot-session.js";

function seats(...rows: Array<[number, "hero" | "bot", SeatRecord["archetype"], number?]>): SeatRecord[] {
  return rows.map(([id, role, archetype, stack = 200]) => ({ id, role, archetype, stack }));
}

function heroHoleKeys(session: BotSession): string[] {
  const hero = session.snapshot().seats.find((seat) => seat.role === "hero");
  expect(hero?.holeCards?.length).toBe(2);
  return hero!.holeCards!.map(cardKey);
}

function legalBotAction(view: PlayerObservation): BotAction {
  const raise = view.legalActions.find((action) => action.type === "raise" || action.type === "bet");
  if (raise && (raise.type === "raise" || raise.type === "bet")) {
    return { type: raise.type, to: raise.maxTo };
  }
  if (view.legalActions.some((action) => action.type === "call")) return { type: "call" };
  if (view.legalActions.some((action) => action.type === "check")) return { type: "check" };
  return { type: "fold" };
}

function finishToBetween(session: BotSession): void {
  let guard = 0;
  while (session.status() === "hand" && guard < 800) {
    const snap = session.snapshot();
    if (snap.phase !== "betting") break;
    if (snap.isHeroToAct) {
      const allIn = snap.legalActions.find((action) => action.type === "bet" || action.type === "raise");
      if (allIn && (allIn.type === "bet" || allIn.type === "raise") && allIn.maxTo === allIn.minTo) {
        session.actHero({ type: allIn.type, to: allIn.maxTo });
      } else if (snap.legalActions.some((action) => action.type === "check")) {
        session.actHero({ type: "check" });
      } else if (snap.legalActions.some((action) => action.type === "call")) {
        session.actHero({ type: "call" });
      } else if (snap.legalActions.some((action) => action.type === "fold")) {
        session.actHero({ type: "fold" });
      } else {
        expect.fail("у героя нет законного действия");
      }
    } else {
      session.pump();
    }
    guard += 1;
  }
  expect(session.status(), "раздача должна закрыться").toBe("between");
}

function finishWithHeroFold(session: BotSession): void {
  let guard = 0;
  while (session.status() === "hand" && guard < 800) {
    const snap = session.snapshot();
    if (snap.phase !== "betting") break;
    if (snap.isHeroToAct) {
      if (snap.legalActions.some((action) => action.type === "fold")) session.actHero({ type: "fold" });
      else if (snap.legalActions.some((action) => action.type === "check")) session.actHero({ type: "check" });
      else if (snap.legalActions.some((action) => action.type === "call")) session.actHero({ type: "call" });
      else expect.fail("у героя нет законного действия");
    } else {
      session.pump();
    }
    guard += 1;
  }
  expect(["between", "ended"]).toContain(session.status());
}

describe("сессия ботов", () => {
  it("крипто-фабрика даёт новый независимый RNG на каждый вызов", () => {
    const factory = createCryptoDeckFactory();
    const first = factory();
    const second = factory();
    expect(first).not.toBe(second);
    expect(first.nextInt(52)).toBeGreaterThanOrEqual(0);
    expect(second.nextInt(52)).toBeGreaterThanOrEqual(0);
  });

  it("сидедная фабрика по-прежнему воспроизводима и независима от решений", () => {
    const leftDeck = createSeededDeckFactory(11);
    const rightDeck = createSeededDeckFactory(11);
    const decision = seededRandomSource(17);
    const leftRolls = [leftDeck().nextInt(52), leftDeck().nextInt(52)];
    const rightRolls = [rightDeck().nextInt(52), rightDeck().nextInt(52)];
    expect(leftRolls).toEqual(rightRolls);
    expect(leftRolls[0]).not.toBe(decision.nextInt(52));
  });

  it("две сессии без сида не копируют одну и ту же стартовую колоду", () => {
    const make = () =>
      new BotSession({
        seats: seats([0, "hero", null], [1, "bot", "nit"]),
        difficulty: "high",
        buttonId: 0,
        createDeckRandom: createCryptoDeckFactory(),
      });
    const holes = Array.from({ length: 8 }, () => heroHoleKeys(make()).join(","));
    expect(new Set(holes).size).toBeGreaterThan(1);
  });

  it("экран ботов не передаёт фиксированные seed 11/17", () => {
    const source = readFileSync("src/ui/table/BotTableScreen.tsx", "utf8");
    expect(source).not.toMatch(/createSeededDeckFactory\s*\(\s*11\s*\)/);
    expect(source).not.toMatch(/seededRandomSource\s*\(\s*17\s*\)/);
    expect(source).toMatch(/createCryptoDeckFactory\s*\(\s*\)/);
  });

  it("два генератора колоды и решения — разные объекты на каждой сдаче", () => {
    const decks: object[] = [];
    const decision = seededRandomSource(2);
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: () => {
        const deck = seededRandomSource(1 + decks.length);
        decks.push(deck);
        return deck;
      },
      decisionRandom: decision,
    });
    expect(decks).toHaveLength(1);
    expect(decks[0]).not.toBe(decision);
    finishWithHeroFold(session);
    expect(session.status()).toBe("between");
    expect(session.snapshot().canNextDeal).toBe(true);
    const serialBefore = session.dealSerial();
    session.nextHand();
    expect(session.dealSerial()).toBe(serialBefore + 1);
    expect(decks).toHaveLength(2);
    expect(decks[0]).not.toBe(decks[1]);
    expect(decks[1]).not.toBe(decision);
    // Вторая сдача могла сразу закрыться (фолд до героя) — статус hand или between, не error/ended.
    expect(["hand", "between"]).toContain(session.status());
  });

  it("один deckRandom без factory отклоняет следующую раздачу без подмены на crypto", () => {
    const fixed = seededRandomSource(44);
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      deckRandom: fixed,
      decisionRandom: seededRandomSource(45),
    });
    finishWithHeroFold(session);
    expect(session.status()).toBe("between");
    expect(() => session.nextHand()).toThrow(/createDeckRandom/);
    expect(session.status()).toBe("between");
    expect(session.dealSerial()).toBe(1);
  });

  it("два snapshot подряд не меняют journal, actor и decision RNG", () => {
    const rolls: number[] = [];
    const source = seededRandomSource(9);
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "balanced"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(8),
      decisionRandom: {
        nextInt(maxExclusive: number) {
          rolls.push(maxExclusive);
          return source.nextInt(maxExclusive);
        },
      },
    });
    expect(session.snapshot().isHeroToAct).toBe(true);
    const rollsAfterConstruct = rolls.length;
    const left = session.snapshot();
    const right = session.snapshot();
    expect(rolls.length).toBe(rollsAfterConstruct);
    expect(left.logLength).toBe(right.logLength);
    expect(left.dealSerial).toBe(right.dealSerial);
    expect(left.actorStableId).toBe(right.actorStableId);
    expect(left.status).toBe(right.status);
  });

  it("закрывающий чек остаётся на плашке после смены улицы", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(101),
      decisionRandom: seededRandomSource(102),
      decideFn(view) {
        if (view.legalActions.some((action) => action.type === "check")) return { type: "check" };
        if (view.legalActions.some((action) => action.type === "call")) return { type: "call" };
        return { type: "fold" };
      },
    });
    expect(session.snapshot().isHeroToAct).toBe(true);
    const call = session.snapshot().legalActions.find((action) => action.type === "call");
    expect(call?.type).toBe("call");
    if (call?.type === "call") session.actHero({ type: "call" });
    session.pump();
    const snap = session.snapshot();
    expect(snap.street).toBe("flop");
    expect(snap.board).toHaveLength(3);
    const bot = snap.seats.find((seat) => seat.role === "bot");
    expect(bot?.lastActionRu).toBe("Чек");
  });

  it("pump пишет ходы ботов и останавливается на герое", () => {
    const session = new BotSession({
      seats: seats([0, "bot", "nit"], [1, "bot", "calling-station"], [2, "hero", null]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(21),
      decisionRandom: seededRandomSource(22),
    });
    const snap = session.snapshot();
    expect(snap.status).toBe("hand");
    expect(snap.phase).toBe("betting");
    expect(snap.isHeroToAct).toBe(true);
    expect(snap.actorStableId).toBe(snap.heroStableId);
    expect(snap.logLength).toBeGreaterThan(0);
    const length = snap.logLength;
    session.pump();
    expect(session.snapshot().logLength).toBe(length);
  });

  it("пока актор герой, pump не меняет журнал", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(31),
      decisionRandom: seededRandomSource(32),
    });
    const snap = session.snapshot();
    expect(snap.isHeroToAct).toBe(true);
    const length = snap.logLength;
    session.pump();
    session.pump();
    expect(session.snapshot().logLength).toBe(length);
  });

  it("botPauseMs откладывает ход бота до таймера", () => {
    vi.useFakeTimers();
    const updates: number[] = [];
    const session = new BotSession({
      seats: seats([0, "bot", "nit"], [1, "bot", "calling-station"], [2, "hero", null]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(21),
      decisionRandom: seededRandomSource(22),
      botPauseMs: 1000,
      onUpdate: () => updates.push(1),
    });
    const before = session.snapshot();
    expect(before.isHeroToAct).toBe(false);
    expect(before.seats.some((seat) => seat.acting && seat.role === "bot")).toBe(true);
    const lengthBefore = before.logLength;
    vi.advanceTimersByTime(999);
    expect(session.snapshot().logLength).toBe(lengthBefore);
    expect(updates).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(session.snapshot().logLength).toBeGreaterThan(lengthBefore);
    expect(updates.length).toBeGreaterThan(0);
    session.dispose();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("стеки 1 и 1 закрывают раздачу без ходов в журнале", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null, 1], [1, "bot", "nit", 1]),
      difficulty: "high",
      buttonId: 0,
      smallBlind: 1,
      bigBlind: 2,
      createDeckRandom: createSeededDeckFactory(41),
      decisionRandom: seededRandomSource(42),
    });
    const snap = session.snapshot();
    expect(snap.logLength).toBe(0);
    expect(snap.phase).not.toBe("betting");
    expect(["between", "ended"]).toContain(snap.status);
  });

  it("повторный pump после применённых ключей не тратит decision RNG", () => {
    const rolls: number[] = [];
    const source = seededRandomSource(51);
    const session = new BotSession({
      seats: seats([0, "bot", "maniac"], [1, "hero", null], [2, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(50),
      decisionRandom: {
        nextInt(maxExclusive: number) {
          rolls.push(maxExclusive);
          return source.nextInt(maxExclusive);
        },
      },
    });
    const afterConstruct = rolls.length;
    session.pump();
    session.pump();
    expect(rolls.length).toBe(afterConstruct);
  });

  it("ошибка первого act повторяет то же действие без нового decide", () => {
    let attempts = 0;
    const actions: PlayerAction[] = [];
    const rolls: number[] = [];
    const source = seededRandomSource(61);
    const session = new BotSession({
      seats: seats([0, "bot", "maniac"], [1, "hero", null]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(60),
      decisionRandom: {
        nextInt(maxExclusive: number) {
          rolls.push(maxExclusive);
          return source.nextInt(maxExclusive);
        },
      },
      actHand(hand, action) {
        attempts += 1;
        actions.push({ ...action });
        if (attempts === 1) throw new Error("отказ теста");
        hand.act(action);
      },
    });
    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(actions[0]).toEqual(actions[1]);
    const after = rolls.length;
    session.pump();
    expect(rolls.length).toBe(after);
    expect(session.status()).not.toBe("error");
  });

  it("вторая ошибка act переводит сессию в error", () => {
    const rolls: number[] = [];
    const source = seededRandomSource(71);
    const session = new BotSession({
      seats: seats([0, "bot", "maniac"], [1, "hero", null]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(70),
      decisionRandom: {
        nextInt(maxExclusive: number) {
          rolls.push(maxExclusive);
          return source.nextInt(maxExclusive);
        },
      },
      actHand() {
        throw new Error("всегда отказ");
      },
    });
    expect(session.status()).toBe("error");
    const calls = rolls.length;
    session.pump();
    expect(rolls.length).toBe(calls);
    expect(session.snapshot().canNextDeal).toBe(false);
  });

  it("ошибка decide переводит сессию в error без act", () => {
    const acted: PlayerAction[] = [];
    const session = new BotSession({
      seats: seats([0, "bot", "maniac"], [1, "hero", null]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(75),
      decisionRandom: seededRandomSource(76),
      decideFn() {
        throw new Error("decide сломан");
      },
      actHand(hand, action) {
        acted.push(action);
        hand.act(action);
      },
    });
    expect(session.status()).toBe("error");
    expect(session.errorMessage()).toBe("decide сломан");
    expect(acted).toEqual([]);
    expect(session.snapshot().canNextDeal).toBe(false);
  });

  it("ошибка Hand.act у героя переводит сессию в error", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(77),
      decisionRandom: seededRandomSource(78),
      actHand() {
        throw new Error("незаконный ход героя");
      },
    });
    expect(session.snapshot().isHeroToAct).toBe(true);
    session.actHero({ type: "fold" });
    expect(session.status()).toBe("error");
    expect(session.errorMessage()).toBe("незаконный ход героя");
    expect(session.snapshot().canNextDeal).toBe(false);
  });

  it("следующая раздача сдвигает баттон и берёт новый объект колоды", () => {
    const decks: object[] = [];
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"], [2, "bot", "tag"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: () => {
        const deck = seededRandomSource(90 + decks.length);
        decks.push(deck);
        return deck;
      },
      decisionRandom: seededRandomSource(91),
    });
    finishToBetween(session);
    const before = session.snapshot();
    session.nextHand();
    const after = session.snapshot();
    expect(after.dealSerial).toBe(before.dealSerial + 1);
    expect(after.buttonStableId).toBe(1);
    expect(decks).toHaveLength(2);
    expect(decks[0]).not.toBe(decks[1]);
  });

  it("пример раздела 8 через settle и nextHand", () => {
    const session = new BotSession({
      seats: seats([0, "bot", "nit"], [1, "hero", null], [2, "bot", "tag"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(100),
      decisionRandom: seededRandomSource(101),
    });
    session.testingSettleStacks([0, 250, 150], 0);
    expect(session.status()).toBe("between");
    session.nextHand();
    const snap = session.snapshot();
    expect(snap.buttonStableId).toBe(1);
    expect(snap.seats.filter((seat) => seat.inHand).map((seat) => seat.id)).toEqual([1, 2]);
    const sb = snap.seats.find((seat) => seat.id === 1)!;
    const bb = snap.seats.find((seat) => seat.id === 2)!;
    expect(sb.isSmallBlind).toBe(true);
    expect(sb.isButton).toBe(true);
    expect(bb.isBigBlind).toBe(true);
  });

  it("hero-out при нуле героя и живых ботах", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"], [2, "bot", "tag"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(120),
      decisionRandom: seededRandomSource(121),
    });
    session.testingSettleStacks([0, 100, 100], 0);
    expect(session.status()).toBe("ended");
    expect(session.endReason()).toBe("hero-out");
    expect(session.snapshot().canNextDeal).toBe(false);
  });

  it("not-enough-players раньше hero-out", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(130),
      decisionRandom: seededRandomSource(131),
    });
    session.testingSettleStacks([0, 0], 0);
    expect(session.status()).toBe("ended");
    expect(session.endReason()).toBe("not-enough-players");
  });

  it("размер вне minTo maxTo даёт error без act", () => {
    const acted: PlayerAction[] = [];
    const session = new BotSession({
      seats: seats([0, "bot", "balanced"], [1, "hero", null]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(80),
      decisionRandom: seededRandomSource(81),
      decideFn: () => ({ type: "raise", to: 10_000_000 }),
      actHand(hand, action) {
        acted.push(action);
        hand.act(action);
      },
    });
    expect(session.status()).toBe("error");
    expect(acted).toEqual([]);
  });

  it("учебная сложность подписывает архетип, средняя нет", () => {
    const teaching = new BotSession({
      seats: presetById("teaching").seats,
      difficulty: "teaching",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(140),
      decisionRandom: seededRandomSource(141),
    });
    const medium = new BotSession({
      seats: presetById("tight").seats,
      difficulty: "medium",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(142),
      decisionRandom: seededRandomSource(143),
    });
    expect(teaching.snapshot().seats.some((seat) => seat.archetypeLabel === "Нит")).toBe(true);
    expect(medium.snapshot().seats.every((seat) => seat.archetypeLabel === null)).toBe(true);
  });

  it("снимок не открывает чужие карты во время торговли", () => {
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"], [2, "bot", "tag"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(150),
      decisionRandom: seededRandomSource(151),
    });
    const snap = session.snapshot();
    expect(snap.phase).toBe("betting");
    for (const seat of snap.seats) {
      if (seat.role === "bot") expect(seat.holeCards).toBeNull();
    }
    const hero = snap.seats.find((seat) => seat.role === "hero")!;
    expect(hero.inHand).toBe(true);
    expect(hero.holeCards?.length).toBe(2);
  });

  it("после раздачи сумма фишек сохраняется", () => {
    const initialStacks = [200, 200, 200];
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"], [2, "bot", "tag"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(155),
      decisionRandom: seededRandomSource(156),
    });
    finishToBetween(session);
    const total = session.snapshot().seats.reduce((sum, seat) => sum + seat.stack, 0);
    expect(total).toBe(initialStacks.reduce((sum, stack) => sum + stack, 0));
  });

  it("банки и side pots: суммы shares и соответствие Hand", () => {
    const stacks = [100, 30, 50];
    const deckSeed = 160;
    const actions: PlayerAction[] = [];
    const session = new BotSession({
      seats: seats([0, "hero", null, stacks[0]], [1, "bot", "maniac", stacks[1]], [2, "bot", "maniac", stacks[2]]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: () => seededRandomSource(deckSeed),
      decisionRandom: seededRandomSource(161),
      decideFn: legalBotAction,
      actHand(hand, action) {
        actions.push({ ...action });
        hand.act(action);
      },
    });
    let guard = 0;
    while (session.status() === "hand" && guard < 200) {
      const snap = session.snapshot();
      if (snap.phase !== "betting") break;
      if (snap.isHeroToAct) {
        const viewLike = snap.legalActions;
        const raise = viewLike.find((action) => action.type === "raise" || action.type === "bet");
        if (raise && (raise.type === "raise" || raise.type === "bet")) {
          session.actHero({ type: raise.type, to: raise.maxTo });
        } else if (viewLike.some((action) => action.type === "call")) session.actHero({ type: "call" });
        else if (viewLike.some((action) => action.type === "check")) session.actHero({ type: "check" });
        else session.actHero({ type: "fold" });
      } else session.pump();
      guard += 1;
    }
    expect(["between", "ended"]).toContain(session.status());
    const pots = session.snapshot().pots;
    expect(pots.length).toBeGreaterThan(0);
    expect(pots.length).toBeGreaterThanOrEqual(2);
    for (const pot of pots) {
      expect(pot.shares.reduce((sum, share) => sum + share.amount, 0)).toBe(pot.amount);
      for (const winner of pot.winners) expect(pot.eligible).toContain(winner);
      for (const share of pot.shares) expect(pot.eligible).toContain(share.seat);
      for (const id of [...pot.eligible, ...pot.winners, ...pot.shares.map((share) => share.seat)]) {
        expect(id).toBeGreaterThanOrEqual(0);
        expect(id).toBeLessThanOrEqual(2);
      }
    }
    expect(session.snapshot().seats.reduce((sum, seat) => sum + seat.stack, 0)).toBe(180);

    const twin = new Hand({
      stacks: [...stacks],
      button: 0,
      smallBlind: 1,
      bigBlind: 2,
      random: seededRandomSource(deckSeed),
    });
    for (const action of actions) twin.act(action);
    const enginePots = showdownView(twin).pots;
    expect(pots).toEqual(
      enginePots.map((pot) => ({
        amount: pot.amount,
        eligible: [...pot.eligible],
        winners: [...pot.winners],
        shares: pot.shares.map((share) => ({ seat: share.seat, amount: share.amount })),
      })),
    );
  });

  it("экран ботов не импортирует engine, observation, ai и HeadsUpTable", () => {
    const source = readFileSync("src/ui/table/BotTableScreen.tsx", "utf8");
    expect(source).not.toMatch(/from ["'][^"']*\/(engine|observation|ai|coach)\b/);
    expect(source).not.toMatch(/HeadsUpTable/);
  });

  it("пресет teaching: шесть мест и один герой", () => {
    const session = new BotSession({
      seats: presetById("teaching").seats,
      difficulty: "teaching",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(3),
      decisionRandom: seededRandomSource(5),
    });
    const snap = session.snapshot();
    expect(snap.seats).toHaveLength(6);
    expect(snap.seats.filter((seat) => seat.role === "hero")).toHaveLength(1);
  });

  it("смешанный пресет включает все восемь архетипов", () => {
    const mixed = presetById("mixed");
    expect(mixed.seats).toHaveLength(9);
    const archetypes = mixed.seats.filter((seat) => seat.role === "bot").map((seat) => seat.archetype);
    expect(new Set(archetypes)).toEqual(new Set(ALL_ARCHETYPES));
  });

  it("сессия на 10 местах: один герой и девять ботов", () => {
    const seatList = buildManualSeats(10, [
      "nit",
      "tight-passive",
      "tag",
      "tight-aggressive",
      "lag",
      "calling-station",
      "maniac",
      "balanced",
      "nit",
    ]);
    const session = new BotSession({
      seats: seatList,
      difficulty: "teaching",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(300),
      decisionRandom: seededRandomSource(301),
    });
    const snap = session.snapshot();
    expect(snap.seats).toHaveLength(10);
    expect(snap.seats.filter((seat) => seat.role === "hero")).toHaveLength(1);
    expect(snap.seats.filter((seat) => seat.role === "bot")).toHaveLength(9);
    expect(snap.phase).toBe("betting");
    for (const seat of snap.seats) {
      if (seat.role === "bot") expect(seat.holeCards).toBeNull();
    }
  });

  it("карты колоды не зависят от числа вызовов decision RNG", () => {
    let decisionCalls = 0;
    const table = seats([0, "bot", "nit"], [1, "hero", null], [2, "bot", "tag"]);
    const quiet = new BotSession({
      seats: table.map((seat) => ({ ...seat })),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(500),
      decisionRandom: seededRandomSource(1),
      decideFn: () => ({ type: "fold" }),
    });
    const noisy = new BotSession({
      seats: table.map((seat) => ({ ...seat })),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: createSeededDeckFactory(500),
      decisionRandom: {
        nextInt(maxExclusive: number) {
          decisionCalls += 1;
          return seededRandomSource(999 + decisionCalls).nextInt(maxExclusive);
        },
      },
      decideFn(view, context) {
        context.random.nextInt(100);
        context.random.nextInt(100);
        context.random.nextInt(100);
        return { type: "fold" };
      },
    });
    expect(decisionCalls).toBeGreaterThan(0);
    expect(heroHoleKeys(quiet)).toEqual(heroHoleKeys(noisy));
    expect(quiet.snapshot().board.map(cardKey)).toEqual(noisy.snapshot().board.map(cardKey));
    finishWithHeroFold(quiet);
    finishWithHeroFold(noisy);
    expect(quiet.status()).toBe("between");
    expect(noisy.status()).toBe("between");
    quiet.nextHand();
    noisy.nextHand();
    expect(heroHoleKeys(quiet)).toEqual(heroHoleKeys(noisy));
  });

  it("повторная сдача с createDeckRandom даёт независимый объект колоды", () => {
    const objects: object[] = [];
    const session = new BotSession({
      seats: seats([0, "hero", null], [1, "bot", "nit"], [2, "bot", "tag"]),
      difficulty: "high",
      buttonId: 0,
      createDeckRandom: () => {
        const random = seededRandomSource(objects.length + 1);
        objects.push(random);
        return random;
      },
      decisionRandom: seededRandomSource(200),
    });
    finishToBetween(session);
    session.nextHand();
    expect(objects.length).toBe(2);
    expect(objects[0]).not.toBe(objects[1]);
  });

  it("публичный API сессии не отдаёт decision RNG", () => {
    const source = readFileSync("src/ui/table/bot-session.ts", "utf8");
    expect(source).not.toMatch(/decisionRandom\(\)\s*:\s*RandomSource/);
    expect(source).not.toMatch(/^\s*decisionRandom\(\)/m);
  });
});
