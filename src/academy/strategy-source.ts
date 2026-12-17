import { buildHuPreflopDataset, HU_PREFLOP_ID, HU_PREFLOP_VERSION } from "../strategy/datasets/hu-preflop-shelf1.js";
import { lookupLibraryHand } from "../strategy/postflop-library/client.js";
import {
  authorizeStudyUse,
  PILOT_DATASET_ID,
  PILOT_DATASET_VERSION,
} from "../strategy/postflop-library/pilot.js";
import type { StrategyStore } from "../strategy/store.js";
import type { PermittedDecisionConfig, SpotKey, StrategyLookupResult } from "../strategy/types.js";

export interface LearningResolution {
  lookup: StrategyLookupResult;
  libraryBound: boolean;
  datasetId: string | null;
  datasetVersion: string | null;
}

/**
 * Pick one strategy source for a spot.
 * An explicit datasetVersion keeps the caller's store lookup, including the 6-max chart.
 * Heads-up play without a pinned version uses the HU preflop shelf or the postflop prototype.
 */
export async function resolveLearningBaseline(input: {
  spot: SpotKey;
  handKey: string;
  store: StrategyStore;
  config: PermittedDecisionConfig;
  libraryUrl?: string;
}): Promise<LearningResolution> {
  if (input.config.datasetVersion || input.spot.format !== "hu-cash") {
    return {
      lookup: input.store.getBaseline(
        input.spot,
        input.handKey,
        input.config.datasetPrefs,
        input.config.datasetVersion,
      ),
      libraryBound: false,
      datasetId: null,
      datasetVersion: input.config.datasetVersion ?? null,
    };
  }

  if (input.spot.street === "preflop") {
    if (!input.store.get(HU_PREFLOP_ID, HU_PREFLOP_VERSION)) {
      input.store.publish(buildHuPreflopDataset());
    }
    return {
      lookup: input.store.getBaseline(input.spot, input.handKey, [HU_PREFLOP_ID], HU_PREFLOP_VERSION),
      libraryBound: true,
      datasetId: HU_PREFLOP_ID,
      datasetVersion: HU_PREFLOP_VERSION,
    };
  }

  const lookup = await lookupLibraryHand(
    {
      datasetId: PILOT_DATASET_ID,
      datasetVersion: PILOT_DATASET_VERSION,
      handKey: input.handKey,
      spot: input.spot,
    },
    input.libraryUrl,
  );
  if (lookup.kind === "hit") {
    return {
      lookup: { ...lookup, provenance: authorizeStudyUse(lookup.provenance) },
      libraryBound: true,
      datasetId: PILOT_DATASET_ID,
      datasetVersion: PILOT_DATASET_VERSION,
    };
  }
  return {
    lookup,
    libraryBound: true,
    datasetId: PILOT_DATASET_ID,
    datasetVersion: PILOT_DATASET_VERSION,
  };
}
