import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseAction } from "../../src/ai/policy.js";
import { advise } from "../../src/coach/advice.js";
import { cardKey, parseCards, type Card } from "../../src/domain/card.js";
import { standardDeck } from "../../src/domain/deck.js";
import type { RandomSource } from "../../src/domain/random.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand, type HandConfig, type PlayerAction } from "../../src/engine/hand.js";
import { cursorAtStreet, observe } from "../../src/observation/observe.js";
import { showdownView } from "../../src/observation/showdown.js";

const ALLOWED_KEYS = new Set([
  "kind",
  "seat",
  "frame",
  "street",
  "phase",
  "board",
  "holeCards",
  "button",
  "smallBlind",
  "bigBlind",
  "actor",
  "pot",
  "toCall",
  "activeCount",
  "seats",
  "pots",
  "actions",
  "legalActions",
  "stack",
  "streetBet",
  "contributed",
  "folded",
  "allIn",
  "isButton",
  "isSmallBlind",
  "isBigBlind",
  "seatsFromButton",
  "amount",
  "eligible",
  "action",
  "checkWasAvailable",
  "type",
  "to",
  "minTo",
  "maxTo",
  "rank",
  "suit",
]);

function create(overrides: Partial<HandConfig> = {}): Hand {
  return new Hand({
    stacks: overrides.stacks ?? [100, 100, 100],
    button: overrides.button ?? 0,
    smallBlind: overrides.smallBlind ?? 1,
    bigBlind: overrides.bigBlind ?? 2,
    random: overrides.random ?? seededRandomSource(1),
  });
}

function act(hand: Hand, action: PlayerAction): void {
  hand.act(action);
}

function cards(text: string): Card[] {
  return parseCards(text);
}

function scriptedRandom(dealtFirst: readonly Card[]): RandomSource {
  const used = new Set(dealtFirst.map(cardKey));
  const target = [...dealtFirst, ...standardDeck().filter((card) => !used.has(cardKey(card)))];
  const deck = standardDeck();
  const swaps: number[] = [];
  for (let index = deck.length - 1; index >= 1; index -= 1) {
    const want = target[index];
    const swapWith = deck.findIndex((card) => card.rank === want.rank && card.suit === want.suit);
    if (swapWith < 0 || swapWith > index) throw new Error("Сценарий колоды разошёлся");
    swaps.push(swapWith);
    const current = deck[index];
    deck[index] = deck[swapWith];
    deck[swapWith] = current;
  }
  let cursor = 0;
  return {
    nextInt(maxExclusive: number) {
      const swapWith = swaps[cursor];
      if (swapWith === undefined || swapWith >= maxExclusive) throw new Error("Сценарий колоды разошёлся");
      cursor += 1;
      return swapWith;
    },
  };
}

function dealtOrder(playerCount: number, button: number, holes: readonly (readonly Card[])[], board: readonly Card[]): Card[] {
  const pending = holes.map((hole) => [...hole]);
  const dealt: Card[] = [];
  let seat = (button + 1) % playerCount;
  for (let round = 0; round < 2; round += 1) {
    for (let step = 0; step < playerCount; step += 1) {
      const card = pending[seat].shift();
      if (!card) throw new Error("Не хватает карты сценария");
      dealt.push(card);
      seat = (seat + 1) % playerCount;
    }
  }
  return [...dealt, ...board];
}

function keysOf(value: unknown, found = new Set<string>()): Set<string> {
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    for (const item of value) keysOf(item, found);
    return found;
  }
  for (const [key, item] of Object.entries(value)) {
    found.add(key);
    keysOf(item, found);
  }
  return found;
}

function cardsIn(value: unknown, found: Card[] = []): Card[] {
  if (!value || typeof value !== "object") return found;
  if ("rank" in value && "suit" in value) found.push(value as Card);
  for (const item of Object.values(value)) cardsIn(item, found);
  return found;
}

function playToRiver(hand: Hand): void {
  const callOrCheck = () => {
    while (hand.phase() === "betting") {
      const seat = hand.actor();
      if (seat === null) break;
      const legal = hand.legalActions();
      if (legal.some((item) => item.type === "check")) act(hand, { seat, type: "check" });
      else if (legal.some((item) => item.type === "call")) act(hand, { seat, type: "call" });
      else break;
    }
  };
  callOrCheck();
}

