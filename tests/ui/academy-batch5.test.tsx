/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/ui/App.js";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";
import { EvCalculator } from "../../src/ui/calculators/EvCalculator.js";
import { OutsCalculator } from "../../src/ui/calculators/OutsCalculator.js";
import { recordTableHeroDecision, setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { parseCards } from "../../src/domain/card.js";
import { potOdds } from "../../src/math/odds.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { formatShare } from "../../src/ui/format.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { unopenedUtgAa } from "../academy/fixtures.js";

const FOLD = {
  type: "fold" as const,
  toChips: null,
  amountAdded: null,
  unit: "chips" as const,
  allIn: false,
};

afterEach(() => {
  cleanup();
  window.location.hash = "";
  setAcademyAdapterForTests(null);
});

describe("Batch 5: путь, архив и калькулятор", () => {
  it("показывает путь без решения и не закрывает аутсы", async () => {
    setAcademyAdapterForTests(new MemoryStorageAdapter());
    render(<AcademyHubScreen />);
    expect((await screen.findByTestId("path-no-decision")).textContent).toMatch(/нет/);
    expect(screen.getByTestId("path-task").textContent).toMatch(/Пот-оддсы/);
    expect(screen.getByTestId("path-open-foundations-outs").textContent).toMatch(/диапазона соперника/);
    expect(document.querySelector('[data-node="foundations-outs"]')?.getAttribute("data-mastered")).toBe("no");
  });

  it("после верного ответа показывает следующий шаг и не пишет mastery", async () => {
    const adapter = new MemoryStorageAdapter();
    setAcademyAdapterForTests(adapter);
    render(<AcademyHubScreen />);
    const before = (await screen.findByTestId("path-exercise")).textContent ?? "";
    const answer = await screen.findByLabelText("Ответ пот-оддсы");
    fireEvent.change(answer, { target: { value: String(potOdds(100, 50).requiredEquity) } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));
    await waitFor(() => expect(screen.getByTestId("path-exercise").textContent).not.toBe(before));
    const model = await adapter.getPlayerModel();
    const practice = model?.appliedEvidenceIds?.filter((id) => id.startsWith("practice:foundations-pot-odds")) ?? [];
    expect(practice).toHaveLength(1);
    expect(document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered")).toBe("no");
  });

  it("переключает сохранённые кадры и оставляет оценку на кадре решения", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const early = unopenedUtgAa();
    const later = {
      ...early,
      frame: early.frame + 2,
      street: "flop" as const,
      board: parseCards("9h 8d 3c"),
      pot: 20,
      toCall: 0,
      actions: [
        {
          seat: 4,
          street: "preflop" as const,
          action: { seat: 4, type: "call" as const },
          checkWasAvailable: false,
        },
      ],
    };
    const bridge = { format: "6max-cash" as const, store, adapter };
    await recordTableHeroDecision(
      { observation: early, heroAction: FOLD, handKey: "hand-batch5", seatCount: 6 },
      bridge,
    );
    await recordTableHeroDecision(
      {
        observation: later,
        heroAction: { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
        handKey: "hand-batch5",
        seatCount: 6,
      },
      bridge,
    );
    setAcademyAdapterForTests(adapter);
    render(<AcademyHubScreen />);
    expect((await screen.findByTestId("path-decision")).textContent).toMatch(/check/);
    const report = (await screen.findByTestId("review-report")).textContent ?? "";
    expect(report).not.toContain("9h");
    expect(screen.getByTestId("archive-view").textContent).toMatch(/Флоп/);
    fireEvent.click(screen.getByRole("button", { name: `Кадр ${early.frame}` }));
    expect(screen.getByTestId("archive-view").textContent).toMatch(/Префлоп/);
    expect(screen.getByTestId("archive-view").textContent).toMatch(/соседний/);
    expect(screen.getByTestId("review-report").textContent).toBe(report);
    expect(screen.getByRole("button", { name: `Кадр ${later.frame} · оценка` }).getAttribute("data-graded")).toBe(
      "yes",
    );
  });

  it("открывает калькулятор с примером, даёт изменить числа и не пишет mastery", async () => {
    const adapter = new MemoryStorageAdapter();
    setAcademyAdapterForTests(adapter);
    window.location.hash = "#trainer";
    render(<App />);
    const answer = await screen.findByLabelText("Ответ пот-оддсы");
    fireEvent.change(answer, { target: { value: "0.2" } });
    const before = await adapter.getPlayerModel();
    fireEvent.click(screen.getByRole("link", { name: "Калькулятор пот-оддсов с этим примером" }));
    const pot = await screen.findByLabelText("Банк после ставки, до нашего колла");
    const call = screen.getByLabelText("Сумма нашего колла");
    expect((pot as HTMLInputElement).value).toBe("100");
    expect((call as HTMLInputElement).value).toBe("50");
    fireEvent.change(call, { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Посчитать пот-оддсы" }));
    expect(screen.getByTestId("required-equity").textContent).toContain(formatShare(potOdds(100, 25).requiredEquity));
    expect(await adapter.getPlayerModel()).toEqual(before);
    expect(await adapter.listDecisions()).toEqual([]);
    fireEvent.click(screen.getByRole("link", { name: "Academy" }));
    expect((screen.getByLabelText("Ответ пот-оддсы") as HTMLInputElement).value).toBe("0.2");
    expect(document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered")).toBe("no");
  });

  it("подставляет карты аутсов и эквити EV из того же примера", async () => {
    window.location.hash = "#outs?hole=As%20Ks&board=Qs%20Js%202c";
    render(<OutsCalculator />);
    expect(await screen.findByLabelText("убрать A♠")).toBeTruthy();
    expect(screen.getByLabelText("убрать K♠")).toBeTruthy();
    expect(screen.getByLabelText("убрать Q♠")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("убрать K♠"));
    expect(screen.getByText(/Карман: нужно минимум 2/)).toBeTruthy();

    cleanup();
    window.location.hash = "#ev?pot=100&call=50&equity=40";
    render(<EvCalculator />);
    expect((await screen.findByLabelText("Банк до нашего колла") as HTMLInputElement).value).toBe("100");
    expect((screen.getByLabelText("Сумма колла") as HTMLInputElement).value).toBe("50");
    expect((screen.getByLabelText("Эквити, %") as HTMLInputElement).value).toBe("40");
    fireEvent.change(screen.getByLabelText("Эквити, %"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Посчитать EV" }));
    await waitFor(() => expect(screen.getByTestId("ev-value").textContent).not.toBe(""));
  });
});
