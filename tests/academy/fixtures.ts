import { parseCards } from "../../src/domain/card.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { EDUCATIONAL_6MAX_PREFLOP_VERSION } from "../../src/strategy/datasets/educational-6max-preflop.js";
import type { PermittedDecisionConfig } from "../../src/strategy/types.js";

export const CONFIG_6MAX: PermittedDecisionConfig = {
  format: "6max-cash",
  objective: "chip-ev",
  adviceMode: "decide-first",
  adviceLevel: "beginner",
  datasetVersion: EDUCATIONAL_6MAX_PREFLOP_VERSION,
};

function seats6(heroSeat: number) {
  return Array.from({ length: 6 }, (_, index) => ({
    seat: index,
    stack: 200,
    streetBet: index === 0 ? 1 : index === 1 ? 2 : 0,
    contributed: index === 0 ? 1 : index === 1 ? 2 : 0,
    folded: false,
    allIn: false,
    isButton: index === 0,
    isSmallBlind: index === 0,
    isBigBlind: index === 1,
    seatsFromButton: (index - 0 + 6) % 6,
  })).map((s) =>
    s.seat === heroSeat
      ? s
      : s,
  );
}

/** UTG to act unopened (facing blinds only). UTG = seatsFromButton 3 when button=0. */
export function unopenedUtgAa(): PlayerObservation {
  const heroSeat = 3;
  return {
    kind: "player-observation",
    seat: heroSeat,
    frame: 2,
    street: "preflop",
    phase: "betting",
    board: [],
    holeCards: parseCards("As Ah"),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor: heroSeat,
    pot: 3,
    toCall: 2,
    activeCount: 6,
    seats: seats6(heroSeat).map((s, index) => ({
      ...s,
      seatsFromButton: (index - 0 + 6) % 6,
    })),
    pots: [],
    actions: [],
    legalActions: [
      { type: "fold", checkWasAvailable: false },
      { type: "call", amount: 2 },
      { type: "raise", minTo: 4, maxTo: 200 },
    ],
  };
}

export function bbOptionHero(): PlayerObservation {
  const heroSeat = 1;
  return {
    kind: "player-observation",
    seat: heroSeat,
    frame: 5,
    street: "preflop",
    phase: "betting",
    board: [],
    holeCards: parseCards("As Ah"),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor: heroSeat,
    pot: 3,
    toCall: 0,
    activeCount: 6,
    seats: seats6(heroSeat),
    pots: [],
    actions: [
      {
        seat: 3,
        street: "preflop",
        action: { seat: 3, type: "call" },
        checkWasAvailable: false,
      },
    ],
    legalActions: [
      { type: "check" },
      { type: "raise", minTo: 4, maxTo: 200 },
    ],
  };
}

export function facingOpenBb(): PlayerObservation {
  const heroSeat = 1;
  return {
    kind: "player-observation",
    seat: heroSeat,
    frame: 4,
    street: "preflop",
    phase: "betting",
    board: [],
    holeCards: parseCards("As Ks"),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor: heroSeat,
    pot: 7,
    toCall: 4,
    activeCount: 2,
    seats: seats6(heroSeat).map((s) =>
      s.seat !== 0 && s.seat !== 1 && s.seat !== 3
        ? { ...s, folded: true }
        : s.seat === 3
          ? { ...s, streetBet: 6, contributed: 6 }
          : s,
    ),
    pots: [],
    actions: [
      {
        seat: 3,
        street: "preflop",
        action: { seat: 3, type: "raise", to: 6 },
        checkWasAvailable: false,
      },
      {
        seat: 0,
        street: "preflop",
        action: { seat: 0, type: "fold" },
        checkWasAvailable: false,
      },
    ],
    legalActions: [
      { type: "fold", checkWasAvailable: false },
      { type: "call", amount: 4 },
      { type: "raise", minTo: 10, maxTo: 200 },
    ],
  };
}

export function postflopSrpIp(): PlayerObservation {
  return {
    kind: "player-observation",
    seat: 0,
    frame: 10,
    street: "flop",
    phase: "betting",
    board: parseCards("Ac 7d 2h"),
    holeCards: parseCards("As Ks"),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    actor: 0,
    pot: 12,
    toCall: 0,
    activeCount: 2,
    seats: [
      {
        seat: 0,
        stack: 194,
        streetBet: 0,
        contributed: 6,
        folded: false,
        allIn: false,
        isButton: true,
        isSmallBlind: true,
        isBigBlind: false,
        seatsFromButton: 0,
      },
      {
        seat: 1,
        stack: 194,
        streetBet: 0,
        contributed: 6,
        folded: false,
        allIn: false,
        isButton: false,
        isSmallBlind: false,
        isBigBlind: true,
        seatsFromButton: 1,
      },
    ],
    pots: [],
    actions: [
      {
        seat: 0,
        street: "preflop",
        action: { seat: 0, type: "raise", to: 6 },
        checkWasAvailable: false,
      },
      {
        seat: 1,
        street: "preflop",
        action: { seat: 1, type: "call" },
        checkWasAvailable: false,
      },
    ],
    legalActions: [
      { type: "check" },
      { type: "bet", minTo: 2, maxTo: 194 },
    ],
  };
}
