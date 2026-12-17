import type { Card } from "../domain/card.js";
import { chipsInPlay } from "../observation/observe.js";
import type { ObservedLogEntry, PlayerObservation } from "../observation/types.js";
import type { HandArchiveEntry } from "../persist/types.js";
import type { DecisionSnapshot } from "../strategy/types.js";

const RANK: Record<number, string> = {
  14: "A",
  13: "K",
  12: "Q",
  11: "J",
  10: "T",
  9: "9",
  8: "8",
  7: "7",
  6: "6",
  5: "5",
  4: "4",
  3: "3",
  2: "2",
};

const STREET_RU: Record<PlayerObservation["street"], string> = {
  preflop: "Префлоп",
  flop: "Флоп",
  turn: "Тёрн",
  river: "Ривер",
};

export interface ReplaySeat {
  seat: number;
  stack: number;
  streetBet: number;
  folded: boolean;
}

export interface ReplayFrame {
  frame: number;
  graded: boolean;
  streetRu: string;
  pot: number;
  toCall: number;
  hole: string;
  board: string;
  seats: ReplaySeat[];
  actions: string[];
  actionsNoteRu: string;
}

export interface HandReplay {
  gradedFrame: number;
  frames: ReplayFrame[];
  /** Set when the archive has no other saved frame around the decision. */
  missingNeighborsRu: string | null;
  /** Saved showdown text, when the archive has it. Never a substitute frame. */
  showdownRu: string | null;
  /** Set when a later saved pot is smaller. The earlier pot is left as stored. */
  potRecordRu: string | null;
}

/**
 * View of frames that were actually stored.
 * Does not grade, does not read a later frame into the decision snapshot,
 * and does not invent streets or actions that were not saved.
 */
export function buildHandReplay(input: {
  snapshot: DecisionSnapshot;
  archive: HandArchiveEntry | null;
}): HandReplay {
  const gradedFrame = input.snapshot.frame;
  const stored = new Map<number, PlayerObservation>();
  for (const frame of input.archive?.frames ?? []) {
    stored.set(frame.frame, frame.observation);
  }
  if (!stored.has(gradedFrame)) {
    stored.set(gradedFrame, input.snapshot.observation);
  }
  const frames = [...stored.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([frame, observation]) => describeFrame(observation, frame === gradedFrame));
  const showdown = input.archive?.showdownSummary;
  return {
    gradedFrame,
    frames,
    missingNeighborsRu:
      frames.length < 2
        ? "Соседних сохранённых кадров нет. Показан только доступный кадр. Продолжение раздачи не достраивается."
        : null,
    showdownRu: showdown
      ? `В архиве есть итог (${showdown.phase}, банк ${showdown.potTotal}). Это не кадр решения и в оценку не входит.`
      : null,
    potRecordRu: potRecordRu(frames),
  };
}

function potRecordRu(frames: readonly ReplayFrame[]): string | null {
  const ordered = [...frames].sort((a, b) => a.frame - b.frame);
  for (let index = 1; index < ordered.length; index += 1) {
    const earlier = ordered[index - 1]!;
    const later = ordered[index]!;
    if (later.pot < earlier.pot) {
      return `Банк кадра ${earlier.frame} равен ${earlier.pot}, банк кадра ${later.frame} равен ${later.pot}. Меньший поздний банк не подставляется в более ранний кадр.`;
    }
  }
  return null;
}

function describeFrame(observation: PlayerObservation, graded: boolean): ReplayFrame {
  const actions = observation.actions.map(describeAction);
  return {
    frame: observation.frame,
    graded,
    streetRu: STREET_RU[observation.street],
    pot: chipsInPlay(observation),
    toCall: observation.toCall,
    hole: notation(observation.holeCards),
    board: observation.board.length === 0 ? "нет" : notation(observation.board),
    seats: observation.seats.map((seat) => ({
      seat: seat.seat,
      stack: seat.stack,
      streetBet: seat.streetBet,
      folded: seat.folded,
    })),
    actions,
    actionsNoteRu:
      actions.length === 0
        ? "В этом кадре список действий пуст. Несохранённые ходы не восстанавливаются."
        : "Показаны только действия из сохранённого кадра. Несохранённые ходы не восстанавливаются.",
  };
}

function describeAction(entry: ObservedLogEntry): string {
  const action = entry.action;
  if (action.type === "fold") return `Место ${action.seat}: фолд`;
  if (action.type === "check") return `Место ${action.seat}: чек`;
  if (action.type === "call") return `Место ${action.seat}: колл`;
  if (action.type === "bet") return `Место ${action.seat}: бет до ${action.to}`;
  return `Место ${action.seat}: рейз до ${action.to}`;
}

function notation(cards: readonly Card[]): string {
  return cards.map((card) => `${RANK[card.rank] ?? "?"}${card.suit}`).join(" ");
}
