import type { Card, Rank, Suit } from "../domain/card.js";

export const RANK_LABEL: Record<Rank, string> = {
  14: "A",
  13: "K",
  12: "Q",
  11: "J",
  10: "10",
  9: "9",
  8: "8",
  7: "7",
  6: "6",
  5: "5",
  4: "4",
  3: "3",
  2: "2",
};

export const SUIT_CHOICES: readonly { id: Suit; name: string; symbol: string }[] = [
  { id: "s", name: "пики", symbol: "♠" },
  { id: "h", name: "червы", symbol: "♥" },
  { id: "d", name: "бубны", symbol: "♦" },
  { id: "c", name: "трефы", symbol: "♣" },
];

const SUIT_SYMBOL: Record<Suit, string> = { s: "♠", h: "♥", d: "♦", c: "♣" };

export function formatCard(card: Card): string {
  return `${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`;
}

export function formatCardList(cards: readonly Card[]): string {
  if (cards.length === 0) return "нет";
  return cards.map(formatCard).join(" ");
}

export function formatShare(value: number): string {
  const text = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value * 100);
  return `${text} %`;
}

export function formatChips(value: number): string {
  const abs = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(Math.abs(value));
  if (value > 0) return `+${abs} фишек`;
  if (value < 0) return `−${abs} фишек`;
  return "0 фишек";
}

export function formatPoints(delta: number): string {
  const text = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(delta * 100));
  if (delta > 0) return `+${text} п.п.`;
  if (delta < 0) return `−${text} п.п.`;
  return "0,00 п.п.";
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(value);
}

export function formatDecimal(value: number, digits = 4): string {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatMethod(method: string): string {
  if (method === "exact") return "точный расчёт";
  if (method === "enumerated") return "полный перебор";
  if (method === "monte_carlo") return "Монте-Карло";
  if (method === "heuristic") return "учебная эвристика";
  return method;
}

export function formatRatio(ratio: { pot: number; call: number }): string {
  return `${formatCount(ratio.pot)} : ${formatCount(ratio.call)}`;
}
