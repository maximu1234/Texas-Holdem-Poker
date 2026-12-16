import { describe, expect, it } from "vitest";
import { CURRICULUM_V1 } from "../../src/academy/curriculum.js";
import { improvingOuts } from "../../src/math/outs.js";
import { potOdds } from "../../src/math/odds.js";
import { parseCards } from "../../src/domain/card.js";
import { applyLayerEvidence } from "../../src/academy/player-model.js";
import { practiceTasks } from "../../src/academy/node-practice.js";
import { explainSliceMiss, gradeSliceAnswer, repeatTopics, sliceExamples } from "../../src/academy/slice-check.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

describe("проверка среза", () => {
  it("сверяет существующие примеры всех узлов и не пишет mastery", () => {
    const chart = store();
    const examples = sliceExamples(chart);
    expect(examples.map((item) => item.nodeId)).toEqual(CURRICULUM_V1.map((node) => node.id));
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
    const empty = repeatTopics(emptyPlayerModel());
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
    const again = repeatTopics(model);
    expect(again.some((topic) => topic.nodeId === "foundations-pot-odds")).toBe(false);
    expect(again.some((topic) => topic.nodeId === "foundations-outs")).toBe(true);
  });
});
