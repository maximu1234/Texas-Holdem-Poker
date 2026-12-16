/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/ui/App.js";
import { BotTableScreen } from "../../src/ui/table/BotTableScreen.js";
import { ARCHETYPE_LABEL_RU } from "../../src/ui/table/bot-presets.js";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

async function playUntilNextDeal(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  let guard = 0;
  while (guard < 80) {
    const sync = screen.getByTestId("bot-sync");
    if (sync.getAttribute("data-status") === "between") return;
    if (sync.getAttribute("data-status") === "ended") {
      expect.fail("сессия закончилась раньше следующей раздачи");
    }
    if (sync.getAttribute("data-status") === "error") {
      expect.fail(`сессия в error: ${screen.getByText(/ошибка:/).textContent}`);
    }
    const fold = screen.queryByRole("button", { name: "Фолд" });
    const check = screen.queryByRole("button", { name: "Чек" });
    const call = screen.queryByRole("button", { name: /Колл/ });
    if (fold) await user.click(fold);
    else if (check) await user.click(check);
    else if (call) await user.click(call);
    else expect.fail("нет хода героя при активной раздаче");
    guard += 1;
  }
  expect.fail("не дошли до between");
}

describe("экран стола с ботами", () => {
  it("открывается по #bots и не ломает #table", async () => {
    window.location.hash = "#bots";
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Стол с ботами" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Стол" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Боты" })).toBeTruthy();
  });

  it("стартует пресет и показывает героя снизу", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    expect(screen.getByTestId("bot-table-scale").textContent).toContain("100 бб");
    await user.click(screen.getByRole("button", { name: "Начать" }));
    expect(screen.getByTestId("bot-sync")).toBeTruthy();
    expect(screen.getByLabelText("Герой").textContent).toMatch(/бб/);
    expect(screen.getByLabelText("Соперники")).toBeTruthy();
  });

  it("учебный пресет показывает подписи архетипов", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    await user.selectOptions(screen.getByDisplayValue("Учебный"), "teaching");
    await user.click(screen.getByRole("button", { name: "Начать" }));
    expect(screen.getByTestId("bot-sync").getAttribute("data-difficulty")).toBe("teaching");
    expect(screen.getByText(new RegExp(ARCHETYPE_LABEL_RU.nit))).toBeTruthy();
  });

  it("следующая раздача увеличивает dealSerial", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    await user.selectOptions(screen.getByRole("combobox"), "heads-up");
    await user.click(screen.getByRole("button", { name: "Начать" }));
    const firstDeal = Number(screen.getByTestId("bot-sync").getAttribute("data-deal"));
    expect(firstDeal).toBe(1);
    await playUntilNextDeal(user);
    expect(screen.getByTestId("bot-pots")).toBeTruthy();
    expect(document.querySelector('[data-winner="1"]')).toBeTruthy();
    expect(screen.getByText("Выиграл")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Следующая раздача" }));
    const secondDeal = Number(screen.getByTestId("bot-sync").getAttribute("data-deal"));
    expect(secondDeal).toBe(firstDeal + 1);
  });

  it("ручная посадка на 2 места стартует сессию", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    await user.click(screen.getByRole("radio", { name: "Вручную" }));
    expect(screen.getByTestId("bot-manual-seats")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Число участников"), "2");
    await user.selectOptions(screen.getByLabelText("Сложность"), "teaching");
    await user.selectOptions(screen.getByLabelText("Архетип места 2"), "maniac");
    await user.click(screen.getByRole("button", { name: "Начать" }));
    const sync = screen.getByTestId("bot-sync");
    expect(sync.getAttribute("data-seats")).toBe("2");
    expect(sync.getAttribute("data-difficulty")).toBe("teaching");
    expect(screen.getByLabelText("Соперники").querySelectorAll(".seat-opponent")).toHaveLength(1);
  });

  it("ручная посадка на 10 мест", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    await user.click(screen.getByRole("radio", { name: "Вручную" }));
    await user.selectOptions(screen.getByLabelText("Число участников"), "10");
    const manual = screen.getByTestId("bot-manual-seats");
    expect(within(manual).getAllByRole("combobox")).toHaveLength(9);
    await user.click(screen.getByRole("button", { name: "Начать" }));
    expect(screen.getByTestId("bot-sync").getAttribute("data-seats")).toBe("10");
    expect(screen.getByLabelText("Соперники").querySelectorAll(".seat-opponent")).toHaveLength(9);
  });

  it("пресеты остаются доступны рядом с ручной настройкой", async () => {
    const user = userEvent.setup();
    render(<BotTableScreen />);
    expect((screen.getByRole("radio", { name: "Пресет" }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Вручную" }));
    expect(screen.queryByDisplayValue("Учебный")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Пресет" }));
    expect(screen.getByDisplayValue("Учебный")).toBeTruthy();
  });
});
