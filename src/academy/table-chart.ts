/**
 * Post-action review of one 6-max cash decision against the published chart.
 * Called only after the hero acts. It does not invent hands, frequencies, or grades.
 */
import { getNode } from "./curriculum.js";
import { classifySpotKey, isPreflopLine } from "../strategy/classify.js";
import {
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../strategy/datasets/educational-6max-preflop.js";
import { gradeAgainstBaseline, resolveSizeMapStatus } from "../strategy/grade.js";
import { handKeyFromObservation } from "../strategy/hand-key.js";
import type { StrategyStore } from "../strategy/store.js";
import type {
  DecisionGrade,
  GameFormat,
  HeroActionTaken,
  PostflopLine,
  PreflopLine,
} from "../strategy/types.js";
import type { PlayerObservation } from "../observation/types.js";

const COVERED_LINES = ["unopened", "facing-open", "facing-3bet", "bb-option"] as const;

const NODE_BY_LINE: Record<(typeof COVERED_LINES)[number], string> = {
  unopened: "cash6-preflop-unopened",
  "facing-open": "cash6-preflop-facing-open",
  "facing-3bet": "cash6-preflop-facing-3bet",
  "bb-option": "cash6-preflop-bb-option",
};

const ACTION_RU: Record<string, string> = {
  fold: "фолд",
  check: "чек",
  call: "колл",
  raise: "рейз",
  bet: "бет",
  "all-in": "олл-ин",
};

export interface TableChartRow {
  position: string;
  hand: string;
  actions: string[];
}

export interface TableChartReview {
  kind: "not-6max" | "supported" | "unsupported";
  nodeId: string | null;
  line: string | null;
  row: TableChartRow | null;
  grade: DecisionGrade | null;
  inMix: boolean | null;
  explanationRu: string;
}

const UNSUPPORTED_RU =
  "Эта ситуация пока не поддерживается учебным чартом. Оценка не выставляется и рекомендация не даётся.";

/**
 * Action key used only when a table decision is compared with the published chart.
 *
 * The engine names the aggressive action "bet" whenever nothing is owed
 * (toCall = 0). On BB option that is still a live blind: check is legal,
 * raise is not, and the bet increases the blind the hero already posted.
 * The published chart has no bet class; its aggressive class for this line
 * is raise. The table action stays bet everywhere else — legal actions,
 * the stored decision, postflop bets, and every other preflop line.
 */
export function chartComparableAction(
  line: PreflopLine | PostflopLine | string,
  observation: PlayerObservation,
  hero: HeroActionTaken,
): HeroActionTaken {
  if (line !== "bb-option" || hero.type !== "bet") return hero;
  if (observation.street !== "preflop" || observation.toCall !== 0) return hero;
  const legal = observation.legalActions;
  const offers = (type: string) => legal.some((action) => action.type === type);
  if (!offers("check") || !offers("bet") || offers("raise")) return hero;
  return { ...hero, type: "raise" };
}

export function reviewTableChart(input: {
  observation: PlayerObservation;
  heroAction: HeroActionTaken;
  format: GameFormat;
  store: StrategyStore;
}): TableChartReview {
  if (input.format !== "6max-cash") {
    return {
      kind: "not-6max",
      nodeId: null,
      line: null,
      row: null,
      grade: null,
      inMix: null,
      explanationRu: "",
    };
  }

  const spot = classifySpotKey(input.observation, {
    format: "6max-cash",
    objective: "chip-ev",
    datasetPrefs: [EDUCATIONAL_6MAX_PREFLOP_ID],
  });
  const line = isPreflopLine(spot.line) ? spot.line : null;
  if (!line || !isCoveredLine(line)) {
    return unsupported(line);
  }

  const hand = handKeyFromObservation(input.observation);
  const lookup = input.store.getBaseline(
    spot,
    hand,
    [EDUCATIONAL_6MAX_PREFLOP_ID],
    EDUCATIONAL_6MAX_PREFLOP_VERSION,
  );
  if (lookup.kind !== "hit") return unsupported(line);

  const compared = chartComparableAction(line, input.observation, input.heroAction);
  const sizeMapStatus = resolveSizeMapStatus(compared, lookup.node.mix);
  const graded = gradeAgainstBaseline({
    heroAction: compared,
    node: lookup.node,
    provenance: lookup.provenance,
    sizeMapStatus,
  });
  const actions = lookup.node.mix.actions
    .filter((action) => action.frequency > 0)
    .map((action) => action.type)
    .sort()
    .map((action) => ACTION_RU[action] ?? action);
  const row: TableChartRow = {
    position: lookup.node.spot.heroPosition,
    hand: lookup.node.handKey,
    actions,
  };
  const nodeId = NODE_BY_LINE[line];
  const title = getNode(nodeId)?.titleRu ?? nodeId;
  const heroRu = ACTION_RU[input.heroAction.type] ?? input.heroAction.type;
  const comparedRu = ACTION_RU[compared.type] ?? compared.type;
  const inMix = graded.inMix === true;
  const membership =
    compared.type === input.heroAction.type
      ? inMix
        ? `Ход «${heroRu}» входит в строку учебного чарта: ${actions.join(", ")}.`
        : `Хода «${heroRu}» нет в строке учебного чарта: ${actions.join(", ")}.`
      : inMix
        ? `Ход стола «${heroRu}» сопоставлен с «${comparedRu}» и входит в строку учебного чарта: ${actions.join(", ")}.`
        : `Ход стола «${heroRu}» сопоставлен с «${comparedRu}». Этого хода нет в строке учебного чарта: ${actions.join(", ")}.`;
  return {
    kind: "supported",
    nodeId,
    line,
    row,
    grade: graded.grade,
    inMix,
    explanationRu: `Узел: ${title}. Линия: ${line}. ${row.position}, ${row.hand}. ${membership} Числовые частоты не показаны. Сохранённая оценка: ${graded.grade}.`,
  };
}

function isCoveredLine(line: PreflopLine): line is (typeof COVERED_LINES)[number] {
  return (COVERED_LINES as readonly string[]).includes(line);
}

function unsupported(line: string | null): TableChartReview {
  return {
    kind: "unsupported",
    nodeId: null,
    line,
    row: null,
    grade: null,
    inMix: null,
    explanationRu: UNSUPPORTED_RU,
  };
}
