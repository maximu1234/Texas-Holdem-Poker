/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearProcessedDecisionKeys } from "../../src/academy/learning-loop.js";
import { isMastered } from "../../src/academy/curriculum.js";
import { createOutsDrill } from "../../src/academy/drills.js";
import { createSrsItem, upsertSrs } from "../../src/academy/srs.js";
import { ensurePlayerModel } from "../../src/academy/player-model.js";
import { setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { parseCards } from "../../src/domain/card.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { potOdds } from "../../src/math/odds.js";
import { callEv } from "../../src/math/odds.js";
import { potEquity } from "../../src/math/validate.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { AcademyHubScreen } from "../../src/ui/academy/AcademyHubScreen.js";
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
});

function answerYes(label: string) {
  fireEvent.click(
    within(screen.getByRole("group", { name: label })).getByRole("radio", { name: "Да" }),
  );
}

describe("полный учебный цикл", () => {
  it("ведёт решение со стола в разбор, упражнение и SRS без ложного mastery", async () => {
    render(<TableScreen random={seededRandomSource(11)} />);
    fireEvent.click(screen.getByRole("button", { name: "Фолд" }));
    await waitFor(async () => {
      expect(await adapter.listDecisions()).toHaveLength(1);
    });

    const archive = (await adapter.listArchives())[0]!;
    const record = (await adapter.listDecisions())[0]!;
    expect(archive.decisionSnapshotIds).toContain(record.snapshotRef);
    expect(archive.showdownSummary).toBeUndefined();
    const snapshot = await adapter.getSnapshot(record.snapshotRef);
    expect(snapshot!.observation.kind).toBe("player-observation");
    expect(JSON.stringify(snapshot)).not.toMatch(/showdown-view/);
    expect(snapshot!.observation.board).toEqual(archive.frames[0]!.observation.board);

    const dueAt = new Date(Date.now() - 3 * 86400000);
    await adapter.savePlayerModel(
      upsertSrs(ensurePlayerModel(await adapter.getPlayerModel()), createSrsItem({
        id: "srs-foundations-pot-odds",
        nodeId: "foundations-pot-odds",
        skillLayer: "knowledge",
        now: dueAt,
      })),
    );

    cleanup();
    render(<AcademyHubScreen />);
    await screen.findByTestId("decision-list");
    fireEvent.click(screen.getByRole("button", { name: /fold · ungraded/ }));
    const report = await screen.findByTestId("review-report");
    expect(report.textContent ?? "").toMatch(/Format mismatch/);
    expect(report.textContent ?? "").toMatch(/Причина ungraded/);
    expect(report.textContent ?? "").toMatch(/Подходящий baseline отсутствует/);
    expect(report.textContent ?? "").toMatch(/EV loss недоступен/);
    expect(report.textContent ?? "").not.toMatch(/\bGTO\b/i);
    expect(report.textContent ?? "").not.toMatch(/showdown/);

    answerYes("Знаете формулу пот-оддсов?");
    answerYes("Узнаёте unopened RFI за столом?");
    answerYes("Уверенно играете BB vs open?");
    fireEvent.click(screen.getByRole("button", { name: "Сдать диагностику" }));
    await screen.findByText(/не записаны/);
    expect(
      document.querySelector('[data-node="cash6-preflop-unopened"]')?.getAttribute("data-mastered"),
    ).toBe("no");
    expect(
      document.querySelector('[data-node="cash6-preflop-facing-open"]')?.getAttribute("data-mastered"),
    ).toBe("no");
    const afterDiag = ensurePlayerModel(await adapter.getPlayerModel());
    expect(afterDiag.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
    expect(afterDiag.evidenceByNode["cash6-preflop-facing-open"]).toBeUndefined();

    fireEvent.change(screen.getByLabelText("Ответ пот-оддсы"), {
      target: { value: String(potOdds(100, 50).requiredEquity) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));
    await screen.findByText(/Записан слой knowledge/);

    const hole = parseCards("As Ks");
    const outs = createOutsDrill([hole[0]!, hole[1]!], parseCards("Qs Js 2c"));
    fireEvent.change(screen.getByLabelText("Ответ аутсы"), { target: { value: String(outs.expected) } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить аутсы" }));
    await screen.findByTestId("outs-feedback");

    const call = callEv(potEquity(0.4), 100, 50);
    fireEvent.change(screen.getByLabelText("Ответ EV колла"), { target: { value: String(call.ev) } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить EV колла" }));
    await screen.findByTestId("call-feedback");

    expect(
      document.querySelector('[data-node="foundations-pot-odds"]')?.getAttribute("data-mastered"),
    ).toBe("no");
    expect(
      document.querySelector('[data-node="foundations-outs"]')?.getAttribute("data-mastered"),
    ).toBe("no");
    expect(document.querySelector('[data-node="foundations-outs"]')?.textContent).toMatch(/knowledge/);
    expect(isMastered(ensurePlayerModel(await adapter.getPlayerModel()), "foundations-pot-odds")).toBe(
      false,
    );

    const planRow = screen
      .getAllByRole("button", { name: "Упражнение" })
      .map((button) => button.closest("li"))
      .find((row) => row?.textContent?.includes("Пот-оддсы"));
    fireEvent.click(within(planRow!).getByRole("button", { name: "Упражнение" }));
    expect(screen.getByTestId("study-drill").textContent).toMatch(/Следующее: recognition/);

    fireEvent.click(screen.getByRole("button", { name: /Карточка Пот-оддсы/ }));
    const card = screen.getByRole("button", { name: "Сдать карточку" }).parentElement!;
    fireEvent.click(
      within(card).getByRole("radio", { name: "Сравнить оценку эквити с ценой колла" }),
    );
    fireEvent.click(within(card).getByRole("button", { name: "Сдать карточку" }));
    const srs = await screen.findByTestId("srs-feedback");
    expect(srs.textContent ?? "").toMatch(/Следующее повторение/);
    await waitFor(async () => {
      const model = ensurePlayerModel(await adapter.getPlayerModel());
      const item = model.srs?.find((entry) => entry.id === "srs-foundations-pot-odds");
      expect(item?.lastResult).toBe("pass");
      expect(new Date(item!.dueAt).getTime()).toBeGreaterThan(Date.now());
      expect(model.evidenceByNode["foundations-pot-odds"]?.layers).toEqual([
        "knowledge",
        "recognition",
      ]);
      expect(model.evidenceByNode["foundations-pot-odds"]?.layers).not.toContain("application");
      expect(isMastered(model, "foundations-pot-odds")).toBe(false);
    });
    expect(screen.getByTestId("srs-schedule").textContent).toMatch(/Сейчас сдавать нечего/);
  });
});