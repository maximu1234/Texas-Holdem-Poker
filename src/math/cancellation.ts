/** Отмена расчёта. Это не сбой формулы и не показывается как ошибка. */
export class CalculationCancelled extends Error {
  readonly cancelled = true;

  constructor() {
    super("Расчёт остановлен");
    this.name = "CalculationCancelled";
  }
}

export function isCalculationCancelled(error: unknown): boolean {
  return error instanceof CalculationCancelled;
}
