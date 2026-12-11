declare const potEquityBrand: unique symbol;
declare const hitChanceBrand: unique symbol;

/** Доля банка. Это не шанс собрать комбинацию. */
export type PotEquity = number & { readonly [potEquityBrand]: "pot-equity" };

/** Шанс увидеть одну из карт-аутсов. Это не эквити против соперника. */
export type HitChance = number & { readonly [hitChanceBrand]: "hit-chance" };

export type MathMethod = "exact" | "enumerated" | "monte_carlo" | "heuristic";

export interface EquityInterval {
  low: number;
  high: number;
  /** Нормальное приближение, z = 1,96. */
  z: 1.96;
}

export interface EquityResult {
  kind: "equity";
  method: "exact" | "enumerated" | "monte_carlo";
  /** Средняя доля банка с учётом дележа при ничьей. */
  equity: PotEquity;
  win: number;
  tie: number;
  loss: number;
  /** Сколько раскладов реально рассмотрено. */
  cases: number;
  /** Сколько раскладов существует всего. */
  population: number;
  /** Есть только у Монте-Карло. У точного перебора погрешности нет. */
  standardError: number | null;
  interval95: EquityInterval | null;
  /** Для выборки: испытаний достаточно, чтобы интервал был осмысленным. */
  reliable: boolean;
}

export interface HitChanceResult {
  kind: "hit-chance";
  method: "exact";
  outs: number;
  unseen: number;
  /** Вероятность аутса на одной следующей карте: outs / unseen. */
  nextCard: HitChance;
  /** Вероятность хотя бы одного аутса на двух картах. null, если до конца раздачи остаётся одна карта. */
  twoCards: HitChance | null;
}

export interface CategoryOutsResult extends HitChanceResult {
  target: string;
  cards: { rank: number; suit: string }[];
}

export interface ImprovingOutsResult extends HitChanceResult {
  cards: { rank: number; suit: string }[];
}

export interface HeuristicHitResult {
  kind: "rule-of-2-and-4";
  method: "heuristic";
  outs: number;
  /** outs × 2 процентов, долей единицы. Может быть грубой. */
  oneCard: number;
  /** outs × 4 процентов, долей единицы. Может превышать точный шанс. */
  twoCards: number;
}

export interface PotOddsResult {
  kind: "pot-odds";
  requiredEquity: PotEquity;
  pot: number;
  toCall: number;
  /** Сокращённое отношение банка к коллу, как 3:1. */
  ratio: { pot: number; call: number };
}

export interface CallEvResult {
  kind: "call-ev";
  ev: number;
  equity: PotEquity;
  pot: number;
  toCall: number;
}

export interface FoldEvResult {
  kind: "fold-ev";
  ev: 0;
}
