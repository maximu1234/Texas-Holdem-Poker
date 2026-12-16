import type { PlayerModel } from "../persist/types.js";
import type { DecisionRecord } from "../strategy/types.js";
import type { StrategyStore } from "../strategy/store.js";
import { EDUCATIONAL_6MAX_PREFLOP_ID } from "../strategy/datasets/educational-6max-preflop.js";
import { CURRICULUM_V1, getNode, isMastered } from "./curriculum.js";
import { masteryBlockReason, nextPracticeTask } from "./node-practice.js";
import type { NextStudyPlan } from "../persist/types.js";

export interface StudyPathStep {
  nodeId: string;
  titleRu: string;
  reason: string;
  exerciseRu: string;
  chartRu: string;
}

export interface OpenNodeStatus {
  nodeId: string;
  titleRu: string;
  reason: string;
}

export interface StudyPath {
  current: StudyPathStep | null;
  openNodes: OpenNodeStatus[];
  /** Count of nodes whose stored layers already satisfy mastery. */
  masteredCount: number;
  latestDecision: { id: string; at: string; action: string; grade: string } | null;
}

/**
 * Read-only view of the plan, the profile evidence, and the decision log.
 * Does not write mastery and does not invent a second progress store.
 */
export function buildStudyPath(input: {
  model: PlayerModel;
  plan: NextStudyPlan;
  store: StrategyStore;
  records: readonly DecisionRecord[];
}): StudyPath {
  const evidence = input.model.appliedEvidenceIds ?? [];
  const currentItem = input.plan.items[0] ?? null;
  const currentNode = currentItem ? getNode(currentItem.nodeId) : null;
  const current = currentItem && currentNode
    ? {
        nodeId: currentItem.nodeId,
        titleRu: currentNode.titleRu,
        reason: reasonText(currentItem.reason),
        exerciseRu: exerciseText(input.model, currentItem.nodeId, input.store, evidence),
        chartRu: chartText(currentItem.nodeId),
      }
    : null;
  const openNodes = CURRICULUM_V1.filter((node) => !isMastered(input.model, node.id)).map((node) => ({
    nodeId: node.id,
    titleRu: node.titleRu,
    reason: openReason(input.model, node.id),
  }));
  const latest = [...input.records].sort((a, b) => a.at.localeCompare(b.at)).at(-1) ?? null;
  return {
    current,
    openNodes,
    masteredCount: CURRICULUM_V1.filter((node) => isMastered(input.model, node.id)).length,
    latestDecision: latest
      ? {
          id: latest.id,
          at: latest.at,
          action: latest.heroAction.type,
          grade: latest.grading.grade,
        }
      : null,
  };
}

function reasonText(reason: string): string {
  const srs = /^SRS due \((.+)\)$/.exec(reason);
  if (srs) return `Подошёл срок повторения слоя ${srs[1]}.`;
  if (reason === "diagnostic gap") return "Диагностика записала этот узел как пробел.";
  const leak = /^leak (.+)$/.exec(reason);
  if (leak) return `В профиле есть утечка ${leak[1]}.`;
  const available = /^available \((.+)\)$/.exec(reason);
  if (available) {
    return `Узел доступен: условия дорожки ${available[1]} выполнены. Слои recognition и application в профиле отсутствуют.`;
  }
  if (reason === "fallback next node") {
    return "Других задач в плане нет. Это первый незакрытый узел без блокировки mastery.";
  }
  return reason;
}

function exerciseText(
  model: PlayerModel,
  nodeId: string,
  store: StrategyStore,
  evidence: readonly string[],
): string {
  const block = masteryBlockReason(nodeId);
  if (block) return block;
  const layers = model.evidenceByNode[nodeId]?.layers ?? [];
  const task = nextPracticeTask(nodeId, layers, store, evidence);
  if (task) return task.promptRu;
  if (isMastered(model, nodeId)) return "Узел закрыт записанными слоями recognition и application.";
  return "Для недостающего слоя нет честной проверки в загруженных данных.";
}

function openReason(model: PlayerModel, nodeId: string): string {
  const block = masteryBlockReason(nodeId);
  if (block) return block;
  const layers = model.evidenceByNode[nodeId]?.layers ?? [];
  if (layers.length === 0) return "В профиле нет recognition и application.";
  return `В профиле есть: ${layers.join(", ")}. Для закрытия нужны recognition и application.`;
}

function chartText(nodeId: string): string {
  const node = getNode(nodeId);
  if (node?.datasetIds.includes(EDUCATIONAL_6MAX_PREFLOP_ID)) {
    return `Упражнения сверяются с опубликованным чартом ${EDUCATIONAL_6MAX_PREFLOP_ID}. Руки и линии вне чарта в зачёт не добавляются.`;
  }
  if (nodeId === "foundations-pot-odds") {
    return `Шаг считает банк 100 и колл 50 теми же функциями, что калькулятор. Опубликованный чарт ${EDUCATIONAL_6MAX_PREFLOP_ID} действие здесь не выбирает.`;
  }
  if (nodeId === "foundations-outs") {
    return masteryBlockReason(nodeId) ?? "Честной проверки application для аутсов нет.";
  }
  return "Этот узел не копирует действие из кэш-чарта edu-6max-cash-preflop-100bb.";
}
