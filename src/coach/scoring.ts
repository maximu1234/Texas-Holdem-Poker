import { callEv, foldEv } from "../math/odds.js";
import { potEquity } from "../math/validate.js";
import type { ObservedLegalAction } from "../observation/types.js";
import type {
  ActionScore,
  ComparableGroup,
  FactSnapshot,
  ScoredActionKey,
  SpotClass,
} from "./types.js";

const EV_NEAR_ZERO = 1e-6;

function actionKey(legal: ObservedLegalAction): ScoredActionKey {
  if (legal.type === "fold") return { type: "fold" };
  if (legal.type === "check") return { type: "check" };
  if (legal.type === "call") return { type: "call", amount: legal.amount };
  if (legal.type === "bet") return { type: "bet", to: legal.minTo };
  return { type: "raise", to: legal.minTo };
}

function labelRu(key: ScoredActionKey): string {
  if (key.type === "fold") return "Фолд";
  if (key.type === "check") return "Чек";
  if (key.type === "call") return `Колл ${key.amount}`;
  if (key.type === "bet") return `Бет до ${key.to}`;
  return `Рейз до ${key.to}`;
}

/** Класс спота по законным действиям (без чужих карт). */
export function classifySpot(facts: FactSnapshot): SpotClass {
  const types = new Set(facts.legal.map((item) => item.type));
  if (types.has("call") || facts.toCall > 0) return "facing-bet";
  if (types.has("check")) return "can-check";
  return "other";
}

/** Сортировка только внутри одной comparableGroup; иначе ошибка. */
export function sortWithinGroup(scores: readonly ActionScore[]): ActionScore[] {
  if (scores.length === 0) return [];
  const group = scores[0]!.comparableGroup;
  const kind = scores[0]!.scoreKind;
  for (const item of scores) {
    if (item.comparableGroup !== group) {
      throw new Error(
        `Нельзя сравнивать score из разных comparableGroup: ${group} и ${item.comparableGroup}`,
      );
    }
    if (item.scoreKind !== kind) {
      throw new Error(`Нельзя смешивать scoreKind внутри группы: ${kind} и ${item.scoreKind}`);
    }
  }
  return [...scores].sort((left, right) => right.score - left.score);
}

function rankingGroups(spot: SpotClass): ComparableGroup[] {
  if (spot === "facing-bet") return ["facing-bet-ev"];
  if (spot === "can-check") return ["check-bet-quality"];
  return [];
}

function foldFacingBet(facts: FactSnapshot): ActionScore {
  const key: ScoredActionKey = { type: "fold" };
  const fold = foldEv();
  const reasons: string[] = [
    "Оценка EV фолда в фишках равна 0 (foldEv). Сравнивается только с коллом в группе facing-bet-ev.",
  ];
  if (facts.potOdds) {
    const need = facts.potOdds.requiredEquity;
    const have = facts.strengthEstimate.value;
    if (have + EV_NEAR_ZERO < need) {
      reasons.push(
        `Учебная сила ${(have * 100).toFixed(0)}% ниже требуемых ${(need * 100).toFixed(0)}% по пот-оддсам — довод в пользу фолда.`,
      );
    } else {
      reasons.push(
        `Учебная сила ${(have * 100).toFixed(0)}% не ниже требуемых ${(need * 100).toFixed(0)}% — фолд слабее колла по оценке EV.`,
      );
    }
  }
  return {
    action: key,
    scoreKind: "estimated-chip-ev",
    comparableGroup: "facing-bet-ev",
    score: fold.ev,
    ev: fold.ev,
    labelRu: labelRu(key),
    reasons,
  };
}

