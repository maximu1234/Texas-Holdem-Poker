/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";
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
    expect(failEl.textContent ?? "").toMatch(/Fail|Неверно/);

    cleanup();
    render(<AcademyHubScreen />);
    await waitFor(() => screen.getByLabelText("Ответ пот-оддсы"));
    const expected = String(potOdds(100, 50).requiredEquity);
    fireEvent.change(screen.getByLabelText("Ответ пот-оддсы"), { target: { value: expected } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));
    const okEl = await screen.findByTestId("pot-feedback");
    expect(okEl.textContent ?? "").toMatch(/OK|Верно/);
  });

  it("diagnostic without answers does not proceed", async () => {
    render(<AcademyHubScreen />);
    await waitFor(() => screen.getByRole("button", { name: "Сдать диагностику" }));
    fireEvent.click(screen.getByRole("button", { name: "Сдать диагностику" }));
    expect((await screen.findByText(/Ответьте хотя бы/)).textContent).toMatch(/Ответьте/);
  });

  it("shows an empty postflop library, blocked leaks, and an ICM result", async () => {
    render(<AcademyHubScreen />);
    expect((await screen.findByTestId("postflop-coverage")).textContent).toMatch(/OD-1/);
    expect(screen.getByTestId("leak-gate").textContent).toMatch(/od-5-unresolved/);
    expect(screen.getByTestId("transfer-status").textContent).toMatch(/unavailable/);
    fireEvent.click(screen.getByRole("button", { name: "Посчитать ICM" }));
    expect((await screen.findByTestId("icm-result")).textContent).toMatch(/malmuth-harville-exact/);
    expect(screen.getByTestId("icm-result").textContent).toMatch(/85\.00/);
  });
});
