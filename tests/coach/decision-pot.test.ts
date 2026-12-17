import { describe, expect, it } from "vitest";
import { buildHandReplay } from "../../src/academy/archive-replay.js";
import { gradeSavedFrame } from "../../src/academy/frame-guard.js";
import { recordTableHeroDecision } from "../../src/academy/table-bridge.js";
import { buildFacts } from "../../src/coach/facts.js";
import { parseCards } from "../../src/domain/card.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand, type PlayerAction } from "../../src/engine/hand.js";
import { potOdds } from "../../src/math/odds.js";
import { chipsInPlay, observe } from "../../src/observation/observe.js";
import type { PlayerObservation } from "../../src/observation/types.js";
import { MemoryStorageAdapter } from "../../src/persist/memory.js";
import { buildEducational6maxPreflopDataset } from "../../src/strategy/datasets/educational-6max-preflop.js";
import { StrategyStore } from "../../src/strategy/store.js";
import { presetById } from "../../src/ui/table/bot-presets.js";
import { BotSession, createSeededDeckFactory } from "../../src/ui/table/bot-session.js";
import { HeadsUpTable } from "../../src/ui/table/session.js";
import { TrainerPort } from "../../src/ui/table/trainer-port.js";

function deal(seats: number, seed: number): Hand {
  return new Hand({
    stacks: Array.from({ length: seats }, () => 200),
    button: 0,
    smallBlind: 1,
    bigBlind: 2,
    random: seededRandomSource(seed),
  });
}

function current(hand: Hand): PlayerObservation {
  const seat = hand.actor();
  if (seat === null) throw new Error("нет хода");
  return observe(hand, seat, { frame: hand.frameCount() - 1 });
}

function act(hand: Hand, type: PlayerAction["type"], to?: number): void {
  const seat = hand.actor();
  if (seat === null) throw new Error("нет хода");
  hand.act(type === "bet" || type === "raise" ? { seat, type, to: to ?? 0 } : { seat, type });
}

