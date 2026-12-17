/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { PlayerAction } from "../../src/engine/hand.js";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { BotTableScreen, setBotTableHooksForTests } from "../../src/ui/table/BotTableScreen.js";
import { TableScreen } from "../../src/ui/table/TableScreen.js";
import {
  deckFor,
  holes,
  riggedRandom,
  scriptedBots,
  seatsWithHero,
} from "../academy/chart-table-reach.js";

afterEach(() => {
  cleanup();
  setAcademyAdapterForTests(null);
  setBotTableHooksForTests(null);
});

function arm(hero: number, patch: Partial<Record<number, [string, string]>>, script: readonly PlayerAction[]) {
  setBotTableHooksForTests({
    createDeckRandom: () => riggedRandom(deckFor(holes(patch))),
    decideFn: scriptedBots(script, hero),
    seats: seatsWithHero(hero),
    buttonId: 0,
    botPauseMs: 0,
  });
}

describe("строка чарта за столом", () => {
  it(
    "на 6-max не показывает разбор до хода и показывает его после",
    async () => {
      setAcademyAdapterForTests(new MemoryStorageAdapter());
      const user = userEvent.setup({ delay: null });
      render(<BotTableScreen />);
      await user.click(screen.getByRole("button", { name: "Начать" }));
      const fold = await screen.findByRole("button", { name: "Фолд" }, { timeout: 15000 });
      expect(screen.queryByTestId("table-chart-review")).toBeNull();
      expect(screen.queryByText(/Модель предлагает/)).toBeNull();
      await user.click(fold);
      const review = await screen.findByTestId("table-chart-review");
      expect(review.textContent).toMatch(/поддерживается|строке учебного чарта/);
      expect(review.textContent).not.toMatch(/0\.\d+/);
      expect(review.textContent).not.toMatch(/\bGTO\b/);
    },
    20000,
  );

  async function actOnFreshTable(
    user: ReturnType<typeof userEvent.setup>,
    button: RegExp | string,
  ) {
    setAcademyAdapterForTests(new MemoryStorageAdapter());
    render(<BotTableScreen />);
    await user.click(screen.getByRole("button", { name: "Начать" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Режим тренера" }), "immediate");
    expect(screen.queryByTestId("table-chart-review")).toBeNull();
    expect(screen.queryByText(/Модель предлагает/)).toBeNull();
    await user.click(await screen.findByRole("button", { name: button }));
    const review = await screen.findByTestId("table-chart-review");
    expect(screen.queryByText(/Модель предлагает/)).toBeNull();
    expect(review.textContent).not.toMatch(/\bGTO\b/);
    expect(review.textContent).not.toMatch(/0\.\d+/);
    return review;
  }

  it("unopened на столе: строки нет до рейза, после рейза AA входит в строку", async () => {
    arm(3, { 3: ["As", "Ah"] }, [
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 0, type: "fold" },
      { seat: 1, type: "fold" },
      { seat: 2, type: "fold" },
    ]);
    const user = userEvent.setup({ delay: null });
    const review = await actOnFreshTable(user, /^Рейз /);
    expect(review.textContent).toContain("unopened");
    expect(review.textContent).toContain("UTG, AA");
    expect(review.textContent).toContain("входит в строку учебного чарта");
    expect(review.textContent).toContain("mixed-ok");
  });

  it("facing-open на столе: колл AKs показывается после хода", async () => {
    arm(2, { 2: ["As", "Ks"] }, [
      { seat: 3, type: "raise", to: 6 },
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 0, type: "fold" },
      { seat: 1, type: "fold" },
    ]);
    const user = userEvent.setup({ delay: null });
    const review = await actOnFreshTable(user, /^Колл /);
    expect(review.textContent).toContain("facing-open");
    expect(review.textContent).toContain("BB, AKs");
    expect(review.textContent).toContain("mixed-ok");
  });

  it("facing-3bet на столе: до ответа на 3bet его строки нет, колл оценивается после", async () => {
    arm(0, { 0: ["As", "Ah"] }, [
      { seat: 3, type: "fold" },
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 1, type: "fold" },
      { seat: 2, type: "raise", to: 18 },
      { seat: 2, type: "check" },
    ]);
    const user = userEvent.setup({ delay: null });
    setAcademyAdapterForTests(new MemoryStorageAdapter());
    render(<BotTableScreen />);
    await user.click(screen.getByRole("button", { name: "Начать" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Режим тренера" }), "immediate");
    expect(screen.queryByTestId("table-chart-review")).toBeNull();
    expect(screen.queryByText(/Модель предлагает/)).toBeNull();
    await user.click(await screen.findByRole("button", { name: /^Рейз / }));
    const opened = await screen.findByTestId("table-chart-review");
    expect(opened.textContent).toContain("unopened");
    expect(opened.textContent).not.toContain("facing-3bet");
    expect(screen.queryByText(/Модель предлагает/)).toBeNull();
    await user.click(await screen.findByRole("button", { name: /^Колл / }));
    const review = await screen.findByTestId("table-chart-review");
    expect(review.textContent).toContain("facing-3bet");
    expect(review.textContent).toContain("BTN, AA");
    expect(review.textContent).toContain("mixed-ok");
    expect(screen.queryByText(/Модель предлагает/)).toBeNull();
    expect(review.textContent).not.toMatch(/\bGTO\b/);
  });

  it("BB option на столе: бет AA соответствует рейзу, чек 72o входит в строку, бет 72o нет", async () => {
    const user = userEvent.setup({ delay: null });
    const limp: PlayerAction[] = [
      { seat: 3, type: "call" },
      { seat: 4, type: "fold" },
      { seat: 5, type: "fold" },
      { seat: 0, type: "fold" },
      { seat: 1, type: "fold" },
      { seat: 3, type: "fold" },
    ];
    arm(2, { 2: ["As", "Ah"] }, limp);
    const aces = await actOnFreshTable(user, "50%");
    expect(aces.textContent).toContain("bb-option");
    expect(aces.textContent).toContain("BB, AA");
    expect(aces.textContent).toContain("сопоставлен с «рейз»");
    expect(aces.textContent).toContain("mixed-ok");
    cleanup();

    arm(2, { 2: ["7c", "2d"] }, limp.slice(0, 5));
    const checked = await actOnFreshTable(user, "Чек");
    expect(checked.textContent).toContain("BB, 72o");
    expect(checked.textContent).toContain("Ход «чек» входит в строку учебного чарта: чек.");
    expect(checked.textContent).toContain("mixed-ok");
    expect(checked.textContent).not.toContain("сопоставлен");
    cleanup();

    arm(2, { 2: ["7c", "2d"] }, limp);
    const missed = await actOnFreshTable(user, "50%");
    expect(missed.textContent).toContain("BB, 72o");
    expect(missed.textContent).toContain("нет в строке");
    expect(missed.textContent).toContain("ungraded");
    expect(missed.textContent).not.toContain("mixed-ok");
  });

  it("ручной heads-up стол не показывает строку чарта", () => {
    setAcademyAdapterForTests(new MemoryStorageAdapter());
    render(<TableScreen />);
    expect(screen.queryByTestId("table-chart-review")).toBeNull();
    expect(screen.getByRole("heading", { name: "Стол" })).toBeTruthy();
  });
});