/** Полный перебор до этого числа раскладов. Выше — Монте-Карло, если метод не задан явно. */
export const DEFAULT_ENUMERATION_BUDGET = 20_000;

/** Испытаний по умолчанию, когда выбран Монте-Карло. */
export const DEFAULT_MONTE_CARLO_TRIALS = 10_000;

/** Ниже этого числа испытаний выборка помечается как ненадёжная. */
export const RELIABLE_MONTE_CARLO_TRIALS = 1_000;
