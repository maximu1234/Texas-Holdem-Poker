/**
 * Thin bridge: table hero actions → Academy processDecision (R5-safe).
 * Captures the pre-action PlayerObservation only — never Showdown / future boards.
 */
import type { PlayerObservation } from "../observation/types.js";
import type { StorageAdapter } from "../persist/adapter.js";
import { archiveHand } from "../persist/archive.js";
import { LocalStorageAdapter } from "../persist/local.js";
import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../strategy/datasets/educational-6max-preflop.js";
import { globalStrategyStore, type StrategyStore } from "../strategy/store.js";
import type {
  GameFormat,
  HeroActionTaken,
  PermittedDecisionConfig,
} from "../strategy/types.js";
import { processDecision, type ProcessDecisionInput } from "./learning-loop.js";
import { reviewTableChart, type TableChartReview } from "./table-chart.js";

export type { TableChartReview };

export interface TableBridgeConfig {
  format: GameFormat;
  objective?: PermittedDecisionConfig["objective"];
  decideFirst?: boolean;
  store?: StrategyStore;
  adapter?: StorageAdapter;
  datasetPrefs?: string[];
  datasetVersion?: string;
  libraryUrl?: string;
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

/** Shown once when a table decision cannot be stored. The hand itself still plays. */
export const ACADEMY_DECISION_NOT_SAVED_RU =
  "Решение не сохранено в Academy. Раздача продолжается.";

export function getAcademyAdapter(): StorageAdapter {
  if (!sharedAdapter) sharedAdapter = new LocalStorageAdapter();
  return sharedAdapter;
}

/** For tests — inject memory adapter / reset. */
export function setAcademyAdapterForTests(adapter: StorageAdapter | null): void {
  sharedAdapter = adapter;
}

function ensureEducationalDataset(store: StrategyStore): void {
  if (!store.get(EDUCATIONAL_6MAX_PREFLOP_ID, EDUCATIONAL_6MAX_PREFLOP_VERSION)) {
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
): Promise<{ recorded: boolean; recordId?: string; reason?: string; note?: string }> {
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

  const pinned = bridge.datasetPrefs !== undefined || bridge.datasetVersion !== undefined;
  const chart = format === "6max-cash" || pinned;
  const config: PermittedDecisionConfig = {
    format,
    objective: bridge.objective ?? "chip-ev",
    ...(chart
      ? {
          datasetPrefs: bridge.datasetPrefs ?? [EDUCATIONAL_6MAX_PREFLOP_ID],
          datasetVersion: bridge.datasetVersion ?? EDUCATIONAL_6MAX_PREFLOP_VERSION,
        }
      : {}),
    adviceMode: bridge.decideFirst === false ? "immediate" : "decide-first",
    adviceLevel: "beginner",
  };

  const decisionKey = `${input.handKey}:${obs.frame}:${input.heroAction.type}:${input.heroAction.toChips ?? "x"}:${obs.actions.length}`;
  const handArchiveId = await rememberDecisionFrame(adapter, input.handKey, format, obs);

  const payload: ProcessDecisionInput = {
    observation: obs,
    config,
    store,
    adapter,
    heroAction: input.heroAction,
    source: "table",
    decideFirst: bridge.decideFirst !== false,
    decisionKey,
    handArchiveId,
    libraryUrl: bridge.libraryUrl,
  };

  const result = await processDecision(payload);
  if (result.skippedDuplicate || !result.record) {
    return { recorded: false, reason: "duplicate" };
  }
  return { recorded: true, recordId: result.record.id, note: academyNoteFromRecord(result.record) };
}

export function academyNoteFromRecord(record: {
  datasetId?: string;
  datasetVersion?: string;
  provenanceId?: string;
  qualityLabel?: string;
  baselineMix?: { actions: Array<{ type: string; frequency: number; toChips?: number }> } | null;
  grading: { grade: string; method: string; unavailableReason?: string };
}): string {
  const version = record.datasetVersion ?? "версия не указана";
  const dataset = record.datasetId ?? "датасет не указан";
  const quality = record.qualityLabel ?? "статус не получен";
  if (record.grading.unavailableReason === "unmapped-action" && record.baselineMix) {
    const row = record.baselineMix.actions
      .filter((action) => action.frequency > 0)
      .map((action) => `${action.type}${action.toChips ?? ""} ${action.frequency}`)
      .join(", ");
    return `Солверное приближение, ${dataset}, версия ${version}, ${quality}. Узел найден. Этого размера в опубликованном ряду нет, поэтому оценка не выставлена. Это не ошибка и не отсутствие стратегии узла. Ряд: ${row || "нет положительных частот"}. Сходимость не заявлена. EV нет.`;
  }
  if (record.grading.method === "solver-frequency" && record.grading.grade === "mixed-ok") {
    return `Солверное приближение, ${dataset}, версия ${version}, ${quality}. Оценка: ${record.grading.grade}. Действие есть в опубликованном ряду. Это не оптимальность и не точный эталон. Сходимость не заявлена. EV нет.`;
  }
  if (record.grading.grade === "ungraded") {
    return `Оценка не выставлена (${record.grading.unavailableReason ?? "причина не указана"}). ${dataset}, версия ${version}. Подходящей стратегии нет, поэтому действие не называется ошибкой. Частоты не подставлены.`;
  }
  return `Учебная оценка, ${dataset}, версия ${version}. ${record.grading.grade}.`;
}

/**
 * Chart review for a 6-max decision the hero has already made.
 * Uses the same published dataset as the table bridge. Other formats return not-6max.
 */
export function review6maxTableDecision(input: {
  observation: PlayerObservation;
  heroAction: HeroActionTaken;
  format: GameFormat;
  store?: StrategyStore;
}): TableChartReview {
  const store = input.store ?? globalStrategyStore;
  ensureEducationalDataset(store);
  return reviewTableChart({
    observation: input.observation,
    heroAction: input.heroAction,
    format: input.format,
    store,
  });
}

/**
 * Persist the decision-time observation only.
 * Later streets and showdown are not available here and are not stored.
 */
async function rememberDecisionFrame(
  adapter: NonNullable<TableBridgeConfig["adapter"]>,
  handKey: string,
  format: GameFormat,
  observation: PlayerObservation,
): Promise<string> {
  const existing = await adapter.getArchive(handKey);
  if (!existing) {
    await archiveHand(adapter, {
      id: handKey,
      format,
      frames: [observation],
    });
    return handKey;
  }
  if (!existing.frames.some((frame) => frame.frame === observation.frame)) {
    const copy = JSON.parse(JSON.stringify(observation)) as PlayerObservation;
    existing.frames.push({ frame: observation.frame, observation: copy });
    existing.frames.sort((a, b) => a.frame - b.frame);
    await adapter.saveArchive(existing);
  }
  return existing.id;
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
