/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCards } from "../../src/domain/card.js";
import { equityMatchup } from "../../src/math/range-equity.js";
import { EquityCalculator } from "../../src/ui/calculators/EquityCalculator.js";
import { formatDecimal, formatShare } from "../../src/ui/format.js";
import { closeEquityWorker, requestEquityMatchup } from "../../src/workers/equity-client.js";

vi.mock("../../src/workers/equity-client.js", () => ({
  createEquityWorker: vi.fn(() => ({ marker: true })),
  requestEquity: vi.fn(),
  requestEquityAgainstRange: vi.fn(),
  requestEquityBetweenRanges: vi.fn(),
  requestEquityMatchup: vi.fn(),
  closeEquityWorker: vi.fn(),
}));

afterEach(() => cleanup());

async function pick(user: ReturnType<typeof userEvent.setup>, slot: string, cards: readonly (readonly [string, string])[]) {
  await user.click(screen.getByRole("button", { name: `группа ${slot}` }));
  for (const [rank, suit] of cards) {
    await user.click(screen.getByRole("button", { name: `достоинство ${rank}` }));
    await user.click(screen.getByRole("button", { name: `масть ${suit}` }));
  }
}

const RIVER: readonly (readonly [string, string])[] = [
  ["2", "трефы"],
  ["3", "бубны"],
  ["4", "червы"],
  ["5", "пики"],
  ["9", "трефы"],
];

