import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { academyAdvise, clearProcessedDecisionKeys, processDecision } from "../../src/academy/learning-loop.js";
import { applyDecisionToPlayerModel } from "../../src/academy/player-model.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { academyNoteFromRecord } from "../../src/academy/table-bridge.js";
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

function betTo(to: number): HeroActionTaken {
  return { type: "bet", toChips: to, amountAdded: to, unit: "chips", allIn: false };
}

function flopRootHand(): Hand {
  const hand = new Hand({
    stacks: [200, 200],
    button: 1,
    smallBlind: 1,
    bigBlind: 2,
    deck: studyDeck(),
  });
  hand.act({ seat: 1, type: "raise", to: 5 });
  hand.act({ seat: 0, type: "call" });
  return hand;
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
    const syncAdvice = academyAdvise({
      observation: flop,
      config: { format: "hu-cash", objective: "chip-ev", datasetVersion: PILOT_DATASET_VERSION },
      store: new StrategyStore(),
      heroAction: CHECK,
    });
    expect(syncAdvice.recommendationSource).toBe("insufficient-data");
    expect(syncAdvice.baseline).toBeNull();
    expect(syncAdvice.gradingPreview?.method).not.toBe("heuristic-scoring");
    expect(syncAdvice.lookup).toMatchObject({ kind: "miss", detail: "not-in-browser-store" });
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
    expect(reopened.lines[0]).toMatch(/Сохранённая оценка солверного приближения/);
    expect(text).toMatch(/Сохранённая оценка: mixed-ok/);
    expect(text).toMatch(/не пересчитывается/);
    expect(text).toMatch(/iter640/);
    expect(JSON.stringify(storedFlop)).toBe(frozen);
    expect(storedFlop.grading.evLossAvailable).toBe(false);
  });

  it("grades the same study hand on flop, turn 3c and river 4c without rewriting earlier streets", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const session = new BotSession({
      seats: presetById("heads-up").seats,
      difficulty: "teaching",
      buttonId: 1,
      studyDeal: { deck: studyDeck() },
      botPauseMs: 0,
    });
    const streets = ["flop", "turn", "river"] as const;
    const paths = [
      "flop",
      "flop/HU_BB:check/HU_BTN:check/turn:3c",
      "flop/HU_BB:check/HU_BTN:check/turn:3c/HU_BB:check/HU_BTN:check/river:4c",
    ];
    const frozen: string[] = [];
    let model = emptyPlayerModel();
    for (let index = 0; index < streets.length; index += 1) {
      const observation = session.observationForTrainer();
      expect(observation?.street).toBe(streets[index]);
      expect(observation?.actor).toBe(observation?.seat);
      const before = new Set((await adapter.listDecisions()).map((item) => item.id));
      const saved = await recordTableHeroDecision(
        {
          observation: observation!,
          heroAction: CHECK,
          handKey: "study-four-streets",
          seatCount: 2,
        },
        { format: "hu-cash", store, adapter, libraryUrl: host.url },
      );
      expect(saved.recorded).toBe(true);
      const record = (await adapter.listDecisions()).find((item) => !before.has(item.id))!;
      expect(record.spot.street).toBe(streets[index]);
      expect(record.spot.actionHistoryKey).toBe(paths[index]);
      expect(record.grading.grade).toBe("mixed-ok");
      expect(record.grading.method).toBe("solver-frequency");
      expect(record.qualityLabel).toBe("solver-approximation");
      expect(record.datasetVersion).toBe(PILOT_DATASET_VERSION);
      expect(record.grading.evLossAvailable).toBe(false);
      expect(record.baselineMix?.actions.some((action) => action.type === "check" && action.frequency > 0)).toBe(true);
      expect(academyNoteFromRecord(record)).toMatch(/не оптимальность/);
      expect(academyNoteFromRecord(record)).toMatch(/Сходимость не заявлена/);
      model = applyDecisionToPlayerModel(model, record);
      frozen.push(JSON.stringify(record));
      session.actHero({ type: "check" });
    }
    expect(session.snapshot().phase).toBe("showdown");
    const stored = await adapter.listDecisions();
    expect(stored.map((item) => JSON.stringify(item))).toEqual(frozen);
    const boards = await Promise.all(stored.map(async (item) => (await adapter.getSnapshot(item.snapshotRef))!.observation.board));
    expect(boards.map((board) => board.length)).toEqual([3, 4, 5]);
    expect(boards[0]!.some((card) => card.rank === 3 || card.rank === 4)).toBe(false);
    expect(boards[1]!.some((card) => card.rank === 4)).toBe(false);
    expect(boards[2]!.at(-1)).toMatchObject({ rank: 4, suit: "c" });
    expect(JSON.stringify(model)).toBe(JSON.stringify(emptyPlayerModel()));
    const snapshot = await adapter.getSnapshot(stored[0]!.snapshotRef);
    const text = openStoredReview({ record: stored[0]!, snapshot: snapshot!, store }).lines.join("\n");
    expect(text).toMatch(/не оптимальность/);
    expect(text).not.toMatch(/river:4c/);
  });

  it("misses a turn line whose bet size is not in the tree and does not invent a grade", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const hand = new Hand({
      stacks: [200, 200],
      button: 1,
      smallBlind: 1,
      bigBlind: 2,
      deck: studyDeck(),
    });
    hand.act({ seat: 1, type: "raise", to: 5 });
    hand.act({ seat: 0, type: "call" });
    hand.act({ seat: 0, type: "check" });
    hand.act({ seat: 1, type: "bet", to: 8 });
    const observation = observe(hand, 0, { frame: hand.frameCount() - 1 });
    const saved = await processDecision({
      observation,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: FOLD,
      source: "table",
      decideFirst: true,
      decisionKey: "off-tree-bet",
      libraryUrl: host.url,
    });
    expect(saved.record!.grading.grade).toBe("ungraded");
    expect(saved.record!.grading.method).not.toBe("solver-frequency");
    expect(saved.record!.baselineMix ?? null).toBeNull();
    expect(saved.record!.qualityLabel).toBeUndefined();
    expect(saved.advice.lookup.kind).toBe("miss");
    expect(saved.advice.recommendationSource).toBe("insufficient-data");
    expect(academyNoteFromRecord(saved.record!)).toMatch(/не называется ошибкой/);
    expect(academyNoteFromRecord(saved.record!)).not.toMatch(/Узел найден/);
  });

  it("keeps a found node when the bet size is outside the row and shows that row", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const hand = flopRootHand();
    const observation = observe(hand, 0, { frame: hand.frameCount() - 1 });
    const saved = await processDecision({
      observation,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: betTo(2),
      source: "table",
      decideFirst: true,
      decisionKey: "flop-bet-2",
      libraryUrl: host.url,
    });
    const record = saved.record!;
    expect(record.grading.grade).toBe("ungraded");
    expect(record.grading.unavailableReason).toBe("unmapped-action");
    expect(record.grading.method).toBe("solver-frequency");
    expect(record.grading.frequencySelected).toBeUndefined();
    expect(record.grading.evLossAvailable).toBe(false);
    expect(record.qualityLabel).toBe("solver-approximation");
    expect(record.baselineMix?.actions.some((action) => action.type === "bet" && action.toChips === 5)).toBe(true);
    expect(saved.advice.recommendationSource).toBe("strategy-baseline");
    const note = academyNoteFromRecord(record);
    expect(note).toMatch(/Узел найден/);
    expect(note).toMatch(/Этого размера в опубликованном ряду нет/);
    expect(note).toMatch(/0\.967959463596344/);
    expect(note).not.toMatch(/Подходящей стратегии нет/);
    const frozen = JSON.stringify(record);
    const text = openStoredReview({ record, snapshot: saved.snapshot, store }).lines.join("\n");
    expect(text).toMatch(/этого размера нет в найденном ряду/);
    expect(text).toMatch(/0\.967959463596344/);
    expect(text).toMatch(/браузерном хранилище/);
    expect(text).not.toMatch(/недоступна/);
    expect(text).not.toMatch(/Подходящей стратегии нет/);
    expect(JSON.stringify(record)).toBe(frozen);
  });

  it("maps the published 5-chip bet on the same flop node", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const hand = flopRootHand();
    const saved = await processDecision({
      observation: observe(hand, 0, { frame: hand.frameCount() - 1 }),
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: betTo(5),
      source: "table",
      decideFirst: true,
      decisionKey: "flop-bet-5",
      libraryUrl: host.url,
    });
    expect(saved.record!.grading.grade).toBe("mixed-ok");
    expect(saved.record!.sizeMapStatus).toBe("mapped");
    expect(saved.record!.grading.method).toBe("solver-frequency");
    expect(academyNoteFromRecord(saved.record!)).toMatch(/Действие есть в опубликованном ряду/);
  });

  it("reopens a saved postflop grade from the record while the host is up and after it stops", async () => {
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const own = await listenLibraryHost({ port: 0, root: LIBRARY_ROOT });
    const hand = flopRootHand();
    const saved = await processDecision({
      observation: observe(hand, 0, { frame: hand.frameCount() - 1 }),
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: CHECK,
      source: "table",
      decideFirst: true,
      decisionKey: "reopen-host",
      libraryUrl: own.url,
    });
    const record = saved.record!;
    expect(record.grading.grade).toBe("mixed-ok");
    expect(record.provenanceId).toBeTruthy();
    const frozen = JSON.stringify(record);
    const whileUp = openStoredReview({ record, snapshot: saved.snapshot, store }).lines.join("\n");
    expect(whileUp).toMatch(/браузерном хранилище/);
    expect(whileUp).toMatch(/Сохранённая оценка не пересчитывается/);
    expect(whileUp).toMatch(record.provenanceId!);
    expect(whileUp).toMatch(/0\.967959463596344/);
    expect(whileUp).not.toMatch(/недоступна/);
    await own.close();
    const whileDown = openStoredReview({ record, snapshot: saved.snapshot, store }).lines.join("\n");
    expect(whileDown).toBe(whileUp);
    const later = await processDecision({
      observation: { ...saved.snapshot.observation, frame: saved.snapshot.observation.frame + 1 },
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: CHECK,
      source: "table",
      decideFirst: true,
      decisionKey: "reopen-host-down",
      libraryUrl: own.url,
    });
    expect(later.record!.grading.grade).toBe("ungraded");
    expect(later.advice.lookup).toMatchObject({ kind: "miss", detail: "helper-unavailable" });
    expect(JSON.stringify(record)).toBe(frozen);
    expect((await adapter.listDecisions()).find((item) => item.id === record.id)!.baselineMix).toEqual(record.baselineMix);
  });
});
