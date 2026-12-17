/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { seededRandomSource } from "../../src/domain/random.js";
import { TableScreen } from "../../src/ui/table/TableScreen.js";
import { BotTableScreen } from "../../src/ui/table/BotTableScreen.js";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("панель тренера на столах", () => {
  it("HU: режим по умолчанию скрывает рекомендацию до хода", async () => {
    const user = userEvent.setup();
    render(<TableScreen random={seededRandomSource(11)} />);
    const panel = screen.getByRole("complementary", { name: "Панель тренера" });
    expect(panel).toBeTruthy();
    expect(within(panel).queryByTestId("trainer-recommendation")).toBeNull();
    expect(panel.querySelector("[data-trainer-recommendation]")).toBeNull();
    expect(within(panel).getByText(/библиотека HU/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Колл 1" }));
    expect(panel.querySelector("[data-trainer-recommendation]")).toBeNull();
  });

  it("HU: выключение убирает панель с сукна", async () => {
    const user = userEvent.setup();
    render(<TableScreen random={seededRandomSource(11)} />);
    expect(screen.getByRole("complementary", { name: "Панель тренера" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Выключить тренер" }));
    expect(screen.queryByRole("complementary", { name: "Панель тренера" })).toBeNull();
    expect(screen.getByRole("button", { name: "Включить тренер" })).toBeTruthy();
    expect(screen.getByTestId("hu-felt").querySelector("[data-trainer]")).toBeNull();
  });

  it("HU: сразу совет показывает рекомендацию на ходе", async () => {
    const user = userEvent.setup();
    render(<TableScreen random={seededRandomSource(11)} />);
    await user.selectOptions(screen.getByLabelText("Режим тренера"), "immediate");
    const panel = screen.getByRole("complementary", { name: "Панель тренера" });
    expect(panel.querySelector("[data-trainer-recommendation]")).toBeNull();
    expect(panel.textContent ?? "").toMatch(/библиотека HU/);
    expect(panel.textContent ?? "").not.toMatch(/\bGTO\b/);
  });

  it("Bots: панель монтируется после старта сессии", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    expect(screen.queryByRole("complementary", { name: "Панель тренера" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Начать" }));
    expect(screen.getByRole("complementary", { name: "Панель тренера" })).toBeTruthy();
  });
});
