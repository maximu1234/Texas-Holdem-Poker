import { describe, expect, it } from "vitest";
import { evidenceLayerForDrill } from "../../src/academy/drills.js";
import { isMastered } from "../../src/academy/curriculum.js";
import { applyLayerEvidence } from "../../src/academy/player-model.js";
import { explainLookupMiss, openStoredReview } from "../../src/academy/review-open.js";
import { recordTableHeroDecision } from "../../src/academy/table-bridge.js";
import { parseCards } from "../../src/domain/card.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { unopenedUtgAa } from "./fixtures.js";

const FOLD = {
  type: "fold" as const,
  toChips: null,
  amountAdded: null,
  unit: "chips" as const,
  allIn: false,
};

describe("learning cycle: archive, review, drill evidence", () => {
  it("records only the decision-time frame and restores it from a backup", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    const observation = unopenedUtgAa();
    const handKey = "hand-cycle-1";
    const saved = await recordTableHeroDecision(
      { observation, handKey, heroAction: FOLD, seatCount: 6 },
      { format: "hu-cash", adapter, store },
    );
    expect(saved.recorded).toBe(true);

    const later = {
      ...observation,
      frame: observation.frame + 1,
      street: "flop" as const,
      board: parseCards("2c 3d 4h"),
    };
    await recordTableHeroDecision(
      {
        observation: later,
        handKey,
        heroAction: { ...FOLD, type: "check" },
        seatCount: 6,
      },
      { format: "hu-cash", adapter, store },
    );

    const archive = (await adapter.listArchives())[0]!;
    expect(archive.id).toBe(handKey);
    expect(archive.showdownSummary).toBeUndefined();
    expect(archive.frames.map((frame) => frame.frame)).toEqual([
      observation.frame,
      later.frame,
    ]);
    expect(archive.decisionSnapshotIds).toHaveLength(2);
    expect(JSON.stringify(archive)).not.toMatch(/showdown-view/);

    const first = await adapter.getSnapshot(archive.decisionSnapshotIds[0]!);
    const second = await adapter.getSnapshot(archive.decisionSnapshotIds[1]!);
    expect(first!.observation.board).toEqual([]);
    expect(first!.observation.street).toBe("preflop");
    expect(second!.observation.board).toHaveLength(3);
    expect(JSON.stringify(first)).not.toMatch(/showdown-view/);
    expect(JSON.stringify(second)).not.toMatch(/showdown-view/);

    const record = (await adapter.listDecisions()).find((item) => item.snapshotRef === first!.id)!;
    const review = openStoredReview({ record, snapshot: first!, store });
    const text = review.lines.join("\n");
    expect(review.recommendationShown).toBe(false);
    expect(text).toMatch(/position-ambiguous/);
    expect(text).toMatch(/Причина ungraded: no-baseline/);
    expect(text).toMatch(/Подходящий baseline отсутствует/);
    expect(text).toMatch(/EV loss недоступен/);
    expect(text).not.toMatch(/\bGTO\b/i);
    expect(text).not.toMatch(/showdown/);

    const flopRecord = (await adapter.listDecisions()).find(
      (item) => item.snapshotRef === second!.id,
    )!;
    const flopReview = openStoredReview({ record: flopRecord, snapshot: second!, store });
    expect(flopReview.lines.join("\n")).toMatch(/Постфлоп-покрытия для этого спота нет/);
    expect(flopReview.recommendationShown).toBe(false);

    const restored = new MemoryStorageAdapter();
    await restored.importBackup(await adapter.exportBackup(), "replace");
    const again = (await restored.listArchives())[0]!;
    expect(again.decisionSnapshotIds).toEqual(archive.decisionSnapshotIds);
    const restoredSnap = await restored.getSnapshot(again.decisionSnapshotIds[0]!);
    expect(restoredSnap!.observation.board).toEqual([]);
    expect(restoredSnap!.handArchiveId).toBe(handKey);
  });

  it("drill evidence matches the skill the drill actually tests", () => {
    expect(evidenceLayerForDrill("math-pot-odds")).toBe("knowledge");
    expect(evidenceLayerForDrill("math-outs")).toBe("knowledge");
    expect(evidenceLayerForDrill("math-call-ev")).toBe("knowledge");
    expect(evidenceLayerForDrill("mixed-frequency-awareness")).toBe("recognition");

    let model = emptyPlayerModel();
    model = applyLayerEvidence(model, {
      evidenceId: "drill:outs:knowledge",
      nodeId: "foundations-outs",
      layer: evidenceLayerForDrill("math-outs"),
      success: true,
    });
    model = applyLayerEvidence(model, {
      evidenceId: "drill:mix:recognition",
      nodeId: "cash6-preflop-unopened",
      layer: evidenceLayerForDrill("mixed-frequency-awareness"),
      success: true,
    });
    expect(isMastered(model, "foundations-outs")).toBe(false);
    expect(isMastered(model, "cash6-preflop-unopened")).toBe(false);
    expect(model.evidenceByNode["foundations-outs"]?.layers).toEqual(["knowledge"]);
    expect(model.evidenceByNode["cash6-preflop-unopened"]?.layers).toEqual(["recognition"]);
  });

  it("names each lookup miss without inventing a baseline", () => {
    expect(explainLookupMiss({ kind: "miss", reason: "format-mismatch" })).toMatch(/Format mismatch/);
    expect(explainLookupMiss({ kind: "miss", reason: "no-dataset" })).toMatch(/Baseline отсутствует/);
    expect(
      explainLookupMiss({
        kind: "miss",
        reason: "unknown-required-field",
        detail: "line-tag-outside-library",
      }),
    ).toMatch(/Постфлоп-покрытия нет/);
  });
});
