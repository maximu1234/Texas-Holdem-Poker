/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { App } from "../../src/ui/App.js";

afterEach(() => {
  cleanup();
  setAcademyAdapterForTests(null);
  window.location.hash = "";
});

describe("справочник", () => {
  it("открывается отдельно от профиля и не закрывает стол", async () => {
    const adapter = new MemoryStorageAdapter();
    setAcademyAdapterForTests(adapter);
    window.location.hash = "#reference";
    render(<App />);
    expect((await screen.findByTestId("hand-royal-flush")).textContent).toMatch(/Роял-флеш/);
    expect(screen.getByTestId("hand-high-card").textContent).toMatch(/Старшая карта/);
    expect(screen.getByTestId("reference").textContent).toMatch(/Пот-оддсы/);
    expect(screen.getByTestId("reference").textContent).toMatch(/нет диапазона соперника/);
    expect(await adapter.getPlayerModel()).toBeNull();
    expect(screen.getByRole("link", { name: "Стол" }).getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Стол" }));
    expect(await screen.findByRole("heading", { name: "Стол" })).toBeTruthy();
  });
});
