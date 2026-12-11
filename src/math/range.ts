import { RANKS, cardKey, type Card, type Rank, type Suit } from "../domain/card.js";
import { fullDeck } from "./combine.js";
import { assertCard, assertFiniteNumber } from "./validate.js";

export const COMBO_COUNT = 1326;
export const HAND_CLASS_COUNT = 169;

export type ComboShape = "pair" | "suited" | "offsuit";
export type WeightModel = "specified" | "heuristic";
export type Position = "UTG" | "HJ" | "CO" | "BTN" | "SB" | "BB";
export type RangeRole = "open" | "defend";

export interface Combo {
  readonly id: number;
  readonly cards: readonly [Card, Card];
  readonly classId: string;
  readonly shape: ComboShape;
}

export interface RangeModel {
  /** Сырой вес каждой из 1326 комбинаций. Блокеры этот массив не меняют. */
  readonly weights: readonly number[];
  readonly weightModel: WeightModel;
  readonly position: Position | null;
  readonly role: RangeRole | null;
}

export interface ClassReport {
  classId: string;
  shape: ComboShape;
  combos: number;
  liveCombos: number;
  rawWeightSum: number;
  effectiveWeightSum: number;
}

export interface BlockedRange {
  readonly range: RangeModel;
  readonly blockers: readonly Card[];
  effectiveWeight(comboId: number): number;
  /** Доля среди живого веса. Это не сырой вес и не повод его увеличивать. */
  shareOfLiveWeight(comboId: number): number;
  totalEffectiveWeight(): number;
  liveComboIds(): readonly number[];
  classReport(classId: string): ClassReport;
}

const RANK_TOKEN: Record<Rank, string> = {
  14: "A",
  13: "K",
  12: "Q",
  11: "J",
  10: "T",
  9: "9",
  8: "8",
  7: "7",
  6: "6",
  5: "5",
  4: "4",
  3: "3",
  2: "2",
};

const TOKEN_RANK: Record<string, Rank> = Object.fromEntries(
  RANKS.map((rank) => [RANK_TOKEN[rank], rank]),
) as Record<string, Rank>;

const SUIT_INDEX: Record<Suit, number> = { c: 0, d: 1, h: 2, s: 3 };

function canonicalPair(left: Card, right: Card): readonly [Card, Card] {
  const byRank = right.rank - left.rank;
  if (byRank > 0) return [right, left];
  if (byRank < 0) return [left, right];
  return SUIT_INDEX[left.suit] <= SUIT_INDEX[right.suit] ? [left, right] : [right, left];
}

function classOf(high: Card, low: Card): { classId: string; shape: ComboShape } {
  const highToken = RANK_TOKEN[high.rank];
  const lowToken = RANK_TOKEN[low.rank];
  if (high.rank === low.rank) return { classId: `${highToken}${lowToken}`, shape: "pair" };
  const shape: ComboShape = high.suit === low.suit ? "suited" : "offsuit";
  return { classId: `${highToken}${lowToken}${shape === "suited" ? "s" : "o"}`, shape };
}

function buildCatalog(): {
  combos: readonly Combo[];
  byKey: Map<string, number>;
  byClass: Map<string, readonly number[]>;
} {
  const deck = fullDeck();
  const combos: Combo[] = [];
  const byKey = new Map<string, number>();
  const grouped = new Map<string, number[]>();
  for (let left = 0; left < deck.length; left += 1) {
    for (let right = left + 1; right < deck.length; right += 1) {
      const cards = canonicalPair(deck[left], deck[right]);
      const described = classOf(cards[0], cards[1]);
      const id = combos.length;
      const combo: Combo = { id, cards, classId: described.classId, shape: described.shape };
      combos.push(combo);
      byKey.set(comboKey(cards[0], cards[1]), id);
      const bucket = grouped.get(described.classId);
      if (bucket) bucket.push(id);
      else grouped.set(described.classId, [id]);
    }
  }
  const byClass = new Map<string, readonly number[]>();
  for (const [classId, ids] of grouped) byClass.set(classId, Object.freeze(ids));
  return { combos: Object.freeze(combos), byKey, byClass };
}

const CATALOG = buildCatalog();

export function allCombos(): readonly Combo[] {
  return CATALOG.combos;
}

export function handClasses(): readonly string[] {
  return [...CATALOG.byClass.keys()];
}

export function combosOfClass(classId: string): readonly Combo[] {
  return classIds(classId).map((id) => CATALOG.combos[id]);
}

export function comboKey(left: Card, right: Card): string {
  const cards = canonicalPair(left, right);
  return `${cardKey(cards[0])}|${cardKey(cards[1])}`;
}

