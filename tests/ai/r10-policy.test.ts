import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide } from "../../src/ai/decide.js";
import { flushDraw, isDryHighFlop, madeBand } from "../../src/ai/postflop.js";
import { seatPosition, type SeatPosition } from "../../src/ai/position.js";
import { startingTier, type StartingTier } from "../../src/ai/starting-hand.js";
import type { ArchetypeId, DecisionRandom, Difficulty } from "../../src/ai/types.js";
import { chooseAction } from "../../src/ai/policy.js";
import { parseCards, type Card, type Rank, type Suit } from "../../src/domain/card.js";
import { evaluate } from "../../src/domain/hand.js";
import { seededRandomSource } from "../../src/domain/random.js";
import type {
  ObservedLegalAction,
  ObservedStreet,
  PlayerObservation,
} from "../../src/observation/types.js";
import { quotePreset } from "../../src/ui/table/presets.js";

function card(rank: Rank, suit: Suit): Card {
  return { rank, suit };
}

function silent(): DecisionRandom {
  return {
    nextInt() {
      throw new Error("чистая клетка вызвала nextInt");
    },
  };
}

function scripted(rolls: number[]): DecisionRandom & { calls: number[] } {
  const calls: number[] = [];
  const pending = [...rolls];
  return {
    calls,
    nextInt(maxExclusive: number) {
      calls.push(maxExclusive);
      const next = pending.shift();
      if (next === undefined) throw new Error("лишний nextInt");
      return next;
    },
  };
}

function flags(count: number, index: number) {
  if (count === 2) {
    return {
      isButton: index === 0,
      isSmallBlind: index === 0,
      isBigBlind: index === 1,
      seatsFromButton: index,
    };
  }
  return {
    isButton: index === 0,
    isSmallBlind: index === 1,
    isBigBlind: index === 2,
    seatsFromButton: index,
  };
}

function legalFor(toCall: number, maxTo = 1000): ObservedLegalAction[] {
  if (toCall === 0) {
    return [
      { type: "fold", checkWasAvailable: true },
      { type: "check" },
      { type: "bet", minTo: 2, maxTo },
    ];
  }
  return [
    { type: "fold", checkWasAvailable: false },
    { type: "call", amount: toCall },
    { type: "raise", minTo: 4, maxTo },
  ];
}

function spot(options: {
  hole: string;
  board?: string;
  count?: number;
  actor?: number;
  street?: ObservedStreet;
  toCall?: number;
  pot?: number;
  raises?: number;
  legal?: ObservedLegalAction[];
  activeCount?: number;
}): PlayerObservation {
  const count = options.count ?? 6;
  const actor = options.actor ?? 3;
  const toCall = options.toCall ?? 2;
  const board = parseCards(options.board ?? "");
  const street = options.street ?? (board.length === 0 ? "preflop" : "flop");
  const raises = options.raises ?? 0;
  return {
    kind: "player-observation",
    seat: actor,
    frame: 1,
    street,
    phase: "betting",
    board,
    holeCards: parseCards(options.hole),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor,
    pot: options.pot ?? 300,
    toCall,
    activeCount: options.activeCount ?? count,
    seats: Array.from({ length: count }, (_, index) => ({
      seat: index,
      stack: 1000,
      streetBet: 0,
      contributed: 0,
      folded: false,
      allIn: false,
      ...flags(count, index),
    })),
    pots: [],
    actions: Array.from({ length: raises }, (_, index) => {
      const seat = (actor + 1 + index) % count;
      return {
        seat,
        street,
        action: { seat, type: "raise" as const, to: 20 + index * 10 },
        checkWasAvailable: false,
      };
    }),
    legalActions: options.legal ?? legalFor(toCall),
  };
}

function played(
  view: PlayerObservation,
  archetype: ArchetypeId,
  random: DecisionRandom = silent(),
  difficulty: Difficulty = "high",
) {
  const action = decide(view, { archetype, difficulty, random });
  const legal = view.legalActions.find((item) => item.type === action.type);
  expect(legal, action.type).toBeDefined();
  if (action.type === "bet" || action.type === "raise") {
    expect(legal && (legal.type === "bet" || legal.type === "raise")).toBe(true);
    if (legal && (legal.type === "bet" || legal.type === "raise")) {
      expect(action.to).toBeGreaterThanOrEqual(legal.minTo);
      expect(action.to).toBeLessThanOrEqual(legal.maxTo);
    }
  }
  return action;
}

const LEVELS: Difficulty[] = ["teaching", "medium", "high"];

function at(view: PlayerObservation, archetype: ArchetypeId, difficulty: Difficulty, random: DecisionRandom = silent()) {
  return played(view, archetype, random, difficulty);
}

describe("классификатор 169 категорий", () => {
  it("даёт ровно одну ступень и суммы 5, 8, 31, 97, 28", () => {
    const ranks = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;
    const counts = [0, 0, 0, 0, 0];
    for (const rank of ranks) counts[startingTier([card(rank, "c"), card(rank, "d")])] += 1;
    for (let lowIndex = 0; lowIndex < ranks.length; lowIndex += 1) {
      for (let highIndex = lowIndex + 1; highIndex < ranks.length; highIndex += 1) {
        const low = ranks[lowIndex];
        const high = ranks[highIndex];
        counts[startingTier([card(high, "h"), card(low, "h")])] += 1;
        counts[startingTier([card(high, "s"), card(low, "d")])] += 1;
      }
    }
    expect(counts).toEqual([28, 97, 31, 8, 5]);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(169);
  });

  it("пограничные руки попадают в ступень своего правила", () => {
    const cases: Array<[string, StartingTier]> = [
      ["As Ah", 4],
      ["Qs Qd", 4],
      ["Js Jd", 3],
      ["Ts Td", 3],
      ["9s 9d", 2],
      ["2s 2d", 2],
      ["Ah Kh", 4],
      ["Ah Kd", 4],
      ["Ah Qh", 3],
      ["Kh Qd", 3],
      ["Ah Th", 2],
      ["Ah 5h", 2],
      ["Ah 2h", 2],
      ["Ah Td", 2],
      ["Jh Td", 2],
      ["Kh Jh", 2],
      ["Qh Jh", 2],
      ["Th 9h", 2],
      ["9h 8h", 2],
      ["8h 7h", 2],
      ["7h 6h", 1],
      ["6h 5h", 1],
      ["7h 2h", 1],
      ["7h 6d", 0],
      ["7h 2d", 0],
      ["8h 3d", 0],
      ["Th 9d", 1],
      ["Kh 8d", 1],
      ["Ah 9d", 1],
      ["Th 2d", 1],
      ["Kh 8h", 1],
      ["Jh 9h", 1],
    ];
    for (const [text, tier] of cases) {
      const cards = parseCards(text);
      expect(startingTier([cards[0], cards[1]]), text).toBe(tier);
      expect(startingTier([cards[1], cards[0]]), text).toBe(tier);
    }
  });

  it("ATs входит в девять одномастных тузов, а правило 7 оставляет 11 рук", () => {
    const suitedAces = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
    for (const low of suitedAces) expect(startingTier([card(14, "s"), card(low, "s")])).toBe(2);
    const rule7 = ["Ah Td", "Kh Jh", "Kh Jd", "Kh Th", "Kh Td", "Qh Jh", "Qh Jd", "Qh Th", "Qh Td", "Jh Th", "Jh Td"];
    expect(rule7).toHaveLength(11);
    for (const text of rule7) {
      const cards = parseCards(text);
      expect(startingTier([cards[0], cards[1]]), text).toBe(2);
    }
  });
});

