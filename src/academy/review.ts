import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type { AcademyAdviceBundle } from "./learning-loop.js";

export interface ReviewReport {
  kind: "review-report";
  snapshot: DecisionSnapshot;
  record: DecisionRecord | null;
  advice: AcademyAdviceBundle;
  honestyRu: string;
}

export function buildReviewReport(input: {
  advice: AcademyAdviceBundle;
  record?: DecisionRecord | null;
}): ReviewReport {
  const src = input.advice.recommendationSource;
  let honestyRu: string;
  switch (src) {
    case "strategy-baseline": {
      const label = input.advice.baseline?.provenance.qualityLabel ?? "unknown";
      honestyRu =
        label === "solver-gto"
          ? "Оценка по подтверждённому солверному эталону с полным provenance."
          : label === "solver-approximation"
            ? "Оценка по солверному приближению с сохранённым provenance. Это не эталон, покрытие ограничено, сходимость не утверждается."
            : `Оценка по baseline (${label}); солверный эталон не утверждается.`;
      break;
    }
    case "heuristic-scoring":
      honestyRu = "Эвристическая оценка Trainer — не солверный эталон и не учебный чарт baseline.";
      break;
    case "facts-only":
      honestyRu = "Только факты (пот-оддсы/аутсы); стратегия baseline отсутствует или отключена.";
      break;
    case "insufficient-data":
      honestyRu = "Недостаточно данных для рекомендации.";
      break;
  }

  return {
    kind: "review-report",
    snapshot: input.advice.snapshot,
    record: input.record ?? null,
    advice: input.advice,
    honestyRu,
  };
}
