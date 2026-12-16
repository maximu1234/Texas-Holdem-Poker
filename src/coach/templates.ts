import { classifySpot } from "./scoring.js";
import type { AdviceBundle, AdviceLevel, ActionScore, FactSnapshot } from "./types.js";

const STREET_RU = {
  preflop: "префлоп",
  flop: "флоп",
  turn: "тёрн",
  river: "ривер",
} as const;

function pct(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

function factLines(facts: FactSnapshot, level: AdviceLevel): string[] {
  const lines: string[] = [
    `Улица: ${STREET_RU[facts.street]}. В банке ${facts.pot}, до колла ${facts.toCall}.`,
  ];
  if (facts.seatsFromButton !== null) {
    lines.push(`Позиция от баттона: ${facts.seatsFromButton} мест.`);
  }
  if (facts.potOdds) {
    lines.push(
      `Пот-оддсы: нужно ${pct(facts.potOdds.requiredEquity)} эквити (отношение ${facts.potOdds.ratioPot}:${facts.potOdds.ratioCall}).`,
    );
  }
  if (level !== "beginner" && facts.improvingOuts) {
    const two =
      facts.improvingOuts.twoCards !== null
        ? `, к двум картам ${(facts.improvingOuts.twoCards * 100).toFixed(1)}%`
        : "";
    lines.push(
      `Аутсы улучшения: ${facts.improvingOuts.outs} из ${facts.improvingOuts.unseen} (следующая карта ${(facts.improvingOuts.nextCard * 100).toFixed(1)}%${two}).`,
    );
  }
  if (level === "advanced") {
    lines.push(
      `Учебная оценка силы: ${pct(facts.strengthEstimate.value)} (метод ${facts.strengthEstimate.method}). Считается только по своим картам и борду; это не эквити против диапазона соперника.`,
    );
    const spot = classifySpot(facts);
    if (spot === "facing-bet") {
      lines.push(
        "Шкала сравнения: estimated-chip-ev для фолда и колла. Рейз вне этой шкалы — без chip-EV.",
      );
    } else if (spot === "can-check") {
      lines.push(
        "Шкала сравнения: heuristic-quality для чека и ставки. EV ставки не считается.",
      );
    }
  } else if (level === "intermediate") {
    lines.push(
      `Учебная оценка силы: ${pct(facts.strengthEstimate.value)} (по своим картам, не против диапазона).`,
    );
  }
  return lines;
}

function recommendationText(best: ActionScore, level: AdviceLevel): string {
  const why = best.reasons[0] ?? "Сравнение внутри одной шкалы модели";
  if (level === "beginner") {
    return `Модель предлагает: ${best.labelRu}. Это эвристическая оценка Trainer — не солверный эталон и не учебный чарт baseline. Почему: ${why}`;
  }
  if (level === "intermediate") {
    if (best.scoreKind === "estimated-chip-ev" && best.ev !== null) {
      return `Предпочтительное действие: ${best.labelRu}. Оценка EV (учебная сила → callEv/foldEv): ${best.ev.toFixed(2)} фишек. ${why}`;
    }
    if (best.scoreKind === "heuristic-quality") {
      return `Предпочтительное действие: ${best.labelRu}. Качество в шкале heuristic-quality: ${best.score.toFixed(2)}. ${why}`;
    }
    return `Предпочтительное действие: ${best.labelRu}. ${why}`;
  }
  const scale =
    best.scoreKind === "estimated-chip-ev"
      ? `Метрика: estimated-chip-ev (группа ${best.comparableGroup}), значение ${best.score.toFixed(2)}; это оценка через math callEv/foldEv и учебную силу, не точное эквити vs range.`
      : best.scoreKind === "heuristic-quality"
        ? `Метрика: heuristic-quality (группа ${best.comparableGroup}), значение ${best.score.toFixed(2)}; не chip-EV.`
        : `Метрика: policy (группа ${best.comparableGroup}).`;
  return `По учебной модели лучше ${best.labelRu}. ${scale} ${best.reasons.join(" ")}`;
}

function formatAlternative(score: ActionScore, level: AdviceLevel): string {
  if (score.comparableGroup === "aside-aggression") {
    return `${score.labelRu}: эвристика силы, без EV. Не сравнивается с фолдом/коллом по фишкам — ${score.reasons[0] ?? ""}`;
  }
  if (score.comparableGroup === "policy") {
    return `${score.labelRu}: ${score.reasons[0] ?? "правило политики"}`;
  }
  if (score.scoreKind === "estimated-chip-ev" && score.ev !== null) {
    const detail =
      level === "advanced"
        ? `оценка EV ${score.ev.toFixed(2)} фишек (группа ${score.comparableGroup})`
        : `оценка EV ${score.ev.toFixed(2)}`;
    return `${score.labelRu} (${detail}): ${score.reasons[0] ?? ""}`;
  }
  if (score.scoreKind === "heuristic-quality") {
    const detail =
      level === "advanced"
        ? `качество ${score.score.toFixed(2)}, группа ${score.comparableGroup}`
        : `качество ${score.score.toFixed(2)}`;
    return `${score.labelRu} (${detail}): ${score.reasons[0] ?? ""}`;
  }
  return `${score.labelRu}: ${score.reasons[0] ?? ""}`;
}

function alternativeLines(
  scores: readonly ActionScore[],
  best: ActionScore | null,
  level: AdviceLevel,
): string[] {
  if (level === "beginner" || !best) return [];
  const sameGroup = scores.filter(
    (item) => item !== best && item.comparableGroup === best.comparableGroup,
  );
  const aside = scores.filter(
    (item) =>
      item !== best &&
      (item.comparableGroup === "aside-aggression" || item.comparableGroup === "policy"),
  );
  const limit = level === "advanced" ? 4 : 2;
  const lines = [
    ...sameGroup.map((item) => formatAlternative(item, level)),
    ...aside.map((item) => formatAlternative(item, level)),
  ];
  return lines.slice(0, limit);
}

function summaryFor(facts: FactSnapshot, level: AdviceLevel): string {
  const spot = classifySpot(facts);
  if (level === "beginner") {
    if (spot === "facing-bet") {
      return `На ${STREET_RU[facts.street]} сравниваем фолд и колл по оценке банка; рейз — отдельно, без EV.`;
    }
    if (spot === "can-check") {
      return `На ${STREET_RU[facts.street]} сравниваем чек и ставку по учебной шкале качества.`;
    }
    return `На ${STREET_RU[facts.street]} модель смотрит доступные действия.`;
  }
  if (spot === "facing-bet") {
    return `Спот facing-bet на ${STREET_RU[facts.street]}: fold/call в estimated-chip-ev (callEv/foldEv + учебная сила). Рейз в aside-aggression без chip-EV.`;
  }
  if (spot === "can-check") {
    return `Спот can-check на ${STREET_RU[facts.street]}: check/bet в heuristic-quality; фолд при чеке запрещён политикой.`;
  }
  return `Сравнение на ${STREET_RU[facts.street]}: potOdds/callEv/foldEv из math где применимо; сила — учебная оценка по своим картам, не эквити против диапазона.`;
}

/** Русские шаблоны по уровню. Слово GTO не используется. */
export function renderAdviceRu(
  facts: FactSnapshot,
  scores: readonly ActionScore[],
  recommended: ActionScore | null,
  level: AdviceLevel,
): AdviceBundle["explanationRu"] {
  const factsText = factLines(facts, level);
  if (!recommended) {
    return {
      summary: "Сейчас нет хода героя или нет законных действий для оценки.",
      facts: factsText,
      recommendation: null,
      alternatives: [],
    };
  }
  return {
    summary: summaryFor(facts, level),
    facts: factsText,
    recommendation: recommendationText(recommended, level),
    alternatives: alternativeLines(scores, recommended, level),
  };
}

/** Защита от запрещённых формулировок в текстах тренера. */
export function assertNoGtoClaim(text: string): void {
  if (/\bGTO\b/i.test(text)) {
    throw new Error("Текст тренера не должен называть ход GTO");
  }
}
