import {
  advise,
  DEFAULT_ADVICE_CONTEXT,
  type AdviceBundle,
  type AdviceLevel,
  type AdviceMode,
} from "../../coach/advice.js";
import {
  defaultFormatForSeats,
  recordTableHeroDecision,
} from "../../academy/table-bridge.js";
import type { PlayerObservation } from "../../observation/types.js";
import type { GameFormat, HeroActionTaken } from "../../strategy/types.js";

export type { AdviceLevel, AdviceMode };

export interface TrainerSettings {
  enabled: boolean;
  collapsed: boolean;
  mode: AdviceMode;
  level: AdviceLevel;
}

export const DEFAULT_TRAINER_SETTINGS: TrainerSettings = {
  enabled: true,
  collapsed: false,
  mode: DEFAULT_ADVICE_CONTEXT.mode,
  level: DEFAULT_ADVICE_CONTEXT.level,
};

/** DTO для React: без типов engine/coach в .tsx кроме строк и примитивов. */
export interface TrainerPanelView {
  /** false = не монтировать панель (выключено). */
  show: boolean;
  collapsed: boolean;
  mode: AdviceMode;
  level: AdviceLevel;
  /** Состояние контента. */
  phase: "idle" | "waiting-decision" | "advice" | "facts";
  titleRu: string;
  statusRu: string;
  factLines: readonly string[];
  recommendationRu: string | null;
  alternativeLines: readonly string[];
  /** Числа для тестов / отладки; не содержат чужих карт. */
  numbers: {
    pot: number | null;
    toCall: number | null;
    requiredEquity: number | null;
    callEv: number | null;
    strength: number | null;
  };
}

export interface TrainerBuildInput {
  /** Observation героя или null, если раздачи нет. */
  observation: PlayerObservation | null;
  isHeroToAct: boolean;
  /** Стабильный ключ раздачи (dealSerial / engineFrame id). */
  handKey: string;
  /** Длина журнала действий — меняется после хода. */
  logLength: number;
  /**
   * Hide the action suggestion. The 6-max chart study sets it until the hero
   * has acted. A heads-up table sets it for the whole decision.
   */
  withholdRecommendation?: boolean;
  /** chart: 6-max row after the action. library: HU strategy stays outside this panel. */
  withholdKind?: "chart" | "library";
}

function emptyNumbers(): TrainerPanelView["numbers"] {
  return {
    pot: null,
    toCall: null,
    requiredEquity: null,
    callEv: null,
    strength: null,
  };
}

function numbersFrom(bundle: AdviceBundle): TrainerPanelView["numbers"] {
  const call = bundle.scores.find((score) => score.action.type === "call");
  return {
    pot: bundle.facts.pot,
    toCall: bundle.facts.toCall,
    requiredEquity: bundle.facts.potOdds?.requiredEquity ?? null,
    callEv: call?.ev ?? null,
    strength: bundle.facts.strengthEstimate.value,
  };
}

function decisionKey(handKey: string, frame: number, logLength: number): string {
  return `${handKey}:${frame}:${logLength}`;
}

/**
 * Единый порт тренера для Heads-Up и Bots.
 * Логика режима/уровня живёт здесь; экраны только рисуют DTO.
 */
export class TrainerPort {
  #settings: TrainerSettings = { ...DEFAULT_TRAINER_SETTINGS };
  /** Совет для спота, где ждём ход героя (decide-first). */
  #pending: { key: string; bundle: AdviceBundle } | null = null;
  /** Совет после хода героя — показать разбор спота. */
  #revealed: { key: string; bundle: AdviceBundle } | null = null;
  #lastHeroDecisionKey: string | null = null;

