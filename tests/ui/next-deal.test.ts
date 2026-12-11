import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { seatPosition } from "../../src/ai/position.js";
import { observe } from "../../src/observation/observe.js";
import { nextDeal, type DealPlan } from "../../src/ui/table/next-deal.js";

function dealt(plan: DealPlan): Hand {
  return new Hand({
    stacks: [...plan.stacks],
    button: plan.button,
    smallBlind: 1,
    bigBlind: 2,
    random: seededRandomSource(1),
  });
}

function positions(plan: DealPlan): { stableId: number; position: string; smallBlind: boolean; bigBlind: boolean; streetBet: number }[] {
  const hand = dealt(plan);
  return plan.handSeatToStableId.map((stableId, index) => {
    const view = observe(hand, index, { frame: 0 });
    const seat = view.seats[index];
    return {
      stableId,
      position: seatPosition(view),
      smallBlind: seat.isSmallBlind,
      bigBlind: seat.isBigBlind,
      streetBet: seat.streetBet,
    };
  });
}

describe("следующая сдача", () => {
  it("пропускает нулевой стек баттона и сжимает стол до двух мест", () => {
    const stacks = [0, 250, 150];
    const plan = nextDeal(stacks, 0);
    expect(plan).toEqual({
      stacks: [250, 150],
      button: 0,
      handSeatToStableId: [1, 2],
    });
    expect(stacks).toEqual([0, 250, 150]);
    expect(positions(plan!)).toEqual([
      { stableId: 1, position: "HU_SB", smallBlind: true, bigBlind: false, streetBet: 1 },
      { stableId: 2, position: "HU_BB", smallBlind: false, bigBlind: true, streetBet: 2 },
    ]);
  });

  it("после выбывшего блайнда баттон переходит на следующее живое место", () => {
    const plan = nextDeal([80, 0, 120], 0);
    expect(plan).toEqual({
      stacks: [80, 120],
      button: 1,
      handSeatToStableId: [0, 2],
    });
    expect(positions(plan!)).toEqual([
      { stableId: 0, position: "HU_BB", smallBlind: false, bigBlind: true, streetBet: 2 },
      { stableId: 2, position: "HU_SB", smallBlind: true, bigBlind: false, streetBet: 1 },
    ]);
  });

  it("без выбывания сдвигает баттон на следующий номер", () => {
    expect(nextDeal([200, 180, 150], 0)).toEqual({
      stacks: [200, 180, 150],
      button: 1,
      handSeatToStableId: [0, 1, 2],
    });
  });

  it("с последнего места переходит на нулевой номер", () => {
    expect(nextDeal([10, 20, 30], 2)).toEqual({
      stacks: [10, 20, 30],
      button: 0,
      handSeatToStableId: [0, 1, 2],
    });
  });

  it("пропускает выбывший баттон и сажает кнопку на следующего живого", () => {
    expect(nextDeal([0, 100, 100], 0)).toEqual({
      stacks: [100, 100],
      button: 0,
      handSeatToStableId: [1, 2],
    });
  });

  it("одним шагом пропускает вместе выбывшие баттон и блайнд", () => {
    const plan = nextDeal([0, 0, 100, 140], 0);
    expect(plan).toEqual({
      stacks: [100, 140],
      button: 0,
      handSeatToStableId: [2, 3],
    });
    expect(plan!.stacks.every((stack) => stack >= 1)).toBe(true);
  });

  it("одно выбывание на четырёх местах оставляет три места сдачи", () => {
    expect(nextDeal([100, 0, 90, 80], 0)).toEqual({
      stacks: [100, 90, 80],
      button: 1,
      handSeatToStableId: [0, 2, 3],
    });
  });

  it("NaN не занимает место в следующей сдаче", () => {
    expect(nextDeal([10, Number.NaN, 20], 0)).toEqual({
      stacks: [10, 20],
      button: 1,
      handSeatToStableId: [0, 2],
    });
  });

  it("Infinity не занимает место в следующей сдаче", () => {
    expect(nextDeal([10, Number.POSITIVE_INFINITY, 20], 0)).toEqual({
      stacks: [10, 20],
      button: 1,
      handSeatToStableId: [0, 2],
    });
  });

  it("-Infinity не занимает место в следующей сдаче", () => {
    expect(nextDeal([10, Number.NEGATIVE_INFINITY, 20], 1)).toEqual({
      stacks: [10, 20],
      button: 1,
      handSeatToStableId: [0, 2],
    });
  });

  it("-0 не занимает место в следующей сдаче", () => {
    expect(nextDeal([10, -0, 30], 0)).toEqual({
      stacks: [10, 30],
      button: 1,
      handSeatToStableId: [0, 2],
    });
  });

  it("переходит через конец ряда к следующему живому месту, если место 0 выбыло", () => {
    expect(nextDeal([0, 40, 50], 2)).toEqual({
      stacks: [40, 50],
      button: 0,
      handSeatToStableId: [1, 2],
    });
  });

  it("стек 1 входит в сдачу, стек 0 нет", () => {
    expect(nextDeal([1, 0, 2], 0)).toEqual({
      stacks: [1, 2],
      button: 1,
      handSeatToStableId: [0, 2],
    });
  });

  it("на десяти местах выбирает живые края стола", () => {
    const stacks = [50, 0, 0, 0, 0, 0, 0, 0, 0, 60];
    expect(nextDeal(stacks, 9)).toEqual({
      stacks: [50, 60],
      button: 0,
      handSeatToStableId: [0, 9],
    });
    expect(nextDeal(stacks, 0)).toEqual({
      stacks: [50, 60],
      button: 1,
      handSeatToStableId: [0, 9],
    });
  });

  it("два живых места передают баттон другому игроку", () => {
    expect(nextDeal([40, 50], 1)).toEqual({
      stacks: [40, 50],
      button: 0,
      handSeatToStableId: [0, 1],
    });
  });

  it("сохраняет сумму живых стеков и повторяет тот же план", () => {
    const stacks = [0, 15, 2.5, 40, -3, 7];
    const left = nextDeal(stacks, 4);
    const right = nextDeal(stacks, 4);
    expect(left).toEqual(right);
    expect(left).toEqual({
      stacks: [15, 40, 7],
      button: 2,
      handSeatToStableId: [1, 3, 5],
    });
    expect(left!.stacks.reduce((sum, stack) => sum + stack, 0)).toBe(62);
  });

  it("возвращает null, когда живых мест меньше двух", () => {
    expect(nextDeal([0, 0], 0)).toBeNull();
    expect(nextDeal([0, 0, 0], 1)).toBeNull();
    expect(nextDeal([100, 0], 0)).toBeNull();
    expect(nextDeal([0, 100], 0)).toBeNull();
    expect(nextDeal([100, 0, 0], 0)).toBeNull();
  });

  it("отклоняет ряд вне 2–10 мест и баттон вне ряда", () => {
    expect(() => nextDeal([1], 0)).toThrow(/2 до 10/);
    expect(() => nextDeal(Array.from({ length: 11 }, () => 1), 0)).toThrow(/2 до 10/);
    expect(() => nextDeal([10, 10], 2)).toThrow(/баттон/i);
    expect(() => nextDeal([10, 10], 1.5)).toThrow(/баттон/i);
    expect(() => nextDeal([10, 10], -1)).toThrow(/баттон/i);
  });

  it("модуль сдачи не импортирует колоду, движок, политику и React", () => {
    const source = readFileSync("src/ui/table/next-deal.ts", "utf8");
    expect(source).not.toMatch(/from ["']/);
    expect(source).not.toMatch(/\b(Hand|decide|React)\b/);
    expect(source).not.toMatch(/deck/i);
  });
});
