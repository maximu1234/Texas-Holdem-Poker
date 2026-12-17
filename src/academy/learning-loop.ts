import { advise, type AdviceBundle, type AdviceContext } from "../coach/advice.js";
import type { PlayerObservation } from "../observation/types.js";
import type { StorageAdapter } from "../persist/adapter.js";
import { linkSnapshotToArchive } from "../persist/archive.js";
import { ensurePlayerModel, applyDecisionToPlayerModel } from "./player-model.js";
import { chartComparableAction } from "./table-chart.js";
import {
  gradeAgainstBaseline,
  gradeHeuristicOnly,
  resolveSizeMapStatus,
} from "../strategy/grade.js";
import { comboHandKey } from "../strategy/canonical.js";
import { handKeyFromObservation, heroComboId, heroHandClass } from "../strategy/hand-key.js";
import { assertNoGtoClaimUnlessSolverGto } from "../strategy/provenance.js";
import { libraryFromStore } from "../strategy/postflop.js";
import { PILOT_COVERAGE, PILOT_DATASET_VERSION } from "../strategy/postflop-library/pilot.js";
import { publishedHuRoute, resolveLearningBaseline, type LearningResolution } from "./strategy-source.js";
import { buildHuPreflopDataset, HU_PREFLOP_ID, HU_PREFLOP_VERSION } from "../strategy/datasets/hu-preflop-shelf1.js";
import { buildDecisionSnapshot, readSnapshotObservation } from "../strategy/snapshot.js";
import type { StrategyStore } from "../strategy/store.js";
import type {
  DecisionRecord,
  DecisionSnapshot,
  GradingResult,
  HeroActionTaken,
  LegalActionSpec,
  PermittedDecisionConfig,
  RecommendationSource,
  StrategyLookupResult,
  StrategyMix,
  StrategyProvenance,
} from "../strategy/types.js";

export interface AcademyAdviceBundle extends AdviceBundle {
  recommendationSource: RecommendationSource;
  baseline: {
    mix: StrategyMix;
    provenance: StrategyProvenance;
  } | null;
  gradingPreview: GradingResult | null;
  snapshot: DecisionSnapshot;
  lookup: StrategyLookupResult;
  sizeMapStatus: DecisionRecord["sizeMapStatus"];
  requestedDatasetVersion: string | null;
}

function legalSpecs(view: PlayerObservation): LegalActionSpec[] {
  return view.legalActions.map((a) => {
    if (a.type === "fold") {
      return { type: "fold", checkWasAvailable: a.checkWasAvailable };
    }
    if (a.type === "check") return { type: "check" };
    if (a.type === "call") return { type: "call", callAmount: a.amount };
    if (a.type === "bet") return { type: "bet", minTo: a.minTo, maxTo: a.maxTo };
    return { type: "raise", minTo: a.minTo, maxTo: a.maxTo };
  });
}

function libraryFor(store: StrategyStore, config: PermittedDecisionConfig) {
  const pilot =
    config.format === "hu-cash" &&
    (!config.datasetVersion || config.datasetVersion === PILOT_DATASET_VERSION);
  return libraryFromStore(store, config) ?? (pilot ? PILOT_COVERAGE : null);
}

function snapshotFor(input: {
  observation: PlayerObservation;
  config: PermittedDecisionConfig;
  store: StrategyStore;
  handArchiveId?: string;
}): DecisionSnapshot {
  return buildDecisionSnapshot(input.observation, input.config, {
    handArchiveId: input.handArchiveId,
    library: libraryFor(input.store, input.config),
  });
}

export function academyAdvise(input: {
  observation: PlayerObservation;
  config: PermittedDecisionConfig;
  store: StrategyStore;
  context?: AdviceContext;
  handArchiveId?: string;
  heroAction?: HeroActionTaken;
}): AcademyAdviceBundle {
  const snapshot = snapshotFor(input);
  const view = readSnapshotObservation(snapshot);
  const handKey =
    snapshot.spot.street === "preflop" ? handKeyFromObservation(view) : comboHandKey(view.holeCards);
  const route = publishedHuRoute(snapshot.spot, input.config);
  if (route === "hu-preflop") {
    if (!input.store.get(HU_PREFLOP_ID, HU_PREFLOP_VERSION)) {
      input.store.publish(buildHuPreflopDataset());
    }
    return finishAdvice({
      snapshot,
      lookup: input.store.getBaseline(snapshot.spot, handKey, [HU_PREFLOP_ID], HU_PREFLOP_VERSION),
      libraryBound: true,
      datasetVersion: HU_PREFLOP_VERSION,
      context: input.context,
      config: input.config,
      heroAction: input.heroAction,
    });
  }
  if (route === "hu-postflop") {
    return finishAdvice({
      snapshot,
      lookup: { kind: "miss", reason: "no-dataset", detail: "not-in-browser-store" },
      libraryBound: true,
      datasetVersion: PILOT_DATASET_VERSION,
      context: input.context,
      config: input.config,
      heroAction: input.heroAction,
    });
  }
  const lookup = input.store.getBaseline(
    snapshot.spot,
    handKey,
    input.config.datasetPrefs,
    input.config.datasetVersion,
  );
  return finishAdvice({
    snapshot,
    lookup,
    libraryBound: false,
    datasetVersion: input.config.datasetVersion ?? null,
    context: input.context,
    config: input.config,
    heroAction: input.heroAction,
  });
}

