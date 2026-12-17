import { describe, expect, it } from "vitest";
import { isMastered, markMastered } from "../../src/academy/curriculum.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { createCallEvDrill } from "../../src/academy/drills.js";
import {
  gradePractice,
  masteryBlockReason,
  nextPracticeTask,
  practiceEvidenceId,
  practiceTasks,
  recordTaskSuccess,
} from "../../src/academy/node-practice.js";
import { applyDecisionToPlayerModel, applyLayerEvidence, recordCheckpoint } from "../../src/academy/player-model.js";
import {
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
  buildEducational6maxPreflopDataset,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { emptyPlayerModel, type PlayerModel } from "../../src/persist/types.js";
import type { DecisionRecord } from "../../src/strategy/types.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

function answerOf(task: { kind: string; expectedChoice?: string; expectedChoices?: string[]; expectedNumber?: number }): string {
  if (task.kind === "number") return String(task.expectedNumber);
  if (task.kind === "multi") return (task.expectedChoices ?? []).join(",");
  return task.expectedChoice ?? "";
}

function passAll(model: PlayerModel, nodeId: string, chart: StrategyStore): PlayerModel {
  let next = model;
  for (;;) {
    const task = nextPracticeTask(
      nodeId,
      next.evidenceByNode[nodeId]?.layers ?? [],
      chart,
      next.appliedEvidenceIds ?? [],
    );
    if (!task) return next;
    expect(gradePractice(task, answerOf(task))).toBe(true);
    next = recordTaskSuccess(next, task, chart);
  }
}

describe("mastery integrity M-01…M-04", () => {
  it("does not close a multi-action node with one 72o hand", () => {
    const chart = store();
    const nodeId = "cash6-preflop-unopened";
    const tasks = practiceTasks(nodeId, chart);
    const pureActions = tasks.filter((task) => task.layer === "application").map((task) => task.expectedChoice);
    expect(pureActions).toEqual(["fold", "raise"]);
    expect(tasks.filter((task) => task.kind === "multi").length).toBeGreaterThan(1);
    const only72o = tasks.find((task) => task.id.endsWith(":fold:UTG:72o"))!;
    const model = recordTaskSuccess(emptyPlayerModel(), only72o, chart);
    expect(model.evidenceByNode[nodeId]?.layers ?? []).not.toContain("application");
    expect(isMastered(model, nodeId)).toBe(false);
    const next = nextPracticeTask(nodeId, [], chart, model.appliedEvidenceIds ?? []);
    expect(next?.id).toBe("cash6-preflop-unopened:line");
    expect(next?.id).not.toContain("72o");
  });

  it("does not let mix-awareness replace line recognition", () => {
    const chart = store();
    const nodeId = "cash6-preflop-unopened";
    const mix = practiceTasks(nodeId, chart).find((task) => task.id.endsWith(":mix:UTG:AKo"))!;
    expect(mix.layer).toBe("recognition");
    expect(mix.kind).toBe("multi");
    expect(gradePractice(mix, "raise")).toBe(false);
    expect(gradePractice(mix, "raise,fold")).toBe(true);
    const model = recordTaskSuccess(emptyPlayerModel(), mix, chart);
    expect(model.appliedEvidenceIds).toContain(practiceEvidenceId(mix));
    expect(model.evidenceByNode[nodeId]?.layers ?? []).not.toContain("recognition");
    const next = nextPracticeTask(nodeId, model.evidenceByNode[nodeId]?.layers ?? [], chart, model.appliedEvidenceIds ?? []);
    expect(next?.id).toBe("cash6-preflop-unopened:line");
    expect(isMastered(model, nodeId)).toBe(false);
  });

  it("does not let call EV replace the required-equity check", () => {
    const chart = store();
    const nodeId = "foundations-pot-odds";
    const call = createCallEvDrill(0.4, 100, 50);
    const model = recordCheckpoint(emptyPlayerModel(), `math:${call.id}`);
    expect(model.evidenceByNode[nodeId]).toBeUndefined();
    expect(model.appliedEvidenceIds).not.toContain("practice:foundations-pot-odds:knowledge");
    expect(model.evidenceByNode["foundations-outs"]).toBeUndefined();
    const next = nextPracticeTask(nodeId, [], chart, model.appliedEvidenceIds ?? []);
    expect(next?.id).toBe("foundations-pot-odds:knowledge");
    expect(next?.layer).toBe("knowledge");
    const outs = nextPracticeTask("foundations-outs", [], chart, model.appliedEvidenceIds ?? []);
    expect(outs?.id).toBe("foundations-outs:knowledge");
  });

  it("does not create application from a one-card hit chance", () => {
    const chart = store();
    const tasks = practiceTasks("foundations-outs", chart);
    expect(tasks.map((task) => task.layer)).toEqual(["knowledge", "recognition"]);
    expect(tasks.some((task) => task.promptRu.includes("Фолд") || task.choices?.some((choice) => choice.id === "fold"))).toBe(
      false,
    );
    const model = passAll(emptyPlayerModel(), "foundations-outs", chart);
    expect(model.evidenceByNode["foundations-outs"]?.layers).toEqual(["knowledge", "recognition"]);
    expect(model.evidenceByNode["foundations-outs"]?.layers).not.toContain("application");
    expect(isMastered(model, "foundations-outs")).toBe(false);
    expect(nextPracticeTask("foundations-outs", model.evidenceByNode["foundations-outs"]!.layers, chart, model.appliedEvidenceIds ?? [])).toBeNull();
    expect(masteryBlockReason("foundations-outs")).toMatch(/нет диапазона соперника/);
  });

  it("does not master a chart node when the chart data is absent", () => {
    const empty = new StrategyStore();
    const tasks = practiceTasks("cash6-preflop-unopened", empty);
    expect(tasks.map((task) => task.id)).toEqual(["cash6-preflop-unopened:line"]);
    expect(tasks.some((task) => task.id.includes("54s"))).toBe(false);
    const model = passAll(emptyPlayerModel(), "cash6-preflop-unopened", empty);
    expect(model.evidenceByNode["cash6-preflop-unopened"]?.layers).toEqual(["recognition"]);
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
  });

  it("keeps evidence ids after a backup reload and asks for the unfinished check", async () => {
    const chart = store();
    const nodeId = "cash6-preflop-bb-option";
    const check = practiceTasks(nodeId, chart).find((task) => task.id.endsWith(":check:BB:72o"))!;
    const saved = recordTaskSuccess(emptyPlayerModel(), check, chart);
    const source = new MemoryStorageAdapter();
    await source.savePlayerModel(saved);
    const backup = await source.exportBackup();
    const restored = new MemoryStorageAdapter();
    await restored.importBackup(JSON.parse(JSON.stringify(backup)), "replace");
    const model = (await restored.getPlayerModel())!;
    expect(model.appliedEvidenceIds).toContain(practiceEvidenceId(check));
    expect(isMastered(model, nodeId)).toBe(false);
    const next = nextPracticeTask(nodeId, model.evidenceByNode[nodeId]?.layers ?? [], chart, model.appliedEvidenceIds ?? []);
    expect(next?.id).toBe("cash6-preflop-bb-option:line");
    const finished = passAll(model, nodeId, chart);
    expect(isMastered(finished, nodeId)).toBe(true);
    expect(
      nextPracticeTask(nodeId, finished.evidenceByNode[nodeId]!.layers, chart, finished.appliedEvidenceIds ?? []),
    ).toBeNull();
  });

  it("covers every published pure action and every mixed hand before mastery", () => {
    const chart = store();
    const cases: Array<{ nodeId: string; pures: string[]; mixes: string[] }> = [
      {
        nodeId: "cash6-preflop-unopened",
        pures: ["pure:raise:UTG:AA", "pure:fold:UTG:72o"],
        mixes: ["UTG:AKo", "HJ:ATs", "CO:99", "CO:KTo", "BTN:55", "BTN:J9s", "SB:AJo"],
      },
      {
        nodeId: "cash6-preflop-facing-open",
        pures: ["pure:fold:BB:72o"],
        mixes: ["BB:AA", "BB:AKs", "BB:22"],
      },
      {
        nodeId: "cash6-preflop-facing-3bet",
        pures: ["pure:fold:BTN:72o"],
        mixes: ["BTN:AA"],
      },
      {
        nodeId: "cash6-preflop-bb-option",
        pures: ["pure:check:BB:72o", "pure:raise:BB:AA"],
        mixes: [],
      },
    ];
    for (const item of cases) {
      const tasks = practiceTasks(item.nodeId, chart);
      for (const pure of item.pures) {
        expect(tasks.some((task) => task.id.endsWith(pure) && task.layer === "application")).toBe(true);
      }
      for (const mix of item.mixes) {
        const task = tasks.find((entry) => entry.id.endsWith(`:mix:${mix}`));
        expect(task?.kind).toBe("multi");
        expect(task?.layer).toBe("recognition");
        expect((task?.expectedChoices ?? []).length).toBeGreaterThan(1);
      }
      expect(tasks.some((task) => task.id.includes("54s"))).toBe(false);
      const partial = recordTaskSuccess(
        emptyPlayerModel(),
        tasks.find((task) => task.id.includes("72o"))!,
        chart,
      );
      expect(isMastered(partial, item.nodeId)).toBe(false);
      const done = passAll(emptyPlayerModel(), item.nodeId, chart);
      expect(isMastered(done, item.nodeId)).toBe(true);
    }
  });

  it("grades every published mix as that hand's exact action set", () => {
    const chart = store();
    const specs: Array<{ nodeId: string; line: string; position: string; hand: string; actions: string[] }> = [
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "UTG", hand: "AKo", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "HJ", hand: "ATs", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "CO", hand: "99", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "CO", hand: "KTo", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "BTN", hand: "55", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "BTN", hand: "J9s", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-unopened", line: "unopened", position: "SB", hand: "AJo", actions: ["fold", "raise"] },
      { nodeId: "cash6-preflop-facing-open", line: "facing-open", position: "BB", hand: "AA", actions: ["call", "raise"] },
      { nodeId: "cash6-preflop-facing-open", line: "facing-open", position: "BB", hand: "AKs", actions: ["call", "raise"] },
      { nodeId: "cash6-preflop-facing-open", line: "facing-open", position: "BB", hand: "22", actions: ["call", "fold"] },
      { nodeId: "cash6-preflop-facing-3bet", line: "facing-3bet", position: "BTN", hand: "AA", actions: ["call", "raise"] },
    ];
    const alternatives = powerSet(["call", "check", "fold", "raise"]);
    for (const spec of specs) {
      const published = chartSupport(chart, spec.line, spec.position, spec.hand);
      const expected = [...spec.actions].sort();
      expect(published).toEqual(expected);
      const task = practiceTasks(spec.nodeId, chart).find((item) =>
        item.id.endsWith(`:mix:${spec.position}:${spec.hand}`),
      );
      expect(task?.kind).toBe("multi");
      expect([...(task?.expectedChoices ?? [])].sort()).toEqual(expected);
      for (const candidate of alternatives) {
        const matches =
          candidate.length === expected.length && candidate.every((action, index) => action === expected[index]);
        expect(gradePractice(task!, candidate.join(","))).toBe(matches);
      }
    }
  });

  it("withholds recognition until the line and every mix are done, and application until every pure action", () => {
    const chart = store();
    const nodeId = "cash6-preflop-unopened";
    const tasks = practiceTasks(nodeId, chart);
    const line = tasks.find((task) => task.id.endsWith(":line"))!;
    const mixes = tasks.filter((task) => task.kind === "multi");
    const pures = tasks.filter((task) => task.layer === "application");
    expect(mixes.length).toBe(7);
    expect(pures.length).toBe(2);

    let model = accept(emptyPlayerModel(), line, chart);
    expect(layers(model, nodeId)).not.toContain("recognition");
    for (const mix of mixes.slice(0, -1)) model = accept(model, mix, chart);
    expect(layers(model, nodeId)).not.toContain("recognition");
    model = accept(model, mixes.at(-1)!, chart);
    expect(layers(model, nodeId)).toContain("recognition");
    expect(layers(model, nodeId)).not.toContain("application");
    expect(isMastered(model, nodeId)).toBe(false);

    let actions = emptyPlayerModel();
    for (const pure of pures.slice(0, -1)) actions = accept(actions, pure, chart);
    expect(layers(actions, nodeId)).not.toContain("application");
    actions = accept(actions, pures.at(-1)!, chart);
    expect(layers(actions, nodeId)).toEqual(["application"]);
    expect(isMastered(actions, nodeId)).toBe(false);
  });

  it("does not let a repeated task or an incomplete evidence list close a layer", () => {
    const chart = store();
    const nodeId = "cash6-preflop-unopened";
    const tasks = practiceTasks(nodeId, chart);
    const line = tasks.find((task) => task.id.endsWith(":line"))!;
    const repeated = accept(accept(emptyPlayerModel(), line, chart), line, chart);
    const evidenceId = practiceEvidenceId(line);
    expect(repeated.appliedEvidenceIds?.filter((id) => id === evidenceId)).toHaveLength(1);
    expect(layers(repeated, nodeId)).not.toContain("recognition");
    const next = nextPracticeTask(nodeId, layers(repeated, nodeId), chart, repeated.appliedEvidenceIds ?? []);
    expect(next?.id).not.toBe(line.id);

    const unrelated = recordCheckpoint(emptyPlayerModel(), "note:not-a-practice-check");
    expect(unrelated.evidenceByNode[nodeId]).toBeUndefined();
    expect(isMastered(unrelated, nodeId)).toBe(false);
    expect(isMastered(emptyPlayerModel(), nodeId)).toBe(false);
  });

  it("keeps an outs success off every other node's knowledge", () => {
    const chart = store();
    const outs = practiceTasks("foundations-outs", chart).find((task) => task.layer === "knowledge")!;
    const model = accept(emptyPlayerModel(), outs, chart);
    expect(model.evidenceByNode["foundations-outs"]?.layers).toEqual(["knowledge"]);
    expect(model.evidenceByNode["foundations-pot-odds"]).toBeUndefined();
    expect(model.evidenceByNode["mtt-icm-basics"]).toBeUndefined();
    expect(model.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
    expect(model.appliedEvidenceIds).not.toContain("practice:foundations-pot-odds:knowledge");
  });

  it("keeps a successful decision from granting application, including after reload", async () => {
    const chart = store();
    const nodeId = "cash6-preflop-unopened";
    const line = practiceTasks(nodeId, chart).find((task) => task.id.endsWith(":line"))!;
    let model = accept(emptyPlayerModel(), line, chart);
    model = applyDecisionToPlayerModel(model, successfulDecision("played-aa"));
    expect(model.appliedEvidenceIds).toContain("decision:played-aa:application");
    expect(model.axes["6max-cash|preflop|UTG|unopened|application"]?.n).toBe(1);
    expect(layers(model, nodeId)).not.toContain("application");
    expect(isMastered(model, nodeId)).toBe(false);

    const stored = new MemoryStorageAdapter();
    await stored.savePlayerModel(model);
    const backup = await stored.exportBackup();
    const restored = new MemoryStorageAdapter();
    await restored.importBackup(JSON.parse(JSON.stringify(backup)), "replace");
    const loaded = (await restored.getPlayerModel())!;
    expect(loaded.appliedEvidenceIds).toContain("decision:played-aa:application");
    expect(loaded.evidenceByNode[nodeId]?.layers ?? []).not.toContain("application");
    expect(isMastered(loaded, nodeId)).toBe(false);
  });

  it("leaves mastery that was already stored on a profile unchanged", () => {
    let model = applyLayerEvidence(emptyPlayerModel(), {
      evidenceId: "legacy-recognition",
      nodeId: "cash6-preflop-unopened",
      layer: "recognition",
      success: true,
    });
    model = applyLayerEvidence(model, {
      evidenceId: "legacy-application",
      nodeId: "cash6-preflop-unopened",
      layer: "application",
      success: true,
    });
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(true);
    const after = applyDecisionToPlayerModel(model, successfulDecision("later-hand"));
    expect(after.evidenceByNode["cash6-preflop-unopened"]?.layers).toEqual([
      "recognition",
      "application",
    ]);
    expect(isMastered(after, "cash6-preflop-unopened")).toBe(true);
    expect(
      nextPracticeTask(
        "cash6-preflop-unopened",
        after.evidenceByNode["cash6-preflop-unopened"]!.layers,
        store(),
        after.appliedEvidenceIds ?? [],
      ),
    ).toBeNull();
  });

  it("leaves unfinished outs out of the next study plan and keeps its recorded layers", () => {
    const chart = store();
    let model = emptyPlayerModel();
    for (const task of practiceTasks("foundations-outs", chart)) {
      model = accept(model, task, chart);
    }
    expect(isMastered(model, "foundations-outs")).toBe(false);
    expect(model.evidenceByNode["foundations-outs"]?.layers).toEqual(["knowledge", "recognition"]);
    expect(model.evidenceByNode["foundations-outs"]?.layers).not.toContain("application");
    expect(practiceTasks("foundations-outs", chart).some((task) => task.layer === "application")).toBe(
      false,
    );

    model.diagnostic = {
      at: "2026-01-01T00:00:00.000Z",
      summary: "gaps",
      placementTrackId: "foundations",
      gapNodeIds: ["foundations-outs", "foundations-pot-odds"],
    };
    model.srs = [
      {
        id: "srs-foundations-outs",
        nodeId: "foundations-outs",
        skillLayer: "knowledge",
        dueAt: "2020-01-01T00:00:00.000Z",
        stability: 1,
      },
    ];
    model.leaks = [
      {
        id: "outs-leak",
        definition: "owner-supplied",
        opportunityCount: 4,
        observationCount: 4,
        reliabilityBand: "high",
        provenanceLane: "solver",
        datasetVersions: [],
        studyNodeId: "foundations-outs",
      },
    ];

    const plan = buildNextStudyPlan(model);
    expect(plan.items.some((item) => item.nodeId === "foundations-outs")).toBe(false);
    expect(plan.items.some((item) => item.nodeId === "foundations-pot-odds")).toBe(true);
    expect(model.evidenceByNode["foundations-outs"]?.layers).toEqual(["knowledge", "recognition"]);
  });

  it("does not treat masteredNodeIds as mastery and keeps the historical list", async () => {
    const nodeId = "cash6-preflop-unopened";
    const stored = markMastered(emptyPlayerModel(), nodeId);
    expect(stored.masteredNodeIds).toEqual([nodeId]);
    expect(stored.evidenceByNode[nodeId]).toBeUndefined();
    expect(isMastered(stored, nodeId)).toBe(false);
    const potOddsOpen = ["recognition", "application"].reduce(
      (model, layer) =>
        applyLayerEvidence(model, {
          evidenceId: `pot-${layer}`,
          nodeId: "foundations-pot-odds",
          layer: layer as "recognition" | "application",
          success: true,
        }),
      stored,
    );
    expect(buildNextStudyPlan(potOddsOpen).items.some((item) => item.nodeId === nodeId)).toBe(true);

    const withLayers = applyLayerEvidence(
      applyLayerEvidence(stored, {
        evidenceId: "kept-recognition",
        nodeId,
        layer: "recognition",
        success: true,
      }),
      {
        evidenceId: "kept-application",
        nodeId,
        layer: "application",
        success: true,
      },
    );
    expect(withLayers.masteredNodeIds).toEqual([nodeId]);
    expect(withLayers.evidenceByNode[nodeId]?.layers).toEqual(["recognition", "application"]);
    expect(isMastered(withLayers, nodeId)).toBe(true);

    const source = new MemoryStorageAdapter();
    await source.savePlayerModel(stored);
    const backup = await source.exportBackup();
    const restored = new MemoryStorageAdapter();
    await restored.importBackup(JSON.parse(JSON.stringify(backup)), "replace");
    const loaded = (await restored.getPlayerModel())!;
    expect(loaded.masteredNodeIds).toEqual([nodeId]);
    expect(loaded.evidenceByNode[nodeId]).toBeUndefined();
    expect(isMastered(loaded, nodeId)).toBe(false);
  });
});

function accept(model: PlayerModel, task: NonNullable<ReturnType<typeof nextPracticeTask>>, chart: StrategyStore): PlayerModel {
  expect(gradePractice(task, answerOf(task))).toBe(true);
  return recordTaskSuccess(model, task, chart);
}

function layers(model: PlayerModel, nodeId: string): string[] {
  return model.evidenceByNode[nodeId]?.layers ?? [];
}

function chartSupport(chart: StrategyStore, line: string, position: string, hand: string): string[] {
  const dataset = chart.get(EDUCATIONAL_6MAX_PREFLOP_ID, EDUCATIONAL_6MAX_PREFLOP_VERSION);
  const node = [...(dataset?.nodes.values() ?? [])].find(
    (item) => item.spot.line === line && item.spot.heroPosition === position && item.handKey === hand,
  );
  return (node?.mix.actions ?? [])
    .filter((action) => action.frequency > 0)
    .map((action) => action.type)
    .sort();
}

function powerSet(actions: string[]): string[][] {
  const sets: string[][] = [[]];
  for (const action of actions) {
    const grown = sets.map((set) => [...set, action]);
    sets.push(...grown);
  }
  return sets;
}

function successfulDecision(id: string): DecisionRecord {
  return {
    id,
    at: "2026-12-17T00:00:00.000Z",
    source: "table",
    decideFirst: true,
    snapshotRef: "snap",
    spot: {
      format: "6max-cash",
      objective: "chip-ev",
      street: "preflop",
      heroPosition: "UTG",
      participants: 6,
      activeCount: 6,
      line: "unopened",
      stacksBb: [100, 100, 100, 100, 100, 100],
      effectiveStackBb: 100,
      effectiveStackMethod: "mw-hero-vs-active-min",
      actionHistoryKey: "edu:unopened:UTG",
      unknownFlags: [],
    },
    heroHandClass: "AA",
    legalActions: [],
    heroAction: { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
    sizeMapStatus: "mapped",
    grading: {
      grade: "mixed-ok",
      method: "baseline-frequency",
      inMix: true,
      evLossAvailable: false,
      unavailableReason: "policy-thresholds-unresolved",
      policyId: "od4-unresolved",
      policyVersion: "0",
    },
    gradingRevision: 1,
  };
}
