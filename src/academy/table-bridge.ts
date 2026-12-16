/**
 * Thin bridge: table hero actions → Academy processDecision (R5-safe).
 * Captures the pre-action PlayerObservation only — never Showdown / future boards.
 */
import type { PlayerObservation } from "../observation/types.js";
import type { StorageAdapter } from "../persist/adapter.js";
import { LocalStorageAdapter } from "../persist/local.js";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_ID,
} from "../strategy/datasets/educational-6max-preflop.js";
import { globalStrategyStore, type StrategyStore } from "../strategy/store.js";
import type {
  GameFormat,
  HeroActionTaken,
  PermittedDecisionConfig,
} from "../strategy/types.js";
import { processDecision, type ProcessDecisionInput } from "./learning-loop.js";

export interface TableBridgeConfig {
  format: GameFormat;
  objective?: PermittedDecisionConfig["objective"];
  decideFirst?: boolean;
  store?: StrategyStore;
  adapter?: StorageAdapter;
  datasetPrefs?: string[];
}

export interface RecordTableDecisionInput {
  /** Frame-bound observation at decision time (before or without future info). */
  observation: PlayerObservation;
  heroAction: HeroActionTaken;
  handKey: string;
  /** seats dealt — used only to pick default format when not provided. */
  seatCount?: number;
}

let sharedAdapter: StorageAdapter | null = null;

export function getAcademyAdapter(): StorageAdapter {
  if (!sharedAdapter) sharedAdapter = new LocalStorageAdapter();
  return sharedAdapter;
}

/** For tests — inject memory adapter / reset. */
export function setAcademyAdapterForTests(adapter: StorageAdapter | null): void {
  sharedAdapter = adapter;
}

function ensureEducationalDataset(store: StrategyStore): void {
  if (!store.get(EDUCATIONAL_6MAX_PREFLOP_ID)) {
    store.publish(buildEducational6maxPreflopDataset());
  }
}

export function defaultFormatForSeats(seatCount: number): GameFormat {
  if (seatCount <= 2) return "hu-cash";
  if (seatCount <= 6) return "6max-cash";
  return "9max-cash";
}

/**
 * Record one hero decision from HU / Bots UI.
 * Idempotent on handKey+frame+action. Skips Showdown-phase observations.
 */
export async function recordTableHeroDecision(
  input: RecordTableDecisionInput,
  bridge: TableBridgeConfig = { format: "hu-cash" },
): Promise<{ recorded: boolean; recordId?: string; reason?: string }> {
  const obs = input.observation;
  if (!obs || obs.kind !== "player-observation") {
    return { recorded: false, reason: "not-player-observation" };
  }
  if (obs.phase !== "betting") {
    return { recorded: false, reason: "not-betting-phase" };
  }

  const store = bridge.store ?? globalStrategyStore;
  ensureEducationalDataset(store);
  const adapter = bridge.adapter ?? getAcademyAdapter();
  const format =
    bridge.format ??
    defaultFormatForSeats(input.seatCount ?? obs.seats.length);

  const config: PermittedDecisionConfig = {
    format,
    objective: bridge.objective ?? "chip-ev",
    datasetPrefs: bridge.datasetPrefs ?? [EDUCATIONAL_6MAX_PREFLOP_ID],
    adviceMode: bridge.decideFirst === false ? "immediate" : "decide-first",
    adviceLevel: "beginner",
  };

  const decisionKey = `${input.handKey}:${obs.frame}:${input.heroAction.type}:${input.heroAction.toChips ?? "x"}:${obs.actions.length}`;

  const payload: ProcessDecisionInput = {
    observation: obs,
    config,
    store,
    adapter,
    heroAction: input.heroAction,
    source: "table",
    decideFirst: bridge.decideFirst !== false,
    decisionKey,
  };

  const result = await processDecision(payload);
  if (result.skippedDuplicate || !result.record) {
    return { recorded: false, reason: "duplicate" };
  }
  return { recorded: true, recordId: result.record.id };
}

/** Map UI simple actions to HeroActionTaken (chips unit). */
export function heroActionFromUi(
  type: "fold" | "check" | "call" | "bet" | "raise",
  opts?: { to?: number; callAmount?: number; amountAdded?: number; allIn?: boolean },
): HeroActionTaken {
  if (type === "fold") {
    return { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false };
  }
  if (type === "check") {
    return { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false };
  }
  if (type === "call") {
    return {
      type: "call",
      toChips: opts?.to ?? null,
      amountAdded: opts?.amountAdded ?? opts?.callAmount ?? null,
      unit: "chips",
      allIn: Boolean(opts?.allIn),
    };
  }
  return {
    type,
    toChips: opts?.to ?? null,
    amountAdded: opts?.amountAdded ?? null,
    unit: "chips",
    allIn: Boolean(opts?.allIn),
  };
}
