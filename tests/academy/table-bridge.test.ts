import { beforeEach, describe, expect, it } from "vitest";
import {
  clearProcessedDecisionKeys,
  processDecision,
} from "../../src/academy/learning-loop.js";
import {
  heroActionFromUi,
  recordTableHeroDecision,
  setAcademyAdapterForTests,
} from "../../src/academy/table-bridge.js";
import { buildNextStudyPlan } from "../../src/academy/next-study.js";
import { ensurePlayerModel } from "../../src/academy/player-model.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import type { DecisionRecord } from "../../src/strategy/types.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { buildDecisionSnapshot } from "../../src/strategy/snapshot.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

describe("Trainer → Academy table bridge", () => {
  beforeEach(() => {
    clearProcessedDecisionKeys();
    setAcademyAdapterForTests(new MemoryStorageAdapter());
  });

  it("recordTableHeroDecision writes DecisionRecord and updates model", async () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new MemoryStorageAdapter();
    setAcademyAdapterForTests(adapter);

    const obs = unopenedUtgAa();
    const result = await recordTableHeroDecision(
      {
        observation: obs,
        heroAction: heroActionFromUi("raise", { to: 6, amountAdded: 4 }),
        handKey: "hu-test-1",
        seatCount: 6,
      },
      { format: "6max-cash", store, adapter },
    );
    expect(result.recorded).toBe(true);
    const decisions = await adapter.listDecisions();
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.source).toBe("table");
    const model = ensurePlayerModel(await adapter.getPlayerModel());
    expect(model.appliedEvidenceIds?.some((id) => id.startsWith("decision:"))).toBe(true);
    expect(model.evidenceByNode["cash6-preflop-unopened"]?.layers ?? []).not.toContain(
      "application",
    );
    const plan = buildNextStudyPlan(model);
    expect(plan.items.length).toBeGreaterThan(0);
  });

  it("duplicate decision is skipped", async () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new MemoryStorageAdapter();
    const obs = unopenedUtgAa();
    const action = heroActionFromUi("raise", { to: 6 });
    const first = await recordTableHeroDecision(
      { observation: obs, heroAction: action, handKey: "dup-1", seatCount: 6 },
      { format: "6max-cash", store, adapter },
    );
    const second = await recordTableHeroDecision(
      { observation: obs, heroAction: action, handKey: "dup-1", seatCount: 6 },
      { format: "6max-cash", store, adapter },
    );
    expect(first.recorded).toBe(true);
    expect(second.recorded).toBe(false);
    expect(await adapter.listDecisions()).toHaveLength(1);
  });

  it("two HU hand keys with the same action both persist", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    const obs = unopenedUtgAa();
    const action = heroActionFromUi("fold");
    const first = await recordTableHeroDecision(
      { observation: obs, heroAction: action, handKey: "hu-1-a", seatCount: 2 },
      { format: "hu-cash", store, adapter },
    );
    const second = await recordTableHeroDecision(
      { observation: obs, heroAction: action, handKey: "hu-2-b", seatCount: 2 },
      { format: "hu-cash", store, adapter },
    );
    expect(first.recorded).toBe(true);
    expect(second.recorded).toBe(true);
    const decisions = await adapter.listDecisions();
    expect(decisions).toHaveLength(2);
    expect(new Set(decisions.map((d) => d.id)).size).toBe(2);
  });

  it("R5: snapshot builder rejects showdown; processDecision uses observation only", async () => {
    expect(() =>
      buildDecisionSnapshot({ kind: "showdown-view" } as never, CONFIG_6MAX),
    ).toThrow(/R5/);

    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new MemoryStorageAdapter();
    const { record } = await processDecision({
      observation: unopenedUtgAa(),
      config: CONFIG_6MAX,
      store,
      adapter,
      heroAction: heroActionFromUi("fold"),
      source: "table",
      decideFirst: true,
      decisionKey: "r5-1",
    });
    expect(JSON.stringify(record)).not.toMatch(/showdown-view/);
    expect(JSON.stringify(record)).not.toMatch(/"seed"/);
  });

  it("a failed save does not block a later write and does not duplicate the record", async () => {
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const adapter = new FlakyStorage();
    const input = {
      observation: unopenedUtgAa(),
      heroAction: heroActionFromUi("fold"),
      handKey: "save-fail-1",
      seatCount: 2,
    };
    const bridge = { format: "hu-cash" as const, store, adapter };
    await expect(recordTableHeroDecision(input, bridge)).rejects.toThrow(/localStorage/);
    expect(await adapter.listDecisions()).toHaveLength(0);

    adapter.fail = false;
    const saved = await recordTableHeroDecision(input, bridge);
    expect(saved.recorded).toBe(true);
    const again = await recordTableHeroDecision(input, bridge);
    expect(again.recorded).toBe(false);
    expect(again.reason).toBe("duplicate");
    expect(await adapter.listDecisions()).toHaveLength(1);
  });
});

class FlakyStorage extends MemoryStorageAdapter {
  fail = true;
  override async appendDecision(record: DecisionRecord): Promise<void> {
    if (this.fail) throw new Error("localStorage quota");
    return super.appendDecision(record);
  }
}