function callFacingBet(facts: FactSnapshot, amount: number): ActionScore {
  const key: ScoredActionKey = { type: "call", amount };
  const equity = potEquity(facts.strengthEstimate.value);
  const evResult = callEv(equity, facts.pot, amount);
  const reasons: string[] = [
    `Оценка EV колла (callEv) = ${evResult.ev.toFixed(2)} фишек при учебной силе ${(equity * 100).toFixed(0)}% (метод ${facts.strengthEstimate.method}). Это не эквити против диапазона.`,
  ];
  if (facts.potOdds) {
    reasons.push(
      `Пот-оддсы: нужно ${(facts.potOdds.requiredEquity * 100).toFixed(0)}% (отношение ${facts.potOdds.ratioPot}:${facts.potOdds.ratioCall}).`,
    );
  }
  if (facts.improvingOuts) {
    reasons.push(
      `Улучшающих аутсов: ${facts.improvingOuts.outs} (шанс следующей карты ${(facts.improvingOuts.nextCard * 100).toFixed(1)}%).`,
    );
  }
  if (Math.abs(evResult.ev) <= EV_NEAR_ZERO) {
    reasons.push("Оценка EV около нуля: колл и фолд почти равноценны по этой метрике.");
  }
  return {
    action: key,
    scoreKind: "estimated-chip-ev",
    comparableGroup: "facing-bet-ev",
    score: evResult.ev,
    ev: evResult.ev,
    labelRu: labelRu(key),
    reasons,
  };
}

function raiseAside(facts: FactSnapshot, key: ScoredActionKey): ActionScore {
  const strength = facts.strengthEstimate.value;
  const reasons: string[] = [
    "Рейз/бет не входит в сравнение estimated-chip-ev: без частоты фолда соперника EV агрессии не считается.",
    `Учебная сила руки ${(strength * 100).toFixed(0)}% (${facts.strengthEstimate.method}) — только качественный ориентир, не вердикт «лучше/хуже колла».`,
  ];
  if (facts.activeCount > 2) {
    reasons.push("Несколько игроков в банке: блеф без данных о фолде особенно ненадёжен.");
  }
  return {
    action: key,
    scoreKind: "heuristic-quality",
    comparableGroup: "aside-aggression",
    /** Качество для отображения порядка aside, не для сравнения с call/fold. */
    score: strength,
    ev: null,
    labelRu: labelRu(key),
    reasons,
  };
}

function foldWhenCheckAvailable(): ActionScore {
  const key: ScoredActionKey = { type: "fold" };
  return {
    action: key,
    scoreKind: "policy",
    comparableGroup: "policy",
    score: -1,
    ev: null,
    labelRu: labelRu(key),
    reasons: ["Чек доступен бесплатно: фолд не рекомендуется правилом политики."],
  };
}

function checkQuality(facts: FactSnapshot): ActionScore {
  const key: ScoredActionKey = { type: "check" };
  const strength = facts.strengthEstimate.value;
  let quality = 0.55;
  const reasons: string[] = ["Чек ничего не стоит и оставляет улицы впереди."];
  if (strength <= 0.35) {
    quality = 0.85;
    reasons.push("Слабая учебная сила: чек предпочтительнее ставки в этой шкале качества.");
  } else if (strength >= 0.7) {
    quality = 0.35;
    reasons.push("Сильная учебная сила: чек возможен, но ставка за ценность часто уместнее.");
  } else {
    reasons.push("Средняя сила: чек — безопасный вариант в heuristic-quality.");
  }
  return {
    action: key,
    scoreKind: "heuristic-quality",
    comparableGroup: "check-bet-quality",
    score: quality,
    ev: null,
    labelRu: labelRu(key),
    reasons,
  };
}

function betQuality(facts: FactSnapshot, key: ScoredActionKey): ActionScore {
  const strength = facts.strengthEstimate.value;
  let quality = 0.45;
  const reasons: string[] = [
    "Качество ставки без EV: частота фолда соперника неизвестна, chip-EV не считается.",
  ];
  if (strength >= 0.7) {
    quality = 0.8;
    reasons.push("Сильная учебная сила: ставка за ценность выше по heuristic-quality.");
  } else if (strength <= 0.35) {
    quality = 0.2;
    reasons.push("Слабая сила: ставка как блеф без данных о фолде не поощряется.");
  } else {
    quality = 0.5;
    reasons.push("Средняя сила: ставка выборочна.");
  }
  if (facts.activeCount > 2) {
    quality = Math.max(0, quality - 0.1);
    reasons.push("Мультивей: блеф дороже — качество ставки снижено.");
  }
  return {
    action: key,
    scoreKind: "heuristic-quality",
    comparableGroup: "check-bet-quality",
    score: quality,
    ev: null,
    labelRu: labelRu(key),
    reasons,
  };
}

