/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearProcessedDecisionKeys } from "../../src/academy/learning-loop.js";
import {
  setAcademyAdapterForTests,
} from "../../src/academy/table-bridge.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import type { DecisionRecord } from "../../src/strategy/types.js";
import { ACADEMY_DECISION_NOT_SAVED_RU } from "../../src/academy/table-bridge.js";
import { BotSession } from "../../src/ui/table/bot-session.js";
import { BotTableScreen } from "../../src/ui/table/BotTableScreen.js";
import { HeadsUpTable } from "../../src/ui/table/session.js";
import { TableScreen } from "../../src/ui/table/TableScreen.js";

let adapter: MemoryStorageAdapter;

beforeEach(() => {
  clearProcessedDecisionKeys();
  adapter = new MemoryStorageAdapter();
  setAcademyAdapterForTests(adapter);
});

afterEach(() => {
  cleanup();
  setAcademyAdapterForTests(null);
  window.location.hash = "";
});

describe("стол → Academy persistence", () => {
  it("две разные HU-раздачи с фолдом сохраняют два DecisionRecord", async () => {
    const user = userEvent.setup();

    const first = render(<TableScreen random={seededRandomSource(11)} />);
    await user.click(screen.getByRole("button", { name: "Фолд" }));
    await waitFor(async () => {
      expect(await adapter.listDecisions()).toHaveLength(1);
    });
    expect(screen.getByTestId("academy-save-note").textContent).toMatch(/hu-cash-preflop-shelf1/);
    first.unmount();

    render(<TableScreen random={seededRandomSource(29)} />);
    await user.click(screen.getByRole("button", { name: "Фолд" }));
    await waitFor(async () => {
      expect(await adapter.listDecisions()).toHaveLength(2);
    });

    const decisions = await adapter.listDecisions();
    expect(new Set(decisions.map((record) => record.id)).size).toBe(2);
    expect(decisions.every((record) => record.source === "table")).toBe(true);
  });

  it("две сессии BotTableScreen сохраняют отдельные решения героя", async () => {
    const user = userEvent.setup();

    async function foldHeadsUp() {
      await user.selectOptions(screen.getByDisplayValue("Учебный"), "heads-up");
      await user.click(screen.getByRole("button", { name: "Начать" }));
      await user.click(await screen.findByRole("button", { name: "Фолд" }));
    }

    const first = render(<BotTableScreen />);
    await foldHeadsUp();
    await waitFor(async () => {
      expect(await adapter.listDecisions()).toHaveLength(1);
    });
    expect(screen.getByTestId("academy-save-note").textContent).toMatch(/hu-cash-preflop-shelf1/);
    expect(document.querySelector("[data-trainer-recommendation]")).toBeNull();
    first.unmount();

    render(<BotTableScreen />);
    await foldHeadsUp();
    await waitFor(async () => {
      expect(await adapter.listDecisions()).toHaveLength(2);
    });

    const decisions = await adapter.listDecisions();
    expect(new Set(decisions.map((record) => record.id)).size).toBe(2);
    expect(decisions.every((record) => record.source === "table")).toBe(true);
  });

  it("ошибка записи не останавливает фолд и сообщает, что Academy не сохранила решение", async () => {
    const user = userEvent.setup();
    const failing = new QuotaStorage();
    setAcademyAdapterForTests(failing);
    render(<TableScreen random={seededRandomSource(11)} />);
    await user.click(screen.getByRole("button", { name: "Фолд" }));
    expect((await screen.findByTestId("academy-save-note")).textContent).toBe(
      ACADEMY_DECISION_NOT_SAVED_RU,
    );
    expect(screen.queryByRole("button", { name: "Фолд" })).toBeNull();
    expect(await failing.listDecisions()).toHaveLength(0);
  });

  it("ошибка записи на бот-столе не останавливает фолд и не пишет DecisionRecord", async () => {
    const user = userEvent.setup();
    const failing = new QuotaStorage();
    setAcademyAdapterForTests(failing);
    render(<BotTableScreen />);
    await user.selectOptions(screen.getByDisplayValue("Учебный"), "heads-up");
    await user.click(screen.getByRole("button", { name: "Начать" }));
    await user.click(await screen.findByRole("button", { name: "Фолд" }));
    expect((await screen.findByTestId("academy-save-note")).textContent).toBe(
      ACADEMY_DECISION_NOT_SAVED_RU,
    );
    await waitFor(() => {
      expect(screen.getByTestId("bot-sync").getAttribute("data-status")).toBe("between");
    });
    expect(await failing.listDecisions()).toHaveLength(0);
  });

  it("HeadsUpTable всегда отдаёт PlayerObservation, не null", () => {
    const table = new HeadsUpTable(seededRandomSource(4));
    const observation = table.observationForTrainer();
    expect(observation.kind).toBe("player-observation");
  });

  it("без наблюдения BotTableScreen не пишет DecisionRecord и всё равно делает ход", async () => {
    const user = userEvent.setup();
    const original = BotSession.prototype.observationForTrainer;
    BotSession.prototype.observationForTrainer = () => null;
    try {
      render(<BotTableScreen />);
      await user.selectOptions(screen.getByDisplayValue("Учебный"), "heads-up");
      await user.click(screen.getByRole("button", { name: "Начать" }));
      await user.click(await screen.findByRole("button", { name: "Фолд" }));
      await waitFor(() => {
        expect(screen.getByTestId("bot-sync").getAttribute("data-status")).toBe("between");
      });
      expect(await adapter.listDecisions()).toHaveLength(0);
    } finally {
      BotSession.prototype.observationForTrainer = original;
    }
  });
});

class QuotaStorage extends MemoryStorageAdapter {
  override async appendDecision(_record: DecisionRecord): Promise<void> {
    throw new Error("localStorage quota");
  }
}
