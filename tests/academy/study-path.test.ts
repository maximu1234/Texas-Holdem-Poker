import { describe, expect, it } from "vitest";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { nextPracticeTask, practiceEvidenceId, recordTaskSuccess } from "../../src/academy/node-practice.js";
import { buildStudyPath } from "../../src/academy/study-path.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

describe("учебный путь", () => {
  it("берёт текущий шаг из плана и честно оставляет аутсы открытыми", () => {
    const chart = store();
    const model = emptyPlayerModel();
    const path = buildStudyPath({
      model,
      plan: buildNextStudyPlan(model),
      store: chart,
      records: [],
    });
    expect(path.current?.nodeId).toBe("foundations-pot-odds");
    expect(path.current?.reason).toMatch(/дорожки foundations/);
    expect(path.current?.exerciseRu).toMatch(/Банк 100, колл 50/);
    expect(path.current?.chartRu).toMatch(/edu-6max-cash-preflop-100bb/);
    expect(path.latestDecision).toBeNull();
    expect(path.masteredCount).toBe(0);
    const outs = path.openNodes.find((node) => node.nodeId === "foundations-outs");
    expect(outs?.reason).toMatch(/не ставит application|нет диапазона соперника/);
    expect(path.openNodes.some((node) => node.nodeId === "foundations-pot-odds")).toBe(true);
  });

  it("после задания показывает следующий шаг и не дублирует evidence", () => {
    const chart = store();
    const model = emptyPlayerModel();
    const before = buildStudyPath({
      model,
      plan: buildNextStudyPlan(model),
      store: chart,
      records: [],
    });
    const task = nextPracticeTask("foundations-pot-odds", [], chart, []);
    expect(task).toBeTruthy();
    const once = recordTaskSuccess(model, task!, chart);
    const twice = recordTaskSuccess(once, task!, chart);
    expect(twice.appliedEvidenceIds?.filter((id) => id === practiceEvidenceId(task!))).toHaveLength(1);
    const after = buildStudyPath({
      model: once,
      plan: buildNextStudyPlan(once),
      store: chart,
      records: [],
    });
    expect(after.current?.nodeId).toBe("foundations-pot-odds");
    expect(after.current?.exerciseRu).not.toBe(before.current?.exerciseRu);
    expect(after.masteredCount).toBe(0);
  });
});
