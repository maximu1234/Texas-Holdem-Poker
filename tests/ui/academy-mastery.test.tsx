/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isMastered } from "../../src/academy/curriculum.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { ensurePlayerModel } from "../../src/academy/player-model.js";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { potOdds } from "../../src/math/odds.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";

let adapter: MemoryStorageAdapter;

beforeEach(() => {
  adapter = new MemoryStorageAdapter();
  setAcademyAdapterForTests(adapter);
});

afterEach(() => {
  cleanup();
  setAcademyAdapterForTests(null);
});

function openNode(nodeId: string) {
  const row = document.querySelector(`[data-node="${nodeId}"]`);
  fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "Открыть" }));
}

describe("закрытие узла по evidence", () => {
  it("закрывает пот-оддсы после knowledge, recognition и application и сохраняет это", async () => {
    render(<AcademyHubScreen />);
    await screen.findByRole("heading", { name: "Curriculum" });
    openNode("foundations-pot-odds");

    fireEvent.change(screen.getByLabelText("Ответ задания"), {
      target: { value: String(potOdds(100, 50).requiredEquity) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Проверить задание" }));
    await screen.findByText(/записан слой knowledge/);
    expect(
      document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered"),
    ).toBe("no");

    fireEvent.click(screen.getByRole("radio", { name: "Сравнить оценку эквити с ценой колла" }));
    fireEvent.click(screen.getByRole("button", { name: "Проверить задание" }));
    await screen.findByText(/записан слой recognition/);
    expect(isMastered(ensurePlayerModel(await adapter.getPlayerModel()), "foundations-pot-odds")).toBe(
      false,
    );

    fireEvent.click(screen.getByRole("radio", { name: "Фолд" }));
    fireEvent.click(screen.getByRole("button", { name: "Проверить задание" }));
    await screen.findByText(/Узел закрыт/);
    await waitFor(() => {
      expect(
        document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered"),
      ).toBe("yes");
    });

    const saved = ensurePlayerModel(await adapter.getPlayerModel());
    expect(saved.evidenceByNode["foundations-pot-odds"]?.layers).toEqual([
      "knowledge",
      "recognition",
      "application",
    ]);
    expect(buildNextStudyPlan(saved).items.some((item) => item.nodeId === "foundations-pot-odds")).toBe(
      false,
    );
    expect(buildNextStudyPlan(saved).items.some((item) => item.nodeId === "foundations-outs")).toBe(
      false,
    );
    expect(buildNextStudyPlan(saved).items.some((item) => item.nodeId === "cash6-preflop-unopened")).toBe(
      true,
    );

    cleanup();
    render(<AcademyHubScreen />);
    await screen.findByRole("heading", { name: "Curriculum" });
    await waitFor(() => {
      expect(
        document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered"),
      ).toBe("yes");
    });
    openNode("foundations-pot-odds");
    expect(screen.getByTestId("node-practice").textContent).toMatch(/Узел закрыт/);
    expect(screen.queryByRole("button", { name: "Проверить задание" })).toBeNull();
  });

  it("самооценка не закрывает узел и не пишет application", async () => {
    render(<AcademyHubScreen />);
    await screen.findByRole("button", { name: "Сдать диагностику" });
    for (const label of [
      "Знаете формулу пот-оддсов?",
      "Узнаёте unopened RFI за столом?",
      "Уверенно играете BB vs open?",
    ]) {
      fireEvent.click(within(screen.getByRole("group", { name: label })).getByRole("radio", { name: "Да" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Сдать диагностику" }));
    await screen.findByText(/не записаны/);
    const model = ensurePlayerModel(await adapter.getPlayerModel());
    expect(model.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
    expect(model.evidenceByNode["cash6-preflop-facing-open"]).toBeUndefined();
    expect(isMastered(model, "cash6-preflop-facing-open")).toBe(false);
    expect(
      document.querySelector('[data-node="cash6-preflop-facing-open"]')?.getAttribute("data-mastered"),
    ).toBe("no");
  });
});
