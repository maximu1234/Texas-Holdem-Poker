import { advise, type AdviceBundle, type AdviceContext } from "../coach/advice.js";
import type { PlayerObservation } from "../observation/types.js";
import type { StorageAdapter } from "../persist/adapter.js";
import { linkSnapshotToArchive } from "../persist/archive.js";
import { ensurePlayerModel, applyDecisionToPlayerModel } from "./player-model.js";
import {
  gradeAgainstBaseline,
  gradeHeuristicOnly,
  resolveSizeMapStatus,
} from "../strategy/grade.js";
import { handKeyFromObservation, heroComboId, heroHandClass } from "../strategy/hand-key.js";
import { assertNoGtoClaimUnlessSolverGto } from "../strategy/provenance.js";
import { libraryFromStore } from "../strategy/postflop.js";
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

export function academyAdvise(input: {
  observation: PlayerObservation;
  config: PermittedDecisionConfig;
  store: StrategyStore;
  context?: AdviceContext;
  handArchiveId?: string;
  heroAction?: HeroActionTaken;
}): AcademyAdviceBundle {
  const snapshot = buildDecisionSnapshot(input.observation, input.config, {
    handArchiveId: input.handArchiveId,
    library: libraryFromStore(input.store, input.config),
  });
  const view = readSnapshotObservation(snapshot);
  const handKey = handKeyFromObservation(view);
  const lookup = input.store.getBaseline(snapshot.spot, handKey, input.config.datasetPrefs);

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

  const sizeMapStatus = input.heroAction
    ? resolveSizeMapStatus(input.heroAction, baseline?.mix ?? null)
    : "n/a";

  let gradingPreview: GradingResult | null = null;
  if (input.heroAction) {
    if (lookup.kind === "hit") {
      gradingPreview = gradeAgainstBaseline({
        heroAction: input.heroAction,
        node: lookup.node,
        provenance: lookup.provenance,
        sizeMapStatus,
      });
    } else {
      gradingPreview = gradeHeuristicOnly();
    }
  }

  const bundle: AcademyAdviceBundle = {
    ...base,
    recommendationSource,
    baseline,
    gradingPreview,
    snapshot,
    lookup,
    sizeMapStatus,
  };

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
}

const processedKeys = new Set<string>();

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
  const advice = academyAdvise({
    observation: input.observation,
    config: input.config,
    store: input.store,
    handArchiveId: input.handArchiveId,
    heroAction: input.heroAction,
    context: {
      level: input.config.adviceLevel ?? "beginner",
      mode: input.decideFirst ? "decide-first" : "immediate",
    },
  });

  const snapshot = advice.snapshot;
  const dedupeKey =
    input.decisionKey ??
    `${snapshot.handArchiveId}:${snapshot.frame}:${input.heroAction.type}:${input.heroAction.toChips ?? ""}`;

  if (processedKeys.has(dedupeKey)) {
    return { record: null, snapshot, advice, skippedDuplicate: true };
  }

  // Also skip if adapter already has this record id.
  const recordId = `dec-${dedupeKey.replace(/[^a-zA-Z0-9._:-]/g, "_")}`;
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
    datasetVersion: advice.baseline?.provenance.datasetVersion,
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
