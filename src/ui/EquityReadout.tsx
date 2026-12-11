import { formatCount, formatDecimal, formatMethod, formatShare } from "./format.js";
import { Facts } from "./ToolScreen.js";

export function EquityReadout({
  result,
  entered,
}: {
  entered: string;
  result: {
    kind: string;
    method: string;
    calculation?: string;
    equity: number;
    win: number;
    tie: number;
    loss: number;
    cases: number;
    population: number | null;
    standardError: number | null;
    interval95: { low: number; high: number } | null;
    reliable: boolean;
    players?: number;
    attempts?: number | null;
    weightModel?: string;
    liveCombos?: number;
    blockedCombos?: number;
    zeroWeightCombos?: number;
  };
}) {
  const rows: { label: string; value: string; testId?: string }[] = [
    { label: "Что введено", value: entered },
    { label: "Что рассчитано", value: result.kind === "range-equity" ? "эквити диапазона, доля банка" : "эквити, доля банка" },
  ];
  if (result.players !== undefined) rows.push({ label: "Участников", value: formatCount(result.players), testId: "equity-players" });
  rows.push(
    { label: "Эквити", value: formatShare(result.equity), testId: "equity-value" },
    { label: "Доля побед", value: formatShare(result.win) },
    { label: "Доля ничьих с участием героя", value: formatShare(result.tie) },
    { label: "Доля поражений", value: formatShare(result.loss) },
    { label: "Метод", value: formatMethod(result.method), testId: "equity-method" },
  );
  if (result.calculation && result.calculation !== result.method) {
    rows.push({ label: "Расчёт досок", value: formatMethod(result.calculation) });
  }
  rows.push(
    {
      label: result.method === "monte_carlo" || result.calculation === "monte_carlo" ? "Успешных испытаний" : "Рассмотрено случаев",
      value: formatCount(result.cases),
      testId: "equity-cases",
    },
    {
      label: "Всего раскладов",
      value: result.population === null ? "не оценивалось" : formatCount(result.population),
      testId: "equity-population",
    },
  );
  if (typeof result.attempts === "number") {
    rows.push({ label: "Попыток с учётом отказов", value: formatCount(result.attempts) });
  }
  if (result.method === "monte_carlo" || result.calculation === "monte_carlo") {
    rows.push({
      label: "Погрешность, стандартная ошибка",
      value: result.standardError === null ? "нет" : formatDecimal(result.standardError, 6),
      testId: "equity-error",
    });
    rows.push({
      label: "Интервал 95 %",
      value: result.interval95
        ? `${formatShare(result.interval95.low)} … ${formatShare(result.interval95.high)}`
        : "нет",
    });
    rows.push({
      label: "Надёжность выборки",
      value: result.reliable ? "от 1000 испытаний" : "меньше 1000 испытаний, интервал ориентировочный",
    });
  } else {
    rows.push({ label: "Погрешность", value: "нет, это не выборка" });
  }
  if (result.liveCombos !== undefined) rows.push({ label: "Пар или комбинаций в среднем", value: formatCount(result.liveCombos) });
  if (result.blockedCombos !== undefined) rows.push({ label: "Заблокировано комбинаций", value: formatCount(result.blockedCombos) });
  if (result.zeroWeightCombos !== undefined) rows.push({ label: "Нулевой сырой вес", value: formatCount(result.zeroWeightCombos) });
  if (result.weightModel) {
    rows.push({
      label: "Модель весов",
      value: result.weightModel === "heuristic" ? "учебная эвристика" : "явные веса",
    });
  }
  return <Facts rows={rows} />;
}
