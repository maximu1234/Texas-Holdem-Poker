import type { StrategyStore } from "../strategy/store.js";
import type {
  DecisionRecord,
  DecisionSnapshot,
  StrategyLookupMiss,
} from "../strategy/types.js";
import { academyAdvise } from "./learning-loop.js";
import { buildReviewReport } from "./review.js";

export interface OpenedReview {
  lines: string[];
  /** True only when a stored baseline hit supplies the mix. */
  recommendationShown: boolean;
}

/**
 * Open one saved decision from its snapshot.
 * Re-reads the decision-time observation only. Does not invent EV or a recommendation
 * when the lookup misses.
 */
export function openStoredReview(input: {
  record: DecisionRecord;
  snapshot: DecisionSnapshot;
  store: StrategyStore;
}): OpenedReview {
  const advice = academyAdvise({
    observation: input.snapshot.observation,
    config: input.snapshot.permittedConfig,
    store: input.store,
    heroAction: input.record.heroAction,
    handArchiveId: input.snapshot.handArchiveId,
  });
  const report = buildReviewReport({ advice, record: input.record });
  const lines: string[] = [report.honestyRu];
  lines.push(
    `Сохранённая оценка: ${input.record.grading.grade}, метод ${input.record.grading.method}.`,
  );
  if (input.record.grading.grade === "ungraded") {
    lines.push(
      `Причина ungraded: ${input.record.grading.unavailableReason ?? "не указана"}.`,
    );
  }
  const recommendationShown =
    advice.recommendationSource === "strategy-baseline" && advice.lookup.kind === "hit";
  if (advice.lookup.kind === "miss") {
    lines.push(explainLookupMiss(advice.lookup));
    lines.push("Подходящий baseline отсутствует. Рекомендация и EV не подставляются.");
  } else {
    const label = advice.baseline?.provenance.qualityLabel ?? "unknown";
    lines.push(
      `Baseline: ${label}, provenance ${advice.baseline?.provenance.id ?? "нет"}.`,
    );
    if (recommendationShown && advice.baseline) {
      const mix = advice.baseline.mix.actions
        .filter((action) => action.frequency > 0)
        .map((action) => `${action.type} ${action.frequency}`)
        .join(", ");
      lines.push(`Частоты baseline: ${mix || "нет положительных частот"}.`);
    }
  }
  if (input.record.grading.evLossAvailable && input.record.grading.evLoss != null) {
    lines.push(
      `EV loss: ${input.record.grading.evLoss} ${input.record.grading.evUnit ?? ""}.`.trim(),
    );
  } else {
    lines.push("EV loss недоступен.");
  }
  if (input.record.spot.street !== "preflop" && advice.lookup.kind === "miss") {
    lines.push("Постфлоп-покрытия для этого спота нет.");
  }
  if (input.snapshot.handArchiveId) {
    lines.push(`Архив раздачи: ${input.snapshot.handArchiveId}.`);
  }
  lines.push("Снимок содержит только наблюдение на момент решения.");
  return { lines, recommendationShown };
}

export function explainLookupMiss(miss: StrategyLookupMiss): string {
  switch (miss.reason) {
    case "format-mismatch":
      return "Format mismatch: датасет не покрывает формат этой раздачи.";
    case "no-dataset":
      return "Baseline отсутствует: датасет не загружен.";
    case "node-missing":
      return "Baseline отсутствует: спот не найден в датасете.";
    case "objective-mismatch":
      return "Objective mismatch: цель решения не совпадает с датасетом.";
    case "unknown-required-field":
      if (miss.detail === "line-tag-outside-library") {
        return "Постфлоп-покрытия нет: линия вне библиотеки.";
      }
      return `Baseline отсутствует: ${miss.detail ?? miss.reason}.`;
    default:
      return `Baseline отсутствует: ${miss.reason}.`;
  }
}
