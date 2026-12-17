import { describe, expect, it } from "vitest";
import { CURRICULUM_V1, isMastered } from "../../src/academy/curriculum.js";
import { nodeKnowledge } from "../../src/academy/node-knowledge.js";
import { practiceTasks } from "../../src/academy/node-practice.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import {
  gradeRangeConstruction,
  rangeConstructionTasks,
  rangeEvidenceId,
  recordRangeConstruction,
} from "../../src/academy/range-construction.js";
import { classifySpotKey } from "../../src/strategy/classify.js";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../../src/strategy/datasets/educational-6max-preflop.js";
import { resolveSizeMapStatus } from "../../src/strategy/grade.js";
import { StrategyStore } from "../../src/strategy/store.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { CONFIG_6MAX, facingOpenBb, postflopSrpIp, unopenedUtgAa } from "./fixtures.js";

function store(): StrategyStore {
  const next = new StrategyStore();
  next.publish(buildEducational6maxPreflopDataset());
  return next;
}

function facingOpenRealBb(): PlayerObservation {
  const base = unopenedUtgAa();
  return {
    ...base,
    seat: 2,
    actor: 2,
    frame: 6,
    pot: 9,
    toCall: 4,
    activeCount: 2,
    holeCards: facingOpenBb().holeCards,
    seats: base.seats.map((seat) =>
      seat.seat === 2 || seat.seat === 3 ? { ...seat, folded: false } : { ...seat, folded: true },
    ),
    actions: [
      {
        seat: 3,
        street: "preflop",
        action: { seat: 3, type: "raise", to: 6 },
        checkWasAvailable: false,
      },
    ],
    legalActions: [
      { type: "fold", checkWasAvailable: false },
      { type: "call", amount: 4 },
      { type: "raise", minTo: 10, maxTo: 200 },
    ],
  };
}

function facing3betBtn(): PlayerObservation {
  const base = unopenedUtgAa();
  return {
    ...base,
    seat: 0,
    actor: 0,
    frame: 8,
    pot: 20,
    toCall: 14,
    activeCount: 2,
    holeCards: base.holeCards,
    seats: base.seats.map((seat) => {
      const streetBet = seat.seat === 0 ? 6 : seat.seat === 1 ? 18 : seat.streetBet;
      return {
        ...seat,
        folded: seat.seat !== 0 && seat.seat !== 1,
        streetBet,
        stack: 200 - streetBet,
      };
    }),
    actions: [
      {
        seat: 0,
        street: "preflop",
        action: { seat: 0, type: "raise", to: 6 },
        checkWasAvailable: false,
      },
      {
        seat: 1,
        street: "preflop",
        action: { seat: 1, type: "raise", to: 18 },
        checkWasAvailable: false,
      },
    ],
    legalActions: [
      { type: "fold", checkWasAvailable: false },
      { type: "call", amount: 14 },
      { type: "raise", minTo: 30, maxTo: 200 },
    ],
  };
}

