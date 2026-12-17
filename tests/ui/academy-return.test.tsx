/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { recordTableHeroDecision, setAcademyAdapterForTests } from "../../src/academy/table-bridge.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { App } from "../../src/ui/App.js";

const FOLD = {
  type: "fold" as const,
  toChips: null,
  amountAdded: null,
  unit: "chips" as const,
  allIn: false,
};

function deal(seed: number): Hand {
  return new Hand({
    stacks: [200, 200, 200, 200, 200, 200],
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    random: seededRandomSource(seed),
  });
}

function opening(seed: number) {
  const hand = deal(seed);
  const seat = hand.actor();
  if (seat === null) throw new Error("нет хода");
  return observe(hand, seat, { frame: hand.frameCount() - 1 });
}

function show(hash: string) {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

afterEach(() => {
  cleanup();
  window.location.hash = "";
  setAcademyAdapterForTests(null);
});

describe("Academy читает решение после возврата со стола", () => {
  it("показывает новые решения без перезагрузки и не дублирует их", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    setAcademyAdapterForTests(adapter);
    window.location.hash = "#trainer";
    render(<App />);
    expect((await screen.findByTestId("path-no-decision")).textContent).toMatch(/нет/);

    const first = opening(1);
    show("#bots");
    await recordTableHeroDecision(
      { observation: first, heroAction: FOLD, handKey: "return-1", seatCount: 6 },
      { format: "6max-cash", adapter, store },
    );
    show("#trainer");
    expect((await screen.findByTestId("path-decision")).textContent).toMatch(/fold/);
    const frame = await screen.findByTestId("archive-view");
    expect(frame.textContent).toContain("Банк 3");
    expect(frame.textContent).toContain("До колла 2");
    expect(frame.textContent).not.toContain("100%");

    const second = opening(2);
    show("#table");
    await recordTableHeroDecision(
      {
        observation: second,
        heroAction: {
          type: "call",
          toChips: second.toCall,
          amountAdded: second.toCall,
          unit: "chips",
          allIn: false,
        },
        handKey: "return-2",
        seatCount: 6,
      },
      { format: "6max-cash", adapter, store },
    );
    show("#trainer");
    await waitFor(() => expect(screen.getByTestId("path-decision").textContent).toMatch(/call/));
    expect(screen.queryByTestId("path-no-decision")).toBeNull();

    show("#bots");
    show("#trainer");
    await waitFor(() => expect(screen.getByTestId("path-decision").textContent).toMatch(/call/));
    const saved = await adapter.listDecisions();
    expect(saved).toHaveLength(2);
    expect(new Set(saved.map((record) => record.id)).size).toBe(2);
  });
});
