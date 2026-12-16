import { describe, expect, it } from "vitest";
import { isMastered } from "../../src/academy/curriculum.js";
import { runDiagnostic } from "../../src/academy/diagnostic.js";
import {
  gradePractice,
  masteryBlockReason,
  nextPracticeTask,
  nodeEvidenceRows,
  practiceTasks,
  pureChartAction,
  recordTaskSuccess,
} from "../../src/academy/node-practice.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { emptyPlayerModel } from "../../src/persist/types.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

describe("node practice evidence", () => {
  it("gives every node a recognition check and an application check", () => {
    const rows = nodeEvidenceRows(store());
    expect(rows).toHaveLength(9);
    for (const row of rows) {
      expect(row.mastery).toBe("recognition+application");
      expect(row.recognition).not.toMatch(/нет/);
      if (row.nodeId === "foundations-outs") {
        expect(row.application).toBe(masteryBlockReason(row.nodeId));
      } else {
        expect(row.application).not.toMatch(/нет/);
      }
      expect(row.recognition).not.toMatch(/уверен/i);
    }
  });

  it("does not treat a math answer as application", () => {
    const tasks = practiceTasks("foundations-pot-odds", store());
    const knowledge = tasks.find((task) => task.layer === "knowledge")!;
    const application = tasks.find((task) => task.layer === "application")!;
    expect(gradePractice(knowledge, String(knowledge.expectedNumber))).toBe(true);
    expect(knowledge.layer).toBe("knowledge");
    expect(gradePractice(application, "call")).toBe(false);
    expect(gradePractice(application, "fold")).toBe(true);
  });

  it("skips a finished outs check and does not invent an application decision", () => {
    const chart = store();
    let model = emptyPlayerModel();
    const first = nextPracticeTask("foundations-outs", [], chart, [])!;
    expect(first.layer).toBe("knowledge");
    model = recordTaskSuccess(model, first, chart);
    const recognition = nextPracticeTask(
      "foundations-outs",
      model.evidenceByNode["foundations-outs"]!.layers,
      chart,
      model.appliedEvidenceIds ?? [],
    )!;
    expect(recognition.layer).toBe("recognition");
    expect(recognition.id).not.toBe(first.id);
    model = recordTaskSuccess(model, recognition, chart);
    expect(isMastered(model, "foundations-outs")).toBe(false);
    expect(
      nextPracticeTask(
        "foundations-outs",
        model.evidenceByNode["foundations-outs"]!.layers,
        chart,
        model.appliedEvidenceIds ?? [],
      ),
    ).toBeNull();
    expect(practiceTasks("foundations-outs", chart).some((task) => task.layer === "application")).toBe(
      false,
    );
  });

  it("grades chart application from the educational mix and refuses a zero-frequency action", () => {
    const chart = store();
    expect(pureChartAction(chart, "unopened", "UTG", "72o")).toBe("fold");
    expect(pureChartAction(chart, "facing-open", "BB", "72o")).toBe("fold");
    expect(pureChartAction(chart, "facing-3bet", "BTN", "72o")).toBe("fold");
    expect(pureChartAction(chart, "bb-option", "BB", "72o")).toBe("check");
    const task = practiceTasks("cash6-preflop-unopened", chart).find(
      (item) => item.layer === "application",
    )!;
    expect(gradePractice(task, "fold")).toBe(true);
    expect(gradePractice(task, "raise")).toBe(false);
  });

  it("does not invent a chart action when the hand is absent", () => {
    const chart = store();
    expect(pureChartAction(chart, "unopened", "UTG", "54s")).toBeNull();
    const tasks = practiceTasks("cash6-preflop-unopened", new StrategyStore());
    expect(tasks.some((task) => task.layer === "application")).toBe(false);
    expect(tasks.some((task) => task.layer === "recognition")).toBe(true);
  });

  it("keeps self-assessment from writing recognition or application", () => {
    const { model } = runDiagnostic(
      emptyPlayerModel(),
      [
        { nodeId: "cash6-preflop-unopened", correct: true, layer: "recognition" },
        { nodeId: "cash6-preflop-facing-open", correct: true, layer: "application" },
      ],
      { mode: "live" },
    );
    expect(model.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
    expect(model.evidenceByNode["cash6-preflop-facing-open"]).toBeUndefined();
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
  });

  it("does not close a chart node on the single 72o action", () => {
    const chart = store();
    const tasks = practiceTasks("cash6-preflop-bb-option", chart);
    const foldOrCheck = tasks.find((task) => task.id.includes("72o"))!;
    let model = recordTaskSuccess(emptyPlayerModel(), foldOrCheck, chart);
    expect(isMastered(model, "cash6-preflop-bb-option")).toBe(false);
    for (const task of tasks) {
      const answer = task.kind === "number" ? String(task.expectedNumber) : task.expectedChoice!;
      expect(gradePractice(task, answer)).toBe(true);
      model = recordTaskSuccess(model, task, chart);
    }
    expect(isMastered(model, "cash6-preflop-bb-option")).toBe(true);
    expect(isMastered(model, "mtt-bubble")).toBe(false);
  });
});
