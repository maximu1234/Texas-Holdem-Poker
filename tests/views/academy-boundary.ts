import { academyAdvise } from "../../src/academy/learning-loop.js";
import { buildDecisionSnapshot } from "../../src/strategy/snapshot.js";
import { gradeAgainstBaseline } from "../../src/strategy/grade.js";
import type { Hand } from "../../src/engine/hand.js";
import type { PlayerObservation, ShowdownView } from "../../src/observation/types.js";
import type { StrategyStore } from "../../src/strategy/store.js";
import type { PermittedDecisionConfig } from "../../src/strategy/types.js";

declare const observation: PlayerObservation;
declare const showdown: ShowdownView;
declare const hand: Hand;
declare const store: StrategyStore;
declare const config: PermittedDecisionConfig;

buildDecisionSnapshot(observation, config);
academyAdvise({ observation, config, store });

// @ts-expect-error ShowdownView нельзя передать в buildDecisionSnapshot
buildDecisionSnapshot(showdown, config);

// @ts-expect-error ShowdownView нельзя в academyAdvise
academyAdvise({ observation: showdown, config, store });

// @ts-expect-error Hand нельзя в academyAdvise
academyAdvise({ observation: hand, config, store });

gradeAgainstBaseline({
  heroAction: { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
  node: null,
  provenance: null,
  sizeMapStatus: "n/a",
});
