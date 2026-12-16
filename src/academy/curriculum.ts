import { EDUCATIONAL_6MAX_PREFLOP_ID } from "../strategy/datasets/educational-6max-preflop.js";
import type { CurriculumNode, PlayerModel, SkillLayer } from "../persist/types.js";

/** masteryPolicyId references OD-11 — thresholds not invented as product law. */
export const MASTERY_POLICY_OD11 = "od11-unresolved-multi-layer";

export const CURRICULUM_V1: CurriculumNode[] = [
  {
    id: "foundations-pot-odds",
    trackId: "foundations",
    titleRu: "Пот-оддсы и требуемое эквити",
    objectives: ["Считать pot odds", "Сравнивать с оценкой эквити"],
    prerequisites: [],
    practiceSetIds: ["drill-pot-odds"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [],
  },
  {
    id: "foundations-outs",
    trackId: "foundations",
    titleRu: "Аутсы",
    objectives: ["Считать аутсы на следующей карте"],
    prerequisites: ["foundations-pot-odds"],
    practiceSetIds: ["drill-outs"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [],
  },
  {
    id: "cash6-preflop-unopened",
    trackId: "cash-6max-preflop",
    titleRu: "6-max RFI (unopened)",
    objectives: ["Распознать unopened", "Выбрать open/fold по учебному чарту"],
    prerequisites: ["foundations-pot-odds"],
    practiceSetIds: ["drill-spot-unopened", "drill-mix-awareness-rfi"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [EDUCATIONAL_6MAX_PREFLOP_ID],
  },
  {
    id: "cash6-preflop-facing-open",
    trackId: "cash-6max-preflop",
    titleRu: "6-max vs open",
    objectives: ["BB defend / fold / 3bet по чарту"],
    prerequisites: ["cash6-preflop-unopened"],
    practiceSetIds: ["drill-spot-facing-open", "drill-mix-awareness-vs-open"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [EDUCATIONAL_6MAX_PREFLOP_ID],
  },
  {
    id: "cash6-preflop-facing-3bet",
    trackId: "cash-6max-preflop",
    titleRu: "6-max vs 3bet",
    objectives: ["Fold/call/4bet по учебному миксу"],
    prerequisites: ["cash6-preflop-facing-open"],
    practiceSetIds: ["drill-spot-facing-3bet"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [EDUCATIONAL_6MAX_PREFLOP_ID],
  },
  {
    id: "cash6-preflop-bb-option",
    trackId: "cash-6max-preflop",
    titleRu: "BB option",
    objectives: ["Отличить BB option от facing-bet"],
    prerequisites: ["cash6-preflop-unopened"],
    practiceSetIds: ["drill-spot-bb-option"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [EDUCATIONAL_6MAX_PREFLOP_ID],
  },
  {
    id: "mtt-icm-basics",
    trackId: "mtt",
    titleRu: "ICM: денежное эквити отдельно от chip EV",
    objectives: ["Считать ICM на маленьком поле", "Не складывать chip EV и ICM"],
    prerequisites: ["foundations-pot-odds"],
    practiceSetIds: ["drill-icm-tiny"],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [],
  },
  {
    id: "mtt-bubble",
    trackId: "mtt",
    titleRu: "Бабл",
    objectives: ["Отличать стадию бабла от кэш-решения"],
    prerequisites: ["mtt-icm-basics"],
    practiceSetIds: [],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [],
  },
  {
    id: "mtt-final-table",
    trackId: "mtt",
    titleRu: "Финальный стол",
    objectives: ["Держать ICM monetary и chip EV разными целями"],
    prerequisites: ["mtt-bubble"],
    practiceSetIds: [],
    masteryPolicyId: MASTERY_POLICY_OD11,
    datasetIds: [],
  },
];

const REQUIRED_LAYERS: SkillLayer[] = ["recognition", "application"];

export function isMastered(model: PlayerModel, nodeId: string): boolean {
  const ev = model.evidenceByNode?.[nodeId];
  if (!ev) return false;
  return REQUIRED_LAYERS.every((l) => ev.layers.includes(l));
}

export function prerequisitesMet(model: PlayerModel, node: CurriculumNode): boolean {
  return node.prerequisites.every((p) => isMastered(model, p));
}

export function availableNodes(model: PlayerModel): CurriculumNode[] {
  return CURRICULUM_V1.filter(
    (n) => prerequisitesMet(model, n) && !isMastered(model, n.id),
  );
}

/**
 * Keeps a historical node id. Does not grant mastery: isMastered still
 * requires the recognition and application layers.
 */
export function markMastered(model: PlayerModel, nodeId: string): PlayerModel {
  const next = structuredClone(model);
  if (!next.masteredNodeIds) next.masteredNodeIds = [];
  if (next.masteredNodeIds.includes(nodeId)) return next;
  next.masteredNodeIds.push(nodeId);
  return next;
}

export function getNode(id: string): CurriculumNode | undefined {
  return CURRICULUM_V1.find((n) => n.id === id);
}
