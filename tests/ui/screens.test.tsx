/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/ui/App.js";
import { formatShare } from "../../src/ui/format.js";
import { runHit, runOuts } from "../../src/ui/calc/views.js";
import { parseCards } from "../../src/domain/card.js";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

async function pick(user: ReturnType<typeof userEvent.setup>, slot: string, cards: readonly (readonly [string, string])[]) {
  await user.click(screen.getByRole("button", { name: `группа ${slot}` }));
  for (const [rank, suit] of cards) {
    await user.click(screen.getByRole("button", { name: `достоинство ${rank}` }));
    await user.click(screen.getByRole("button", { name: `масть ${suit}` }));
  }
}

describe("экраны калькуляторов", () => {
  it("открывает шесть инструментов", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole("heading", { name: "Калькулятор эквити" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Шанс руки" }));
    expect(screen.getByRole("heading", { name: "Шанс собрать категорию" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Пот-оддсы" }));
    expect(screen.getByRole("heading", { name: "Калькулятор пот-оддсов" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Аутсы" }));
    expect(screen.getByRole("heading", { name: "Калькулятор аутсов" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "EV" }));
    expect(screen.getByRole("heading", { name: "Калькулятор EV" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Диапазон" }));
    expect(screen.getByRole("heading", { name: "Анализатор диапазонов" })).toBeTruthy();
  });

  it("не показывает 0 % до расчёта и не берёт одну карту дважды", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.queryByTestId("equity-value")).toBeNull();
    expect(screen.queryByText("0,00 %")).toBeNull();
    await pick(user, "Игрок 1", [["A", "пики"]]);
    await user.click(screen.getByRole("button", { name: "достоинство A" }));
    await user.click(screen.getByRole("button", { name: "масть пики" }));
    expect(screen.getByRole("alert").textContent).toMatch(/уже выбрана/);
    expect(screen.getAllByRole("button", { name: "убрать A♠" })).toHaveLength(1);
    expect((screen.getByRole("button", { name: "Посчитать эквити" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("не запускает расчёт с неполным бордом", async () => {
    const user = userEvent.setup();
    render(<App />);
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await pick(user, "Борд", [["2", "трефы"]]);
    expect(screen.getByText(/Борд: нужно/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Посчитать эквити" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("equity-value")).toBeNull();
  });

  it("на ривере считает долю банка, если фонового потока нет", async () => {
    const user = userEvent.setup();
    render(<App />);
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await pick(user, "Борд", [
      ["2", "трефы"],
      ["3", "бубны"],
      ["4", "червы"],
      ["5", "пики"],
      ["9", "трефы"],
    ]);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect((await screen.findByTestId("equity-value")).textContent).toContain("100,00 %");
    expect(screen.getByTestId("equity-method").textContent).toMatch(/точный расчёт/);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByTestId("equity-players").textContent).toBe("2");
  });

  it("без Worker останавливает длинный расчёт и не подменяет следующий результат", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.selectOptions(screen.getByLabelText("Способ"), "monte_carlo");
    await pick(user, "Игрок 1", [["A", "пики"], ["A", "червы"]]);
    await pick(user, "Игрок 2", [["K", "бубны"], ["K", "червы"]]);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect((await screen.findByRole("status")).textContent).toBe("Считаем в этом окне…");
    await user.click(screen.getByRole("button", { name: "Остановить" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("equity-value")).toBeNull();
    expect((screen.getByRole("button", { name: "Посчитать эквити" }) as HTMLButtonElement).disabled).toBe(false);

    await pick(user, "Борд", [
      ["2", "трефы"],
      ["3", "бубны"],
      ["4", "червы"],
      ["5", "пики"],
      ["9", "трефы"],
    ]);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити" }));
    expect((await screen.findByTestId("equity-value")).textContent).toContain("100,00 %");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByTestId("equity-value").textContent).toContain("100,00 %");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("показывает шанс флеша отдельно от эквити", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("link", { name: "Шанс руки" }));
    await pick(user, "Карман", [["A", "пики"], ["K", "пики"]]);
    await pick(user, "Борд", [["Q", "пики"], ["J", "пики"], ["2", "трефы"]]);
    await user.selectOptions(screen.getByLabelText("Категория"), "flush");
    await user.click(screen.getByRole("button", { name: "Посчитать шанс" }));
    const expected = runHit(parseCards("As Ks"), parseCards("Qs Js 2c"), "flush");
    expect(screen.getByTestId("hit-next").textContent).toContain("9 / 47");
    expect(screen.getByTestId("hit-next").textContent).toContain(formatShare(expected.nextCard));
    expect(screen.getByTestId("hit-river").textContent).toContain("34,97");
    expect(screen.getByTestId("hit-next").textContent).not.toMatch(/эквити/i);
    expect(screen.queryByTestId("equity-value")).toBeNull();
  });

  it("держит правило 2 и 4 рядом с точной вероятностью, включая 9/46", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("link", { name: "Аутсы" }));
    expect(screen.queryByTestId("outs-count")).toBeNull();
    await pick(user, "Карман", [["A", "пики"], ["K", "пики"]]);
    await pick(user, "Борд", [["Q", "пики"], ["J", "пики"], ["2", "трефы"], ["9", "бубны"]]);
    await user.selectOptions(screen.getByLabelText("Категория аутсов"), "flush");
    await user.click(screen.getByRole("button", { name: "Показать аутсы" }));
    const expected = runOuts(parseCards("As Ks"), parseCards("Qs Js 2c 9d"), "flush");
    expect(screen.getByTestId("outs-next").textContent).toContain("9 / 46");
    expect(screen.getByTestId("outs-next").textContent).toContain(formatShare(expected.exact.nextCard));
    expect(screen.getByTestId("outs-river").textContent).toMatch(/одна карта/);
    expect(screen.getByTestId("outs-heuristic-method").textContent).toMatch(/эвристика/);
    expect(screen.getByTestId("outs-heuristic-one").textContent).toContain("18,00");
    expect(screen.getByTestId("outs-gap-next").textContent).not.toBe("0,00 п.п.");
  });

  it("даёт требуемые 25 % и EV колла +10 только после ввода эквити", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("link", { name: "Пот-оддсы" }));
    await user.type(screen.getByLabelText("Банк после ставки, до нашего колла"), "150");
    await user.type(screen.getByLabelText("Сумма нашего колла"), "50");
    await user.click(screen.getByRole("button", { name: "Посчитать пот-оддсы" }));
    expect(screen.getByTestId("required-equity").textContent).toContain("25,00");
    expect(screen.getByTestId("pot-ratio").textContent).toContain("3 : 1");
    expect(screen.getByTestId("call-ev").textContent).toMatch(/не считается/);

    await user.type(screen.getByLabelText("Эквити, %"), "30");
    await user.click(screen.getByRole("button", { name: "Посчитать пот-оддсы" }));
    expect(screen.getByTestId("call-ev").textContent).toContain("+10");

    await user.click(screen.getByRole("link", { name: "EV" }));
    expect(screen.queryByLabelText("Частота фолда, %")).toBeNull();
    await user.type(screen.getByLabelText("Банк до нашего колла"), "150");
    await user.type(screen.getByLabelText("Сумма колла"), "50");
    await user.click(screen.getByRole("button", { name: "Посчитать EV" }));
    expect(screen.queryByTestId("ev-value")).toBeNull();
    await user.type(screen.getByLabelText("Эквити, %"), "30");
    await user.click(screen.getByRole("button", { name: "Посчитать EV" }));
    expect(screen.getByTestId("ev-value").textContent).toContain("+10");
    expect(screen.getByTestId("ev-fold").textContent).toContain("0 фишек");

    await user.click(screen.getByRole("radio", { name: "Чистый блеф" }));
    await user.click(screen.getByRole("button", { name: "Посчитать EV" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Частота фолда не задана/);
    expect(screen.queryByTestId("ev-value")).toBeNull();
  });

  it("меняет вес клетки и эквити диапазона, нулевой вес остаётся нулём", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("link", { name: "Диапазон" }));
    const hero = within(screen.getByRole("region", { name: "Диапазон героя" }));
    const villain = within(screen.getByRole("region", { name: "Диапазон соперника" }));
    await user.click(hero.getByRole("button", { name: /^AA\. / }));
    await user.clear(hero.getByLabelText("Вес клетки Диапазон героя"));
    await user.type(hero.getByLabelText("Вес клетки Диапазон героя"), "1");
    await user.click(hero.getByRole("button", { name: "Записать вес" }));
    expect(hero.getByRole("button", { name: /^AA\. / }).getAttribute("aria-label")).toMatch(/Сырой вес 1/);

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
    await user.click(screen.getByRole("button", { name: "Посчитать эквити диапазонов" }));
    expect((await screen.findByTestId("equity-value")).textContent).toContain("100,00");
    expect(screen.getByTestId("equity-method").textContent).toMatch(/точный расчёт/);

    await user.click(villain.getByRole("button", { name: "Обнулить" }));
    expect(villain.getByRole("button", { name: /^22\. / }).getAttribute("aria-label")).toMatch(/Сырой вес 0/);
    await user.click(villain.getByRole("button", { name: /^KK\. / }));
    await user.clear(villain.getByLabelText("Вес клетки Диапазон соперника"));
    await user.type(villain.getByLabelText("Вес клетки Диапазон соперника"), "1");
    await user.click(villain.getByRole("button", { name: "Записать вес" }));
    expect(villain.getByRole("button", { name: /^KK\. / }).getAttribute("aria-label")).toMatch(/Живых 1 из 6/);
    await user.click(screen.getByRole("button", { name: "Посчитать эквити диапазонов" }));
    await waitFor(() => expect(screen.getByTestId("equity-value").textContent).toContain("0,00"));

    await user.click(hero.getByRole("button", { name: /^72o\. / }));
    expect(hero.getByText("Сырой вес на комбинацию").parentElement?.textContent).toMatch(/0$/);
    await pick(user, "Карты героя", [["A", "пики"], ["A", "червы"]]);
    await user.click(hero.getByRole("button", { name: /^72o\. / }));
    expect(hero.getByText("Сырой вес на комбинацию").parentElement?.textContent).toMatch(/0$/);
    expect(hero.getByText("Эффективный вес").parentElement?.textContent).toMatch(/0$/);
  });
});
