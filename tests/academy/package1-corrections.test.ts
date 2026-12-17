import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isMastered } from "../../src/academy/curriculum.js";
import { clearProcessedDecisionKeys, processDecision } from "../../src/academy/learning-loop.js";
import { createSrsItem, upsertSrs } from "../../src/academy/srs.js";
import { studyDeck } from "../../src/academy/study-deal.js";
import { Hand } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { classifySpotKey, matchHuPreflopShelf } from "../../src/strategy/classify.js";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { HU_PREFLOP_ID } from "../../src/strategy/datasets/hu-preflop-shelf1.js";
import { handKeyFromObservation } from "../../src/strategy/hand-key.js";
import { listenLibraryHost, type LibraryHost } from "../../src/strategy/postflop-library/host.js";
import { spotFingerprint, StrategyStore } from "../../src/strategy/store.js";
import type { HeroActionTaken } from "../../src/strategy/types.js";
import { TrainerPort } from "../../src/ui/table/trainer-port.js";
import { presetById } from "../../src/ui/table/bot-presets.js";
import { BotSession } from "../../src/ui/table/bot-session.js";
import { openStoredReview } from "../../src/academy/review-open.js";
import { recordTableHeroDecision } from "../../src/academy/table-bridge.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

const LIBRARY_ROOT = join(homedir(), "Library", "Application Support", "Personal Poker Academy", "library");

function raise(to: number): HeroActionTaken {
  return { type: "raise", toChips: to, amountAdded: to, unit: "chips", allIn: false };
}

function check(): HeroActionTaken {
  return { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false };
}

function huHand(): Hand {
  return new Hand({
    stacks: [200, 200],
    button: 1,
    smallBlind: 1,
    bigBlind: 2,
    deck: studyDeck(),
  });
}

