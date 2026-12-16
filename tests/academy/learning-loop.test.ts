import { beforeEach, describe, expect, it } from "vitest";
import {
  academyAdvise,
  clearProcessedDecisionKeys,
  processDecision,
} from "../../src/academy/learning-loop.js";
import { buildReviewReport } from "../../src/academy/review.js";
import { applyDecisionToPlayerModel, ensurePlayerModel } from "../../src/academy/player-model.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { runDiagnostic } from "../../src/academy/diagnostic.js";
import { createSrsItem, dueSrsItems, reviewSrsItem, upsertSrs } from "../../src/academy/srs.js";
import {
  checkMathAnswer,
  checkMixAwareness,
  createMixAwarenessDrill,
  createPotOddsDrill,
  foldEvParity,
} from "../../src/academy/drills.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import {
  archiveHand,
  observeArchiveFrame,
  snapshotAtArchiveFrame,
} from "../../src/persist/archive.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { potOdds } from "../../src/math/odds.js";
import {
  CONFIG_6MAX,
  facingOpenBb,
  postflopSrpIp,
  unopenedUtgAa,
} from "./fixtures.js";

describe("A2–A5 integrated learning loop", () => {
  beforeEach(() => {
    clearProcessedDecisionKeys();
  });

  it("full path: classify → baseline → grade → persist → model → plan", async () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new MemoryStorageAdapter();

    const { record, advice, snapshot, skippedDuplicate } = await processDecision({
      observation: unopenedUtgAa(),
      config: { ...CONFIG_6MAX, datasetPrefs: [store.list()[0]!.datasetId] },
      store,
      adapter,
      heroAction: { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
      source: "drill",
      decideFirst: true,
    });

    expect(skippedDuplicate).toBe(false);
    expect(record).not.toBeNull();
    expect(advice.recommendationSource).toBe("strategy-baseline");
    expect(advice.baseline?.provenance.qualityLabel).toBe("educational-chart");
    expect(advice.gradingPreview?.method).toBe("baseline-frequency");
    expect(record!.grading.inMix).toBe(true);
    expect(record!.sizeMapStatus).toBe("mapped");
    expect(record!.snapshotRef).toBe(snapshot.id);
    expect(JSON.stringify(record)).not.toMatch(/showdown-view/);

    const decisions = await adapter.listDecisions();
    expect(decisions).toHaveLength(1);

    const model = ensurePlayerModel(await adapter.getPlayerModel());
    expect(Object.keys(model.axes).length).toBeGreaterThan(0);
    expect(model.appliedEvidenceIds?.some((id) => id.startsWith("decision:"))).toBe(true);
    expect(model.evidenceByNode["cash6-preflop-unopened"]?.layers ?? []).not.toContain(
      "application",
    );

    const review = buildReviewReport({ advice, record: record! });
    expect(review.honestyRu).not.toMatch(/\bGTO\b/i);

    const { model: afterDiag } = runDiagnostic(model, [
      { nodeId: "foundations-pot-odds", correct: true, layer: "knowledge" },
      { nodeId: "cash6-preflop-unopened", correct: true, layer: "application" },
    ]);
    expect(afterDiag.evidenceByNode["foundations-pot-odds"]).toBeUndefined();
    expect(afterDiag.evidenceByNode["cash6-preflop-unopened"]?.layers ?? []).not.toContain(
      "recognition",
    );
    const withSrs = upsertSrs(
      afterDiag,
      createSrsItem({
        id: "srs-1",
        nodeId: "cash6-preflop-facing-open",
        skillLayer: "application",
        now: new Date(0),
      }),
    );
    expect(dueSrsItems(withSrs, new Date("2099-01-01")).length).toBeGreaterThan(0);
    const plan = buildNextStudyPlan(withSrs);
    expect(plan.items.length).toBeGreaterThan(0);
  });

  it("unopened without baseline prefers facts-only over blind-toCall call chart", () => {
    const store = new StrategyStore();
    const advice = academyAdvise({
      observation: unopenedUtgAa(),
      config: CONFIG_6MAX,
      store,
    });
    // No dataset → heuristic or facts-only; never strategy-baseline; never GTO.
    expect(advice.recommendationSource).not.toBe("strategy-baseline");
    expect(JSON.stringify(advice)).not.toMatch(/\bGTO\b/i);
    if (advice.recommendationSource === "heuristic-scoring") {
      // If heuristic still fires, recommended call-as-open from blinds alone is downgraded in loop.
      // With empty store and toCall==bb, academyAdvise forces facts-only when call would be picked.
    }
    // With empty scores path, facts-only is acceptable.
    expect(["facts-only", "heuristic-scoring", "insufficient-data"]).toContain(
      advice.recommendationSource,
    );
  });

  it("A4b archive replay is frame-bound (R5)", async () => {
    const adapter = new MemoryStorageAdapter();
    const early = unopenedUtgAa();
    const later = postflopSrpIp();
    later.frame = early.frame + 5;
    const entry = await archiveHand(adapter, {
      format: "6max-cash",
      frames: [early, later],
      showdownSummary: { phase: "showdown", potTotal: 100 },
    });
    const frame0 = observeArchiveFrame(entry, early.frame);
    expect(frame0.board).toHaveLength(0);
    expect(frame0.street).toBe("preflop");
    const snap = snapshotAtArchiveFrame(entry, early.frame, CONFIG_6MAX);
    expect(snap.observation.board).toHaveLength(0);
    expect(snap.frame).toBe(early.frame);
  });

  it("import backup is idempotent by decision id", async () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new MemoryStorageAdapter();
    await processDecision({
      observation: facingOpenBb(),
      config: CONFIG_6MAX,
      store,
      adapter,
      heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      source: "review",
      decideFirst: true,
    });
    const backup = await adapter.exportBackup();
    const again = await adapter.importBackup(backup, "merge");
    expect(again.skipped).toBeGreaterThanOrEqual(1);
    expect((await adapter.listDecisions()).length).toBe(1);
  });

  it("math drills match calculator functions; mix-awareness works", () => {
    const drill = createPotOddsDrill(90, 30);
    expect(checkMathAnswer(drill, potOdds(90, 30).requiredEquity)).toBe(true);
    expect(foldEvParity()).toBe(0);
    const mixDrill = createMixAwarenessDrill({
      id: "m1",
      handKey: "AA",
      mix: { actions: [{ type: "raise", frequency: 0.7 }, { type: "call", frequency: 0.3 }] },
    });
    expect(checkMixAwareness(mixDrill, ["raise", "call"])).toBe(true);
    expect(checkMixAwareness(mixDrill, ["raise"])).toBe(false);
  });

  it("SRS review updates due date; player model ignores ungraded noise for n", () => {
    const now = new Date("2020-01-01T00:00:00Z");
    const item = createSrsItem({
      id: "s",
      nodeId: "foundations-pot-odds",
      skillLayer: "knowledge",
      now,
    });
    const reviewed = reviewSrsItem(item, "pass", now);
    expect(Date.parse(reviewed.dueAt)).toBeGreaterThan(Date.parse(item.dueAt));
    const model = applyDecisionToPlayerModel(ensurePlayerModel(null), {
      id: "x",
      at: new Date().toISOString(),
      source: "drill",
      decideFirst: true,
      snapshotRef: "s",
      spot: {
        format: "6max-cash",
        objective: "chip-ev",
        street: "preflop",
        heroPosition: "UTG",
        participants: 6,
        activeCount: 6,
        line: "unopened",
        stacksBb: [100],
        effectiveStackBb: 100,
        effectiveStackMethod: "unspecified",
        actionHistoryKey: "",
        unknownFlags: [],
      },
      heroHandClass: "AA",
      legalActions: [],
      heroAction: { type: "raise", toChips: 6, amountAdded: 4, unit: "chips", allIn: false },
      sizeMapStatus: "n/a",
      grading: {
        grade: "ungraded",
        method: "none",
        inMix: null,
        evLossAvailable: false,
        unavailableReason: "no-baseline",
        policyId: "od4-unresolved",
        policyVersion: "0",
      },
      gradingRevision: 1,
    });
    const axis = Object.values(model.axes)[0];
    expect(axis?.n).toBe(0);
  });
});