function finishAdvice(input: {
  snapshot: DecisionSnapshot;
  lookup: StrategyLookupResult;
  libraryBound: boolean;
  datasetVersion: string | null;
  context?: AdviceContext;
  config: PermittedDecisionConfig;
  heroAction?: HeroActionTaken;
}): AcademyAdviceBundle {
  const snapshot = input.snapshot;
  const lookup = input.lookup;
  const view = readSnapshotObservation(snapshot);

  const context: AdviceContext = input.context ?? {
    level: input.config.adviceLevel ?? "beginner",
    mode: input.config.adviceMode ?? "decide-first",
  };

  let recommendationSource: RecommendationSource;
  let baseline: AcademyAdviceBundle["baseline"] = null;

  if (context.mode === "facts-only") {
    recommendationSource = "facts-only";
  } else if (lookup.kind === "hit") {
    recommendationSource = "strategy-baseline";
    baseline = { mix: lookup.node.mix, provenance: lookup.provenance };
  } else if (view.legalActions.length === 0) {
    recommendationSource = "insufficient-data";
  } else {
    recommendationSource = "heuristic-scoring";
  }

  const base = advise(view, context);

  if (
    recommendationSource === "heuristic-scoring" &&
    snapshot.spot.street === "preflop" &&
    snapshot.spot.line === "unopened"
  ) {
    const rec = base.recommended;
    if (rec?.action.type === "call" && view.toCall > 0 && view.toCall <= view.bigBlind) {
      recommendationSource = "facts-only";
    }
  }

  const comparedAction = input.heroAction
    ? chartComparableAction(snapshot.spot.line, view, input.heroAction)
    : undefined;
  const sizeMapStatus = comparedAction
    ? resolveSizeMapStatus(comparedAction, baseline?.mix ?? null)
    : "n/a";

  let gradingPreview: GradingResult | null = null;
  if (comparedAction) {
    if (lookup.kind === "hit") {
      gradingPreview = gradeAgainstBaseline({
        heroAction: comparedAction,
        node: lookup.node,
        provenance: lookup.provenance,
        sizeMapStatus,
      });
    } else if (input.libraryBound) {
      gradingPreview = gradeAgainstBaseline({
        heroAction: comparedAction,
        node: null,
        provenance: null,
        sizeMapStatus: "n/a",
      });
    } else {
      gradingPreview = gradeHeuristicOnly();
    }
  }

  if (input.libraryBound && lookup.kind === "miss") {
    recommendationSource = "insufficient-data";
    baseline = null;
  }

  const bundle: AcademyAdviceBundle = {
    ...base,
    recommendationSource,
    baseline,
    gradingPreview,
    snapshot,
    lookup,
    sizeMapStatus,
    requestedDatasetVersion: input.datasetVersion,
  };

  if (input.libraryBound && lookup.kind === "hit" && baseline) {
    const actions = baseline.mix.actions
      .filter((action) => action.frequency > 0)
      .map((action) => `${action.type} ${action.frequency}`)
      .join(", ");
    const mapped =
      sizeMapStatus !== "unmapped" && gradingPreview?.grade === "mixed-ok"
        ? "Действие входит в опубликованный ряд: mixed-ok. Это не оптимальность и не точный эталон. "
        : sizeMapStatus === "unmapped"
          ? "Узел найден. Этого размера в ряду нет, оценка не выставлена. Это не ошибка и не отсутствие стратегии узла. "
          : "";
    bundle.explanationRu = {
      ...bundle.explanationRu,
      summary: `Солверное приближение, версия ${baseline.provenance.datasetVersion}. ${actions}. ${mapped}EV в узле нет. Сходимость не заявлена.`,
      recommendation: null,
    };
    bundle.recommended = null;
  } else if (input.libraryBound && lookup.kind === "miss") {
    bundle.explanationRu = {
      ...bundle.explanationRu,
      summary: `Библиотека не покрывает этот спот (${lookup.reason}${lookup.detail ? `, ${lookup.detail}` : ""}). Частоты не подставлены. Отсутствие стратегии не делает действие ошибкой.`,
      recommendation: null,
    };
    bundle.recommended = null;
  }

  const quality = baseline?.provenance.qualityLabel ?? null;
  assertNoGtoClaimUnlessSolverGto(JSON.stringify(bundle.explanationRu), quality);
  if (recommendationSource !== "strategy-baseline") {
    assertNoGtoClaimUnlessSolverGto(JSON.stringify(bundle), null);
  }

  return bundle;
}

