import type { PlayerModel } from "../persist/types.js";
import {
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../strategy/datasets/educational-6max-preflop.js";
import type { StrategyStore } from "../strategy/store.js";
import { recordCheckpoint } from "./player-model.js";

const LINE_NODE: Record<string, string> = {
  unopened: "cash6-preflop-unopened",
  "facing-open": "cash6-preflop-facing-open",
  "facing-3bet": "cash6-preflop-facing-3bet",
  "bb-option": "cash6-preflop-bb-option",
};

export interface RangeConstructionTask {
  id: string;
  nodeId: string;
  line: string;
  position: string;
  promptRu: string;
  /** Every class the educational chart publishes, for the checkbox list. */
  chartHands: string[];
  /** Classes published for this line and position only. */
  publishedHands: string[];
  provenanceRu: string;
}

/**
 * One task per published line and position.
 * The answer is the set of hand classes already in the chart. No extra class is added.
 */
export function rangeConstructionTasks(store: StrategyStore): RangeConstructionTask[] {
  const dataset = store.get(EDUCATIONAL_6MAX_PREFLOP_ID, EDUCATIONAL_6MAX_PREFLOP_VERSION);
  if (!dataset) return [];
  const handsBySpot = new Map<string, { line: string; position: string; hands: Set<string> }>();
  const chartHands = new Set<string>();
  for (const node of dataset.nodes.values()) {
    if (typeof node.spot.line !== "string") continue;
    if (node.spot.actionHistoryKey !== `edu:${node.spot.line}:${node.spot.heroPosition}`) continue;
    chartHands.add(node.handKey);
    const key = `${node.spot.line}\0${node.spot.heroPosition}`;
    const row = handsBySpot.get(key) ?? {
      line: node.spot.line,
      position: node.spot.heroPosition,
      hands: new Set<string>(),
    };
    row.hands.add(node.handKey);
    handsBySpot.set(key, row);
  }
  const universe = [...chartHands].sort();
  return [...handsBySpot.values()]
    .sort((a, b) => a.line.localeCompare(b.line) || a.position.localeCompare(b.position))
    .flatMap((row) => {
      const nodeId = LINE_NODE[row.line];
      if (!nodeId || row.hands.size === 0) return [];
      return [
        {
          id: `${EDUCATIONAL_6MAX_PREFLOP_ID}:${row.line}:${row.position}`,
          nodeId,
          line: row.line,
          position: row.position,
          promptRu: `${row.position}, линия ${row.line}. Отметьте классы, которые учебный чарт публикует на этой линии. Частоты и EV не входят в ответ.`,
          chartHands: universe,
          publishedHands: [...row.hands].sort(),
          provenanceRu: `${EDUCATIONAL_6MAX_PREFLOP_ID}:educational-chart:${row.line}:${row.position}`,
        },
      ];
    });
}

export function gradeRangeConstruction(
  task: RangeConstructionTask,
  selected: readonly string[],
): boolean {
  const got = [...new Set(selected.map((hand) => hand.trim()).filter((hand) => hand.length > 0))].sort();
  const expected = [...task.publishedHands].sort();
  return got.length === expected.length && got.every((hand, index) => hand === expected[index]);
}

export function rangeEvidenceId(task: RangeConstructionTask): string {
  return `range:${task.id}`;
}

/** Checkpoint only. Does not write recognition, application, or any mastery layer. */
export function recordRangeConstruction(
  model: PlayerModel,
  task: RangeConstructionTask,
): PlayerModel {
  return recordCheckpoint(model, rangeEvidenceId(task));
}
