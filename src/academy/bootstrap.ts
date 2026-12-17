import {
  buildEducational6maxPreflopDataset,
  EDUCATIONAL_6MAX_PREFLOP_ID,
  EDUCATIONAL_6MAX_PREFLOP_VERSION,
} from "../strategy/datasets/educational-6max-preflop.js";
import { StrategyStore, globalStrategyStore } from "../strategy/store.js";
import type { StorageAdapter } from "../persist/adapter.js";
import { getAcademyAdapter } from "./table-bridge.js";

export interface AcademyRuntime {
  store: StrategyStore;
  adapter: StorageAdapter;
  educationalDatasetId: string;
}

/** Wire default educational chart + persistence for Academy hub. */
export function bootstrapAcademy(options?: {
  store?: StrategyStore;
  adapter?: StorageAdapter;
}): AcademyRuntime {
  const store = options?.store ?? globalStrategyStore;
  if (!store.get(EDUCATIONAL_6MAX_PREFLOP_ID, EDUCATIONAL_6MAX_PREFLOP_VERSION)) {
    store.publish(buildEducational6maxPreflopDataset());
  }
  const adapter = options?.adapter ?? getAcademyAdapter();
  return {
    store,
    adapter,
    educationalDatasetId: EDUCATIONAL_6MAX_PREFLOP_ID,
  };
}