export function findCombo(left: Card, right: Card): Combo {
  assertCard(left);
  assertCard(right);
  if (cardKey(left) === cardKey(right)) throw new Error("Комбинация из двух одинаковых карт невозможна");
  const id = CATALOG.byKey.get(comboKey(left, right));
  if (id === undefined) throw new Error("Такой комбинации нет в колоде");
  return CATALOG.combos[id];
}

export function assertWeight(weight: number): number {
  assertFiniteNumber(weight, "Вес");
  if (weight < 0 || weight > 1) throw new Error("Вес комбинации должен быть от 0 до 1");
  return weight;
}

export function emptyRange(): RangeModel {
  return model(new Array<number>(COMBO_COUNT).fill(0), "specified", null, null);
}

export function fullRange(weight = 1): RangeModel {
  assertWeight(weight);
  return model(new Array<number>(COMBO_COUNT).fill(weight), "specified", null, null);
}

export function rangeFromClasses(notations: readonly string[], weight = 1): RangeModel {
  assertWeight(weight);
  const weights = new Array<number>(COMBO_COUNT).fill(0);
  const seen = new Set<string>();
  for (const notation of notations) {
    const classId = normalizeClass(notation);
    if (seen.has(classId)) throw new Error(`Класс повторяется: ${notation}`);
    seen.add(classId);
    for (const id of classIds(classId)) weights[id] = weight;
  }
  return model(weights, "specified", null, null);
}

export function rangeFromWeights(weights: readonly number[]): RangeModel {
  if (!Array.isArray(weights) || weights.length !== COMBO_COUNT) {
    throw new Error("У диапазона должно быть 1326 весов");
  }
  return model(weights.map((weight) => assertWeight(weight)), "specified", null, null);
}

export function withClassWeight(range: RangeModel, notation: string, weight: number): RangeModel {
  assertWeight(weight);
  const weights = range.weights.slice();
  for (const id of classIds(normalizeClass(notation))) weights[id] = weight;
  return model(weights, "specified", null, null);
}

export function withComboWeight(range: RangeModel, left: Card, right: Card, weight: number): RangeModel {
  assertWeight(weight);
  const weights = range.weights.slice();
  weights[findCombo(left, right).id] = weight;
  return model(weights, "specified", null, null);
}

export function blockRange(range: RangeModel, blockers: readonly Card[]): BlockedRange {
  const cards = assertBlockers(blockers);
  const blocked = new Set(cards.map(cardKey));
  let total = 0;
  let counted = false;
  const live: number[] = [];
  const effectiveAt = (comboId: number): number => {
    const combo = comboAt(comboId);
    const raw = range.weights[comboId];
    if (blocked.has(cardKey(combo.cards[0])) || blocked.has(cardKey(combo.cards[1]))) return 0;
    return raw;
  };
  const ensure = () => {
    if (counted) return;
    for (let id = 0; id < COMBO_COUNT; id += 1) {
      const weight = effectiveAt(id);
      if (weight > 0) {
        total += weight;
        live.push(id);
      }
    }
    counted = true;
  };
  return {
    range,
    blockers: cards,
    effectiveWeight(comboId: number) {
      return effectiveAt(comboId);
    },
    shareOfLiveWeight(comboId: number) {
      ensure();
      if (total === 0) return 0;
      return effectiveAt(comboId) / total;
    },
    totalEffectiveWeight() {
      ensure();
      return total;
    },
    liveComboIds() {
      ensure();
      return live;
    },
    classReport(notation: string) {
      const classId = normalizeClass(notation);
      const ids = classIds(classId);
      let liveCombos = 0;
      let rawWeightSum = 0;
      let effectiveWeightSum = 0;
      for (const id of ids) {
        rawWeightSum += range.weights[id];
        const effective = effectiveAt(id);
        effectiveWeightSum += effective;
        if (effective > 0) liveCombos += 1;
      }
      return {
        classId,
        shape: CATALOG.combos[ids[0]].shape,
        combos: ids.length,
        liveCombos,
        rawWeightSum,
        effectiveWeightSum,
      };
    },
  };
}

export function openingRange(position: Position): RangeModel {
  const template = TEMPLATES[position];
  return model(weightsFor(template.notations, 1), "heuristic", position, template.role);
}

export function openingNotations(position: Position): readonly string[] {
  return TEMPLATES[position].notations;
}

function weightsFor(notations: readonly string[], weight: number): number[] {
  const weights = new Array<number>(COMBO_COUNT).fill(0);
  for (const notation of notations) {
    for (const id of classIds(normalizeClass(notation))) weights[id] = weight;
  }
  return weights;
}

function model(
  weights: number[],
  weightModel: WeightModel,
  position: Position | null,
  role: RangeRole | null,
): RangeModel {
  return { weights: Object.freeze(weights), weightModel, position, role };
}

