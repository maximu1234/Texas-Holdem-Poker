import { describe, expect, it } from "vitest";
import { buildHandReplay } from "../../src/academy/archive-replay.js";
import { gradeSavedFrame } from "../../src/academy/frame-guard.js";
import { parseCards } from "../../src/domain/card.js";
import type { HandArchiveEntry } from "../../src/persist/types.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { buildDecisionSnapshot } from "../../src/strategy/snapshot.js";
import { StrategyStore } from "../../src/strategy/store.js";
import type { DecisionRecord } from "../../src/strategy/types.js";
import { CONFIG_6MAX, postflopSrpIp } from "./fixtures.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

describe("оценка кадра не смотрит вперёд", () => {
  it("оставляет банк флопа и не берёт поздние карты, действия и шоудаун", () => {
    const flop = postflopSrpIp();
    const later = {
      ...flop,
      frame: flop.frame + 4,
      street: "river" as const,
      board: parseCards("9h 8d 3c Kc"),
      pot: 1,
      actions: [
        {
          seat: 1,
          street: "turn" as const,
          action: { seat: 1, type: "raise" as const, to: 50 },
          checkWasAvailable: false,
        },
      ],
    };
    const snapshot = buildDecisionSnapshot(flop, CONFIG_6MAX, { handArchiveId: "hand-flop" });
    const archive: HandArchiveEntry = {
      id: "hand-flop",
      createdAt: "2026-06-01T00:00:00.000Z",
      format: "6max-cash",
      frames: [
        { frame: flop.frame, observation: flop },
        { frame: later.frame, observation: later },
      ],
      showdownSummary: { phase: "showdown", potTotal: 777 },
      decisionSnapshotIds: [snapshot.id],
    };
    const record: DecisionRecord = {
      id: "dec-flop",
      at: "2026-06-01T00:00:00.000Z",
      source: "table",
      decideFirst: true,
      snapshotRef: snapshot.id,
      spot: snapshot.spot,
      heroHandClass: "AKs",
      legalActions: [],
      heroAction: { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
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
    const chart = store();
    const alone = gradeSavedFrame({ record, snapshot, archive: null, store: chart });
    const withLater = gradeSavedFrame({ record, snapshot, archive, store: chart });
    expect(withLater.lines.join("\n")).toBe(alone.lines.join("\n"));
    expect(withLater.pot).toBe(flop.pot);
    expect(snapshot.observation.pot).toBe(flop.pot);
    expect(archive.frames[0]?.observation.pot).toBe(flop.pot);
    expect(withLater.laterFramesIgnored).toBe(1);
    const text = withLater.lines.join("\n");
    expect(text).not.toContain("9h");
    expect(text).not.toContain("777");
    expect(text).not.toContain("50");

    const replay = buildHandReplay({ snapshot, archive });
    expect(replay.frames[0]?.pot).toBe(flop.pot);
    expect(replay.frames[0]?.actions.join(" ")).not.toContain("50");
    expect(replay.frames[1]?.actions.join(" ")).toContain("50");
    const emptyFlop = { ...flop, actions: [] };
    const emptyReplay = buildHandReplay({
      snapshot: buildDecisionSnapshot(emptyFlop, CONFIG_6MAX, { handArchiveId: "hand-flop" }),
      archive: {
        ...archive,
        frames: [
          { frame: emptyFlop.frame, observation: emptyFlop },
          { frame: later.frame, observation: later },
        ],
      },
    });
    expect(emptyReplay.frames[0]?.actions).toEqual([]);
    expect(emptyReplay.frames[0]?.actionsNoteRu).toMatch(/Несохранённые ходы не восстанавливаются/);
    expect(replay.potRecordRu).toMatch(new RegExp(`кадра ${flop.frame} равен ${flop.pot}`));
    expect(replay.potRecordRu).toMatch(/не подставляется/);
    expect(replay.showdownRu).toMatch(/777/);
    expect(gradeSavedFrame({ record, snapshot, archive, store: chart }).lines.join("\n")).toBe(text);
  });
});