describe("PlayerObservation", () => {
  it("не содержит колоду, чужие карты, сброс и будущий борд", () => {
    const hand = create({ stacks: [100, 100, 100] });
    const view = observe(hand, 0, { frame: 0 });
    const keys = keysOf(view);
    expect([...keys].filter((key) => !ALLOWED_KEYS.has(key))).toEqual([]);
    expect(keys.has("deck")).toBe(false);
    expect(keys.has("holes")).toBe(false);
    expect(view.holeCards).toHaveLength(2);
    expect(view.board).toEqual([]);
    const own = new Set(view.holeCards.map(cardKey));
    const foreign = [1, 2].flatMap((seat) => observe(hand, seat, { frame: 0 }).holeCards.map(cardKey));
    expect(foreign.every((key) => !own.has(key))).toBe(true);
    const visible = new Set(cardsIn(view).map(cardKey));
    expect(foreign.every((key) => !visible.has(key))).toBe(true);
    expect(JSON.stringify(hand)).toBe("{}");
    expect(Object.getOwnPropertyNames(Object.getPrototypeOf(hand))).not.toContain("holeCards");
  });

  it("курсор флопа не показывает тёрн и ривер, хотя раздача уже закончена", () => {
    const holes = [cards("8c 9d"), cards("2c 3d")];
    const board = cards("As Ks Qs Js Ts");
    const hand = create({
      stacks: [100, 100],
      random: scriptedRandom(dealtOrder(2, 0, holes, board)),
    });
    playToRiver(hand);
    expect(hand.board()).toEqual(board);
    expect(hand.phase()).toBe("showdown");

    const preflop = observe(hand, 0, cursorAtStreet(hand, "preflop"));
    const flop = observe(hand, 0, cursorAtStreet(hand, "flop"));
    const turn = observe(hand, 0, cursorAtStreet(hand, "turn"));
    expect(preflop.board).toEqual([]);
    expect(flop.board).toEqual(board.slice(0, 3));
    expect(turn.board).toEqual(board.slice(0, 4));
    expect(cardsIn(flop).map(cardKey)).not.toContain(cardKey(board[3]));
    expect(cardsIn(flop).map(cardKey)).not.toContain(cardKey(board[4]));
    expect(cardsIn(turn).map(cardKey)).not.toContain(cardKey(board[4]));
    expect(cardsIn(preflop).map(cardKey)).not.toContain(cardKey(board[0]));
  });

  it("два места видят свои карты и один и тот же борд", () => {
    const holes = [cards("As Ah"), cards("Ks Kh"), cards("Qs Qh")];
    const board = cards("7c 8d 9h 4s 5c");
    const hand = create({
      stacks: [100, 100, 100],
      random: scriptedRandom(dealtOrder(3, 0, holes, board)),
    });
    act(hand, { seat: 0, type: "call" });
    act(hand, { seat: 1, type: "call" });
    act(hand, { seat: 2, type: "check" });
    const cursor = cursorAtStreet(hand, "flop");
    const first = observe(hand, 1, cursor);
    const second = observe(hand, 2, cursor);
    expect(first.holeCards).toEqual(holes[1]);
    expect(second.holeCards).toEqual(holes[2]);
    expect(first.board).toEqual(second.board);
    expect(first.board).toEqual(board.slice(0, 3));
    expect(first.seats).toEqual(second.seats);
    expect(first.actions).toEqual(second.actions);
    expect(first.pot).toBe(second.pot);
    expect(cardsIn(first).map(cardKey)).not.toContain(cardKey(holes[2][0]));
    expect(cardsIn(second).map(cardKey)).not.toContain(cardKey(holes[1][0]));
  });

  it("чужая рука не меняет наблюдение и аргумент политики", () => {
    const board = cards("7c 8d 9h 4s 5c");
    const same = [cards("As Ah"), cards("Ks Kh"), cards("Qs Qh")] as const;
    const other = [cards("As Ah"), cards("2c 2d"), cards("3c 3d")] as const;
    const open = (holes: readonly (readonly Card[])[]) => {
      const hand = create({
        stacks: [100, 100, 100],
        random: scriptedRandom(dealtOrder(3, 0, holes, board)),
      });
      act(hand, { seat: 0, type: "call" });
      act(hand, { seat: 1, type: "call" });
      act(hand, { seat: 2, type: "check" });
      return observe(hand, 0, cursorAtStreet(hand, "flop"));
    };
    const left = open(same);
    const right = open(other);
    expect(left).toEqual(right);
    expect(chooseAction(left)).toBe(chooseAction(right));
    expect(advise(left)).toEqual(advise(right));
    expect(left.holeCards).toEqual(same[0]);
    expect(cardsIn(left).map(cardKey)).not.toContain(cardKey(same[1][0]));
    expect(cardsIn(left).map(cardKey)).not.toContain(cardKey(other[1][0]));
  });

  it("сброшенные карты не попадают ни в чужое наблюдение, ни в ShowdownView", () => {
    const hand = create({ stacks: [100, 100, 100] });
    const folded = observe(hand, 1, { frame: 0 }).holeCards.map(cardKey);
    const otherFolded = observe(hand, 2, { frame: 0 }).holeCards.map(cardKey);
    expect(folded).toHaveLength(2);
    act(hand, { seat: 0, type: "raise", to: 6 });
    act(hand, { seat: 1, type: "fold" });
    act(hand, { seat: 2, type: "fold" });
    expect(hand.phase()).toBe("uncontested");
    const winner = observe(hand, 0, { frame: hand.frameCount() - 1 });
    const visible = new Set(cardsIn(winner).map(cardKey));
    expect(folded.every((key) => !visible.has(key))).toBe(true);
    expect(otherFolded.every((key) => !visible.has(key))).toBe(true);
    const end = showdownView(hand);
    expect(end.kind).toBe("showdown-view");
    expect(end.revealed).toEqual([]);
    expect(end.board).toEqual([]);
    const shown = new Set(cardsIn(end).map(cardKey));
    expect(folded.every((key) => !shown.has(key))).toBe(true);
    expect(otherFolded.every((key) => !shown.has(key))).toBe(true);
  });

  it("снимок не связан с дальнейшим состоянием и не меняет движок", () => {
    const hand = create({ stacks: [100, 100] });
    const view = observe(hand, 0, { frame: 0 });
    const before = JSON.stringify(view);
    const stack = hand.stack(0);
    act(hand, { seat: 0, type: "call" });
    expect(JSON.stringify(view)).toBe(before);
    expect(view.board).toEqual([]);
    expect(view.actions).toEqual([]);
    expect(() => {
      (view.board as Card[]).push({ rank: 14, suit: "s" });
    }).toThrow();
    expect(() => {
      view.holeCards[0].rank = 2;
    }).toThrow();
    expect(() => {
      view.seats[0].stack = 1;
    }).toThrow();
    expect(hand.stack(0)).toBe(stack - 1);
    expect(hand.board()).toEqual([]);
    expect(observe(hand, 0, { frame: 0 }).holeCards).toEqual(view.holeCards);
  });

  it("модули бота и тренера не импортируют движок и колоду", () => {
    const files = ["src/ai/policy.ts", "src/coach/advice.ts", "src/observation/types.ts"];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const specs = [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
      expect(specs.some((spec) => spec.includes("/engine/"))).toBe(false);
      expect(specs.some((spec) => spec.includes("/deck"))).toBe(false);
      expect(source.includes("readObservation")).toBe(false);
      expect(source.includes("holeCards(")).toBe(false);
    }
    const policy = readFileSync("src/ai/policy.ts", "utf8");
    const advice = readFileSync("src/coach/advice.ts", "utf8");
    expect(policy).toContain('from "../observation/types.js"');
    expect(advice).toContain('from "../observation/types.js"');
    const imports = (source: string) =>
      source
        .split("\n")
        .filter((line) => line.trimStart().startsWith("import"))
        .join("\n");
    expect(imports(policy)).not.toContain("ShowdownView");
    expect(imports(advice)).not.toContain("ShowdownView");
    expect(imports(policy)).not.toContain("Hand");
    expect(imports(advice)).not.toContain("Hand");
  });
});
