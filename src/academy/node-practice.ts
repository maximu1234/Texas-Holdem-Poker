import { parseCards } from "../domain/card.js";
import { callEv, potOdds } from "../math/odds.js";
import { improvingOuts } from "../math/outs.js";
import { potEquity } from "../math/validate.js";
import { icmEquities } from "../math/icm.js";
import type { StrategyNode } from "../strategy/types.js";
import type { StrategyStore } from "../strategy/store.js";
import {
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../strategy/datasets/educational-6max-preflop.js";
import { separateEconomicDisplays } from "./mtt.js";
import { isMastered } from "./curriculum.js";
import { recordCheckpoint, applyLayerEvidence } from "./player-model.js";
import type { PlayerModel } from "../persist/types.js";

/** No range and no hand-vs-range equity, so a fold/call from one-card hit chance is not application. */
export const OUTS_APPLICATION_BLOCK =
  "Application для аутсов не ставится: нет диапазона соперника и нет эквити против диапазона. Шанс одной следующей карты это действие не решает. Узел остаётся открытым.";

/**
 * Layers isMastered already requires. This module does not add or remove any.
 * Knowledge stays a real check, but it does not close a node by itself.
 */
export const MASTERY_LAYERS = ["recognition", "application"] as const;

export type PracticeLayer = "knowledge" | "recognition" | "application";

export interface PracticeChoice {
  id: string;
  labelRu: string;
}

export interface PracticeTask {
  id: string;
  nodeId: string;
  layer: PracticeLayer;
  /** What this task actually checks. */
  checksRu: string;
  promptRu: string;
  kind: "choice" | "number" | "multi";
  choices?: PracticeChoice[];
  expectedChoice?: string;
  /** Actions with frequency > 0. Order is not significant. */
  expectedChoices?: string[];
  expectedNumber?: number;
  provenanceRu: string;
  tolerance?: number;
}

export interface NodeEvidenceRow {
  nodeId: string;
  skillRu: string;
  knowledge: string;
  recognition: string;
  application: string;
  /** Closed only when isMastered is true. */
  mastery: "recognition+application";
}

const DRAW_HOLE = parseCards("As Ks");
const DRAW_BOARD = parseCards("Qs Js 2c");

function choice(
  id: string,
  nodeId: string,
  layer: PracticeLayer,
  checksRu: string,
  promptRu: string,
  choices: PracticeChoice[],
  expectedChoice: string,
  provenanceRu: string,
): PracticeTask {
  return {
    id,
    nodeId,
    layer,
    checksRu,
    promptRu,
    kind: "choice",
    choices,
    expectedChoice,
    provenanceRu,
  };
}

function numberTask(
  id: string,
  nodeId: string,
  checksRu: string,
  promptRu: string,
  expectedNumber: number,
  provenanceRu: string,
  tolerance = 1e-9,
): PracticeTask {
  return {
    id,
    nodeId,
    layer: "knowledge",
    checksRu,
    promptRu,
    kind: "number",
    expectedNumber,
    tolerance,
    provenanceRu,
  };
}

function findChartNode(
  store: StrategyStore,
  line: string,
  position: string,
  handKey: string,
): StrategyNode | null {
  const dataset = store.get(EDUCATIONAL_6MAX_PREFLOP_ID, EDUCATIONAL_6MAX_PREFLOP_VERSION);
  if (!dataset) return null;
  for (const node of dataset.nodes.values()) {
    if (
      node.handKey === handKey &&
      node.spot.heroPosition === position &&
      node.spot.line === line
    ) {
      return node;
    }
  }
  return null;
}

/** One action with frequency > 0. Mixed hands are not reduced to a single "correct" action. */
export function pureChartAction(
  store: StrategyStore,
  line: string,
  position: string,
  handKey: string,
): string | null {
  const node = findChartNode(store, line, position, handKey);
  if (!node) return null;
  const live = node.mix.actions.filter((action) => action.frequency > 0);
  if (live.length !== 1) return null;
  return live[0]!.type;
}

const POSITION_ORDER = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
const ACTION_CHOICES: PracticeChoice[] = [
  { id: "fold", labelRu: "Фолд" },
  { id: "check", labelRu: "Чек" },
  { id: "call", labelRu: "Колл" },
  { id: "raise", labelRu: "Рейз" },
];

function positionRank(position: string): number {
  const index = POSITION_ORDER.indexOf(position);
  return index === -1 ? POSITION_ORDER.length : index;
}

function bySpot(a: StrategyNode, b: StrategyNode): number {
  const position = positionRank(a.spot.heroPosition) - positionRank(b.spot.heroPosition);
  if (position !== 0) return position;
  return a.handKey.localeCompare(b.handKey);
}

function positiveActions(node: StrategyNode): string[] {
  return node.mix.actions
    .filter((action) => action.frequency > 0)
    .map((action) => action.type)
    .sort();
}

const LINE_OF_NODE: Record<string, string> = {
  "cash6-preflop-unopened": "unopened",
  "cash6-preflop-facing-open": "facing-open",
  "cash6-preflop-facing-3bet": "facing-3bet",
  "cash6-preflop-bb-option": "bb-option",
};

const ACTION_RU: Record<string, string> = {
  fold: "фолд",
  check: "чек",
  call: "колл",
  raise: "рейз",
};

export interface PublishedChartRow {
  line: string;
  position: string;
  hand: string;
  /** Action types with frequency above zero. Numeric frequencies are omitted. */
  actions: string[];
}

/** The published row a mix or pure task already grades. No new hands. */
export function publishedRowsForTask(store: StrategyStore, task: PracticeTask): PublishedChartRow[] {
  const line = LINE_OF_NODE[task.nodeId];
  if (!line) return [];
  const mix = /:mix:([^:]+):([^:]+)$/.exec(task.id);
  const pure = /:pure:[^:]+:([^:]+):([^:]+)$/.exec(task.id);
  const spot = mix ?? pure;
  if (!spot) return [];
  const node = findChartNode(store, line, spot[1]!, spot[2]!);
  if (!node) return [];
  return [
    {
      line,
      position: node.spot.heroPosition,
      hand: node.handKey,
      actions: positiveActions(node).map((action) => ACTION_RU[action] ?? action),
    },
  ];
}

function lineNodes(store: StrategyStore, line: string): StrategyNode[] {
  const dataset = store.get(EDUCATIONAL_6MAX_PREFLOP_ID, EDUCATIONAL_6MAX_PREFLOP_VERSION);
  if (!dataset) return [];
  const seen = new Set<string>();
  const nodes: StrategyNode[] = [];
  for (const node of dataset.nodes.values()) {
    if (node.spot.line !== line) continue;
    const id = `${node.spot.heroPosition}\0${node.handKey}`;
    if (seen.has(id)) continue;
    seen.add(id);
    nodes.push(node);
  }
  return nodes.sort(bySpot);
}

function chartProvenance(node: StrategyNode, line: string): string {
  return `${EDUCATIONAL_6MAX_PREFLOP_ID}:educational-chart:${line}:${node.spot.heroPosition}:${node.handKey}`;
}

/**
 * Coverage of one preflop line, taken only from published chart nodes.
 * One pure hand per action that is pure somewhere in the line.
 * Every mixed hand is a frequency-set question, never a single "correct" action.
 */
function chartLineTasks(
  store: StrategyStore,
  nodeId: string,
  line: string,
  lineTask: PracticeTask,
): PracticeTask[] {
  const nodes = lineNodes(store, line);
  const pureByAction = new Map<string, StrategyNode>();
  const mixed: StrategyNode[] = [];
  for (const node of nodes) {
    const actions = positiveActions(node);
    if (actions.length === 1) {
      const action = actions[0]!;
      const current = pureByAction.get(action);
      if (!current || bySpot(node, current) < 0) pureByAction.set(action, node);
    } else if (actions.length > 1) {
      mixed.push(node);
    }
  }
  const tasks: PracticeTask[] = [lineTask];
  for (const action of [...pureByAction.keys()].sort()) {
    const node = pureByAction.get(action)!;
    const provenance = chartProvenance(node, line);
    tasks.push(
      choice(
        `${nodeId}:pure:${action}:${node.spot.heroPosition}:${node.handKey}`,
        nodeId,
        "application",
        `Чистое действие ${action} из учебного чарта. EV чарт не содержит.`,
        `${node.spot.heroPosition}, ${node.handKey}, учебный чарт, линия ${line}. Частота одного действия равна 1. Какое это действие?`,
        ACTION_CHOICES,
        action,
        provenance,
      ),
    );
  }
  for (const node of mixed) {
    const actions = positiveActions(node);
    const provenance = chartProvenance(node, line);
    tasks.push({
      id: `${nodeId}:mix:${node.spot.heroPosition}:${node.handKey}`,
      nodeId,
      layer: "recognition",
      checksRu:
        "Набор действий с частотой больше нуля. Одно действие из микса не назначается. EV чарт не содержит.",
      promptRu: `${node.spot.heroPosition}, ${node.handKey}, учебный чарт, линия ${line}. Какие действия входят в микс?`,
      kind: "multi",
      choices: ACTION_CHOICES,
      expectedChoices: actions,
      provenanceRu: provenance,
    });
  }
  return tasks;
}

function potOddsTasks(): PracticeTask[] {
  const priced = potOdds(100, 50);
  const equity = potEquity(0.25);
  const ev = callEv(equity, 100, 50).ev;
  const action = ev < 0 ? "fold" : ev > 0 ? "call" : null;
  const tasks: PracticeTask[] = [
    numberTask(
      "foundations-pot-odds:knowledge",
      "foundations-pot-odds",
      "Считает требуемое эквити. Это knowledge, не решение за столом.",
      "Банк 100, колл 50. Какое требуемое эквити?",
      priced.requiredEquity,
      "math:pot-odds:100:50",
    ),
    choice(
      "foundations-pot-odds:recognition",
      "foundations-pot-odds",
      "recognition",
      "Узнаёт состояние стола, в котором навык — сравнение эквити с ценой колла.",
      "Банк уже 100. Соперник поставил, до колла 50, чек недоступен. Какой навык здесь применяется?",
      [
        { id: "priced-call", labelRu: "Сравнить оценку эквити с ценой колла" },
        { id: "rfi", labelRu: "Это первый вход без рейза: решение по чарту открытия" },
        { id: "option", labelRu: "Чек доступен, ставки сверх блайндов нет" },
      ],
      "priced-call",
      "situation:priced-call",
    ),
  ];
  if (action) {
    tasks.push(
      choice(
        "foundations-pot-odds:application",
        "foundations-pot-odds",
        "application",
        "Решение фолд/колл по знаку EV колла. Эквити задано условием задачи, это не солвер.",
        "Банк 100, колл 50. В условии вашей оценки эквити 0.25. Фолд или колл по знаку EV колла?",
        [
          { id: "fold", labelRu: "Фолд" },
          { id: "call", labelRu: "Колл" },
        ],
        action,
        "math:call-ev-sign:equity-0.25:pot-100:call-50",
      ),
    );
  }
  return tasks;
}

function outsTasks(): PracticeTask[] {
  const hole: [typeof DRAW_HOLE[0], typeof DRAW_HOLE[1]] = [DRAW_HOLE[0]!, DRAW_HOLE[1]!];
  const outs = improvingOuts(hole, DRAW_BOARD);
  const situation = outs.outs > 0 ? "draw" : "made";
  const tasks: PracticeTask[] = [
    numberTask(
      "foundations-outs:knowledge",
      "foundations-outs",
      "Считает точное число улучшающих карт. Это не действие фолд/колл.",
      "As Ks на Qs Js 2c. Сколько аутсов на улучшение?",
      outs.outs,
      "math:outs:AsKs:QsJs2c",
      0,
    ),
    choice(
      "foundations-outs:recognition",
      "foundations-outs",
      "recognition",
      "По конкретным картам узнаёт, есть ли улучшающие аутсы.",
      "As Ks на Qs Js 2c. Что это за ситуация?",
      [
        { id: "draw", labelRu: "Есть карты, которые улучшают текущую руку" },
        { id: "made", labelRu: "Улучшающих карт нет" },
        { id: "rfi", labelRu: "Это префлоп, первый вход без борда" },
      ],
      situation,
      "cards:AsKs:QsJs2c:draw-or-made",
    ),
  ];
  return tasks;
}

function icmTasks(): PracticeTask[] {
  const computed = icmEquities([70, 30], [100, 50]);
  const tasks: PracticeTask[] = [];
  if ("equities" in computed) {
    tasks.push(
      numberTask(
        "mtt-icm-basics:knowledge",
        "mtt-icm-basics",
        "Считает точное ICM-эквити малого поля. Chip EV в ответ не входит.",
        "Стеки 70 и 30, выплаты 100 и 50. Денежное эквити стека 70?",
        computed.equities[0]!,
        "math:icm:70-30:100-50:seat0",
      ),
    );
  }
  tasks.push(
    choice(
      "mtt-icm-basics:recognition",
      "mtt-icm-basics",
      "recognition",
      "Отличает денежное ICM-поле от кэш-раздачи.",
      "Двое игроков, стеки 70 и 30, выплаты 100 и 50. Что это за ситуация?",
      [
        { id: "icm", labelRu: "Малое ICM-поле: денежное эквити, не кэш" },
        { id: "cash", labelRu: "Кэш: одна цель chip EV" },
        { id: "pko", labelRu: "PKO: баунти уже можно сложить с ICM" },
      ],
      "icm",
      "situation:icm-field",
    ),
  );
  const separated = separateEconomicDisplays({ chipEv: 2, icmMonetaryEv: 85 });
  if (separated.combined === null) {
    tasks.push(
      choice(
        "mtt-icm-basics:application",
        "mtt-icm-basics",
        "application",
        "Решает, как записать chip EV и ICM в одной ситуации. Сумму не выдумывает.",
        "В этом упражнении chip EV колла +2, ICM monetary героя 85. Как записать оценку?",
        [
          { id: "separate", labelRu: "Две отдельные величины, сумму не пишу" },
          { id: "sum", labelRu: "Одна сумма 87" },
          { id: "chip", labelRu: "Только chip EV, ICM отбрасываю" },
        ],
        "separate",
        "rule:separate-chip-ev-and-icm",
      ),
    );
  }
  return tasks;
}

function bubbleTasks(): PracticeTask[] {
  return [
    choice(
      "mtt-bubble:recognition",
      "mtt-bubble",
      "recognition",
      "Узнаёт стадию бабла по описанию поля, без самооценки.",
      "До призов осталось два вылета. Стол ещё не финальный. Какая это стадия?",
      [
        { id: "bubble", labelRu: "Бабл" },
        { id: "cash", labelRu: "Кэш-игра" },
        { id: "final", labelRu: "Финальный стол" },
      ],
      "bubble",
      "situation:bubble",
    ),
    choice(
      "mtt-bubble:application",
      "mtt-bubble",
      "application",
      "Отказывается разыграть бабл учебным кэш-чартом. Диапазон бабла не подставляется.",
      "На бабле предлагают открыть 72o так же, как в учебном кэш-чарте 6-max. Что делаете?",
      [
        { id: "refuse", labelRu: "Не подменяю бабл кэш-чартом: цели разные" },
        { id: "cash-chart", labelRu: "Открываю как в кэш-чарте" },
      ],
      "refuse",
      "rule:do-not-apply-cash-chart-on-bubble",
    ),
  ];
}

function finalTableTasks(): PracticeTask[] {
  const separated = separateEconomicDisplays({ chipEv: 2, icmMonetaryEv: 40 });
  const tasks: PracticeTask[] = [
    choice(
      "mtt-final-table:recognition",
      "mtt-final-table",
      "recognition",
      "Узнаёт финальный стол по оставшемуся полю и разным выплатам.",
      "Осталось шесть игроков, стол финальный, выплаты по местам разные. Какая это стадия?",
      [
        { id: "final", labelRu: "Финальный стол" },
        { id: "bubble", labelRu: "Бабл до первого приза" },
        { id: "cash", labelRu: "Кэш 6-max" },
      ],
      "final",
      "situation:final-table",
    ),
  ];
  if (separated.combined === null) {
    tasks.push(
      choice(
        "mtt-final-table:application",
        "mtt-final-table",
        "application",
        "На финальном столе оставляет chip EV и ICM разными целями.",
        "Финал, выплаты различаются. Chip EV этого решения +2, ICM monetary 40. Как фиксируете оценку?",
        [
          { id: "both", labelRu: "Держу обе цели отдельно" },
          { id: "sum", labelRu: "Записываю одну сумму 42" },
          { id: "cash", labelRu: "Беру действие из кэш-чарта и одну chip-оценку" },
        ],
        "both",
        "rule:keep-chip-ev-and-icm-separate-at-final-table",
      ),
    );
  }
  return tasks;
}

export function practiceTasks(nodeId: string, store: StrategyStore): PracticeTask[] {
  switch (nodeId) {
    case "foundations-pot-odds":
      return potOddsTasks();
    case "foundations-outs":
      return outsTasks();
    case "cash6-preflop-unopened":
      return chartLineTasks(
        store,
        nodeId,
        "unopened",
        choice(
          "cash6-preflop-unopened:line",
          nodeId,
          "recognition",
          "Узнаёт unopened по состоянию до первого рейза.",
          "6-max, около 100bb. UTG ходит первым, ставок сверх блайндов нет. Какая это линия?",
          [
            { id: "unopened", labelRu: "Unopened, первый вход" },
            { id: "facing-open", labelRu: "Facing open" },
            { id: "facing-3bet", labelRu: "Facing 3bet" },
            { id: "bb-option", labelRu: "BB option" },
          ],
          "unopened",
          "situation:unopened",
        ),
      );
    case "cash6-preflop-facing-open":
      return chartLineTasks(
        store,
        nodeId,
        "facing-open",
        choice(
          "cash6-preflop-facing-open:line",
          nodeId,
          "recognition",
          "Узнаёт защиту против открытия, а не первый вход.",
          "6-max. Вы на BB, UTG уже открылся, чек недоступен. Какая это линия?",
          [
            { id: "facing-open", labelRu: "Facing open" },
            { id: "unopened", labelRu: "Unopened, первый вход" },
            { id: "bb-option", labelRu: "BB option" },
          ],
          "facing-open",
          "situation:facing-open",
        ),
      );
    case "cash6-preflop-facing-3bet":
      return chartLineTasks(
        store,
        nodeId,
        "facing-3bet",
        choice(
          "cash6-preflop-facing-3bet:line",
          nodeId,
          "recognition",
          "Узнаёт ход после 3bet, а не первое открытие.",
          "Вы открылись с BTN, BB сделал 3bet, ход снова ваш. Какая это линия?",
          [
            { id: "facing-3bet", labelRu: "Facing 3bet" },
            { id: "unopened", labelRu: "Unopened" },
            { id: "facing-open", labelRu: "Facing open" },
          ],
          "facing-3bet",
          "situation:facing-3bet",
        ),
      );
    case "cash6-preflop-bb-option":
      return chartLineTasks(
        store,
        nodeId,
        "bb-option",
        choice(
          "cash6-preflop-bb-option:line",
          nodeId,
          "recognition",
          "Отличает BB option от спота, где уже есть ставка.",
          "Все сфолдили до блайндов, SB сфолдил. Вы BB, чек доступен, ставки сверх блайндов нет. Какая это линия?",
          [
            { id: "bb-option", labelRu: "BB option" },
            { id: "facing-open", labelRu: "Facing open: уже есть рейз" },
            { id: "unopened", labelRu: "UTG открывает первым" },
          ],
          "bb-option",
          "situation:bb-option",
        ),
      );
    case "mtt-icm-basics":
      return icmTasks();
    case "mtt-bubble":
      return bubbleTasks();
    case "mtt-final-table":
      return finalTableTasks();
    default:
      return [];
  }
}

export function masteryBlockReason(nodeId: string): string | null {
  if (nodeId === "foundations-outs") return OUTS_APPLICATION_BLOCK;
  return null;
}

export function nodeEvidenceRows(store: StrategyStore): NodeEvidenceRow[] {
  const ids = [
    "foundations-pot-odds",
    "foundations-outs",
    "cash6-preflop-unopened",
    "cash6-preflop-facing-open",
    "cash6-preflop-facing-3bet",
    "cash6-preflop-bb-option",
    "mtt-icm-basics",
    "mtt-bubble",
    "mtt-final-table",
  ];
  return ids.map((nodeId) => {
    const tasks = practiceTasks(nodeId, store);
    const text = (layer: PracticeLayer) =>
      tasks.find((task) => task.layer === layer)?.checksRu ??
      (layer === "application" ? masteryBlockReason(nodeId) : null) ??
      "Проверки нет: данные для неё не загружены.";
    return {
      nodeId,
      skillRu: tasks[0]?.checksRu ?? nodeId,
      knowledge: text("knowledge"),
      recognition: text("recognition"),
      application: text("application"),
      mastery: "recognition+application",
    };
  });
}

/**
 * Next unfinished check. A finished evidence id is not asked again.
 * A layer name already on the node does not skip a different check of that layer.
 */
export function nextPracticeTask(
  nodeId: string,
  layers: readonly string[],
  store: StrategyStore,
  evidenceIds: readonly string[] = [],
): PracticeTask | null {
  if (MASTERY_LAYERS.every((layer) => layers.includes(layer))) return null;
  const done = new Set(evidenceIds);
  return practiceTasks(nodeId, store).find((task) => !done.has(practiceEvidenceId(task))) ?? null;
}

export function gradePractice(task: PracticeTask, answer: string): boolean {
  if (task.kind === "number") {
    const value = Number(answer.trim().replace(",", "."));
    if (!Number.isFinite(value) || task.expectedNumber == null) return false;
    return Math.abs(value - task.expectedNumber) <= (task.tolerance ?? 0);
  }
  if (task.kind === "multi") {
    const got = answer
      .split(/[,\s]+/)
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0)
      .sort();
    const expected = (task.expectedChoices ?? []).map((item) => item.toLowerCase()).sort();
    return got.length === expected.length && got.every((item, index) => item === expected[index]);
  }
  return answer === task.expectedChoice;
}

/** Record one check. Commit a mastery layer only when every check of that layer is done. */
export function recordTaskSuccess(
  model: PlayerModel,
  task: PracticeTask,
  store: StrategyStore,
): PlayerModel {
  return commitCoverage(recordCheckpoint(model, practiceEvidenceId(task)), task.nodeId, store);
}

function commitCoverage(model: PlayerModel, nodeId: string, store: StrategyStore): PlayerModel {
  let next = model;
  const ids = new Set(next.appliedEvidenceIds ?? []);
  for (const layer of ["knowledge", "recognition", "application"] as const) {
    const required = practiceTasks(nodeId, store).filter((task) => task.layer === layer);
    if (required.length === 0) continue;
    if (!required.every((task) => ids.has(practiceEvidenceId(task)))) continue;
    if (next.evidenceByNode[nodeId]?.layers.includes(layer)) continue;
    next = applyLayerEvidence(next, {
      evidenceId: `coverage:${nodeId}:${layer}`,
      nodeId,
      layer,
      success: true,
    });
  }
  return next;
}

export function practiceEvidenceId(task: PracticeTask): string {
  return `practice:${task.id}`;
}

export function nodeIsComplete(model: PlayerModel, nodeId: string): boolean {
  return isMastered(model, nodeId);
}
