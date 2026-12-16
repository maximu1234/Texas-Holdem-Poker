import type { ObservedLegalAction, ObservedStreet, PlayerObservation } from "../observation/types.js";

/** Уровень подробности объяснений (спека §3). */
export type AdviceLevel = "beginner" | "intermediate" | "advanced";

/** Режим панели на столе (спека §4.1). */
export type AdviceMode = "immediate" | "decide-first" | "facts-only";

/**
 * Явный контекст совета без секретов раздачи.
 * Чужих карт, колоды и seed здесь быть не должно.
 */
export interface AdviceContext {
  level: AdviceLevel;
  mode: AdviceMode;
}

export const DEFAULT_ADVICE_CONTEXT: AdviceContext = {
  level: "beginner",
  mode: "decide-first",
};

/** Ключ законного действия для скоринга (без чужих данных). */
export type ScoredActionKey =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call"; amount: number }
  | { type: "bet"; to: number }
  | { type: "raise"; to: number };

/**
 * Вид величины `score`.
 * estimated-chip-ev — оценка EV в фишках через callEv/foldEv и учебную силу руки (не точное эквити vs range).
 * heuristic-quality — относительное качество в [~0..1], без претензии на EV.
 * policy — жёсткое правило (например запрет фолда при чеке), не для сортировки с EV.
 */
export type ScoreKind = "estimated-chip-ev" | "heuristic-quality" | "policy";

/**
 * Группа, внутри которой допустимо сравнивать `score`.
 * Разные группы никогда не сортируются вместе.
 */
export type ComparableGroup =
  | "facing-bet-ev"
  | "check-bet-quality"
  | "aside-aggression"
  | "policy";

export interface PotOddsFact {
  pot: number;
  toCall: number;
  requiredEquity: number;
  ratioPot: number;
  ratioCall: number;
}

export interface OutsFact {
  outs: number;
  unseen: number;
  nextCard: number;
  twoCards: number | null;
  method: "exact";
}

/**
 * Нормализованные факты из PlayerObservation + math/*.
 * Не содержит чужих hole cards, deck, seed.
 */
export interface FactSnapshot {
  kind: "fact-snapshot";
  street: ObservedStreet;
  phase: PlayerObservation["phase"];
  pot: number;
  toCall: number;
  activeCount: number;
  holeCardCount: number;
  boardCount: number;
  seatsFromButton: number | null;
  legal: readonly ObservedLegalAction[];
  potOdds: PotOddsFact | null;
  improvingOuts: OutsFact | null;
  /** Эвристическая оценка силы 0..1 только по картам героя и борду; метод помечен. */
  strengthEstimate: {
    value: number;
    method: "starting-tier" | "made-band-outs" | "unavailable";
  };
}

export interface ActionScore {
  action: ScoredActionKey;
  scoreKind: ScoreKind;
  comparableGroup: ComparableGroup;
  /**
   * Значение только для сравнения внутри `comparableGroup` + того же `scoreKind`.
   * Для estimated-chip-ev — оценка EV в фишках; для heuristic-quality — качество.
   */
  score: number;
  /**
   * Оценка EV в фишках только при scoreKind === "estimated-chip-ev".
   * Иначе всегда null (в т.ч. для bet/raise).
   */
  ev: number | null;
  /** Короткая метка для шаблонов (не GTO). */
  labelRu: string;
  reasons: readonly string[];
}

export type SpotClass = "facing-bet" | "can-check" | "other";

export interface AdviceBundle {
  kind: "advice-bundle";
  context: AdviceContext;
  facts: FactSnapshot;
  scores: readonly ActionScore[];
  /** Лучшее действие модели или null, если сравнивать нечего. */
  recommended: ActionScore | null;
  /** Готовый текст по уровню. */
  explanationRu: {
    summary: string;
    facts: readonly string[];
    recommendation: string | null;
    alternatives: readonly string[];
  };
}
