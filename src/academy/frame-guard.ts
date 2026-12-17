import { chipsInPlay } from "../observation/observe.js";
import type { HandArchiveEntry } from "../persist/types.js";
import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type { StrategyStore } from "../strategy/store.js";
import { openStoredReview } from "./review-open.js";

export interface GuardedGrade {
  lines: string[];
  pot: number;
  /** Later saved frames were present and were not passed to the grader. */
  laterFramesIgnored: number;
}

/**
 * Grade one saved decision from its own snapshot.
 * Later archive frames, their cards, actions, pots and showdown text are not inputs.
 */
export function gradeSavedFrame(input: {
  record: DecisionRecord;
  snapshot: DecisionSnapshot;
  archive: HandArchiveEntry | null;
  store: StrategyStore;
}): GuardedGrade {
  const pot = chipsInPlay(input.snapshot.observation);
  const laterFramesIgnored = (input.archive?.frames ?? []).filter(
    (frame) => frame.frame > input.snapshot.frame,
  ).length;
  const lines = openStoredReview({
    record: input.record,
    snapshot: input.snapshot,
    store: input.store,
  }).lines;
  return { lines, pot, laterFramesIgnored };
}