describe("банк решения включает ставки текущей улицы", () => {
  it("на префлопе ручного стола банк равен 3, а требуемое эквити 25%", () => {
    const table = new HeadsUpTable(seededRandomSource(1));
    const view = table.observationForTrainer();
    const facts = buildFacts(view);
    expect(view.pot).toBe(0);
    expect(view.toCall).toBe(1);
    expect(facts.pot).toBe(3);
    expect(facts.pot).toBe(table.snapshot().engine.visiblePot);
    expect(facts.potOdds!.requiredEquity).toBe(potOdds(3, 1).requiredEquity);
    expect(facts.potOdds!.requiredEquity).toBeCloseTo(0.25);

    const panel = new TrainerPort().build({
      observation: view,
      isHeroToAct: true,
      handKey: table.handKey(),
      logLength: view.actions.length,
    });
    expect(panel.numbers.pot).toBe(3);
    expect(panel.numbers.toCall).toBe(1);
    expect(panel.numbers.requiredEquity).toBeCloseTo(0.25);
    const text = panel.factLines.join("\n");
    expect(text).toContain("В банке 3, до колла 1");
    expect(text).toContain("25%");
    expect(text).not.toContain("100%");
  });

  it("на постфлопе ручного стола в банк входит ставка текущей улицы", () => {
    const hand = deal(2, 4);
    act(hand, "call");
    act(hand, "check");
    const open = current(hand);
    expect(open.street).toBe("flop");
    expect(open.toCall).toBe(0);
    expect(open.pot).toBe(4);
    expect(buildFacts(open).pot).toBe(4);
    expect(buildFacts(open).potOdds).toBeNull();

    act(hand, "bet", 2);
    const facing = current(hand);
    expect(facing.pot).toBe(4);
    expect(facing.toCall).toBe(2);
    expect(chipsInPlay(facing)).toBe(6);
    const facts = buildFacts(facing);
    expect(facts.pot).toBe(6);
    expect(facts.toCall).toBe(2);
    expect(facts.potOdds!.requiredEquity).toBe(potOdds(6, 2).requiredEquity);
    expect(facts.potOdds!.requiredEquity).toBeCloseTo(0.25);

    const panel = new TrainerPort().build({
      observation: facing,
      isHeroToAct: true,
      handKey: "hu-flop",
      logLength: facing.actions.length,
    });
    expect(panel.numbers.pot).toBe(6);
    expect(panel.factLines.join("\n")).toContain("В банке 6, до колла 2");
    expect(panel.factLines.join("\n")).not.toContain("100%");
  });

  it("на 6-max префлоп и постфлоп совпадают с банком стола", () => {
    const preset = presetById("teaching");
    const session = new BotSession({
      seats: preset.seats,
      difficulty: preset.difficulty,
      buttonId: preset.buttonId,
      createDeckRandom: createSeededDeckFactory(11),
      decisionRandom: seededRandomSource(13),
      botPauseMs: 0,
    });
    const live = session.observationForTrainer();
    expect(live).not.toBeNull();
    expect(buildFacts(live!).pot).toBe(session.snapshot().visiblePot);
    expect(session.snapshot().visiblePot).toBe(chipsInPlay(live!));

    const preflop = deal(6, 8);
    const opening = current(preflop);
    expect(opening.pot).toBe(0);
    expect(opening.toCall).toBe(2);
    expect(buildFacts(opening).pot).toBe(3);
    expect(buildFacts(opening).potOdds!.requiredEquity).toBeCloseTo(2 / 5);

    act(preflop, "call");
    while (preflop.street() === "preflop" && preflop.phase() === "betting") {
      const next = current(preflop);
      act(preflop, next.legalActions.some((action) => action.type === "check") ? "check" : "fold");
    }
    const flop = current(preflop);
    expect(flop.street).toBe("flop");
    expect(flop.toCall).toBe(0);
    expect(flop.pot).toBe(5);
    expect(buildFacts(flop).pot).toBe(5);
    expect(buildFacts(flop).potOdds).toBeNull();

    act(preflop, "bet", 2);
    const facing = current(preflop);
    expect(facing.pot).toBe(5);
    expect(facing.toCall).toBe(2);
    const facts = buildFacts(facing);
    expect(facts.pot).toBe(7);
    expect(facts.potOdds!.requiredEquity).toBe(potOdds(7, 2).requiredEquity);
  });

  it("архивный кадр хранит банк момента решения и не берёт поздний кадр", async () => {
    const hand = deal(6, 3);
    const view = current(hand);
    const adapter = new MemoryStorageAdapter();
    const store = new StrategyStore();
    store.publish(buildEducational6maxPreflopDataset());
    await recordTableHeroDecision(
      {
        observation: view,
        heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
        handKey: "pot-archive",
        seatCount: 6,
      },
      { format: "6max-cash", adapter, store },
    );
    const record = (await adapter.listDecisions())[0];
    expect(record).toBeDefined();
    const snapshot = await adapter.getSnapshot(record!.snapshotRef);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.observation.pot).toBe(0);
    const archive = await adapter.getArchive(snapshot!.handArchiveId);
    expect(archive?.frames[0]?.observation.pot).toBe(0);

    const later: PlayerObservation = {
      ...snapshot!.observation,
      frame: snapshot!.frame + 4,
      street: "river",
      board: parseCards("Ah Kd Qc Js"),
      pot: 500,
      toCall: 9,
      seats: snapshot!.observation.seats.map((seat) => ({ ...seat, streetBet: 40 })),
    };
    const withLater = archive
      ? {
          ...archive,
          frames: [...archive.frames, { frame: later.frame, observation: later }],
        }
      : null;
    const replay = buildHandReplay({ snapshot: snapshot!, archive: withLater });
    const graded = replay.frames.find((frame) => frame.graded);
    expect(graded?.pot).toBe(3);
    expect(graded?.toCall).toBe(2);
    expect(graded?.board).toBe("нет");
    expect(replay.frames.at(-1)?.pot).toBe(500 + 40 * later.seats.length);
    expect(replay.frames[0]?.pot).toBe(3);

    const alone = gradeSavedFrame({
      record: record!,
      snapshot: snapshot!,
      archive,
      store,
    });
    const guarded = gradeSavedFrame({
      record: record!,
      snapshot: snapshot!,
      archive: withLater,
      store,
    });
    expect(guarded.pot).toBe(3);
    expect(guarded.pot).toBe(alone.pot);
    expect(guarded.lines.join("\n")).toBe(alone.lines.join("\n"));
    expect(guarded.laterFramesIgnored).toBe(1);
    expect(guarded.lines.join("\n")).not.toContain("500");
  });
});