function comboAt(comboId: number): Combo {
  if (!Number.isInteger(comboId) || comboId < 0 || comboId >= COMBO_COUNT) {
    throw new Error("Нет комбинации с таким номером");
  }
  return CATALOG.combos[comboId];
}

function classIds(classId: string): readonly number[] {
  const ids = CATALOG.byClass.get(classId);
  if (!ids) throw new Error(`Неизвестный класс руки: ${classId}`);
  return ids;
}

export function normalizeClass(notation: string): string {
  const text = notation.trim().toUpperCase();
  if (text.length === 2) {
    const rank = TOKEN_RANK[text[0]];
    if (!rank || text[0] !== text[1]) throw new Error(`Неизвестный класс руки: ${notation}`);
    return text;
  }
  if (text.length === 3 && (text[2] === "S" || text[2] === "O")) {
    const high = TOKEN_RANK[text[0]];
    const low = TOKEN_RANK[text[1]];
    if (!high || !low || high === low || high < low) throw new Error(`Неизвестный класс руки: ${notation}`);
    return `${text[0]}${text[1]}${text[2].toLowerCase()}`;
  }
  throw new Error(`Неизвестный класс руки: ${notation}`);
}

function assertBlockers(blockers: readonly Card[]): readonly Card[] {
  if (!Array.isArray(blockers)) throw new Error("Блокеры должны быть списком карт");
  const seen = new Set<string>();
  for (const card of blockers) {
    assertCard(card);
    const key = cardKey(card);
    if (seen.has(key)) throw new Error("В блокерах карта повторяется");
    seen.add(key);
  }
  return blockers;
}

function pairs(): string[] {
  return [...RANKS].reverse().map((rank) => `${RANK_TOKEN[rank]}${RANK_TOKEN[rank]}`);
}

function suited(high: Rank, lows: readonly Rank[]): string[] {
  return lows.map((low) => `${RANK_TOKEN[high]}${RANK_TOKEN[low]}s`);
}

function offsuit(high: Rank, lows: readonly Rank[]): string[] {
  return lows.map((low) => `${RANK_TOKEN[high]}${RANK_TOKEN[low]}o`);
}

function extend(base: readonly string[], extra: readonly string[]): string[] {
  const seen = new Set(base);
  const out = [...base];
  for (const notation of extra) {
    const classId = normalizeClass(notation);
    if (seen.has(classId)) throw new Error(`Класс уже есть в более узком шаблоне: ${notation}`);
    seen.add(classId);
    out.push(classId);
  }
  return out;
}

const UTG = [
  ...pairs(),
  ...suited(14, [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]),
  ...offsuit(14, [13, 12, 11, 10]),
  ...suited(13, [12, 11, 10]),
  ...suited(12, [11, 10]),
  ...suited(11, [10]),
  ...offsuit(13, [12]),
];

const HJ = extend(UTG, [
  ...suited(13, [9]),
  ...suited(12, [9]),
  ...suited(11, [9]),
  ...suited(10, [9]),
  "98s",
  "87s",
  "76s",
  ...offsuit(14, [9, 8]),
  ...offsuit(13, [11]),
  ...offsuit(12, [11]),
]);

const CO = extend(HJ, [
  ...offsuit(13, [10]),
  ...offsuit(12, [10]),
  ...offsuit(11, [10]),
  ...offsuit(14, [7, 6, 5]),
  "65s",
  "54s",
  "97s",
  "T8s",
  ...suited(13, [8]),
  ...suited(12, [8]),
  ...suited(11, [8]),
]);

const BTN = extend(CO, [
  ...suited(13, [7, 6, 5, 4, 3, 2]),
  ...suited(12, [7, 6, 5, 4, 3, 2]),
  ...offsuit(14, [4, 3, 2]),
  ...offsuit(13, [9, 8]),
  ...offsuit(12, [9]),
  ...offsuit(11, [9]),
  ...offsuit(10, [9]),
  "43s",
  "32s",
  "86s",
  "75s",
  "64s",
  "53s",
]);

const SB = extend(CO, [
  ...offsuit(13, [9]),
  ...offsuit(12, [9]),
  ...offsuit(11, [9]),
  ...offsuit(10, [9]),
  "86s",
  "75s",
  "64s",
  ...suited(13, [7, 6, 5]),
]);

const BB = extend(CO, [...offsuit(14, [4, 3, 2])]);

const TEMPLATES: Record<Position, { notations: readonly string[]; role: RangeRole }> = {
  UTG: { notations: UTG, role: "open" },
  HJ: { notations: HJ, role: "open" },
  CO: { notations: CO, role: "open" },
  BTN: { notations: BTN, role: "open" },
  SB: { notations: SB, role: "open" },
  BB: { notations: BB, role: "defend" },
};
