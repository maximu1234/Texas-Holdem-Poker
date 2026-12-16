import { CURRICULUM_V1, isMastered } from "./curriculum.js";
import { nodeStatusRu } from "./progress-copy.js";
import { gradePractice, practiceTasks, type PracticeTask } from "./node-practice.js";
import type { PlayerModel } from "../persist/types.js";
import type { StrategyStore } from "../strategy/store.js";

export interface SliceExample {
  nodeId: string;
  titleRu: string;
  task: PracticeTask;
}

export interface SliceAnswer {
  ok: boolean;
  explanationRu: string;
  /** Passing a check does not write recognition, application, or any other layer. */
  writesMastery: false;
  /** The table stays available while this check is on screen. */
  blocksTable: false;
}

export interface RepeatTopic {
  nodeId: string;
  titleRu: string;
  reason: string;
}

export interface SliceNodeChecks {
  nodeId: string;
  titleRu: string;
  tasks: PracticeTask[];
}

/** Every existing task of every current node. Nothing is added when a node has no task. */
export function sliceChecks(store: StrategyStore): SliceNodeChecks[] {
  return CURRICULUM_V1.flatMap((node) => {
    const tasks = practiceTasks(node.id, store);
    return tasks.length === 0 ? [] : [{ nodeId: node.id, titleRu: node.titleRu, tasks }];
  });
}

/** Flat list of those same tasks, for screens that render one control per task. */
export function sliceExamples(store: StrategyStore): SliceExample[] {
  return sliceChecks(store).flatMap((node) =>
    node.tasks.map((task) => ({ nodeId: node.nodeId, titleRu: node.titleRu, task })),
  );
}

/**
 * Grade an existing task with the same checker the node already uses.
 * The returned text points at that task's own expected value. Nothing is stored.
 */
export function gradeSliceAnswer(task: PracticeTask, answer: string): SliceAnswer {
  const ok = gradePractice(task, answer);
  return {
    ok,
    explanationRu: ok ? "Ответ совпал с существующей проверкой." : explainSliceMiss(task),
    writesMastery: false,
    blocksTable: false,
  };
}

/** Unmastered nodes, read from the stored layers. A finished node is absent. */
export function repeatTopics(model: PlayerModel, store: StrategyStore): RepeatTopic[] {
  return CURRICULUM_V1.filter((node) => !isMastered(model, node.id)).map((node) => ({
    nodeId: node.id,
    titleRu: node.titleRu,
    reason: nodeStatusRu(model, node.id, store),
  }));
}

/**
 * The same miss text for the node exercise, an SRS card, and the slice check.
 * Pot-odds adds the share-versus-percent note. The tolerance stays on the task.
 */
export const POT_ODDS_SHARE_NOTE =
  "Ответ — доля от 0 до 1, не проценты. Для банка 100 и колла 50 одна треть — доля около 0.3333; калькулятор показывает 33,33 %, то есть ту же долю в процентах. Число 33,33 в это поле не вводится.";

export function explainSliceMiss(task: PracticeTask): string {
  const base = explainCheckedValue(task);
  if (task.id === "foundations-pot-odds:knowledge") return `${base} ${POT_ODDS_SHARE_NOTE}`;
  return base;
}

function explainCheckedValue(task: PracticeTask): string {
  if (task.kind === "number" && task.expectedNumber != null) {
    return `${task.checksRu} Та же проверка даёт ${formatExpected(task.expectedNumber)}.`;
  }
  if (task.kind === "choice") {
    const label = task.choices?.find((choice) => choice.id === task.expectedChoice)?.labelRu ?? task.expectedChoice;
    return `${task.checksRu} Та же проверка выбирает: ${label}.`;
  }
  const set = (task.expectedChoices ?? []).join(", ");
  return `${task.checksRu} В набор входят: ${set}. Числовые частоты эта проверка не спрашивает.`;
}

function formatExpected(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(value);
}

