import { describe, expect, it } from "vitest";
import { buildHandReplay } from "../../src/academy/archive-replay.js";
import { chipsInPlay } from "../../src/observation/observe.js";
import { openStoredReview } from "../../src/academy/review-open.js";
import { parseCards } from "../../src/domain/card.js";
import type { HandArchiveEntry } from "../../src/persist/types.js";
import { buildDecisionSnapshot } from "../../src/strategy/snapshot.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import type { DecisionRecord } from "../../src/strategy/types.js";
import { CONFIG_6MAX, unopenedUtgAa } from "./fixtures.js";

function snapshotOf(observation: ReturnType<typeof unopenedUtgAa>, archiveId: string) {
  return buildDecisionSnapshot(observation, CONFIG_6MAX, { handArchiveId: archiveId });
}

function recordFor(snapshot: ReturnType<typeof snapshotOf>): DecisionRecord {
  return {
    id: `dec-${snapshot.id}`,
    at: "2026-06-01T00:00:00.000Z",
    source: "table",
    decideFirst: true,
    snapshotRef: snapshot.id,
    spot: snapshot.spot,
    heroHandClass: "AA",
    legalActions: [],
    heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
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
  };
}

describe("просмотр сохранённых кадров", () => {
  it("показывает только один кадр и не достраивает продолжение", () => {
    const observation = unopenedUtgAa();
    const snapshot = snapshotOf(observation, "hand-one");
    const replay = buildHandReplay({ snapshot, archive: null });
    expect(replay.frames.map((frame) => frame.frame)).toEqual([observation.frame]);
    expect(replay.frames[0]?.graded).toBe(true);
    expect(replay.frames[0]?.streetRu).toBe("Префлоп");
    expect(replay.frames[0]?.pot).toBe(chipsInPlay(observation));
    expect(observation.pot).toBe(3);
    expect(replay.frames[0]?.hole).toBe("As Ah");
    expect(replay.frames[0]?.actions).toEqual([]);
    expect(replay.frames[0]?.actionsNoteRu).toMatch(/Несохранённые ходы не восстанавливаются/);
    expect(replay.missingNeighborsRu).toMatch(/Соседних сохранённых кадров нет/);
    expect(replay.showdownRu).toBeNull();
  });

  it("ставит соседние кадры по порядку и не отдаёт поздний борд в оценку", () => {
    const early = unopenedUtgAa();
    const later = {
      ...early,
      frame: early.frame + 3,
      street: "flop" as const,
      board: parseCards("9h 8d 3c"),
      pot: 20,
      toCall: 0,
      actions: [
        {
          seat: 4,
          street: "preflop" as const,
          action: { seat: 4, type: "call" as const },
          checkWasAvailable: false,
        },
      ],
    };
    const snapshot = snapshotOf(early, "hand-two");
    const archive: HandArchiveEntry = {
      id: "hand-two",
      createdAt: "2026-06-01T00:00:00.000Z",
      format: "6max-cash",
      frames: [
        { frame: later.frame, observation: later },
        { frame: early.frame, observation: early },
      ],
      decisionSnapshotIds: [snapshot.id],
    };
    const replay = buildHandReplay({ snapshot, archive });
    expect(replay.frames.map((frame) => frame.frame)).toEqual([early.frame, later.frame]);
    expect(replay.frames[0]?.graded).toBe(true);
    expect(replay.frames[1]?.graded).toBe(false);
    expect(replay.frames[1]?.board).toBe("9h 8d 3c");
    expect(replay.frames[1]?.actions).toEqual(["Место 4: колл"]);
    expect(replay.missingNeighborsRu).toBeNull();

    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    const lines = openStoredReview({ record: recordFor(snapshot), snapshot, store }).lines.join("\n");
    expect(lines).not.toContain("9h");
    expect(openStoredReview({ record: recordFor(snapshot), snapshot, store }).lines.join("\n")).toBe(lines);
  });
});
