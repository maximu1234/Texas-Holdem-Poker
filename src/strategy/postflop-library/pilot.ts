import { parseCards } from "../../domain/card.js";
import { canonicalBoardKey, type PostflopLibrary } from "../postflop.js";
import type { SpotKey, StrategyProvenance } from "../types.js";

/** One unpublished flop tree. Educational grading uses it through the local host, not as a standard. */
export const PILOT_DATASET_ID = "hu-cash-srp-ahkd2c-b50";
export const PILOT_DATASET_VERSION = "iter640";
export const LIBRARY_HOST_PORT = 4737;
export const LIBRARY_HOST_URL = `http://127.0.0.1:${LIBRARY_HOST_PORT}`;

/** Coverage of the accepted narrow prototype. An empty line tag is declared. */
export const PILOT_COVERAGE: PostflopLibrary = {
  lineTags: ["", "srp-ip-cbet", "srp-oop-facing-cbet"],
  potTypes: ["srp"],
  streets: ["flop", "turn", "river"],
  boardPolicy: "suit-isomorphism-v1",
  conflict: false,
};

/**
 * Owner grant for educational grading. The sealed package file stays unchanged.
 * The quality label stays solver-approximation.
 */
export function authorizeStudyUse(provenance: StrategyProvenance): StrategyProvenance {
  if (provenance.qualityLabel === "solver-gto") return provenance;
  return {
    ...provenance,
    studyAuthorization: {
      allowed: true,
      authorizedAt: "2026-12-18",
      note: "Учебная оценка солверного приближения разрешена владельцем. Это не эталон и не заявление о сходимости.",
    },
  };
}

export const PILOT_SIZING_SET_ID = "hu-srp-open2.5-b50-r100-d50-cap1-ai100";
export const PILOT_RAKE_MODEL_ID = "rake-0";
export const PILOT_STACK_BUCKET = "start:100";

const SIZING = PILOT_SIZING_SET_ID;
const RAKE = PILOT_RAKE_MODEL_ID;

function boardKey(cards: string): string {
  return `suit-isomorphism-v1:${canonicalBoardKey(parseCards(cards))}`;
}

function spot(input: {
  street: SpotKey["street"];
  path: string;
  board: string;
  stacks: [number, number];
  eff: number;
}): SpotKey {
  return {
    format: "hu-cash",
    objective: "chip-ev",
    street: input.street,
    heroPosition: "HU_BB",
    participants: 2,
    activeCount: 2,
    line: {
      potType: "srp",
      lineTag: "",
      preflopAggressorSeat: null,
      streetAggressorSeat: null,
      hasInitiative: false,
      heroIsIp: false,
      heroIsOop: true,
      isMultiway: false,
    },
    stacksBb: input.stacks,
    effectiveStackBb: input.eff,
    effectiveStackMethod: "hu-min",
    stackBucket: PILOT_STACK_BUCKET,
    boardKey: boardKey(input.board),
    board: input.board.split(" "),
    actionHistoryKey: input.path,
    sizingSetId: SIZING,
    rakeModelId: RAKE,
    anteBb: null,
    tournamentContextId: null,
    unknownFlags: [],
  };
}

export function pilotRootSpot(): SpotKey {
  return spot({
    street: "flop",
    path: "flop",
    board: "Ah Kd 2c",
    stacks: [97.5, 97.5],
    eff: 97.5,
  });
}

export function pilotTurnDonkSpot(): SpotKey {
  return spot({
    street: "turn",
    path: "flop/HU_BB:check/HU_BTN:bet:5/HU_BB:call/turn:3c",
    board: "Ah Kd 2c 3c",
    stacks: [95, 95],
    eff: 95,
  });
}
