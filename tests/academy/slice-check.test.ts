import { describe, expect, it } from "vitest";
import { CURRICULUM_V1 } from "../../src/academy/curriculum.js";
import { improvingOuts } from "../../src/math/outs.js";
import { potOdds } from "../../src/math/odds.js";
import { parseCards } from "../../src/domain/card.js";
import { applyLayerEvidence } from "../../src/academy/player-model.js";
import { practiceTasks } from "../../src/academy/node-practice.js";
import { explainSliceMiss, gradeSliceAnswer, repeatTopics, sliceChecks, sliceExamples } from "../../src/academy/slice-check.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

describe("проверка среза", () => {
  it("сверяет все существующие задания узлов и не пишет mastery", () => {
    const chart = store();
    const checks = sliceChecks(chart);
    expect(checks.map((item) => item.nodeId)).toEqual(CURRICULUM_V1.map((node) => node.id));
    for (const node of checks) {
      expect(node.tasks.map((task) => task.id)).toEqual(practiceTasks(node.nodeId, chart).map((task) => task.id));
    }
    const examples = sliceExamples(chart);
    expect(examples).toHaveLength(checks.reduce((sum, node) => sum + node.tasks.length, 0));
    expect(checks.find((node) => node.nodeId === "foundations-outs")?.tasks.map((task) => task.layer)).toEqual([
      "knowledge",
      "recognition",
    ]);
    expect(checks.find((node) => node.nodeId === "mtt-icm-basics")?.tasks.map((task) => task.layer)).toEqual([
      "knowledge",
      "recognition",
      "application",
    ]);
    expect(checks.find((node) => node.nodeId === "mtt-bubble")?.tasks.map((task) => task.layer)).toEqual([
      "recognition",
      "application",
    ]);
    expect(checks.find((node) => node.nodeId === "mtt-final-table")?.tasks.map((task) => task.layer)).toEqual([
      "recognition",
      "application",
    ]);
    const unopened = checks.find((node) => node.nodeId === "cash6-preflop-unopened");
    expect(unopened?.tasks.some((task) => task.id.endsWith(":line"))).toBe(true);
    expect(unopened?.tasks.some((task) => task.id.includes(":pure:"))).toBe(true);
    expect(unopened?.tasks.some((task) => task.id.includes(":mix:"))).toBe(true);
    const mix = unopened?.tasks.find((task) => task.kind === "multi");
    expect(mix).toBeTruthy();
    const mixWrong = gradeSliceAnswer(mix!, "fold");
    expect(mixWrong.ok).toBe(false);
    expect(mixWrong.writesMastery).toBe(false);
    expect(mixWrong.explanationRu).toContain((mix!.expectedChoices ?? []).join(", "));
    expect(mixWrong.explanationRu).not.toMatch(/0\.\d+/);
    expect(gradeSliceAnswer(mix!, (mix!.expectedChoices ?? []).slice().sort().join(",")).ok).toBe(true);

    const pot = examples.find((item) => item.nodeId === "foundations-pot-odds")!;
    const expected = potOdds(100, 50).requiredEquity;
    expect(pot.task.expectedNumber).toBe(expected);
    const wrong = gradeSliceAnswer(pot.task, "0");
    expect(wrong.ok).toBe(false);
    expect(wrong.writesMastery).toBe(false);
    expect(wrong.blocksTable).toBe(false);
    expect(wrong.explanationRu).toContain(String(expected));
    expect(wrong.explanationRu).toBe(explainSliceMiss(pot.task));
    expect(gradeSliceAnswer(pot.task, String(expected)).ok).toBe(true);

    const outs = practiceTasks("foundations-outs", chart)[0]!;
    const hole = parseCards("As Ks");
    const count = improvingOuts([hole[0]!, hole[1]!], parseCards("Qs Js 2c")).outs;
    expect(gradeSliceAnswer(outs, "9").explanationRu).toContain(String(count));
    expect(gradeSliceAnswer(outs, String(count)).ok).toBe(true);

    const line = practiceTasks("cash6-preflop-unopened", chart)[0]!;
    expect(gradeSliceAnswer(line, "facing-open").ok).toBe(false);
    expect(gradeSliceAnswer(line, "unopened").ok).toBe(true);
    expect(gradeSliceAnswer(line, "facing-open").explanationRu).toMatch(/Unopened/);
  });

  it("берёт темы повторения из слоёв профиля", () => {
    const chart = store();
    const empty = repeatTopics(emptyPlayerModel(), chart);
    expect(empty.some((topic) => topic.nodeId === "foundations-outs")).toBe(true);
    expect(empty.find((topic) => topic.nodeId === "foundations-outs")?.reason).toMatch(/нет диапазона соперника/);
    let model = emptyPlayerModel();
    model = applyLayerEvidence(model, {
      evidenceId: "coverage:foundations-pot-odds:recognition",
      nodeId: "foundations-pot-odds",
      layer: "recognition",
      success: true,
    });
    model = applyLayerEvidence(model, {
      evidenceId: "coverage:foundations-pot-odds:application",
      nodeId: "foundations-pot-odds",
      layer: "application",
      success: true,
    });
    const again = repeatTopics(model, chart);
    expect(again.some((topic) => topic.nodeId === "foundations-pot-odds")).toBe(false);
    expect(again.some((topic) => topic.nodeId === "foundations-outs")).toBe(true);
  });
});
