import type { StrategyStore } from "../strategy/store.js";
import type {
  DecisionRecord,
  DecisionSnapshot,
  StrategyLookupMiss,
} from "../strategy/types.js";
import { academyAdvise } from "./learning-loop.js";
import { lookupRecordedStrategy } from "./record-lookup.js";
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
function formatMix(mix: DecisionRecord["baselineMix"]): string {
  const text = (mix?.actions ?? [])
    .filter((action) => action.frequency > 0)
    .map((action) => `${action.type} ${action.frequency}`)
    .join(", ");
  return text || "нет положительных частот";
}

export function openStoredReview(input: {
  record: DecisionRecord;
  snapshot: DecisionSnapshot;
  store: StrategyStore;
}): OpenedReview {
  const historicalVersion = input.record.datasetVersion;
  const config = historicalVersion
    ? { ...input.snapshot.permittedConfig, datasetVersion: historicalVersion }
    : input.snapshot.permittedConfig;
  const advice = academyAdvise({
    observation: input.snapshot.observation,
    config,
    store: input.store,
    heroAction: input.record.heroAction,
    handArchiveId: input.snapshot.handArchiveId,
  });
  const report = buildReviewReport({ advice, record: input.record });
  const lines: string[] = [report.honestyRu];
  lines.push(
    `Сохранённая оценка: ${input.record.grading.grade}, метод ${input.record.grading.method}.`,
  );
  if (input.record.datasetId || input.record.datasetVersion || input.record.qualityLabel) {
    lines.push(
      `Запись: датасет ${input.record.datasetId ?? "не указан"}, версия ${input.record.datasetVersion ?? "не указана"}, статус ${input.record.qualityLabel ?? "не получен"}.`,
    );
  }
  if (input.record.grading.unavailableReason === "unmapped-action" && input.record.baselineMix) {
    lines.push(
      `Причина ungraded: этого размера нет в найденном ряду. Это не ошибка и не отсутствие стратегии узла. Ряд: ${formatMix(input.record.baselineMix)}.`,
    );
  } else if (input.record.grading.grade === "ungraded") {
    lines.push(
      `Причина ungraded: ${input.record.grading.unavailableReason ?? "не указана"}. Отсутствие стратегии не делает действие ошибкой.`,
    );
  }
  if (input.record.grading.grade === "mixed-ok" && input.record.grading.method === "solver-frequency") {
    lines.push(
      "Действие входит в опубликованный ряд. Это не оптимальность и не точный солверный эталон. Сходимость не заявлена.",
    );
  }
  if (input.record.baselineMix) {
    lines.push(
      `Сохранённый baseline: датасет ${input.record.datasetId ?? "не указан"}, версия ${input.record.datasetVersion ?? "не указана"}, provenance ${input.record.provenanceId ?? "нет"}, частоты ${formatMix(input.record.baselineMix)}.`,
    );
  }
  const recorded = lookupRecordedStrategy({
    record: input.record,
    snapshot: input.snapshot,
    store: input.store,
  });
  const recommendationShown = recorded.kind === "hit";
  if (
    recorded.kind === "miss" &&
    (input.record.grading.method === "solver-frequency" ||
      input.record.qualityLabel === "solver-approximation")
  ) {
    lines[0] =
      "Сохранённая оценка солверного приближения. Живой поиск её не заменяет и не подменяет эвристикой.";
  } else if (
    recorded.kind === "miss" &&
    input.record.spot.format === "hu-cash" &&
    !input.record.qualityLabel
  ) {
    lines[0] =
      "Подтверждённой стратегии для этого спота нет. Сохранённая оценка остаётся без изменений.";
  }
  if (recorded.kind === "miss") {
    if (recorded.detail === "not-in-browser-store") {
      lines.push(
        "Пакет этой версии нет в браузерном хранилище. Сохранённая оценка и частоты остаются в записи.",
      );
      lines.push("Повторное открытие не вызывает живой процесс. Сохранённая оценка не пересчитывается.");
    } else {
      lines.push(explainLookupMiss(recorded));
      lines.push("Подходящий baseline отсутствует. Рекомендация и EV не подставляются.");
      lines.push("Сохранённая оценка не пересчитывается, когда живой источник недоступен.");
      if (
        historicalVersion &&
        (recorded.reason === "no-dataset" ||
          (recorded.reason === "unknown-required-field" && recorded.detail === "dataset-version"))
      ) {
        lines.push(
          `Версия ${historicalVersion} недоступна. Другая опубликованная версия не используется.`,
        );
      }
    }
  } else {
    lines.push(
      `Baseline: ${recorded.qualityLabel}, provenance ${recorded.provenanceId}, датасет ${recorded.datasetId}, версия ${recorded.datasetVersion}.`,
    );
    lines.push(`Частоты baseline: ${formatMix(recorded.node.mix)}.`);
    const ev = recorded.node.evByAction;
    const evText = ev
      ? Object.entries(ev)
          .filter((entry) => entry[1] != null && Number.isFinite(entry[1]))
          .map(([action, value]) => `${action} ${value}`)
          .join(", ")
      : "";
    lines.push(evText ? `EV baseline: ${evText}.` : "EV действий в узле нет.");
  }
  if (input.record.grading.evLossAvailable && input.record.grading.evLoss != null) {
    lines.push(
      `EV loss: ${input.record.grading.evLoss} ${input.record.grading.evUnit ?? ""}.`.trim(),
    );
  } else {
    lines.push("EV loss недоступен.");
  }
  if (
    input.record.spot.street !== "preflop" &&
    recorded.kind === "miss" &&
    !input.record.baselineMix
  ) {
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
