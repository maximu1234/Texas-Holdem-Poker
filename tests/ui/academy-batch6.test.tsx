/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { potOdds } from "../../src/math/odds.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { App } from "../../src/ui/App.js";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  setAcademyAdapterForTests(null);
});

describe("Batch 6: копия, проверка среза и стол", () => {
  it("показывает ошибку новой схемы и не пишет модель", async () => {
    const adapter = new MemoryStorageAdapter();
    setAcademyAdapterForTests(adapter);
    render(<AcademyHubScreen />);
    const input = await screen.findByTestId("backup-file");
    const file = new File([JSON.stringify({ schemaVersion: 2 })], "copy.json", {
      type: "application/json",
    });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    fireEvent.change(input);
    expect((await screen.findByTestId("backup-message")).textContent).toMatch(/более новой схемой/);
    expect(await adapter.getPlayerModel()).toBeNull();
    expect(await adapter.listDecisions()).toEqual([]);
  });

  it("неверный и верный ответ проверки не записывают mastery", async () => {
    const adapter = new MemoryStorageAdapter();
    setAcademyAdapterForTests(adapter);
    render(<AcademyHubScreen />);
    expect((await screen.findByTestId("slice-repeat-foundations-outs")).textContent).toMatch(/диапазона соперника/);
    const answer = screen.getByLabelText("Ответ проверки Пот-оддсы и требуемое эквити");
    fireEvent.change(answer, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Сверить Пот-оддсы и требуемое эквити" }));
    const feedback = await screen.findByTestId("slice-feedback-foundations-pot-odds:knowledge");
    expect(feedback.textContent).toContain(String(potOdds(100, 50).requiredEquity));
    fireEvent.change(answer, { target: { value: String(potOdds(100, 50).requiredEquity) } });
    fireEvent.click(screen.getByRole("button", { name: "Сверить Пот-оддсы и требуемое эквити" }));
    expect(screen.getByTestId("slice-feedback-foundations-pot-odds:knowledge").textContent).toMatch(/совпал/);
    expect(await adapter.getPlayerModel()).toBeNull();
    expect(document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered")).toBe("no");
  });

  it("во время проверки открывает стол", async () => {
    setAcademyAdapterForTests(new MemoryStorageAdapter());
    window.location.hash = "#trainer";
    render(<App />);
    expect(await screen.findByTestId("slice-check")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Стол" }).getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Стол" }));
    expect(await screen.findByRole("heading", { name: "Стол" })).toBeTruthy();
  });
});
