import { describe, expect, it } from "vitest";
import { isMastered } from "../../src/academy/curriculum.js";
import { runDiagnostic } from "../../src/academy/diagnostic.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { gradePractice, practiceTasks, recordTaskSuccess } from "../../src/academy/node-practice.js";
import {
  gradeRangeConstruction,
  rangeConstructionTasks,
  recordRangeConstruction,
} from "../../src/academy/range-construction.js";
import { openStoredReview } from "../../src/academy/review-open.js";
import { recordTableHeroDecision } from "../../src/academy/table-bridge.js";
import { parseCards } from "../../src/domain/card.js";
import { seededRandomSource } from "../../src/domain/random.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import {
  buildEducational6maxPreflopDataset,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { presetById } from "../../src/ui/table/bot-presets.js";
import { BotSession, createSeededDeckFactory } from "../../src/ui/table/bot-session.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

const RAISE = {
  type: "raise" as const,
  toChips: 6,
  amountAdded: 6,
  unit: "chips" as const,
  allIn: false,
};

function chartStore(): StrategyStore {
  const store = new StrategyStore();
  store.publish(buildEducational6maxPreflopDataset());
  return store;
}

/** Engine shape: the buy-in stays in stack + street bet after blinds are posted. */
function withBuyIn(obs: PlayerObservation, buyInChips: number): PlayerObservation {
  return {
    ...obs,
    seats: obs.seats.map((seat) => ({ ...seat, stack: buyInChips - seat.streetBet })),
  };
}