describe("учебный контур чарта", () => {
  it("сопоставляет живой 6-max спот с ключом edu:линия:позиция и сохраняет educational-chart", () => {
    const chart = store();
    const open = classifySpotKey(facingOpenRealBb(), CONFIG_6MAX);
    expect(open.format).toBe("6max-cash");
    expect(open.objective).toBe("chip-ev");
    expect(open.line).toBe("facing-open");
    expect(open.heroPosition).toBe("BB");
    expect(open.effectiveStackBb).toBe(100);
    expect(open.effectiveStackMethod).toBe("hu-min");
    const hit = chart.getBaseline(open, "AKs", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(hit.kind).toBe("hit");
    if (hit.kind !== "hit") return;
    expect(hit.provenance.qualityLabel).toBe("educational-chart");
    expect(hit.provenance.datasetId).toBe(EDUCATIONAL_6MAX_PREFLOP_ID);
    expect(hit.node.spot.actionHistoryKey).toBe("edu:facing-open:BB");
    expect(hit.node.mix.actions.every((action) => action.sizeTag == null)).toBe(true);
    expect(
      resolveSizeMapStatus(
        { type: "raise", toChips: 40, amountAdded: 36, unit: "chips", allIn: false },
        hit.node.mix,
      ),
    ).toBe("mapped");
    expect(
      chart.getBaseline(
        { ...open, effectiveStackMethod: "mw-hero-vs-active-min" },
        "AKs",
        undefined,
        EDUCATIONAL_6MAX_PREFLOP_VERSION,
      ).kind,
    ).toBe("hit");

    const threeBet = classifySpotKey(facing3betBtn(), CONFIG_6MAX);
    expect(threeBet.line).toBe("facing-3bet");
    expect(threeBet.heroPosition).toBe("BTN");
    const threeBetHit = chart.getBaseline(threeBet, "AA", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(threeBetHit.kind).toBe("hit");
    if (threeBetHit.kind === "hit") {
      expect(threeBetHit.node.spot.actionHistoryKey).toBe("edu:facing-3bet:BTN");
      expect(threeBetHit.provenance.qualityLabel).toBe("educational-chart");
    }

    const unopened = chart.getBaseline(
      classifySpotKey(unopenedUtgAa(), CONFIG_6MAX),
      "AA",
      undefined,
      EDUCATIONAL_6MAX_PREFLOP_VERSION,
    );
    expect(unopened.kind).toBe("hit");
    if (unopened.kind === "hit") {
      expect(unopened.node.spot.actionHistoryKey).toBe("edu:unopened:UTG");
    }
  });

  it("считает 100bb по фишкам в раздаче, а другой бай-ин оставляет промахом", () => {
    const chart = store();
    const open = facingOpenRealBb();
    const posted = {
      ...open,
      seats: open.seats.map((seat) => {
        const streetBet = seat.seat === 3 ? 6 : seat.streetBet;
        return { ...seat, streetBet, stack: 200 - streetBet };
      }),
    };
    const bb = posted.seats.find((seat) => seat.isBigBlind);
    expect(bb?.stack).toBe(198);
    const spot = classifySpotKey(posted, CONFIG_6MAX);
    expect(spot.effectiveStackBb).toBe(100);
    expect(spot.line).toBe("facing-open");
    const hit = chart.getBaseline(spot, "AKs", undefined, EDUCATIONAL_6MAX_PREFLOP_VERSION);
    expect(hit.kind).toBe("hit");
    if (hit.kind === "hit") expect(hit.node.spot.actionHistoryKey).toBe("edu:facing-open:BB");

    const short = {
      ...unopenedUtgAa(),
      seats: unopenedUtgAa().seats.map((seat) => ({ ...seat, stack: 100 - seat.streetBet })),
    };
    const shortSpot = classifySpotKey(short, CONFIG_6MAX);
    expect(shortSpot.effectiveStackBb).toBe(50);
    expect(chart.getBaseline(shortSpot, "AA").kind).toBe("miss");

    const deep = {
      ...unopenedUtgAa(),
      seats: unopenedUtgAa().seats.map((seat) => ({ ...seat, stack: 224 - seat.streetBet })),
    };
    const deepSpot = classifySpotKey(deep, CONFIG_6MAX);
    expect(deepSpot.effectiveStackBb).toBe(112);
    expect(chart.getBaseline(deepSpot, "AA").kind).toBe("miss");
  });

  it("возвращает промах для HU, другого формата, стека, цели, линии, руки и постфлопа", () => {
    const chart = store();
    const live = classifySpotKey(facingOpenBb(), CONFIG_6MAX);
    expect(chart.getBaseline({ ...live, format: "hu-cash" }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline({ ...live, format: "9max-cash" }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline({ ...live, effectiveStackBb: 112 }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline({ ...live, objective: "icm-monetary" }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline({ ...live, line: "limped" }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline({ ...live, line: "squeeze" }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline({ ...live, anteBb: 1 }, "AKs").kind).toBe("miss");
    expect(chart.getBaseline(live, "54s").kind).toBe("miss");
    const mislabeledBb = classifySpotKey(facingOpenBb(), CONFIG_6MAX);
    expect(mislabeledBb.heroPosition).not.toBe("BB");
    expect(chart.getBaseline(mislabeledBb, "AKs").kind).toBe("miss");
    const postflop = classifySpotKey(postflopSrpIp(), CONFIG_6MAX);
    expect(chart.getBaseline(postflop, "AKs").kind).toBe("miss");
  });

  it("собирает диапазон только из опубликованных классов и не ставит mastery", () => {
    const chart = store();
    const task = rangeConstructionTasks(chart).find((item) => item.id.endsWith(":unopened:UTG"));
    expect(task).toBeTruthy();
    if (!task) return;
    expect(task.nodeId).toBe("cash6-preflop-unopened");
    expect(task.publishedHands).toEqual(["72o", "AA", "AKo", "AKs", "KK", "QQ"]);
    expect(task.publishedHands).not.toContain("54s");
    expect(task.promptRu).not.toMatch(/0\.\d+/);
    expect(gradeRangeConstruction(task, task.publishedHands)).toBe(true);
    expect(gradeRangeConstruction(task, [...task.publishedHands, "54s"])).toBe(false);
    expect(gradeRangeConstruction(task, task.publishedHands.slice(1))).toBe(false);
    expect(gradeRangeConstruction(task, [...task.publishedHands, "JJ"])).toBe(false);

    const saved = recordRangeConstruction(emptyPlayerModel(), task);
    expect(saved.appliedEvidenceIds).toEqual([rangeEvidenceId(task)]);
    expect(saved.evidenceByNode[task.nodeId]).toBeUndefined();
    expect(isMastered(saved, task.nodeId)).toBe(false);
    expect(recordRangeConstruction(saved, task).appliedEvidenceIds).toEqual([rangeEvidenceId(task)]);

    const practiceIds = practiceTasks(task.nodeId, chart).map((item) => item.id);
    expect(new Set(practiceIds).size).toBe(practiceIds.length);
    expect(practiceIds.some((id) => id.startsWith("range:"))).toBe(false);
    expect(practiceTasks("foundations-outs", chart).some((item) => item.layer === "application")).toBe(
      false,
    );
  });

  it("даёт объяснение каждому узлу A5 без новой частоты и без закрытия аутсов", () => {
    for (const node of CURRICULUM_V1) {
      const text = nodeKnowledge(node.id);
      expect(text && text.length > 40).toBeTruthy();
      expect(text ?? "").not.toMatch(/\bGTO\b/);
      expect(text ?? "").not.toMatch(/0\.\d+/);
    }
    expect(nodeKnowledge("foundations-outs")).toMatch(/не ставит application/);
    expect(nodeKnowledge("missing-node")).toBeNull();
  });
});
