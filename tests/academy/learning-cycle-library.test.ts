import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearProcessedDecisionKeys, processDecision } from "../../src/academy/learning-loop.js";
import { openStoredReview } from "../../src/academy/review-open.js";
import { studyDeck } from "../../src/academy/study-deal.js";
import { recordTableHeroDecision, setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { parseCards } from "../../src/domain/card.js";
import { Hand } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import {
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { HU_PREFLOP_ID, HU_PREFLOP_VERSION } from "../../src/strategy/datasets/hu-preflop-shelf1.js";
import { handKeyFromObservation } from "../../src/strategy/hand-key.js";
import { lookupLibraryHand } from "../../src/strategy/postflop-library/client.js";
import { listenLibraryHost, type LibraryHost } from "../../src/strategy/postflop-library/host.js";
import { PILOT_DATASET_ID, PILOT_DATASET_VERSION } from "../../src/strategy/postflop-library/pilot.js";
import { StrategyStore } from "../../src/strategy/store.js";
import type { HeroActionTaken } from "../../src/strategy/types.js";
import { presetById } from "../../src/ui/table/bot-presets.js";
import { BotSession } from "../../src/ui/table/bot-session.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

const LIBRARY_ROOT = join(homedir(), "Library", "Application Support", "Personal Poker Academy", "library");

const CHECK: HeroActionTaken = {
  type: "check",
  toChips: null,
  amountAdded: null,
  unit: "chips",
  allIn: false,
};

const FOLD: HeroActionTaken = {
  type: "fold",
  toChips: null,
  amountAdded: null,
  unit: "chips",
  allIn: false,
};

function raiseTo(to: number): HeroActionTaken {
  return { type: "raise", toChips: to, amountAdded: to, unit: "chips", allIn: false };
}

describe("learning cycle library", () => {
  let host: LibraryHost;

  beforeAll(async () => {
    host = await listenLibraryHost({ port: 0, root: LIBRARY_ROOT });
  });

  afterAll(async () => {
    await host.close();
  });

  beforeEach(() => {
    clearProcessedDecisionKeys();
    setAcademyAdapterForTests(new MemoryStorageAdapter());
  });

  it("keeps the 6-max chart on its own dataset and version", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const observation = unopenedUtgAa();
    const saved = await recordTableHeroDecision(
      { observation, heroAction: raiseTo(6), handKey: "chart-stays", seatCount: 6 },
      { format: "6max-cash", store, adapter, libraryUrl: host.url },
    );
    expect(saved.recorded).toBe(true);
    const record = (await adapter.listDecisions())[0]!;
    expect(record.datasetId).toBe(EDUCATIONAL_6MAX_PREFLOP_ID);
    expect(record.datasetVersion).toBe(EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(record.qualityLabel).toBe("educational-chart");
    expect(record.grading.method).not.toBe("solver-frequency");
    expect(record.grading.evLossAvailable).toBe(false);
  });

  it("grades heads-up preflop from the separate shelf and does not use the 6-max chart", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const hand = new Hand({
      stacks: [200, 200],
      button: 1,
      smallBlind: 1,
      bigBlind: 2,
      deck: studyDeck(),
    });
    const observation = observe(hand, 1, { frame: hand.frameCount() - 1 });
    const chartSpot = classifySpotKey(unopenedUtgAa(), CONFIG_6MAX);
    const chartKey = handKeyFromObservation(unopenedUtgAa());
    const saved = await processDecision({
      observation,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: raiseTo(5),
      source: "table",
      decideFirst: true,
      decisionKey: "hu-preflop-ak",
      libraryUrl: host.url,
    });
    const record = saved.record!;
    expect(record.datasetId).toBe(HU_PREFLOP_ID);
    expect(record.datasetVersion).toBe(HU_PREFLOP_VERSION);
    expect(record.qualityLabel).toBe("solver-approximation");
    expect(record.grading.grade).toBe("mixed-ok");
    expect(record.grading.evLossAvailable).toBe(false);
    expect(record.grading.evLoss).toBeUndefined();
    expect(store.getBaseline(saved.snapshot.spot, handKeyFromObservation(observation), [EDUCATIONAL_6MAX_PREFLOP_ID], EDUCATIONAL_6MAX_PREFLOP_VERSION).kind).toBe("miss");
    expect(store.getBaseline(chartSpot, chartKey, [HU_PREFLOP_ID], HU_PREFLOP_VERSION).kind).toBe("miss");
    expect(record.datasetId).not.toBe(EDUCATIONAL_6MAX_PREFLOP_ID);
  });

  it("grades the scripted Ah Kd 2c flop, including an empty line tag, and misses everything else", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const session = new BotSession({
      seats: presetById("heads-up").seats,
      difficulty: "teaching",
      buttonId: 1,
      studyDeal: { deck: studyDeck() },
      botPauseMs: 0,
    });
    const observation = session.observationForTrainer();
    expect(observation).not.toBeNull();
    const flop = observation as PlayerObservation;
    expect(flop.street).toBe("flop");
    expect(flop.holeCards.map((card) => `${card.rank}${card.suit}`).join(" ")).toBe("2h 2d");
    expect(flop.board.map((card) => `${card.rank}${card.suit}`).join(" ")).toBe("14h 13d 2c");

    const spot = classifySpotKey(flop, { format: "hu-cash", objective: "chip-ev" });
    expect(typeof spot.line).toBe("object");
    if (typeof spot.line === "object") expect(spot.line.lineTag).toBe("");
    expect(spot.unknownFlags).not.toContain("line-tag-outside-library");

    const saved = await recordTableHeroDecision(
      { observation: flop, heroAction: CHECK, handKey: session.handKey(), seatCount: 2 },
      { format: "hu-cash", store, adapter, libraryUrl: host.url },
    );
    expect(saved.note).toMatch(/Солверное приближение/);
    expect(saved.note).toMatch(/iter640/);
    expect(saved.note).not.toMatch(/\bGTO\b/);
    const record = (await adapter.listDecisions())[0]!;
    expect(record.datasetId).toBe(PILOT_DATASET_ID);
    expect(record.datasetVersion).toBe(PILOT_DATASET_VERSION);
    expect(record.qualityLabel).toBe("solver-approximation");
    expect(record.strategySource).toBeTruthy();
    expect(record.grading.grade).toBe("mixed-ok");
    expect(record.grading.method).toBe("solver-frequency");
    expect(record.grading.evLossAvailable).toBe(false);
    expect(record.grading.evLoss).toBeUndefined();
    const frozen = JSON.stringify(record);

    const fold = await processDecision({
      observation: flop,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: FOLD,
      source: "table",
      decideFirst: true,
      decisionKey: "flop-fold",
      libraryUrl: host.url,
    });
    expect(fold.record!.grading.grade).toBe("ungraded");
    expect(fold.record!.grading.evLossAvailable).toBe(false);
    expect(fold.advice.recommendationSource).toBe("strategy-baseline");

    const otherBoard = {
      ...flop,
      board: parseCards("Kh 8d 3c"),
      frame: flop.frame + 1,
    };
    const boardMiss = await processDecision({
      observation: otherBoard,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: CHECK,
      source: "table",
      decideFirst: true,
      decisionKey: "other-board",
      libraryUrl: host.url,
    });
    expect(boardMiss.record!.grading.grade).toBe("ungraded");
    expect(boardMiss.advice.recommendationSource).toBe("insufficient-data");
    expect(boardMiss.advice.lookup.kind).toBe("miss");

    const shortStack = {
      ...flop,
      frame: flop.frame + 2,
      seats: flop.seats.map((seat) => ({ ...seat, stack: 50, contributed: 0 })),
    };
    const stackMiss = await processDecision({
      observation: shortStack,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: CHECK,
      source: "table",
      decideFirst: true,
      decisionKey: "other-stack",
      libraryUrl: host.url,
    });
    expect(stackMiss.record!.grading.grade).toBe("ungraded");
    expect(stackMiss.advice.lookup.kind).toBe("miss");

    const foreign = await lookupLibraryHand(
      {
        datasetId: PILOT_DATASET_ID,
        datasetVersion: "iter999",
        handKey: "2h2d",
        spot: boardMiss.snapshot.spot,
      },
      host.url,
    );
    expect(foreign.kind).toBe("miss");

    const down = await processDecision({
      observation: { ...flop, frame: flop.frame + 3 },
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: CHECK,
      source: "table",
      decideFirst: true,
      decisionKey: "host-down",
      libraryUrl: "http://127.0.0.1:9",
    });
    expect(down.record!.grading.grade).toBe("ungraded");
    expect(down.advice.lookup).toMatchObject({ kind: "miss", detail: "helper-unavailable" });
    expect(down.advice.recommendationSource).toBe("insufficient-data");
    expect(down.record!.baselineMix ?? null).toBeNull();

    const later = await processDecision({
      observation: {
        ...flop,
        frame: flop.frame + 4,
        street: "turn",
        board: [...flop.board, parseCards("3c")[0]!],
      },
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: CHECK,
      source: "table",
      decideFirst: true,
      decisionKey: "later-street",
      libraryUrl: host.url,
    });
    expect(later.record!.id).not.toBe(record.id);
    const storedFlop = (await adapter.listDecisions()).find((item) => item.id === record.id)!;
    expect(JSON.stringify(storedFlop)).toBe(frozen);

    const snapshot = (await adapter.listArchives()).length >= 0
      ? await adapter.getSnapshot(storedFlop.snapshotRef)
      : null;
    expect(snapshot).not.toBeNull();
    const reopened = openStoredReview({ record: storedFlop, snapshot: snapshot!, store });
    const text = reopened.lines.join("\n");
    expect(text).toMatch(/Сохранённая оценка: mixed-ok/);
    expect(text).toMatch(/не пересчитывается/);
    expect(text).toMatch(/iter640/);
    expect(JSON.stringify(storedFlop)).toBe(frozen);
    expect(storedFlop.grading.evLossAvailable).toBe(false);
  });
});