function scoreFacingBet(facts: FactSnapshot): ActionScore[] {
  const ranked: ActionScore[] = [];
  const aside: ActionScore[] = [];
  for (const legal of facts.legal) {
    if (legal.type === "fold") ranked.push(foldFacingBet(facts));
    else if (legal.type === "call") ranked.push(callFacingBet(facts, legal.amount));
    else if (legal.type === "raise" || legal.type === "bet") {
      aside.push(raiseAside(facts, actionKey(legal)));
    }
  }
  return [...sortWithinGroup(ranked), ...aside];
}

function scoreCanCheck(facts: FactSnapshot): ActionScore[] {
  const ranked: ActionScore[] = [];
  const policy: ActionScore[] = [];
  for (const legal of facts.legal) {
    if (legal.type === "fold") {
      policy.push(
        legal.checkWasAvailable ? foldWhenCheckAvailable() : foldFacingBet(facts),
      );
    } else if (legal.type === "check") ranked.push(checkQuality(facts));
    else if (legal.type === "bet" || legal.type === "raise") {
      ranked.push(betQuality(facts, actionKey(legal)));
    }
  }
  return [...sortWithinGroup(ranked), ...policy];
}

function scoreOther(facts: FactSnapshot): ActionScore[] {
  const items: ActionScore[] = [];
  for (const legal of facts.legal) {
    if (legal.type === "fold") {
      items.push({
        action: { type: "fold" },
        scoreKind: "estimated-chip-ev",
        comparableGroup: "facing-bet-ev",
        score: foldEv().ev,
        ev: foldEv().ev,
        labelRu: "Фолд",
        reasons: ["Единственное или редкое действие: оценка EV фолда = 0."],
      });
    } else if (legal.type === "call") {
      items.push(callFacingBet(facts, legal.amount));
    } else if (legal.type === "bet" || legal.type === "raise") {
      items.push(raiseAside(facts, actionKey(legal)));
    }
  }
  const ranked = items.filter((item) => item.comparableGroup === "facing-bet-ev");
  const aside = items.filter((item) => item.comparableGroup !== "facing-bet-ev");
  return ranked.length > 0 ? [...sortWithinGroup(ranked), ...aside] : aside;
}

/**
 * Скоринг законных действий: двухэтапная модель.
 * Разные comparableGroup никогда не сортируются вместе.
 */
export function scoreLegalActions(facts: FactSnapshot): ActionScore[] {
  const spot = classifySpot(facts);
  if (spot === "facing-bet") return scoreFacingBet(facts);
  if (spot === "can-check") return scoreCanCheck(facts);
  return scoreOther(facts);
}

/** Рекомендация только из ранжируемой группы спота. */
export function pickRecommended(scores: readonly ActionScore[], facts?: FactSnapshot): ActionScore | null {
  const spot = facts ? classifySpot(facts) : inferSpotFromScores(scores);
  const groups = rankingGroups(spot);
  if (groups.length === 0) return null;
  const candidates = scores.filter((item) => groups.includes(item.comparableGroup));
  if (candidates.length === 0) return null;
  return sortWithinGroup(candidates)[0] ?? null;
}

function inferSpotFromScores(scores: readonly ActionScore[]): SpotClass {
  if (scores.some((item) => item.comparableGroup === "facing-bet-ev")) return "facing-bet";
  if (scores.some((item) => item.comparableGroup === "check-bet-quality")) return "can-check";
  return "other";
}