describe("package 1 corrections", () => {
  let host: LibraryHost;

  beforeAll(async () => {
    host = await listenLibraryHost({ port: 0, root: LIBRARY_ROOT });
  });

  afterAll(async () => {
    await host.close();
  });

  it("matches only the solved 2.5bb open, 10bb 3-bet and 40bb 4-bet", async () => {
    clearProcessedDecisionKeys();
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const opened = huHand();
    const unopened = observe(opened, 1, { frame: opened.frameCount() - 1 });
    expect(matchHuPreflopShelf(unopened)).toBe("hu-preflop:unopened:HU_BTN");
    const saved = await processDecision({
      observation: unopened,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: raise(5),
      source: "table",
      decideFirst: true,
      decisionKey: "open-2.5",
    });
    expect(saved.record!.datasetId).toBe(HU_PREFLOP_ID);
    expect(saved.record!.grading.grade).toBe("mixed-ok");

    const priced = huHand();
    priced.act({ seat: 1, type: "raise", to: 5 });
    const facing = observe(priced, 0, { frame: priced.frameCount() - 1 });
    expect(matchHuPreflopShelf(facing)).toBe("hu-preflop:facing-open:HU_BB");
    const facingSaved = await processDecision({
      observation: facing,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: { type: "call", toChips: null, amountAdded: 3, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "face-2.5",
    });
    expect(facingSaved.record!.grading.grade).toBe("mixed-ok");
    expect(facingSaved.record!.datasetId).toBe(HU_PREFLOP_ID);

    const other = huHand();
    other.act({ seat: 1, type: "raise", to: 8 });
    const otherOpen = observe(other, 0, { frame: other.frameCount() - 1 });
    expect(matchHuPreflopShelf(otherOpen)).toBeNull();
    expect(classifySpotKey(otherOpen, { format: "hu-cash", objective: "chip-ev" }).unknownFlags).toContain(
      "hu-preflop-price-unconfirmed",
    );
    const otherSaved = await processDecision({
      observation: otherOpen,
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "open-4bb",
    });
    expect(otherSaved.advice.lookup.kind).toBe("miss");
    expect(otherSaved.record!.grading.grade).toBe("ungraded");
    expect(otherSaved.record!.baselineMix ?? null).toBeNull();
    expect(otherSaved.advice.recommendationSource).toBe("insufficient-data");
    expect(spotFingerprint(classifySpotKey(facing, { format: "hu-cash", objective: "chip-ev" }))).not.toBe(
      spotFingerprint(classifySpotKey(otherOpen, { format: "hu-cash", objective: "chip-ev" })),
    );

    const three = huHand();
    three.act({ seat: 1, type: "raise", to: 5 });
    three.act({ seat: 0, type: "raise", to: 20 });
    const facingThree = observe(three, 1, { frame: three.frameCount() - 1 });
    expect(matchHuPreflopShelf(facingThree)).toBe("hu-preflop:facing-3bet:HU_BTN");
    const wrongThree = huHand();
    wrongThree.act({ seat: 1, type: "raise", to: 5 });
    wrongThree.act({ seat: 0, type: "raise", to: 24 });
    expect(matchHuPreflopShelf(observe(wrongThree, 1, { frame: wrongThree.frameCount() - 1 }))).toBeNull();

    const four = huHand();
    four.act({ seat: 1, type: "raise", to: 5 });
    four.act({ seat: 0, type: "raise", to: 20 });
    four.act({ seat: 1, type: "raise", to: 80 });
    const facingFour = observe(four, 0, { frame: four.frameCount() - 1 });
    expect(matchHuPreflopShelf(facingFour)).toBe("hu-preflop:facing-4bet-plus:HU_BB");
    const wrongFour = huHand();
    wrongFour.act({ seat: 1, type: "raise", to: 5 });
    wrongFour.act({ seat: 0, type: "raise", to: 20 });
    wrongFour.act({ seat: 1, type: "raise", to: 60 });
    expect(matchHuPreflopShelf(observe(wrongFour, 0, { frame: wrongFour.frameCount() - 1 }))).toBeNull();

    const limp = huHand();
    limp.act({ seat: 1, type: "call" });
    expect(matchHuPreflopShelf(observe(limp, 0, { frame: limp.frameCount() - 1 }))).toBeNull();
  });

  it("opens a pure heads-up miss without calling the saved grade heuristic", async () => {
    clearProcessedDecisionKeys();
    const store = new StrategyStore();
    const adapter = new MemoryStorageAdapter();
    const other = huHand();
    other.act({ seat: 1, type: "raise", to: 8 });
    const saved = await processDecision({
      observation: observe(other, 0, { frame: other.frameCount() - 1 }),
      config: { format: "hu-cash", objective: "chip-ev" },
      store,
      adapter,
      heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
      source: "table",
      decideFirst: true,
      decisionKey: "archive-open-4bb",
    });
    expect(saved.record!.qualityLabel).toBeUndefined();
    expect(saved.record!.grading.grade).toBe("ungraded");
    expect(saved.record!.baselineMix ?? null).toBeNull();
    const frozen = JSON.stringify(saved.record);
    const opened = openStoredReview({
      record: saved.record!,
      snapshot: saved.snapshot,
      store,
    });
    expect(opened.lines[0]).toBe(
      "Подтверждённой стратегии для этого спота нет. Сохранённая оценка остаётся без изменений.",
    );
    expect(opened.lines.join("\n")).not.toMatch(/эвристич/i);
    expect(opened.recommendationShown).toBe(false);
    expect(JSON.stringify(saved.record)).toBe(frozen);
    expect((await adapter.listDecisions()).find((item) => item.id === saved.record!.id)!.grading).toEqual(
      saved.record!.grading,
    );
  });

  it("keeps a heads-up grade off the 6-max curriculum, SRS and mastery", async () => {
    clearProcessedDecisionKeys();
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new MemoryStorageAdapter();
    const due = createSrsItem({
      id: "srs-cash6",
      nodeId: "cash6-preflop-unopened",
      skillLayer: "knowledge",
      now: new Date(Date.now() - 86_400_000),
    });
    await adapter.savePlayerModel(upsertSrs(emptyPlayerModel(), due));
    const before = JSON.stringify((await adapter.getPlayerModel())!.srs);

    const opened = huHand();
    for (let index = 0; index < 3; index += 1) {
      await processDecision({
        observation: observe(opened, 1, { frame: opened.frameCount() - 1 }),
        config: { format: "hu-cash", objective: "chip-ev" },
        store,
        adapter,
        heroAction: raise(5),
        source: "table",
        decideFirst: true,
        decisionKey: `hu-stat-${index}`,
      });
    }
    const model = (await adapter.getPlayerModel())!;
    expect(JSON.stringify(model.srs)).toBe(before);
    expect(model.evidenceByNode["cash6-preflop-unopened"]).toBeUndefined();
    expect(Object.keys(model.axes).some((key) => key.startsWith("cash6"))).toBe(false);
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);

    const chart = unopenedUtgAa();
    const chartSpot = classifySpotKey(chart, CONFIG_6MAX);
    const chartHit = store.getBaseline(
      chartSpot,
      handKeyFromObservation(chart),
      [EDUCATIONAL_6MAX_PREFLOP_ID],
      EDUCATIONAL_6MAX_PREFLOP_VERSION,
    );
    expect(chartHit.kind).toBe("hit");
    if (chartHit.kind !== "hit") return;
    const chosen = chartHit.node.mix.actions.find((action) => action.frequency > 0)!;
    const chartSaved = await processDecision({
      observation: chart,
      config: CONFIG_6MAX,
      store,
      adapter,
      heroAction: {
        type: chosen.type,
        toChips: chosen.toChips ?? null,
        amountAdded: chosen.toChips ?? null,
        unit: "chips",
        allIn: false,
      },
      source: "table",
      decideFirst: true,
      decisionKey: "chart-stat",
    });
    expect(chartSaved.record!.datasetId).toBe(EDUCATIONAL_6MAX_PREFLOP_ID);
    expect(chartSaved.record!.grading.grade).toBe("mixed-ok");
    const after = (await adapter.getPlayerModel())!;
    expect(Object.keys(after.axes).some((key) => key.startsWith("6max-cash"))).toBe(true);
    expect(isMastered(after, "cash6-preflop-unopened")).toBe(false);
  });

  it("hides the trainer recommendation on a heads-up miss and keeps the study grade", async () => {
    const port = new TrainerPort();
    port.setMode("immediate");
    const other = huHand();
    other.act({ seat: 1, type: "raise", to: 8 });
    const view = observe(other, 0, { frame: other.frameCount() - 1 });
    const shown = port.build({
      observation: view,
      isHeroToAct: true,
      handKey: "hu-miss",
      logLength: view.actions.length,
      withholdRecommendation: true,
      withholdKind: "library",
    });
    expect(shown.recommendationRu).toBeNull();
    expect(shown.alternativeLines).toEqual([]);
    expect(shown.statusRu).toMatch(/библиотека HU/);

    clearProcessedDecisionKeys();
    const session = new BotSession({
      seats: presetById("heads-up").seats,
      difficulty: "teaching",
      buttonId: 1,
      studyDeal: { deck: studyDeck() },
      botPauseMs: 0,
    });
    const flop = session.observationForTrainer()!;
    const saved = await recordTableHeroDecision(
      { observation: flop, heroAction: check(), handKey: session.handKey(), seatCount: 2 },
      { format: "hu-cash", store: new StrategyStore(), adapter: new MemoryStorageAdapter(), libraryUrl: host.url },
    );
    expect(saved.note).toMatch(/mixed-ok/);
    expect(saved.note).toMatch(/iter640/);
  });
});