describe("учебный срез A0–A5", () => {
  it("проходит диагностику, план, упражнение чарта, диапазон и разбор решения", async () => {
    const store = chartStore();
    const adapter = new MemoryStorageAdapter();
    const now = new Date("2026-06-01T12:00:00.000Z");

    const diagnosed = runDiagnostic(
      emptyPlayerModel(),
      [{ nodeId: "foundations-pot-odds", correct: false, layer: "knowledge" }],
      { mode: "live", now },
    );
    expect(diagnosed.result?.placementTrackId).toBe("foundations");
    expect(diagnosed.result?.gapNodeIds).toContain("foundations-pot-odds");
    expect(diagnosed.result?.gapNodeIds).toContain("foundations-outs");
    expect(isMastered(diagnosed.model, "foundations-pot-odds")).toBe(false);
    expect(diagnosed.model.evidenceByNode["foundations-pot-odds"]).toBeUndefined();

    const plan = buildNextStudyPlan(diagnosed.model, { now });
    expect(plan.diagnosticId).toBe(`diag@${diagnosed.result?.at}`);
    expect(plan.items.some((item) => item.nodeId === "foundations-pot-odds")).toBe(true);
    expect(plan.items.some((item) => item.nodeId === "foundations-outs")).toBe(false);

    const tasks = practiceTasks("cash6-preflop-unopened", store);
    const mix = tasks.find((task) => task.id === "cash6-preflop-unopened:mix:UTG:AKo");
    expect(mix?.kind).toBe("multi");
    expect(mix?.expectedChoices).toEqual(["fold", "raise"]);
    expect(mix?.promptRu).not.toMatch(/0\.\d+/);
    expect(gradePractice(mix!, "fold raise")).toBe(true);
    expect(gradePractice(mix!, "raise")).toBe(false);
    const practiced = recordTaskSuccess(diagnosed.model, mix!, store);
    expect(isMastered(practiced, "cash6-preflop-unopened")).toBe(false);

    const range = rangeConstructionTasks(store).find((task) => task.id.endsWith(":unopened:UTG"));
    expect(range).toBeTruthy();
    expect(gradeRangeConstruction(range!, range!.publishedHands)).toBe(true);
    expect(gradeRangeConstruction(range!, [...range!.publishedHands, "54s"])).toBe(false);
    const ranged = recordRangeConstruction(practiced, range!);
    expect(isMastered(ranged, "cash6-preflop-unopened")).toBe(false);

    const live = withBuyIn(unopenedUtgAa(), 200);
    expect(live.seats.find((seat) => seat.isBigBlind)?.stack).toBe(198);
    expect(classifySpotKey(live, CONFIG_6MAX).effectiveStackBb).toBe(100);
    const saved = await recordTableHeroDecision(
      { observation: live, heroAction: RAISE, handKey: "slice-live", seatCount: 6 },
      { format: "6max-cash", store, adapter },
    );
    expect(saved.recorded).toBe(true);
    const record = (await adapter.listDecisions()).find((item) => item.id === saved.recordId);
    const snapshot = await adapter.getSnapshot(record!.snapshotRef);
    const review = openStoredReview({ record: record!, snapshot: snapshot!, store });
    expect(review.recommendationShown).toBe(true);
    expect(review.lines.join("\n")).toMatch(/educational-chart/);
    expect(review.lines.join("\n")).toMatch(/edu-6max-cash-preflop-100bb|Снимок содержит только наблюдение/);
    const model = await adapter.getPlayerModel();
    expect(model?.evidenceByNode["cash6-preflop-unopened"]?.layers ?? []).not.toContain("application");
  });

  it("оставляет HU, другой стек, неизвестную руку, другой формат и чужую линию промахами", async () => {
    const store = chartStore();
    const adapter = new MemoryStorageAdapter();
    const live = withBuyIn(unopenedUtgAa(), 200);
    const cases: Array<{ name: string; observation: PlayerObservation; format: "hu-cash" | "6max-cash" | "9max-cash" }> = [
      { name: "hu", observation: live, format: "hu-cash" },
      { name: "short", observation: withBuyIn(unopenedUtgAa(), 100), format: "6max-cash" },
      { name: "deep", observation: withBuyIn(unopenedUtgAa(), 224), format: "6max-cash" },
      {
        name: "unknown",
        observation: { ...live, holeCards: parseCards("5s 4s") },
        format: "6max-cash",
      },
      { name: "nine", observation: live, format: "9max-cash" },
      {
        name: "limped",
        observation: {
          ...live,
          actions: [
            {
              seat: 4,
              street: "preflop",
              action: { seat: 4, type: "call" },
              checkWasAvailable: false,
            },
          ],
        },
        format: "6max-cash",
      },
    ];

    for (const item of cases) {
      const saved = await recordTableHeroDecision(
        {
          observation: item.observation,
          heroAction: RAISE,
          handKey: `slice-${item.name}`,
          seatCount: item.format === "hu-cash" ? 2 : item.format === "9max-cash" ? 9 : 6,
        },
        { format: item.format, store, adapter },
      );
      expect(saved.recorded, item.name).toBe(true);
      const record = (await adapter.listDecisions()).find((entry) => entry.id === saved.recordId);
      const snapshot = await adapter.getSnapshot(record!.snapshotRef);
      const review = openStoredReview({ record: record!, snapshot: snapshot!, store });
      const text = review.lines.join("\n");
      expect(review.recommendationShown, item.name).toBe(false);
      expect(text, item.name).toMatch(/Подходящий baseline отсутствует/);
      expect(record!.grading.grade, item.name).toBe("ungraded");
    }
  });

  it("на живом учебном столе держит бай-ин 100bb после поставленных блайндов", () => {
    const preset = presetById("teaching");
    const session = new BotSession({
      seats: preset.seats,
      difficulty: preset.difficulty,
      buttonId: preset.buttonId,
      createDeckRandom: createSeededDeckFactory(4),
      decisionRandom: seededRandomSource(5),
      decideFn: () => ({ type: "fold" }),
    });
    let guard = 0;
    while (!session.snapshot().isHeroToAct && session.status() === "hand" && guard < 40) {
      session.pump();
      guard += 1;
    }
    const observation = session.observationForTrainer();
    expect(observation).not.toBeNull();
    const blind = observation!.seats.find((seat) => seat.isBigBlind);
    expect((blind?.stack ?? 0) + (blind?.streetBet ?? 0)).toBe(200);
    const spot = classifySpotKey(observation!, CONFIG_6MAX);
    expect(spot.format).toBe("6max-cash");
    expect(spot.effectiveStackBb).toBe(100);
    session.dispose();
  });
});