describe("экран эквити", () => {
  beforeEach(() => {
    vi.mocked(requestEquityMatchup).mockImplementation(async (_port, input, options) => {
      if (options?.method === "monte_carlo") return equityMatchup(input, { ...options, trials: 200, seed: options.seed ?? 1 });
      return equityMatchup(input, options);
    });
  });

  it("показывает точный ривер двух рук и закрывает поток", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await pick(user, "Борд", RIVER);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    const expected = equityMatchup({
      hero: { kind: "hand", cards: parseCards("As Ah") },
      opponents: [{ kind: "hand", cards: parseCards("Kd Kh") }],
      board: parseCards("2c 3d 4h 5s 9c"),
    });
    expect((await screen.findByTestId("equity-value")).textContent).toContain(formatShare(expected.equity));
    expect(screen.getByTestId("equity-method").textContent).toMatch(/точный расчёт/);
    expect(screen.getByTestId("equity-players").textContent).toBe("2");
    expect(screen.queryByTestId("equity-error")).toBeNull();
    expect(screen.getByText("Доля ничьих с участием героя")).toBeTruthy();
    expect(screen.queryByText("Доля ничьих")).toBeNull();
    expect(screen.getByText(/нет, это не выборка/)).toBeTruthy();
    expect(screen.queryByText(/Вторая рука/)).toBeNull();
    expect(closeEquityWorker).toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("подписывает Монте-Карло и погрешность отдельно от частоты побед", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    await user.selectOptions(screen.getByLabelText("Способ"), "monte_carlo");
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    const expected = equityMatchup(
      {
        hero: { kind: "hand", cards: parseCards("As Ah") },
        opponents: [{ kind: "hand", cards: parseCards("Kd Kh") }],
        board: [],
      },
      { method: "monte_carlo", trials: 200, seed: 1 },
    );
    expect((await screen.findByTestId("equity-method")).textContent).toMatch(/Монте-Карло/);
    expect(screen.getByTestId("equity-method").textContent).not.toMatch(/эвристик/);
    expect(screen.getByTestId("equity-value").textContent).toContain(formatShare(expected.equity));
    expect(screen.getByTestId("equity-error").textContent).toContain(formatDecimal(expected.standardError ?? 0, 6));
    expect(screen.getByTestId("equity-cases").textContent).toContain("200");
    expect(screen.getByTestId("equity-value").textContent).not.toContain("81,95");
  });

  it("после сбоя воркера убирает загрузку и не оставляет старый результат", async () => {
    const user = userEvent.setup();
    let rejectJob: (error: Error) => void = () => undefined;
    vi.mocked(requestEquityMatchup).mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectJob = reject;
        }),
    );
    render(<EquityCalculator />);
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect(screen.getByRole("status").textContent).toBe("Считаем в фоновом потоке…");
    rejectJob(new Error("поток оборвался"));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringMatching(/поток оборвался/));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByTestId("equity-value")).toBeNull();
    expect(closeEquityWorker).toHaveBeenCalled();
  });

  it("останавливает ожидание и не показывает прежний результат", async () => {
    const user = userEvent.setup();
    vi.mocked(requestEquityMatchup).mockImplementation(() => new Promise(() => undefined));
    render(<EquityCalculator />);
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await pick(user, "Борд", RIVER);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect(screen.getByRole("status")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Остановить" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByTestId("equity-value")).toBeNull();
    expect(closeEquityWorker).toHaveBeenCalled();
  });

  it("добавляет до девяти оппонентов и не даёт десятого", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    const add = screen.getByRole("button", { name: "Добавить оппонента" });
    for (let count = 0; count < 8; count += 1) await user.click(add);
    expect(screen.getAllByText("Игрок 10").length).toBeGreaterThan(0);
    expect((add as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Удалить игрока 10" }));
    expect(screen.queryAllByText("Игрок 10")).toHaveLength(0);
    expect((add as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Удалить игрока 2" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("переключает руку и диапазон и держит одну сетку", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    await user.click(screen.getByRole("button", { name: "Добавить оппонента" }));
    await user.click(screen.getByRole("radio", { name: "Игрок 2 диапазон" }));
    expect(screen.queryByRole("button", { name: "группа Игрок 2" })).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Игрок 3 диапазон" }));
    await user.click(screen.getByRole("button", { name: "Править диапазон игрока 2" }));
    expect(screen.getByRole("region", { name: "Игрок 2" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Игрок 3" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Править диапазон игрока 3" }));
    expect(screen.getByRole("region", { name: "Игрок 3" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Игрок 2" })).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Игрок 2 рука" }));
    expect(screen.getByRole("button", { name: "группа Игрок 2" })).toBeTruthy();
  });

  it("не считает пустой ввод и ловит повтор карты", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    expect(screen.queryByText("0,00 %")).toBeNull();
    expect((screen.getByRole("button", { name: "Посчитать эквити" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Удалить игрока 2" }) as HTMLButtonElement).disabled).toBe(true);
    await pick(user, "Игрок 1", [["A", "пики"]]);
    await user.click(screen.getByRole("button", { name: "достоинство A" }));
    await user.click(screen.getByRole("button", { name: "масть пики" }));
    expect(screen.getByText(/уже выбрана/)).toBeTruthy();
    expect(screen.queryByTestId("equity-value")).toBeNull();
  });

  it("убирает результат, как только меняется состав", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await pick(user, "Борд", RIVER);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect(await screen.findByTestId("equity-value")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Добавить оппонента" }));
    expect(screen.queryByTestId("equity-value")).toBeNull();
  });

  it("помечает учебный шаблон отдельно от точного метода", async () => {
    const user = userEvent.setup();
    render(<EquityCalculator />);
    await user.click(screen.getByRole("radio", { name: "Игрок 2 диапазон" }));
    await user.click(screen.getByRole("button", { name: "Править диапазон игрока 2" }));
    const grid = screen.getByRole("region", { name: "Игрок 2" });
    await user.selectOptions(within(grid).getByLabelText("Шаблон Игрок 2"), "UTG");
    expect(grid.textContent).toMatch(/учебная эвристика/);
    await pick(user, "Игрок 1", [["2", "трефы"], ["3", "бубны"]]);
    await pick(user, "Борд", [
      ["8", "трефы"],
      ["4", "червы"],
      ["5", "пики"],
      ["9", "бубны"],
      ["K", "трефы"],
    ]);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect((await screen.findByTestId("equity-method")).textContent).toMatch(/точный расчёт/);
    expect(screen.getAllByText("учебная эвристика").length).toBeGreaterThan(0);
  });

  it("список участников остаётся колонкой и не размножает сетки", () => {
    render(<EquityCalculator />);
    const list = screen.getByRole("region", { name: "Участники" });
    expect(list.className).toBe("players");
    expect(list.querySelectorAll(".player").length).toBe(2);
    expect(screen.queryByRole("region", { name: "Игрок 1" })).toBeNull();
  });
});
