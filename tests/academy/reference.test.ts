import { describe, expect, it } from "vitest";
import { glossary, handReference } from "../../src/academy/reference.js";
import { parseCards } from "../../src/domain/card.js";
import { evaluate, type HandCategory } from "../../src/domain/hand.js";

const ORDER: HandCategory[] = [
  "high-card",
  "pair",
  "two-pair",
  "trips",
  "straight",
  "flush",
  "full-house",
  "quads",
  "straight-flush",
  "royal-flush",
];

describe("справочник комбинаций", () => {
  it("берёт название и порядок из оценщика руки", () => {
    const rows = handReference();
    expect(rows.map((row) => row.category)).toEqual(ORDER);
    for (const row of rows) {
      const value = evaluate(parseCards(row.cards));
      expect(row.category).toBe(value.category);
      expect(row.nameRu).toBe(value.nameRu);
      expect(row.order).toBe(value.rank[0]);
    }
    expect(rows[0]?.nameRu.startsWith("Старшая карта")).toBe(true);
    expect(rows.at(-1)?.nameRu).toBe("Роял-флеш");
    const orders = rows.map((row) => row.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it("словарь называет уже используемые термины и не вводит GTO", () => {
    const terms = glossary();
    expect(terms.map((entry) => entry.term)).toEqual([
      "Банк",
      "Колл",
      "Пот-оддсы",
      "Эквити",
      "EV",
      "Аутсы",
      "Фолд, чек, колл, рейз",
      "UTG, HJ, CO, BTN, SB, BB",
      "Unopened",
      "Facing open",
      "Facing 3bet",
      "BB option",
      "Микс",
      "Учебный чарт",
      "ICM",
      "Бабл",
      "Финальный стол",
      "Префлоп, флоп, тёрн, ривер",
    ]);
    const text = terms.map((entry) => entry.text).join(" ");
    expect(text).toMatch(/нет диапазона соперника/);
    expect(text).toMatch(/edu-6max-cash-preflop-100bb/);
    expect(text).not.toMatch(/\bGTO\b/);
    expect(text).not.toMatch(/0\.\d+/);
  });
});
