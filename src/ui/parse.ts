export function readNumber(text: string, label: string): number | null {
  const trimmed = text.trim().replace(/\s/g, "").replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) throw new Error(`${label} должно быть числом`);
  return value;
}

/** Поле в процентах: 30 означает 30 %. Пустая строка не становится нулём. */
export function readPercent(text: string, label: string): number | null {
  const value = readNumber(text, label);
  if (value === null) return null;
  return value / 100;
}