describe("позиции", () => {
  function names(count: number): SeatPosition[] {
    return Array.from({ length: count }, (_, actor) => seatPosition(spot({ hole: "As Kd", count, actor, toCall: 2 })));
  }

  it("покрывает стол от двух до десяти мест без второй корзины", () => {
    expect(names(2)).toEqual(["HU_SB", "HU_BB"]);
    expect(names(3)).toEqual(["BTN", "SB", "BB"]);
    expect(names(4)).toEqual(["BTN", "SB", "BB", "EP"]);
    expect(names(5)).toEqual(["BTN", "SB", "BB", "EP", "CO"]);
    expect(names(6)).toEqual(["BTN", "SB", "BB", "EP", "MP", "CO"]);
    expect(names(10).filter((name) => name === "MP")).toHaveLength(5);
    expect(names(10)[3]).toBe("EP");
    expect(names(10)[9]).toBe("CO");
    expect(new Set(names(7)).has("MP")).toBe(true);
  });
});

describe("префлоп высокой сложности", () => {
  it("нит на EP с 72o фолдит, а QQ открывает рейзом", () => {
    expect(played(spot({ hole: "7c 2d", actor: 3 }), "nit").type).toBe("fold");
    const raised = played(spot({ hole: "Qh Qd", actor: 3 }), "nit");
    expect(raised).toEqual({
      type: "raise",
      to: quotePreset(100, 300, { kind: "raise", minTo: 4, maxTo: 1000, toCall: 2, streetBet: 0 }).to,
    });
  });

  it("против открытия с K8o нит фолдит, а станция коллирует", () => {
    const view = spot({ hole: "Kh 8d", actor: 3, raises: 1, toCall: 6 });
    expect(played(view, "nit").type).toBe("fold");
    expect(played(view, "calling-station").type).toBe("call");
  });

  it("нит с JJ фолдит на CO и рейзит на BTN", () => {
    expect(played(spot({ hole: "Jh Jd", count: 6, actor: 5 }), "nit").type).toBe("fold");
    expect(played(spot({ hole: "Jh Jd", count: 6, actor: 0 }), "nit").type).toBe("raise");
  });

  it("TAG с 99 фолдит на SB и рейзит на BTN и HU_SB", () => {
    expect(played(spot({ hole: "9h 9d", count: 6, actor: 1 }), "tag").type).toBe("fold");
    expect(played(spot({ hole: "9h 9d", count: 6, actor: 0 }), "tag").type).toBe("raise");
    expect(played(spot({ hole: "9h 9d", count: 2, actor: 0 }), "tag").type).toBe("raise");
  });

  it("LAG с K8o фолдит на EP и рейзит на MP, CO, BTN, SB и HU_SB", () => {
    expect(played(spot({ hole: "Kh 8d", count: 6, actor: 3 }), "lag").type).toBe("fold");
    expect(played(spot({ hole: "Kh 8d", count: 6, actor: 4 }), "lag").type).toBe("raise");
    expect(played(spot({ hole: "Kh 8d", count: 6, actor: 5 }), "lag").type).toBe("raise");
    expect(played(spot({ hole: "Kh 8d", count: 6, actor: 0 }), "lag").type).toBe("raise");
    expect(played(spot({ hole: "Kh 8d", count: 6, actor: 1 }), "lag").type).toBe("raise");
    expect(played(spot({ hole: "Kh 8d", count: 2, actor: 0 }), "lag").type).toBe("raise");
    expect(played(spot({ hole: "7c 2d", count: 6, actor: 4 }), "lag").type).toBe("fold");
  });

  it("станция с 72o фолдит на EP и коллирует на HU_SB", () => {
    expect(played(spot({ hole: "7c 2d", actor: 3 }), "calling-station").type).toBe("fold");
    expect(played(spot({ hole: "7c 2d", count: 2, actor: 0 }), "calling-station").type).toBe("call");
  });

  it("бесплатный чек большого блайнда с AA не становится рейзом и не фолдом", () => {
    const view = spot({ hole: "As Ah", actor: 2, toCall: 0 });
    expect(played(view, "nit")).toEqual({
      type: "bet",
      to: quotePreset(100, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to,
    });
    expect(played(view, "tight-passive")).toEqual({
      type: "bet",
      to: quotePreset(33, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to,
    });
    expect(played(view, "calling-station").type).toBe("check");
    expect(played(view, "maniac").type).toBe("bet");
    expect(played(spot({ hole: "7c 2d", actor: 2, toCall: 0 }), "nit").type).toBe("check");
  });

  it("на четырёх местах раннее место играет порог EP, на трёх баттон играет порог BTN", () => {
    expect(played(spot({ hole: "9h 9d", count: 4, actor: 3 }), "tag").type).toBe("fold");
    expect(played(spot({ hole: "9h 9d", count: 5, actor: 4 }), "tag").type).toBe("raise");
    expect(played(spot({ hole: "9h 9d", count: 3, actor: 0 }), "tag").type).toBe("raise");
    expect(namesOf(3)).not.toContain("EP");
  });

  it("уровни агрессии читают журнал текущей улицы", () => {
    const opened = spot({ hole: "As Ah", actor: 3, raises: 1, toCall: 8 });
    expect(played(opened, "nit").type).toBe("raise");
    const fourBet = spot({ hole: "Kh Kd", actor: 3, raises: 3, toCall: 40 });
    expect(played(fourBet, "nit").type).toBe("fold");
    expect(played(spot({ hole: "As Ah", actor: 3, raises: 3, toCall: 40 }), "nit").type).toBe("call");
    const withOtherStreet = spot({ hole: "As Ah", actor: 3, raises: 0 });
    withOtherStreet.actions.push({
      seat: 0,
      street: "flop",
      action: { seat: 0, type: "raise", to: 30 },
      checkWasAvailable: false,
    });
    expect(played(withOtherStreet, "nit").type).toBe("raise");
  });

  it("TAG коллирует AQ на BTN против открытия, Tight Aggressive рейзит", () => {
    const view = spot({ hole: "Ah Qd", actor: 0, raises: 1, toCall: 8 });
    expect(played(view, "tag").type).toBe("call");
    expect(played(view, "tight-aggressive").type).toBe("raise");
  });

  it("TAG против 3-бета фолдит AQ на EP и рейзит QQ", () => {
    expect(played(spot({ hole: "Ah Qd", actor: 3, raises: 2, toCall: 20 }), "tag").type).toBe("fold");
    expect(played(spot({ hole: "Qh Qd", actor: 3, raises: 2, toCall: 20 }), "tag").type).toBe("raise");
  });

  it("станция с JJ только коллирует против одного, двух и трёх рейзов", () => {
    for (const raises of [1, 2, 3]) {
      expect(played(spot({ hole: "Jh Jd", actor: 0, raises, toCall: 10 * raises }), "calling-station").type).toBe(
        "call",
      );
    }
  });

  it("маньяк рейзит K8o против открытия и фолдит 72o против 4-бета", () => {
    expect(played(spot({ hole: "Kh 8d", actor: 3, raises: 1, toCall: 6 }), "maniac").type).toBe("raise");
    expect(played(spot({ hole: "7c 2d", actor: 0, raises: 3, toCall: 40 }), "maniac").type).toBe("fold");
  });

  it("смешанные клетки высокой сложности вызывают nextInt(100) один раз", () => {
    const openLow = scripted([24]);
    expect(played(spot({ hole: "Kd 8c", actor: 0 }), "balanced", openLow).type).toBe("raise");
    const openFold = scripted([25]);
    expect(played(spot({ hole: "Kd 8c", actor: 0 }), "balanced", openFold).type).toBe("fold");
    expect(openLow.calls).toEqual([100]);
    expect(openFold.calls).toEqual([100]);

    const threeBet = scripted([19]);
    expect(played(spot({ hole: "Kd 8d", actor: 0, raises: 1, toCall: 8 }), "lag", threeBet).type).toBe("raise");
    const threeCall = scripted([20]);
    expect(played(spot({ hole: "Kd 8d", actor: 0, raises: 1, toCall: 8 }), "lag", threeCall).type).toBe("call");
    expect(threeBet.calls).toEqual([100]);

    const bluff = scripted([14]);
    expect(played(spot({ hole: "7h 6h", actor: 0, raises: 1, toCall: 8 }), "balanced", bluff).type).toBe("raise");
    const bluffFold = scripted([15]);
    expect(played(spot({ hole: "7h 6h", actor: 0, raises: 1, toCall: 8 }), "balanced", bluffFold).type).toBe("fold");
    expect(bluffFold.calls).toEqual([100]);

    const pure = scripted([]);
    expect(played(spot({ hole: "7c 2d", actor: 3 }), "nit", pure).type).toBe("fold");
    expect(pure.calls).toEqual([]);
    expect(played(spot({ hole: "Kd 8c", actor: 0, raises: 1, toCall: 8 }), "lag").type).toBe("fold");
  });

  it("два генератора одного сида дают одно действие", () => {
    const view = spot({ hole: "Kd 8c", actor: 0 });
    const left = decide(view, { archetype: "balanced", difficulty: "high", random: seededRandomSource(7) });
    const right = decide(view, { archetype: "balanced", difficulty: "high", random: seededRandomSource(7) });
    expect(left).toEqual(right);
  });

  it("пары раздела 10.7 на неоткрытом банке", () => {
    const nines = spot({ hole: "9h 9d", count: 6, actor: 0 });
    expect(seatPosition(nines)).toBe("BTN");
    expect(played(nines, "nit").type).toBe("fold");
    expect(played(nines, "tight-passive").type).toBe("call");

    const aceNine = spot({ hole: "Ah 9h", count: 6, actor: 0 });
    expect(tierOf("Ah 9h")).toBe(2);
    expect(played(aceNine, "tag").type).toBe("raise");
    expect(played(aceNine, "tight-aggressive").type).toBe("fold");

    const kingEight = spot({ hole: "Kh 8d", count: 6, actor: 3 });
    expect(seatPosition(kingEight)).toBe("EP");
    expect(played(kingEight, "maniac").type).toBe("raise");
  });
});

const OPEN_COLUMNS = ["EP", "MP", "CO", "BTN", "SB", "HU_SB"] as const;

const OPEN_ROWS: Array<[ArchetypeId, readonly [number, number, number, number, number, number], "raise" | "call"]> = [
  ["nit", [4, 4, 4, 3, 3, 3], "raise"],
  ["tight-passive", [3, 3, 2, 2, 2, 2], "call"],
  ["tag", [3, 3, 2, 2, 3, 2], "raise"],
  ["tight-aggressive", [4, 4, 3, 3, 4, 3], "raise"],
  ["lag", [2, 1, 1, 1, 1, 1], "raise"],
  ["calling-station", [2, 1, 1, 1, 1, 0], "call"],
  ["maniac", [1, 1, 0, 0, 0, 0], "raise"],
  ["balanced", [3, 3, 2, 2, 3, 2], "raise"],
];

const TIER_HAND = ["7c 2d", "Kh 8d", "9h 9d", "Jh Jd", "Qh Qd"] as const;

const OPEN_CELLS = OPEN_ROWS.flatMap(([archetype, thresholds, pass]) =>
  OPEN_COLUMNS.map((position, index) => ({
    archetype,
    position,
    minimum: thresholds[index],
    pass,
  })),
);

const OPEN_SEATS: Record<(typeof OPEN_COLUMNS)[number], { count: number; actor: number }> = {
  EP: { count: 6, actor: 3 },
  MP: { count: 6, actor: 4 },
  CO: { count: 6, actor: 5 },
  BTN: { count: 6, actor: 0 },
  SB: { count: 6, actor: 1 },
  HU_SB: { count: 2, actor: 0 },
};

function tierOf(hole: string): StartingTier {
  const cards = parseCards(hole);
  return startingTier([cards[0], cards[1]]);
}

function openSpot(position: (typeof OPEN_COLUMNS)[number], hole: string): PlayerObservation {
  return spot({ hole, ...OPEN_SEATS[position] });
}

describe("границы таблицы открытия", () => {
  it.each(OPEN_CELLS)("$archetype $position порог $minimum: рука порога проходит", (cell) => {
    const hole = TIER_HAND[cell.minimum];
    const view = openSpot(cell.position, hole);
    expect(tierOf(hole)).toBe(cell.minimum);
    expect(seatPosition(view)).toBe(cell.position);
    expect(played(view, cell.archetype).type).toBe(cell.pass);
  });

  it.each(
    OPEN_CELLS.filter(
      (cell) =>
        cell.minimum > 0 &&
        !(cell.archetype === "balanced" && (cell.position === "BTN" || cell.position === "HU_SB")),
    ),
  )("$archetype $position порог $minimum: рука на ступень ниже фолдит", (cell) => {
    const hole = TIER_HAND[cell.minimum - 1];
    const view = openSpot(cell.position, hole);
    expect(tierOf(hole)).toBe(cell.minimum - 1);
    expect(seatPosition(view)).toBe(cell.position);
    expect(played(view, cell.archetype).type).toBe("fold");
  });

  it.each(["BTN", "HU_SB"] as const)(
    "Balanced на %s: ступень 1 смешана, ступень 2 проходит порог",
    (position) => {
      expect(tierOf("Kh 8d")).toBe(1);
      const raised = scripted([24]);
      expect(played(openSpot(position, "Kh 8d"), "balanced", raised).type).toBe("raise");
      expect(raised.calls).toEqual([100]);
      const folded = scripted([25]);
      expect(played(openSpot(position, "Kh 8d"), "balanced", folded).type).toBe("fold");
      expect(folded.calls).toEqual([100]);
      const pure = scripted([]);
      expect(tierOf("9h 9d")).toBe(2);
      expect(played(openSpot(position, "9h 9d"), "balanced", pure).type).toBe("raise");
      expect(pure.calls).toEqual([]);
    },
  );
});

function namesOf(count: number): SeatPosition[] {
  return Array.from({ length: count }, (_, actor) => seatPosition(spot({ hole: "As Kd", count, actor })));
}

describe("постфлоп-полосы", () => {
  const controls: Array<[string, string, number]> = [
    ["7c 2d", "7h 7s 2c", 5],
    ["7c 2d", "Ah Kd Qc", 0],
    ["7c 2d", "Ks 7h 2c", 3],
    ["As Kd", "Ah 7c 2d", 2],
    ["Tc Td", "9h 5c 2d", 2],
    ["9c 9d", "Ah Kd 2c", 1],
    ["7c 2d", "Ks 7h 3c", 1],
    ["9c 8d", "Ah 9s 5c", 1],
    ["2c 3d", "Ah Ad 7c", 0],
    ["5c Kd", "5h 6h 7h 8h 9h", 0],
    ["Ah Kh", "2h 9h 4d", 0],
    ["9c 8c", "7d 6h 2s", 0],
    ["2c 2d", "2h 7c 7d", 5],
  ];

  it("контрольные руки раздела 10.8 получают утверждённую полосу", () => {
    for (const [hole, board, band] of controls) {
      const cards = parseCards(`${hole} ${board}`);
      expect(madeBand(cards.slice(0, 2), cards.slice(2)), `${hole} на ${board}`).toBe(band);
    }
    const straightFlush = parseCards("5c Kd 5h 6h 7h 8h 9h");
    expect(evaluate(straightFlush).category).toBe("straight-flush");
    expect(evaluate(straightFlush).cards.some((card) => card.rank === 5 && card.suit === "c")).toBe(false);
  });

  it("пара, стрит и каре только с борда остаются полосой 0", () => {
    expect(madeBand(parseCards("Ks Qd"), parseCards("Ah Ad 7h 7c 2d"))).toBe(0);
    expect(madeBand(parseCards("As Kd"), parseCards("9h 8c 7d 6s 5c"))).toBe(0);
    expect(madeBand(parseCards("As Kd"), parseCards("7h 7d 7c 2s 3c"))).toBe(0);
    expect(madeBand(parseCards("As Kd"), parseCards("2h 2d 2c 2s 7c"))).toBe(0);
    expect(madeBand(parseCards("2c Kd"), parseCards("2h 2d 2s 7c"))).toBe(5);
  });

  it("флеш-дро считается отдельно и не включает стрит-дро и ривер", () => {
    expect(flushDraw(parseCards("Ah Kh"), parseCards("2h 9h 4d"))).toBe(true);
    expect(flushDraw(parseCards("Ah Kh"), parseCards("2h 9h 4d 3c"))).toBe(true);
    expect(flushDraw(parseCards("Ah Kh"), parseCards("2h 9h 4d 3c 5s"))).toBe(false);
    expect(flushDraw(parseCards("9c 8c"), parseCards("7d 6h 2s"))).toBe(false);
    expect(flushDraw(parseCards("Ah Kh"), parseCards("2h 9h 4h 7c 3d"))).toBe(false);
    expect(madeBand(parseCards("Ah Kh"), parseCards("2h 9h 4h 7c 3d"))).toBe(4);
  });

  it("сухой старший флоп совпадает с примерами раздела 10.4", () => {
    expect(isDryHighFlop(parseCards("As Kd 7c"))).toBe(true);
    expect(isDryHighFlop(parseCards("As Kd Qc"))).toBe(false);
    expect(isDryHighFlop(parseCards("As Ad 7c"))).toBe(false);
    expect(isDryHighFlop(parseCards("As Kd 7d"))).toBe(false);
    expect(isDryHighFlop(parseCards("9h 7c 2d"))).toBe(false);
  });

  it("фулл-хаус 72o ставится как полоса 5, а стрит-флеш борда чекается", () => {
    const full = spot({ hole: "7c 2d", board: "7h 7s 2c", toCall: 0, actor: 0 });
    const sized = (percent: number) =>
      quotePreset(percent, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to;
    expect(madeBand(parseCards("7c 2d"), parseCards("7h 7s 2c"))).toBe(5);
    expect(played(full, "nit")).toEqual({ type: "bet", to: sized(100) });
    expect(played(full, "tight-aggressive")).toEqual({ type: "bet", to: sized(100) });
    expect(played(full, "tag")).toEqual({ type: "bet", to: sized(66) });
    expect(played(full, "lag")).toEqual({ type: "bet", to: sized(66) });
    expect(played(full, "tight-passive")).toEqual({ type: "bet", to: sized(33) });
    expect(played(full, "balanced")).toEqual({ type: "bet", to: sized(66) });
    expect(played(full, "calling-station").type).toBe("check");
    expect(played(full, "maniac")).toEqual({ type: "bet", to: sized(100) });
    const boardStraight = spot({ hole: "5c Kd", board: "5h 6h 7h 8h 9h", toCall: 0, actor: 0 });
    expect(played(boardStraight, "nit").type).toBe("check");
  });

  it("на сухом флопе полоса 4 различает размеры, на As Kd Qc Balanced начинает с 66", () => {
    const dry = spot({ hole: "Ah Ad", board: "As Kd 7c", toCall: 0, actor: 0 });
    const sized = (archetype: ArchetypeId, percent: number) =>
      quotePreset(percent, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to;
    expect(played(dry, "nit")).toEqual({ type: "bet", to: sized("nit", 100) });
    expect(played(dry, "tight-aggressive")).toEqual({ type: "bet", to: sized("tight-aggressive", 100) });
    expect(played(dry, "tag")).toEqual({ type: "bet", to: sized("tag", 66) });
    expect(played(dry, "lag")).toEqual({ type: "bet", to: sized("lag", 66) });
    expect(played(dry, "tight-passive")).toEqual({ type: "bet", to: sized("tight-passive", 33) });
    expect(played(dry, "balanced")).toEqual({ type: "bet", to: sized("balanced", 33) });
    expect(played(dry, "calling-station").type).toBe("check");
    expect(played(dry, "maniac")).toEqual({ type: "bet", to: sized("maniac", 100) });

    const wet = spot({ hole: "Ah Ad", board: "As Kd Qc", toCall: 0, actor: 0 });
    expect(played(wet, "balanced")).toEqual({ type: "bet", to: sized("balanced", 66) });
  });

  it("сет JJ ставится разными размерами, оверпара JJ чекается", () => {
    const set = spot({ hole: "Jc Jd", board: "Jh 7c 2d", toCall: 0, actor: 0 });
    const sized = (percent: number) =>
      quotePreset(percent, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to;
    expect(madeBand(parseCards("Jc Jd"), parseCards("Jh 7c 2d"))).toBe(4);
    expect(played(set, "tag")).toEqual({ type: "bet", to: sized(66) });
    expect(played(set, "tight-aggressive")).toEqual({ type: "bet", to: sized(100) });
    const overpair = spot({ hole: "Jc Jd", board: "9h 5c 2d", toCall: 0, actor: 0 });
    expect(madeBand(parseCards("Jc Jd"), parseCards("9h 5c 2d"))).toBe(2);
    expect(played(overpair, "tag").type).toBe("check");
    expect(played(overpair, "tight-aggressive").type).toBe("check");
  });

  it("перечисленные полосы не захватывают соседние", () => {
    const bet = (hole: string, board: string) =>
      spot({ hole, board, toCall: 20, raises: 1, actor: 0 });
    const raised = (hole: string, board: string) =>
      spot({ hole, board, toCall: 40, raises: 2, actor: 0 });
    expect(played(bet("7c 2d", "7h 7s 2c"), "tag").type).toBe("raise");
    expect(played(bet("7c 2d", "Ks 7h 2c"), "tag").type).toBe("call");
    expect(played(bet("Tc Td", "9h 5c 2d"), "tag").type).toBe("fold");
    expect(played(raised("7c 2d", "7h 7s 2c"), "balanced").type).toBe("raise");
    expect(played(raised("7h 7d", "7c Ks 2d"), "balanced").type).toBe("call");
    expect(played(raised("7c 2d", "Ks 7h 2c"), "balanced").type).toBe("fold");
    expect(played(raised("7c 2d", "7h 7s 2c"), "lag").type).toBe("raise");
    expect(played(raised("7c 2d", "Ks 7h 2c"), "lag").type).toBe("call");
    expect(played(raised("Tc Td", "9h 5c 2d"), "lag").type).toBe("fold");
    expect(played(bet("7c 2d", "Ks 7h 2c"), "lag").type).toBe("raise");
    expect(played(bet("Tc Td", "9h 5c 2d"), "lag").type).toBe("call");
    const weak = spot({ hole: "7c 2d", board: "Ks 7h 2c", toCall: 0, actor: 0 });
    expect(madeBand(parseCards("7c 2d"), parseCards("Ks 7h 2c"))).toBe(3);
    expect(played(weak, "nit").type).toBe("check");
  });

  it("ответ на ставку полосы 2 и на рейз полосы 4", () => {
    const bet = spot({ hole: "Tc Td", board: "9h 5c 2d", toCall: 20, raises: 1, actor: 0 });
    expect(played(bet, "nit").type).toBe("fold");
    expect(played(bet, "tight-passive").type).toBe("call");
    expect(played(bet, "tight-aggressive").type).toBe("fold");

    const raised = spot({ hole: "7h 7d", board: "7c Ks 2d", toCall: 40, raises: 2, actor: 0 });
    expect(played(raised, "nit").type).toBe("call");
    expect(played(raised, "balanced").type).toBe("call");
    expect(played(raised, "maniac").type).toBe("raise");
  });

  it("флеш-дро поднимает колл и ставку полосы 2 и не поднимает рейз вэлью", () => {
    const quiet = spot({ hole: "Ah Kh", board: "2h 9h 4d", toCall: 0, actor: 0 });
    expect(played(quiet, "nit").type).toBe("check");
    expect(played(quiet, "lag").type).toBe("bet");
    const bet = spot({ hole: "Ah Kh", board: "2h 9h 4d", toCall: 20, raises: 1, actor: 0 });
    expect(played(bet, "nit").type).toBe("fold");
    expect(played(bet, "tight-passive").type).toBe("call");
    expect(played(bet, "calling-station").type).toBe("call");
    expect(played(bet, "maniac").type).toBe("fold");
    const noRaise = spot({
      hole: "Ah Kh",
      board: "2h 9h 4d",
      toCall: 20,
      raises: 1,
      actor: 0,
      legal: [
        { type: "fold", checkWasAvailable: false },
        { type: "call", amount: 20 },
      ],
    });
    expect(played(noRaise, "maniac").type).toBe("call");

    const straight = spot({ hole: "9c 8c", board: "7d 6h 2s", toCall: 0, actor: 0 });
    expect(played(straight, "lag").type).toBe("check");
    const river = spot({ hole: "Ah Kh", board: "2h 9h 4d 8c Js", street: "river", toCall: 0, actor: 0 });
    expect(played(river, "lag").type).toBe("check");
  });

  it("блеф полосы 1 у Balanced на BTN смешанный, вне BTN чистый", () => {
    const button = { hole: "9c 8d", board: "Ah 9s 5c", actor: 0, toCall: 0 };
    const bet = scripted([24]);
    expect(played(spot(button), "balanced", bet).type).toBe("bet");
    const check = scripted([25]);
    expect(played(spot(button), "balanced", check).type).toBe("check");
    expect(bet.calls).toEqual([100]);
    expect(played(spot({ ...button, actor: 3 }), "balanced").type).toBe("check");

    const facing = { ...button, toCall: 20, raises: 1 };
    const raised = scripted([14]);
    expect(played(spot(facing), "balanced", raised).type).toBe("raise");
    const folded = scripted([15]);
    expect(played(spot(facing), "balanced", folded).type).toBe("fold");
    expect(folded.calls).toEqual([100]);
    expect(played(spot({ ...facing, actor: 3 }), "balanced").type).toBe("fold");
  });

  it("LAG на BTN играет полосу 1 чистым действием без nextInt", () => {
    const hole = "9c 8d";
    const board = "Ah 9s 5c";
    expect(madeBand(parseCards(hole), parseCards(board))).toBe(1);
    const random = scripted([]);
    const quiet = spot({ hole, board, actor: 0, toCall: 0 });
    expect(seatPosition(quiet)).toBe("BTN");
    expect(played(quiet, "lag", random)).toEqual({
      type: "bet",
      to: quotePreset(66, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to,
    });
    const facing = spot({ hole, board, actor: 0, toCall: 20, raises: 1 });
    expect(played(facing, "lag", random)).toEqual({
      type: "raise",
      to: quotePreset(66, 300, { kind: "raise", minTo: 4, maxTo: 1000, toCall: 20, streetBet: 0 }).to,
    });
    expect(random.calls).toEqual([]);
  });

  it.each([
    { count: 6, actor: 2, action: "call", position: "BB" },
    { count: 2, actor: 0, action: "call", position: "HU_SB" },
    { count: 2, actor: 1, action: "call", position: "HU_BB" },
    { count: 6, actor: 3, action: "fold", position: "EP" },
  ] as const)("LAG против рейза на полосе 3: $position даёт $action", ({ count, actor, action, position }) => {
    const hole = "7c 2d";
    const board = "Ks 7h 2c";
    const view = spot({ hole, board, count, actor, toCall: 40, raises: 2 });
    expect(madeBand(parseCards(hole), parseCards(board))).toBe(3);
    expect(seatPosition(view)).toBe(position);
    expect(played(view, "lag").type).toBe(action);
  });
});

describe("границы решения", () => {
  it("activeCount и число мест не сдвигают порог EP", () => {
    const few = spot({ hole: "Qh Qd", actor: 3, activeCount: 2 });
    const many = spot({ hole: "Qh Qd", actor: 3, activeCount: 10 });
    expect(played(few, "nit")).toEqual(played(many, "nit"));
    expect(played(spot({ hole: "Jh Jd", count: 6, actor: 3, activeCount: 6 }), "nit").type).toBe("fold");
    expect(played(spot({ hole: "Jh Jd", count: 10, actor: 3, activeCount: 10 }), "nit").type).toBe("fold");
    expect(played(spot({ hole: "Qh Qd", count: 10, actor: 3 }), "nit").type).toBe("raise");
  });

  it("действие остаётся внутри legalActions, а незаконный размер опускается", () => {
    const onlyFold = spot({
      hole: "Kh 8d",
      actor: 5,
      legal: [{ type: "fold", checkWasAvailable: false }],
    });
    expect(played(onlyFold, "maniac")).toEqual({ type: "fold" });

    const allIn = spot({
      hole: "As Ah",
      actor: 3,
      pot: 3,
      legal: [
        { type: "fold", checkWasAvailable: false },
        { type: "call", amount: 2 },
        { type: "raise", minTo: 40, maxTo: 80 },
      ],
    });
    expect(played(allIn, "nit")).toEqual({ type: "raise", to: 80 });

    const noSize = spot({
      hole: "As Ah",
      actor: 3,
      legal: [
        { type: "fold", checkWasAvailable: false },
        { type: "call", amount: 2 },
        { type: "raise", minTo: 100, maxTo: 90 },
      ],
    });
    expect(played(noSize, "nit").type).toBe("call");
  });

  it("прежняя chooseAction по-прежнему предпочитает чек", () => {
    const view = spot({ hole: "As Ah", actor: 2, toCall: 0 });
    expect(chooseAction(view)).toBe("check");
  });

  it("модули политики не читают колоду, движок, вскрытие и activeCount", () => {
    const files = readdirSync("src/ai").filter((name) => name.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(3);
    for (const name of files) {
      const source = readFileSync(`src/ai/${name}`, "utf8");
      expect(source, name).not.toMatch(/from ["'][^"']*\/engine\//);
      expect(source, name).not.toMatch(/from ["'][^"']*\/deck/);
      expect(source, name).not.toMatch(/showdown|outsToCategory|improvingOuts|activeCount/);
    }
  });
});

function raiseTo(percent: number, toCall = 2): number {
  return quotePreset(percent, 300, { kind: "raise", minTo: 4, maxTo: 1000, toCall, streetBet: 0 }).to;
}

function betTo(percent: number): number {
  return quotePreset(percent, 300, { kind: "bet", minTo: 2, maxTo: 1000, toCall: 0, streetBet: 0 }).to;
}

describe("средняя и учебная сложность", () => {
  it("один идентификатор даёт разные действия только в клетках раздела 11", () => {
    const kingEight = spot({ hole: "Kh 8d", actor: 3 });
    const trash = spot({ hole: "7c 2d", actor: 3 });
    for (const difficulty of LEVELS) {
      expect(at(kingEight, "maniac", difficulty).type, difficulty).toBe("raise");
      expect(at(kingEight, "lag", difficulty).type, difficulty).toBe("fold");
      expect(at(trash, "nit", difficulty).type, difficulty).toBe("fold");
    }
    expect(at(trash, "maniac", "teaching").type).toBe("raise");
    expect(at(trash, "maniac", "medium").type).toBe("raise");
    expect(at(trash, "maniac", "high").type).toBe("fold");
    const quiet = scripted([]);
    expect(at(trash, "maniac", "medium", quiet).type).toBe("raise");
    expect(quiet.calls).toEqual([]);
  });

  it("учебный нит фолдит AK с EP и по-прежнему рейзит QQ, KK и AA", () => {
    for (const hole of ["Ah Kd", "Ah Kh"]) {
      const view = spot({ hole, actor: 3 });
      expect(at(view, "nit", "teaching").type, hole).toBe("fold");
      expect(at(view, "nit", "medium").type, hole).toBe("raise");
      expect(at(view, "nit", "high").type, hole).toBe("raise");
    }
    for (const hole of ["Qh Qd", "Kh Kd", "As Ah"]) {
      const view = spot({ hole, actor: 3 });
      for (const difficulty of LEVELS) expect(at(view, "nit", difficulty).type, `${hole} ${difficulty}`).toBe("raise");
    }
  });

  it("против открытия AQ на BTN нит коллирует ниже высокой, а JJ открывает как раньше", () => {
    const aq = spot({ hole: "Ah Qd", actor: 0, raises: 1, toCall: 8 });
    expect(at(aq, "nit", "high").type).toBe("fold");
    expect(at(aq, "nit", "medium").type).toBe("call");
    expect(at(aq, "nit", "teaching").type).toBe("call");
    const elsewhere = spot({ hole: "Kh Qd", actor: 5, raises: 1, toCall: 8 });
    for (const difficulty of LEVELS) expect(at(elsewhere, "nit", difficulty).type).toBe("fold");
    const button = spot({ hole: "Jh Jd", actor: 0 });
    const cutoff = spot({ hole: "Jh Jd", actor: 5 });
    for (const difficulty of LEVELS) {
      expect(at(button, "nit", difficulty).type).toBe("raise");
      expect(at(cutoff, "nit", difficulty).type).toBe("fold");
    }
  });

  it("TAG и Tight Aggressive сохраняют AQ и меняют только названные открытия", () => {
    const aq = spot({ hole: "Ah Qd", actor: 0, raises: 1, toCall: 8 });
    for (const difficulty of LEVELS) {
      expect(at(aq, "tag", difficulty).type).toBe("call");
      expect(at(aq, "tight-aggressive", difficulty).type).toBe("raise");
    }
    const suitedAce = spot({ hole: "Ah 9h", actor: 0 });
    for (const difficulty of LEVELS) expect(at(suitedAce, "tight-aggressive", difficulty).type).toBe("fold");
    const cutoff = spot({ hole: "Ah 9h", actor: 5 });
    expect(at(cutoff, "tight-aggressive", "high").type).toBe("fold");
    expect(at(cutoff, "tight-aggressive", "medium")).toEqual({ type: "raise", to: raiseTo(100) });
    expect(at(cutoff, "tight-aggressive", "teaching")).toEqual({ type: "raise", to: raiseTo(100) });
    const smallBlind = spot({ hole: "Jh Jd", actor: 1 });
    expect(at(smallBlind, "tight-aggressive", "high").type).toBe("fold");
    expect(at(smallBlind, "tight-aggressive", "medium").type).toBe("fold");
    expect(at(smallBlind, "tight-aggressive", "teaching")).toEqual({ type: "raise", to: raiseTo(100) });
    const middle = spot({ hole: "9h 9d", actor: 4 });
    const early = spot({ hole: "9h 9d", actor: 3 });
    expect(at(middle, "tag", "high").type).toBe("fold");
    expect(at(middle, "tag", "medium").type).toBe("raise");
    expect(at(middle, "tag", "teaching").type).toBe("raise");
    expect(at(early, "tag", "high").type).toBe("fold");
    expect(at(early, "tag", "medium").type).toBe("fold");
    expect(at(early, "tag", "teaching").type).toBe("raise");
    const tagBlind = spot({ hole: "9h 9d", actor: 1 });
    for (const difficulty of LEVELS) expect(at(tagBlind, "tag", difficulty).type).toBe("fold");
  });

  it("LAG на BTN со ступенью 0 различает 100, 50 и чистый фолд", () => {
    const view = spot({ hole: "7c 2d", actor: 0 });
    const teachingRandom = scripted([]);
    expect(at(view, "lag", "teaching", teachingRandom).type).toBe("raise");
    expect(teachingRandom.calls).toEqual([]);
    const raised = scripted([40]);
    const folded = scripted([60]);
    expect(at(view, "lag", "medium", raised).type).toBe("raise");
    expect(at(view, "lag", "medium", folded).type).toBe("fold");
    expect(raised.calls).toEqual([100]);
    expect(folded.calls).toEqual([100]);
    const below = scripted([49]);
    const edge = scripted([50]);
    expect(at(view, "lag", "medium", below).type).toBe("raise");
    expect(at(view, "lag", "medium", edge).type).toBe("fold");
    for (const roll of [40, 60]) {
      const random = scripted([roll]);
      expect(at(view, "lag", "high", random).type).toBe("fold");
      expect(random.calls).toEqual([]);
    }
    const early = spot({ hole: "7c 2d", actor: 3 });
    for (const difficulty of LEVELS) expect(at(early, "lag", difficulty).type).toBe("fold");
  });

  it("станция и Tight Passive расширяют колл ступени 0 и 1 только в названных местах", () => {
    const button = spot({ hole: "Kh 8d", actor: 0, raises: 1, toCall: 8 });
    const early = spot({ hole: "Kh 8d", actor: 3, raises: 1, toCall: 8 });
    const cutoff = spot({ hole: "Kh 8d", actor: 5, raises: 1, toCall: 8 });
    expect(at(button, "tight-passive", "high").type).toBe("fold");
    expect(at(button, "tight-passive", "medium").type).toBe("call");
    expect(at(button, "tight-passive", "teaching").type).toBe("call");
    for (const difficulty of LEVELS) expect(at(early, "tight-passive", difficulty).type).toBe("fold");
    expect(at(cutoff, "tight-passive", "high").type).toBe("fold");
    expect(at(cutoff, "tight-passive", "medium").type).toBe("fold");
    expect(at(cutoff, "tight-passive", "teaching").type).toBe("call");

    const trashButton = spot({ hole: "7c 2d", actor: 0, raises: 1, toCall: 8 });
    const trashEarly = spot({ hole: "7c 2d", actor: 3, raises: 1, toCall: 8 });
    expect(at(trashButton, "calling-station", "high").type).toBe("fold");
    expect(at(trashButton, "calling-station", "medium").type).toBe("call");
    expect(at(trashButton, "calling-station", "teaching").type).toBe("call");
    expect(at(trashEarly, "calling-station", "high").type).toBe("fold");
    expect(at(trashEarly, "calling-station", "medium").type).toBe("fold");
    expect(at(trashEarly, "calling-station", "teaching").type).toBe("call");
    const unopened = spot({ hole: "7c 2d", actor: 3 });
    for (const difficulty of LEVELS) expect(at(unopened, "calling-station", difficulty).type).toBe("fold");
  });

  it("учебный маньяк рейзит ступень 0 против 4-бета и фолдит, когда рейз незаконен", () => {
    const view = spot({ hole: "7c 2d", actor: 0, raises: 3, toCall: 40 });
    expect(at(view, "maniac", "high").type).toBe("fold");
    expect(at(view, "maniac", "medium").type).toBe("fold");
    expect(at(view, "maniac", "teaching").type).toBe("raise");
    const tierOne = spot({ hole: "Kh 8d", actor: 0, raises: 3, toCall: 40 });
    for (const difficulty of LEVELS) expect(at(tierOne, "maniac", difficulty).type).toBe("fold");
    const facingOpen = spot({ hole: "7c 2d", actor: 3, raises: 1, toCall: 6 });
    for (const difficulty of LEVELS) expect(at(facingOpen, "maniac", difficulty).type).toBe("fold");
    const noRaise = spot({
      hole: "7c 2d",
      actor: 0,
      raises: 3,
      toCall: 40,
      legal: [
        { type: "fold", checkWasAvailable: false },
        { type: "call", amount: 40 },
      ],
    });
    expect(at(noRaise, "maniac", "teaching").type).toBe("fold");
    const noSize = spot({
      hole: "7c 2d",
      actor: 0,
      raises: 3,
      toCall: 40,
      legal: [
        { type: "fold", checkWasAvailable: false },
        { type: "call", amount: 40 },
        { type: "raise", minTo: 100, maxTo: 90 },
      ],
    });
    expect(at(noSize, "maniac", "teaching").type).toBe("fold");
    const strong = spot({
      hole: "9h 9d",
      actor: 0,
      raises: 3,
      toCall: 40,
      legal: [
        { type: "fold", checkWasAvailable: false },
        { type: "call", amount: 40 },
        { type: "raise", minTo: 100, maxTo: 90 },
      ],
    });
    expect(at(strong, "maniac", "teaching").type).toBe("call");
    const middle = spot({ hole: "7c 2d", actor: 4 });
    for (const difficulty of LEVELS) expect(at(middle, "maniac", difficulty).type).toBe("fold");
  });

  it("Balanced меняет только названные проценты открытия, 3-бета, ставки и блеф-рейза", () => {
    const button = spot({ hole: "Kh 8d", actor: 0 });
    const blind = spot({ hole: "Kh 8d", count: 2, actor: 0 });
    const mediumRoll = scripted([40]);
    const highRoll = scripted([40]);
    expect(at(button, "balanced", "medium", mediumRoll).type).toBe("raise");
    expect(at(button, "balanced", "high", highRoll).type).toBe("fold");
    expect(mediumRoll.calls).toEqual([100]);
    expect(highRoll.calls).toEqual([100]);
    for (const difficulty of LEVELS) {
      const random = scripted([]);
      expect(at(button, "tag", difficulty, random).type).toBe("fold");
      expect(random.calls).toEqual([]);
    }
    const certain = scripted([]);
    expect(at(button, "balanced", "teaching", certain).type).toBe("raise");
    expect(certain.calls).toEqual([]);
    expect(at(blind, "balanced", "teaching", scripted([49])).type).toBe("raise");
    expect(at(blind, "balanced", "teaching", scripted([50])).type).toBe("fold");
    expect(at(blind, "balanced", "medium", scripted([49])).type).toBe("raise");
    expect(at(blind, "balanced", "medium", scripted([50])).type).toBe("fold");
    expect(at(button, "balanced", "medium", scripted([49])).type).toBe("raise");
    expect(at(button, "balanced", "medium", scripted([50])).type).toBe("fold");

    const suited = spot({ hole: "7h 6h", actor: 0, raises: 1, toCall: 8 });
    expect(at(suited, "balanced", "medium", scripted([29])).type).toBe("raise");
    expect(at(suited, "balanced", "medium", scripted([30])).type).toBe("fold");
    const teachingBluff = scripted([]);
    expect(at(suited, "balanced", "teaching", teachingBluff).type).toBe("fold");
    expect(teachingBluff.calls).toEqual([]);

    const quiet = { hole: "9c 8d", board: "Ah 9s 5c", actor: 0, toCall: 0 };
    expect(at(spot(quiet), "balanced", "medium", scripted([49])).type).toBe("bet");
    expect(at(spot(quiet), "balanced", "medium", scripted([50])).type).toBe("check");
    expect(at(spot(quiet), "balanced", "teaching", scripted([49])).type).toBe("bet");
    expect(at(spot(quiet), "balanced", "teaching", scripted([50])).type).toBe("check");
    const headsUp = { ...quiet, count: 2 };
    expect(at(spot(headsUp), "balanced", "teaching", scripted([49])).type).toBe("bet");
    expect(at(spot(headsUp), "balanced", "teaching", scripted([50])).type).toBe("check");
    expect(at(spot(headsUp), "balanced", "medium", scripted([49])).type).toBe("bet");
    expect(at(spot(headsUp), "balanced", "medium", scripted([50])).type).toBe("check");
    const away = scripted([]);
    expect(at(spot({ ...quiet, actor: 3 }), "balanced", "teaching", away).type).toBe("check");
    expect(away.calls).toEqual([]);

    const facing = { hole: "9c 8d", board: "Ah 9s 5c", actor: 0, toCall: 20, raises: 1 };
    expect(at(spot(facing), "balanced", "medium", scripted([29])).type).toBe("raise");
    expect(at(spot(facing), "balanced", "medium", scripted([30])).type).toBe("fold");
    const noBluff = scripted([]);
    expect(at(spot(facing), "balanced", "teaching", noBluff).type).toBe("fold");
    expect(noBluff.calls).toEqual([]);
    const headsUpFacing = { ...facing, count: 2 };
    expect(at(spot(headsUpFacing), "balanced", "medium", scripted([29])).type).toBe("raise");
    expect(at(spot(headsUpFacing), "balanced", "medium", scripted([30])).type).toBe("fold");
    const headsUpQuiet = scripted([]);
    expect(at(spot(headsUpFacing), "balanced", "teaching", headsUpQuiet).type).toBe("fold");
    expect(headsUpQuiet.calls).toEqual([]);
  });

  it("пары раздела 10.7 живы на всех трёх сложностях", () => {
    const nines = spot({ hole: "9h 9d", actor: 0 });
    const blind = spot({ hole: "As Ah", actor: 2, toCall: 0 });
    const suitedAce = spot({ hole: "Ah 9h", actor: 0 });
    const queen = spot({ hole: "Ah Qd", actor: 0, raises: 1, toCall: 8 });
    const set = spot({ hole: "Jc Jd", board: "Jh 7c 2d", toCall: 0, actor: 0 });
    const overpair = spot({ hole: "Jc Jd", board: "9h 5c 2d", toCall: 0, actor: 0 });
    const earlyKing = spot({ hole: "Kh 8d", actor: 3 });
    const middleKing = spot({ hole: "Kh 8d", actor: 4 });
    const againstRaise = spot({ hole: "Kh 8d", actor: 3, raises: 1, toCall: 6 });
    const dry = spot({ hole: "Ah Ad", board: "As Kd 7c", toCall: 0, actor: 0 });
    const jackButton = spot({ hole: "Jh Jd", actor: 0 });
    const jackCutoff = spot({ hole: "Jh Jd", actor: 5 });
    const nineBlind = spot({ hole: "9h 9d", actor: 1 });
    const trashBlind = spot({ hole: "7c 2d", count: 2, actor: 0 });
    const trashEarly = spot({ hole: "7c 2d", actor: 3 });
    for (const difficulty of LEVELS) {
      expect(at(nines, "nit", difficulty).type, difficulty).toBe("fold");
      expect(at(nines, "tight-passive", difficulty).type, difficulty).toBe("call");
      expect(at(blind, "nit", difficulty), difficulty).toEqual({ type: "bet", to: betTo(100) });
      expect(at(blind, "tight-passive", difficulty), difficulty).toEqual({ type: "bet", to: betTo(33) });
      expect(at(blind, "calling-station", difficulty).type, difficulty).toBe("check");
      expect(at(suitedAce, "tag", difficulty).type, difficulty).toBe("raise");
      expect(at(suitedAce, "tight-aggressive", difficulty).type, difficulty).toBe("fold");
      expect(at(queen, "tag", difficulty).type, difficulty).toBe("call");
      expect(at(queen, "tight-aggressive", difficulty).type, difficulty).toBe("raise");
      expect(at(set, "tag", difficulty), difficulty).toEqual({ type: "bet", to: betTo(66) });
      expect(at(set, "tight-aggressive", difficulty), difficulty).toEqual({ type: "bet", to: betTo(100) });
      expect(at(overpair, "tag", difficulty).type, difficulty).toBe("check");
      expect(at(overpair, "tight-aggressive", difficulty).type, difficulty).toBe("check");
      expect(at(earlyKing, "lag", difficulty).type, difficulty).toBe("fold");
      expect(at(earlyKing, "maniac", difficulty).type, difficulty).toBe("raise");
      expect(at(middleKing, "lag", difficulty).type, difficulty).toBe("raise");
      expect(at(againstRaise, "calling-station", difficulty).type, difficulty).toBe("call");
      expect(at(againstRaise, "tight-passive", difficulty).type, difficulty).toBe("fold");
      expect(at(againstRaise, "nit", difficulty).type, difficulty).toBe("fold");
      expect(at(againstRaise, "maniac", difficulty).type, difficulty).toBe("raise");
      expect(at(dry, "balanced", difficulty), difficulty).toEqual({ type: "bet", to: betTo(33) });
      expect(at(dry, "tag", difficulty), difficulty).toEqual({ type: "bet", to: betTo(66) });
      expect(at(jackButton, "nit", difficulty).type, difficulty).toBe("raise");
      expect(at(jackCutoff, "nit", difficulty).type, difficulty).toBe("fold");
      expect(at(nineBlind, "tag", difficulty).type, difficulty).toBe("fold");
      expect(at(nines, "tag", difficulty).type, difficulty).toBe("raise");
      expect(at(trashBlind, "calling-station", difficulty).type, difficulty).toBe("call");
      expect(at(trashEarly, "calling-station", difficulty).type, difficulty).toBe("fold");
    }
  });

  it("два генератора одного сида повторяют среднюю смесь", () => {
    const view = spot({ hole: "7c 2d", actor: 0 });
    const leftRandom = counted(7);
    const rightRandom = counted(7);
    const left = decide(view, { archetype: "lag", difficulty: "medium", random: leftRandom.random });
    const right = decide(view, { archetype: "lag", difficulty: "medium", random: rightRandom.random });
    expect(leftRandom.calls).toEqual([100]);
    expect(rightRandom.calls).toEqual([100]);
    expect(leftRandom.rolls).toEqual(rightRandom.rolls);
    const roll = leftRandom.rolls[0];
    expect(roll).toBeGreaterThanOrEqual(0);
    expect(roll).toBeLessThan(100);
    const expected = roll < 50 ? { type: "raise" as const, to: raiseTo(66) } : { type: "fold" as const };
    expect(left).toEqual(expected);
    expect(right).toEqual(expected);
  });

  it("учебный блеф-3-бет LAG сохраняет границу 20 и один вызов генератора", () => {
    const view = spot({ hole: "Kd 8d", actor: 0, raises: 1, toCall: 8 });
    const raised = scripted([19]);
    const missed = scripted([20]);
    expect(at(view, "lag", "teaching", raised).type).toBe("raise");
    expect(at(view, "lag", "teaching", missed).type).toBe("call");
    expect(raised.calls).toEqual([100]);
    expect(missed.calls).toEqual([100]);
  });

  it("ставка Balanced полосы 1 на сухом флопе остаётся 33 на всех сложностях", () => {
    const board = "Ah 9s 5c";
    expect(isDryHighFlop(parseCards(board))).toBe(true);
    expect(madeBand(parseCards("9c 8d"), parseCards(board))).toBe(1);
    const button = { hole: "9c 8d", board, actor: 0, toCall: 0 };
    const blind = { ...button, count: 2 };
    const sized = { type: "bet" as const, to: betTo(33) };
    expect(at(spot(button), "balanced", "high", scripted([24]))).toEqual(sized);
    expect(at(spot(blind), "balanced", "high", scripted([24]))).toEqual(sized);
    for (const difficulty of ["medium", "teaching"] as const) {
      expect(at(spot(button), "balanced", difficulty, scripted([49])), difficulty).toEqual(sized);
      expect(at(spot(blind), "balanced", difficulty, scripted([49])), difficulty).toEqual(sized);
    }
  });
});

function counted(seed: number): { random: DecisionRandom; calls: number[]; rolls: number[] } {
  const calls: number[] = [];
  const rolls: number[] = [];
  const source = seededRandomSource(seed);
  return {
    calls,
    rolls,
    random: {
      nextInt(maxExclusive: number) {
        calls.push(maxExclusive);
        const roll = source.nextInt(maxExclusive);
        rolls.push(roll);
        return roll;
      },
    },
  };
}