export interface ProcessDecisionInput {
  observation: PlayerObservation;
  config: PermittedDecisionConfig;
  store: StrategyStore;
  adapter: StorageAdapter;
  heroAction: HeroActionTaken;
  source: DecisionRecord["source"];
  decideFirst: boolean;
  handArchiveId?: string;
  /** Stable idempotency key; defaults to snapshot-derived record id. */
  decisionKey?: string;
  libraryUrl?: string;
}

const processedKeys = new Set<string>();

/** Stable record id for a decision key. The hand id is one exact field, not a substring. */
export function decisionRecordId(dedupeKey: string): string {
  return `dec-${dedupeKey.replace(/[^a-zA-Z0-9._:-]/g, "_")}`;
}

/** Test helper / reset between hands in long sessions if needed. */
export function clearProcessedDecisionKeys(): void {
  processedKeys.clear();
}

export function wasDecisionProcessed(key: string): boolean {
  return processedKeys.has(key);
}

/**
 * Integrated learning step (idempotent on decisionKey).
 */
export async function processDecision(input: ProcessDecisionInput): Promise<{
  record: DecisionRecord | null;
  snapshot: DecisionSnapshot;
  advice: AcademyAdviceBundle;
  skippedDuplicate: boolean;
}> {
  const snapshot = snapshotFor({
    observation: input.observation,
    config: input.config,
    store: input.store,
    handArchiveId: input.handArchiveId,
  });
  const viewForKey = readSnapshotObservation(snapshot);
  const handKey =
    snapshot.spot.street === "preflop"
      ? handKeyFromObservation(viewForKey)
      : comboHandKey(viewForKey.holeCards);
  const resolved: LearningResolution = await resolveLearningBaseline({
    spot: snapshot.spot,
    handKey,
    store: input.store,
    config: input.config,
    libraryUrl: input.libraryUrl,
  });
  const advice = finishAdvice({
    snapshot,
    lookup: resolved.lookup,
    libraryBound: resolved.libraryBound,
    datasetVersion: resolved.datasetVersion,
    config: input.config,
    heroAction: input.heroAction,
    context: {
      level: input.config.adviceLevel ?? "beginner",
      mode: input.decideFirst ? "decide-first" : "immediate",
    },
  });

  const dedupeKey =
    input.decisionKey ??
    `${snapshot.handArchiveId}:${snapshot.frame}:${input.heroAction.type}:${input.heroAction.toChips ?? ""}`;

  if (processedKeys.has(dedupeKey)) {
    return { record: null, snapshot, advice, skippedDuplicate: true };
  }

  // Also skip if adapter already has this record id.
  const recordId = decisionRecordId(dedupeKey);
  const existing = (await input.adapter.listDecisions()).some((d) => d.id === recordId);
  if (existing) {
    processedKeys.add(dedupeKey);
    return { record: null, snapshot, advice, skippedDuplicate: true };
  }

  await input.adapter.saveSnapshot({ ...snapshot, id: snapshot.id });
  if (input.handArchiveId) {
    await linkSnapshotToArchive(input.adapter, input.handArchiveId, snapshot.id);
  }

  const grading = advice.gradingPreview ?? gradeHeuristicOnly();
  const view = readSnapshotObservation(snapshot);

  const record: DecisionRecord = {
    id: recordId,
    at: new Date().toISOString(),
    source: input.source,
    decideFirst: input.decideFirst,
    snapshotRef: snapshot.id,
    spot: snapshot.spot,
    heroHandClass: heroHandClass(view.holeCards),
    heroComboId: heroComboId(view.holeCards),
    legalActions: legalSpecs(view),
    heroAction: input.heroAction,
    sizeMapStatus: advice.sizeMapStatus,
    baselineMix: advice.baseline?.mix ?? null,
    provenanceId: advice.baseline?.provenance.id,
    datasetId: advice.baseline?.provenance.datasetId ?? resolved.datasetId ?? undefined,
    datasetVersion:
      advice.baseline?.provenance.datasetVersion ??
      (resolved.libraryBound ? advice.requestedDatasetVersion ?? undefined : undefined),
    strategySource: advice.baseline?.provenance.source,
    qualityLabel: advice.baseline?.provenance.qualityLabel,
    grading,
    gradingRevision: 1,
  };

  const raw = JSON.stringify(record);
  if (raw.includes("showdown-view")) {
    throw new Error("R5: DecisionRecord must not embed ShowdownView");
  }

  await input.adapter.appendDecision(record);
  processedKeys.add(dedupeKey);

  const model = ensurePlayerModel(await input.adapter.getPlayerModel());
  await input.adapter.savePlayerModel(applyDecisionToPlayerModel(model, record));

  return { record, snapshot, advice, skippedDuplicate: false };
}