  settings(): TrainerSettings {
    return { ...this.#settings };
  }

  setEnabled(enabled: boolean): void {
    this.#settings = { ...this.#settings, enabled };
    if (!enabled) {
      this.#pending = null;
      this.#revealed = null;
      this.#lastHeroDecisionKey = null;
    }
  }

  setCollapsed(collapsed: boolean): void {
    this.#settings = { ...this.#settings, collapsed };
  }

  setMode(mode: AdviceMode): void {
    this.#settings = { ...this.#settings, mode };
    this.#pending = null;
    this.#revealed = null;
  }

  setLevel(level: AdviceLevel): void {
    this.#settings = { ...this.#settings, level };
    // Иначе decide-first показывает совет, собранный на прежнем уровне.
    this.#pending = null;
    this.#revealed = null;
    this.#lastHeroDecisionKey = null;
  }

  /**
   * Сообщить, что герой сделал ход.
   * Для режима decide-first открывает сохранённый совет по предыдущему ключу.
   */
  noteHeroActed(handKey: string, previousLogLength: number, frame: number): void {
    if (!this.#settings.enabled) return;
    const key = decisionKey(handKey, frame, previousLogLength);
    if (this.#pending && this.#pending.key === key) {
      this.#revealed = this.#pending;
      this.#pending = null;
      this.#lastHeroDecisionKey = key;
    }
  }

  /** Сброс при новой раздаче. */
  resetHand(): void {
    this.#pending = null;
    this.#revealed = null;
    this.#lastHeroDecisionKey = null;
  }

  build(input: TrainerBuildInput): TrainerPanelView {
    const { enabled, collapsed, mode, level } = this.#settings;
    if (!enabled) {
      return {
        show: false,
        collapsed: false,
        mode,
        level,
        phase: "idle",
        titleRu: "",
        statusRu: "",
        factLines: [],
        recommendationRu: null,
        alternativeLines: [],
        numbers: emptyNumbers(),
      };
    }

    const base = {
      show: true as const,
      collapsed,
      mode,
      level,
    };

    if (!input.observation || input.observation.phase !== "betting") {
      if (this.#revealed && mode !== "facts-only") {
        if (input.withholdRecommendation) {
          return this.#chartStudyView(base, this.#revealed.bundle, "Разбор последнего решения", input.withholdKind);
        }
        return this.#viewFromBundle(base, this.#revealed.bundle, "advice", "Разбор последнего решения");
      }
      return {
        ...base,
        phase: "idle",
        titleRu: "Тренер",
        statusRu: "Сейчас нет хода для совета.",
        factLines: [],
        recommendationRu: null,
        alternativeLines: [],
        numbers: emptyNumbers(),
      };
    }

    const frame = input.observation.frame;
    const key = decisionKey(input.handKey, frame, input.logLength);
    const bundle = advise(input.observation, { mode, level });

    if (!input.isHeroToAct) {
      if (this.#revealed && (mode === "decide-first" || input.withholdRecommendation)) {
        if (input.withholdRecommendation) {
          return this.#chartStudyView(base, this.#revealed.bundle, "Ход сделан", input.withholdKind);
        }
        return this.#viewFromBundle(base, this.#revealed.bundle, "advice", "Разбор вашего хода");
      }
      return {
        ...base,
        phase: "idle",
        titleRu: "Тренер",
        statusRu: "Ждём ход героя.",
        factLines: bundle.explanationRu.facts,
        recommendationRu: null,
        alternativeLines: [],
        numbers: numbersFrom(bundle),
      };
    }

    // Ход героя
    if (mode === "facts-only") {
      this.#pending = null;
      return {
        ...base,
        phase: "facts",
        titleRu: "Только факты",
        statusRu: "Рекомендация скрыта по настройке.",
        factLines: bundle.explanationRu.facts,
        recommendationRu: null,
        alternativeLines: [],
        numbers: numbersFrom(bundle),
      };
    }

    if (mode === "immediate" && !input.withholdRecommendation) {
      this.#pending = null;
      return this.#viewFromBundle(base, bundle, "advice", "Совет на этот ход");
    }

    // decide-first (default): не раскрывать рекомендацию до действия
    if (this.#lastHeroDecisionKey === key) {
      if (input.withholdKind === "library") {
        return this.#chartStudyView(base, this.#revealed?.bundle ?? bundle, "Ход сделан", "library");
      }
      return this.#viewFromBundle(base, bundle, "advice", "Совет");
    }
    this.#pending = { key, bundle };
    // До хода — только нейтральные факты (банк/оддсы), без ранжирования и силы руки.
    const neutralFacts = bundle.explanationRu.facts.filter(
      (line) => !/оценк[аи] силы|учебная оценка|модель предлагает|предпочтительн/i.test(line),
    );
    return {
      ...base,
      phase: "waiting-decision",
      titleRu: "Сначала ваш ход",
      statusRu: input.withholdKind === "library"
        ? "Сделайте действие. Оценку даст библиотека HU; если спота нет, решение останется без оценки."
        : input.withholdRecommendation
          ? "Сделайте действие за столом. Строка чарта появится после хода."
          : "Сделайте действие за столом — затем тренер покажет сравнение с учебной моделью.",
      factLines: neutralFacts,
      recommendationRu: null,
      alternativeLines: [],
      numbers: {
        pot: bundle.facts.pot,
        toCall: bundle.facts.toCall,
        requiredEquity: bundle.facts.potOdds?.requiredEquity ?? null,
        callEv: null,
        strength: null,
      },
    };
  }

  /** Вызвать до act героя, чтобы decide-first открыл совет по текущему споту. */
  captureHeroDecisionPoint(observation: PlayerObservation | null, handKey: string): void {
    if (!observation) return;
    this.noteHeroActed(handKey, observation.actions.length, observation.frame);
  }

  /**
   * Academy pipeline: pre-action observation + hero action → DecisionRecord / Player Model.
   * Fire-and-forget from UI; errors are swallowed so play is never blocked.
   * R5: observation must be the decision-time PlayerObservation (no Showdown).
   */
  commitAcademyDecision(input: {
    observation: PlayerObservation | null;
    heroAction: HeroActionTaken;
    handKey: string;
    format?: GameFormat;
    seatCount?: number;
  }): void {
    const obs = input.observation;
    if (!obs || obs.kind !== "player-observation") return;
    const format =
      input.format ??
      defaultFormatForSeats(input.seatCount ?? obs.seats.length);
    void recordTableHeroDecision(
      {
        observation: obs,
        heroAction: input.heroAction,
        handKey: input.handKey,
        seatCount: input.seatCount ?? obs.seats.length,
      },
      {
        format,
        decideFirst: this.#settings.mode === "decide-first",
      },
    ).catch(() => {
      /* never block the table */
    });
  }

  #chartStudyView(
    base: Pick<TrainerPanelView, "show" | "collapsed" | "mode" | "level">,
    bundle: AdviceBundle,
    titleRu: string,
    kind: TrainerBuildInput["withholdKind"] = "chart",
  ): TrainerPanelView {
    return {
      ...base,
      phase: "advice",
      titleRu,
      statusRu:
        kind === "library"
          ? "Рекомендация тренера скрыта. Источник — библиотека HU. Если спота нет, оценка не выставляется."
          : "Строка чарта показывается после хода и не содержит частот.",
      factLines: bundle.explanationRu.facts.filter(
        (line) => !/модель предлагает|предпочтительн/i.test(line),
      ),
      recommendationRu: null,
      alternativeLines: [],
      numbers: numbersFrom(bundle),
    };
  }

  #viewFromBundle(
    base: Pick<TrainerPanelView, "show" | "collapsed" | "mode" | "level">,
    bundle: AdviceBundle,
    phase: "advice" | "facts",
    titleRu: string,
  ): TrainerPanelView {
    return {
      ...base,
      phase,
      titleRu,
      statusRu: bundle.explanationRu.summary,
      factLines: [...bundle.explanationRu.facts],
      recommendationRu: bundle.explanationRu.recommendation,
      alternativeLines: [...bundle.explanationRu.alternatives],
      numbers: numbersFrom(bundle),
    };
  }
}
