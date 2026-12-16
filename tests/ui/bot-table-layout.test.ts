import { describe, expect, it } from "vitest";
import { seatAnchors } from "../../src/ui/table/bot-table-layout.js";

describe("раскладка мест на овале", () => {
  it("герой (index 0) всегда внизу по центру", () => {
    for (const count of [2, 3, 6, 10]) {
      const [hero] = seatAnchors(count);
      expect(hero.left).toBeCloseTo(50, 5);
      expect(hero.top).toBeGreaterThan(70);
    }
  });

  it("для 2–10 мест якоря не совпадают", () => {
    for (const count of [2, 3, 6, 10]) {
      const anchors = seatAnchors(count);
      expect(anchors).toHaveLength(count);
      const keys = new Set(anchors.map((a) => `${a.left.toFixed(2)}:${a.top.toFixed(2)}`));
      expect(keys.size).toBe(count);
    }
  });
});
