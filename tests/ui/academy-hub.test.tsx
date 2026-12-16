/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";
import { nodeKnowledge } from "../../src/academy/node-knowledge.js";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { potOdds } from "../../src/math/odds.js";

describe("AcademyHubScreen drills / diagnostic", () => {
  beforeEach(() => {
    setAcademyAdapterForTests(new MemoryStorageAdapter());
  });

  afterEach(() => {
    cleanup();
  });

  it("wrong pot-odds answer fails; correct answer succeeds", async () => {
    render(<AcademyHubScreen />);
    await waitFor(() => screen.getByLabelText("Ответ пот-оддсы"));

    fireEvent.change(screen.getByLabelText("Ответ пот-оддсы"), { target: { value: "0.99" } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));
    const failEl = await screen.findByTestId("pot-feedback");
    expect(failEl.textContent ?? "").toMatch(/0\.3333333333333333/);
    expect(failEl.textContent ?? "").toMatch(/доля от 0 до 1/);

    cleanup();
    render(<AcademyHubScreen />);
    await waitFor(() => screen.getByLabelText("Ответ пот-оддсы"));
    const expected = String(potOdds(100, 50).requiredEquity);
    fireEvent.change(screen.getByLabelText("Ответ пот-оддсы"), { target: { value: expected } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));
    const okEl = await screen.findByTestId("pot-feedback");
    expect(okEl.textContent ?? "").toMatch(/Записан слой knowledge/);
  });

  it("diagnostic without answers does not proceed", async () => {
    render(<AcademyHubScreen />);
    await waitFor(() => screen.getByRole("button", { name: "Сдать диагностику" }));
    fireEvent.click(screen.getByRole("button", { name: "Сдать диагностику" }));
    expect((await screen.findByText(/Ответьте хотя бы/)).textContent).toMatch(/Ответьте/);
  });

  it("shows an empty postflop library, blocked leaks, and an ICM result", async () => {
    render(<AcademyHubScreen />);
    expect((await screen.findByTestId("postflop-coverage")).textContent).toMatch(/Библиотека постфлопа пуста/);
    expect(screen.getByTestId("postflop-coverage").textContent).not.toMatch(/OD-1/);
    expect(screen.getByTestId("leak-gate").textContent).toMatch(/кластеры утечек не заданы/);
    expect(screen.getByTestId("transfer-status").textContent).toMatch(/недоступен/);
    expect(screen.getByTestId("transfer-status").textContent).not.toMatch(/od-12|od-11/);
    fireEvent.click(screen.getByRole("button", { name: "Посчитать ICM" }));
    expect((await screen.findByTestId("icm-result")).textContent).toMatch(/malmuth-harville-exact/);
    expect(screen.getByTestId("icm-result").textContent).toMatch(/85\.00/);
  });

  it("показывает объяснение узла и не закрывает его сборкой диапазона", async () => {
    render(<AcademyHubScreen />);
    await waitFor(() => screen.getByRole("button", { name: "Собрать диапазон" }));
    const outs = document.querySelector('[data-node="foundations-outs"] button');
    expect(outs).toBeTruthy();
    fireEvent.click(outs!);
    expect(screen.getByTestId("node-knowledge").textContent).toBe(
      nodeKnowledge("foundations-outs"),
    );
    expect(screen.getByTestId("node-knowledge").textContent).toMatch(/не ставит application/);

    fireEvent.click(screen.getByLabelText("Класс AA"));
    fireEvent.click(screen.getByLabelText("Класс 72o"));
    fireEvent.click(screen.getByRole("button", { name: "Собрать диапазон" }));
    expect((await screen.findByTestId("range-feedback")).textContent).toMatch(
      /Recognition и application не поставлены/,
    );
    expect(document.querySelector('[data-node="cash6-preflop-bb-option"]')?.getAttribute("data-mastered")).toBe(
      "no",
    );

    fireEvent.click(screen.getByLabelText("Класс 72o"));
    fireEvent.click(screen.getByRole("button", { name: "Собрать диапазон" }));
    expect(screen.getByTestId("range-feedback").textContent).toMatch(/не совпал/);
  });
});
