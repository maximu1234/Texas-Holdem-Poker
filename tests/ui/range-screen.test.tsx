/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RangeAnalyzer } from "../../src/ui/calculators/RangeAnalyzer.js";
import { createEquityWorker, requestEquityBetweenRanges } from "../../src/workers/equity-client.js";

vi.mock("../../src/workers/equity-client.js", () => ({
  createEquityWorker: vi.fn(),
  requestEquity: vi.fn(),
  requestEquityAgainstRange: vi.fn(),
  requestEquityBetweenRanges: vi.fn(() => new Promise(() => undefined)),
  requestEquityMatchup: vi.fn(),
  closeEquityWorker: vi.fn(),
}));

vi.mock("../../src/math/range-equity.js", () => ({
  equityBetweenRanges: vi.fn(() => new Promise(() => undefined)),
  equityAgainstRange: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(() => cleanup());

async function pick(user: ReturnType<typeof userEvent.setup>, slot: string, cards: readonly (readonly [string, string])[]) {
  await user.click(screen.getByRole("button", { name: `группа ${slot}` }));
  for (const [rank, suit] of cards) {
    await user.click(screen.getByRole("button", { name: `достоинство ${rank}` }));
    await user.click(screen.getByRole("button", { name: `масть ${suit}` }));
  }
}

async function readyPair(user: ReturnType<typeof userEvent.setup>) {
  render(<RangeAnalyzer />);
  const hero = within(screen.getByRole("region", { name: "Диапазон героя" }));
  const villain = within(screen.getByRole("region", { name: "Диапазон соперника" }));
  await user.click(hero.getByRole("button", { name: /^AA\. / }));
  await user.clear(hero.getByLabelText("Вес клетки Диапазон героя"));
  await user.type(hero.getByLabelText("Вес клетки Диапазон героя"), "1");
  await user.click(hero.getByRole("button", { name: "Записать вес" }));
  await user.click(villain.getByRole("button", { name: /^22\. / }));
  await user.clear(villain.getByLabelText("Вес клетки Диапазон соперника"));
  await user.type(villain.getByLabelText("Вес клетки Диапазон соперника"), "1");
  await user.click(villain.getByRole("button", { name: "Записать вес" }));
  await pick(user, "Борд", [
    ["K", "трефы"],
    ["K", "бубны"],
    ["7", "червы"],
    ["8", "пики"],
    ["9", "трефы"],
  ]);
}

describe("статус анализа диапазонов", () => {
  beforeEach(() => {
    vi.mocked(createEquityWorker).mockReset();
    vi.mocked(requestEquityBetweenRanges).mockClear();
  });

  it("при Worker пишет про фоновый поток", async () => {
    vi.mocked(createEquityWorker).mockReturnValue({ marker: true } as never);
    const user = userEvent.setup();
    await readyPair(user);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити диапазонов" }));
    expect(screen.getByRole("status").textContent).toBe("Считаем в фоновом потоке…");
    expect(requestEquityBetweenRanges).toHaveBeenCalled();
  });

  it("без Worker пишет, что счёт идёт в этом окне", async () => {
    vi.mocked(createEquityWorker).mockImplementation(() => {
      throw new Error("Браузерный Worker недоступен");
    });
    const user = userEvent.setup();
    await readyPair(user);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити диапазонов" }));
    expect(screen.getByRole("status").textContent).toBe("Считаем в этом окне…");
    expect(requestEquityBetweenRanges).not.toHaveBeenCalled();
  });
});
