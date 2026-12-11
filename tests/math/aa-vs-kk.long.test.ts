import { describe, expect, it } from "vitest";
import { parseCards } from "../../src/domain/card.js";
import { equityAsync } from "../../src/math/equity.js";

/**
 * Около 81,95% — это расклад с одной общей мастью (и среднее по всем 36
 * сочетаниям мастей). Если обе масти совпадают, то же ядро даёт около 82,64%.
 */
describe("AA против KK, полный префлоп-перебор", () => {
  it("As Ah против Kd Kh даёт эквити около 81,95% на всех 1 712 304 досках", async () => {
    const started = Date.now();
    const result = await equityAsync(
      {
        hero: parseCards("As Ah"),
        opponents: [parseCards("Kd Kh")],
        board: [],
      },
      { method: "enumerated" },
    );
    const elapsedMs = Date.now() - started;
    expect(result.method).toBe("enumerated");
    expect(result.cases).toBe(1_712_304);
    expect(result.population).toBe(1_712_304);
    expect(result.standardError).toBeNull();
    expect(result.interval95).toBeNull();
    expect(result.reliable).toBe(true);
    expect(result.equity).toBeCloseTo((1_399_204 + 7_923 / 2) / 1_712_304, 12);
    expect(result.equity).toBeCloseTo(0.8195, 3);
    expect(Math.round(result.win * result.cases)).toBe(1_399_204);
    expect(Math.round(result.tie * result.cases)).toBe(7_923);
    expect(Math.round(result.loss * result.cases)).toBe(305_177);
    expect(result.win + result.tie + result.loss).toBeCloseTo(1, 12);
    expect(result.equity).toBeCloseTo(result.win + result.tie / 2, 12);
    expect(result.tie).toBeGreaterThan(0);
    expect(result.tie).toBeLessThan(0.01);
    expect(elapsedMs).toBeLessThan(180_000);
    console.log(
      JSON.stringify({
        cards: "As Ah vs Kd Kh",
        equity: result.equity,
        win: result.win,
        tie: result.tie,
        loss: result.loss,
        wins: Math.round(result.win * result.cases),
        ties: Math.round(result.tie * result.cases),
        losses: Math.round(result.loss * result.cases),
        elapsedMs,
      }),
    );
  });

  it("As Ah против Ks Kh, обе общие масти, даёт эквити около 82,64%", async () => {
    const started = Date.now();
    const result = await equityAsync(
      {
        hero: parseCards("As Ah"),
        opponents: [parseCards("Ks Kh")],
        board: [],
      },
      { method: "enumerated" },
    );
    expect(result.method).toBe("enumerated");
    expect(result.cases).toBe(1_712_304);
    expect(result.equity).toBeCloseTo((1_410_336 + 9_308 / 2) / 1_712_304, 12);
    expect(Math.round(result.win * result.cases)).toBe(1_410_336);
    expect(Math.round(result.tie * result.cases)).toBe(9_308);
    expect(Math.round(result.loss * result.cases)).toBe(292_660);
    expect(result.equity).toBeCloseTo(result.win + result.tie / 2, 12);
    console.log(
      JSON.stringify({
        cards: "As Ah vs Ks Kh",
        equity: result.equity,
        win: result.win,
        tie: result.tie,
        loss: result.loss,
        wins: Math.round(result.win * result.cases),
        ties: Math.round(result.tie * result.cases),
        losses: Math.round(result.loss * result.cases),
        elapsedMs: Date.now() - started,
      }),
    );
  });
});
