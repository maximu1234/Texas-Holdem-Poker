/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { explainSliceMiss } from "../../src/academy/slice-check.js";
import { practiceTasks } from "../../src/academy/node-practice.js";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";
import { bootstrapAcademy } from "../../src/academy/bootstrap.js";

afterEach(() => {
  cleanup();
  setAcademyAdapterForTests(null);
});

describe("обратная связь на экране", () => {
  it("объясняет неверный ответ так же, как срез, и показывает строку чарта", async () => {
    setAcademyAdapterForTests(new MemoryStorageAdapter());
    render(<AcademyHubScreen />);
    const task = practiceTasks("foundations-pot-odds", bootstrapAcademy().store).find(
      (item) => item.id === "foundations-pot-odds:knowledge",
    )!;
    fireEvent.click(await screen.findByRole("button", { name: "Перейти к упражнению" }));
    const answer = await screen.findByLabelText("Ответ задания");
    fireEvent.change(answer, { target: { value: "0.33" } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить задание" }));
    const feedback = await screen.findByTestId("practice-feedback");
    expect(feedback.textContent).toBe(explainSliceMiss(task));
    expect(screen.getByTestId("node-progress-foundations-pot-odds").textContent).toMatch(/Проверок сдано 0 из 3/);
    expect(screen.getByTestId("node-progress-foundations-pot-odds").textContent).toMatch(/ещё не получены/);
    const rows = screen.getAllByTestId("chart-row-UTG-AKo");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => /фолд, рейз/.test(row.textContent ?? "") && !/0\.\d+/.test(row.textContent ?? ""))).toBe(
      true,
    );
    expect(screen.getByTestId("misconceptions").textContent).toMatch(/Ошибка в проверке знания/);
    expect(screen.getByTestId("misconceptions").textContent).not.toMatch(/practice-miss/);
    expect(document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered")).toBe(
      "no",
    );
  });
});
