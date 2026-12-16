import { describe, expect, it } from "vitest";
import { runDiagnostic } from "../../src/academy/diagnostic.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { gradePractice, practiceTasks, publishedRowsForTask, recordTaskSuccess } from "../../src/academy/node-practice.js";
import { misconceptionLabel, nodeStatusRu } from "../../src/academy/progress-copy.js";
import { createSrsItem, upsertSrs } from "../../src/academy/srs.js";
import { explainSliceMiss, gradeSliceAnswer } from "../../src/academy/slice-check.js";
import { isMastered } from "../../src/academy/curriculum.js";
import { applyLayerEvidence } from "../../src/academy/player-model.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

describe("обратная связь и маршрут", () => {
  it("даёт одно и то же объяснение ошибки и не меняет допуск пот-оддсов", () => {
    const chart = store();
    const task = practiceTasks("foundations-pot-odds", chart).find((item) => item.kind === "number")!;
    expect(task.tolerance).toBe(1e-9);
    expect(gradePractice(task, "0.33")).toBe(false);
    expect(gradePractice(task, "33.33")).toBe(false);
    expect(gradePractice(task, "33,33")).toBe(false);
    expect(gradePractice(task, String(task.expectedNumber))).toBe(true);
    const miss = gradeSliceAnswer(task, "0.33");
    expect(miss.ok).toBe(false);
    expect(miss.writesMastery).toBe(false);
    expect(miss.explanationRu).toBe(explainSliceMiss(task));
    expect(miss.explanationRu).toContain(String(task.expectedNumber));
    expect(miss.explanationRu).toMatch(/доля от 0 до 1/);
    expect(miss.explanationRu).toMatch(/33,33 %/);
  });

  it("не ставит узел раньше prerequisite в плане и в SRS", () => {
    const now = new Date("2026-12-17T00:00:00Z");
    const diagnosed = runDiagnostic(
      emptyPlayerModel(),
      [
        { nodeId: "cash6-preflop-unopened", correct: false, layer: "recognition" },
        { nodeId: "cash6-preflop-facing-open", correct: false, layer: "application" },
        { nodeId: "foundations-pot-odds", correct: false, layer: "knowledge" },
      ],
      { mode: "live", now },
    );
    expect(diagnosed.result?.summary).toMatch(/не подтверждает mastery/);
    expect(diagnosed.result?.summary).toMatch(/не записаны/);
    expect(diagnosed.result?.summary).not.toMatch(/старт с cash/);
    expect(isMastered(diagnosed.model, "cash6-preflop-unopened")).toBe(false);
    let model = diagnosed.model;
    for (const gap of diagnosed.result?.gapNodeIds ?? []) {
      model = upsertSrs(
        model,
        createSrsItem({ id: `srs-${gap}`, nodeId: gap, skillLayer: "recognition", now: new Date(0) }),
      );
    }
    const plan = buildNextStudyPlan(model, { now: new Date("2026-12-18T00:00:00Z") });
    expect(plan.items[0]?.nodeId).toBe("foundations-pot-odds");
    expect(plan.items.some((item) => item.nodeId === "cash6-preflop-unopened")).toBe(false);
    expect(plan.items.some((item) => item.nodeId === "cash6-preflop-facing-open")).toBe(false);

    const chart = store();
    let closed = model;
    for (const task of practiceTasks("foundations-pot-odds", chart)) {
      closed = recordTaskSuccess(closed, task, chart);
    }
    expect(isMastered(closed, "foundations-pot-odds")).toBe(true);
    const next = buildNextStudyPlan(closed, { now: new Date("2026-12-18T00:00:00Z") });
    expect(next.items[0]?.nodeId).toBe("cash6-preflop-unopened");
    expect(next.items.some((item) => item.nodeId === "cash6-preflop-facing-open")).toBe(false);
  });

  it("называет уже полученные слои и не закрывает узел частью проверок", () => {
    const chart = store();
    let model = emptyPlayerModel();
    const knowledge = practiceTasks("foundations-pot-odds", chart)[0]!;
    model = recordTaskSuccess(model, knowledge, chart);
    const status = nodeStatusRu(model, "foundations-pot-odds", chart);
    expect(status).toMatch(/Проверок сдано 1 из 3/);
    expect(status).toMatch(/Получены слои: knowledge/);
    expect(status).toMatch(/ещё нужны: recognition, application/);
    expect(status).not.toMatch(/knowledge ещё не/);
    expect(isMastered(model, "foundations-pot-odds")).toBe(false);
    const recognized = applyLayerEvidence(emptyPlayerModel(), {
      evidenceId: "coverage:foundations-pot-odds:recognition",
      nodeId: "foundations-pot-odds",
      layer: "recognition",
      success: true,
    });
    const partial = nodeStatusRu(recognized, "foundations-pot-odds", chart);
    expect(partial).toMatch(/Получены слои: recognition/);
    expect(partial).not.toMatch(/recognition ещё не/);
    expect(partial).toMatch(/ещё нужны: application/);
  });

  it("показывает строку чарта без числовой частоты", () => {
    const chart = store();
    const mix = practiceTasks("cash6-preflop-unopened", chart).find((task) => task.id.endsWith(":mix:UTG:AKo"))!;
    const rows = publishedRowsForTask(chart, mix);
    expect(rows).toEqual([{ line: "unopened", position: "UTG", hand: "AKo", actions: ["фолд", "рейз"] }]);
    expect(JSON.stringify(rows)).not.toMatch(/0\.\d+/);
    expect(gradePractice(mix, "fold,raise")).toBe(true);
  });

  it("переводит старые коды ошибок на русский", () => {
    expect(misconceptionLabel("practice-miss-knowledge")).toBe("Ошибка в проверке знания");
    expect(misconceptionLabel("srs-miss-foundations-outs")).toMatch(/Аутсы/);
    expect(misconceptionLabel("practice-miss-knowledge")).not.toMatch(/practice-miss/);
  });
});
