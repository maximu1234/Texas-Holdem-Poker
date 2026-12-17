/**
 * Personal Poker Academy — shared strategy / grading contracts (A0).
 * Source of truth: docs/POKER_ACADEMY_ARCHITECTURE.md §5.
 * OD-1…OD-12 remain unresolved; numeric grading thresholds live in GradingPolicyShape only.
 */

import type { PlayerObservation } from "../observation/types.js";

export type BaselineQualityLabel =
  | "solver-gto"
  | "solver-approximation"
  | "heuristic"
  | "educational-chart";

export type EvidenceKind =
  | "population-prior"
  | "personal-stats"
  | "tagged-opponent"
  | "manual";

export type EconomicObjective =
  | "chip-ev"
  | "icm-monetary"
  | "bounty-value"
  | "total-monetary-documented";

export type GameFormat =
  | "hu-cash"
  | "6max-cash"
  | "9max-cash"
  | "6max-mtt"
  | "9max-mtt";

export type PreflopLine =
  | "unopened"
  | "limped"
  | "facing-open"
  | "facing-3bet"
  | "facing-4bet-plus"
  | "bb-option"
  | "squeeze"
  | "other-preflop";

export type PotType =
  | "unopened"
  | "limped"
  | "srp"
  | "3bet-pot"
  | "4bet-pot"
  | "multiway"
  | "other";

export interface PostflopLine {
  potType: Exclude<PotType, "unopened">;
  /** Provisional until A6; empty string allowed. */
  lineTag: string;
  streetsCoded?: string;
  preflopAggressorSeat: number | null;
  streetAggressorSeat: number | null;
  hasInitiative: boolean;
  heroIsIp: boolean | null;
  heroIsOop: boolean | null;
  isMultiway: boolean;
}

export type SpotLine = PreflopLine | PostflopLine;

export interface SpotKey {
  format: GameFormat;
  objective: EconomicObjective;
  street: "preflop" | "flop" | "turn" | "river";
  heroPosition: string;
  participants: number;
  activeCount: number;
  line: SpotLine;
  stacksBb: number[];
  effectiveStackBb: number | null;
  effectiveStackMethod:
    | "hu-min"
    | "mw-hero-vs-active-min"
    | "mw-covering"
    | "unspecified"
    | "unknown";
  stackBucket?: string;
  boardKey?: string;
  board?: string[];
  actionHistoryKey: string;
  sizingSetId?: string;
  rakeModelId?: string | null;
  anteBb?: number | null;
  tournamentContextId?: string | null;
  unknownFlags: string[];
}

export interface StudyAuthorization {
  allowed: boolean;
  authorizedAt?: string;
  note?: string;
}

export interface StrategyProvenance {
  id: string;
  datasetId: string;
  datasetVersion: string;
  qualityLabel: BaselineQualityLabel;
  studyAuthorization: StudyAuthorization;
  source: string;
  tool?: string;
  toolVersion?: string;
  params: Record<string, string | number | boolean>;
  solvedAt?: string;
  exploitability?: string;
  licenseNote: string;
  format: GameFormat;
  objective: EconomicObjective;
  coverageSummary: string;
  contentHash: string;
  validationStatus:
    | "passed"
    | "passed-with-warnings"
    | "failed"
    | "requires-external-validation";
}

export interface EvidenceProvenance {
  id: string;
  kind: EvidenceKind;
  source: string;
  licenseNote: string;
  collectedAt?: string;
  filters: string[];
  contentHash?: string;
}

export interface DatasetManifest {
  datasetId: string;
  datasetVersion: string;
  provenance: StrategyProvenance;
  schemaVersion: number;
  nodeCount: number;
  contentHashes: string[];
  format: GameFormat;
  objective: EconomicObjective;
  limitations: string[];
  /** Explicit coverage map — gaps → miss, never silent fill. */
  coverage: {
    stacksBbNominal: number;
    stackMethod: SpotKey["effectiveStackMethod"];
    positions: string[];
    lines: PreflopLine[];
    actionsDeclared: string[];
  };
  /**
   * Present only for a bounded postflop library (A6 cash chip-EV, or A8 MTT
   * chip-ev / icm-monetary). Tags outside this list do not match.
   */
  postflopCoverage?: PostflopLibraryCoverage;
}

export type BoardIsomorphismPolicy = "exact-board" | "suit-isomorphism-v1" | "none";

export interface PostflopLibraryCoverage {
  lineTags: string[];
  potTypes: Exclude<PotType, "unopened">[];
  streets: Array<"flop" | "turn" | "river">;
  boardPolicy: BoardIsomorphismPolicy;
}

export interface PermittedDecisionConfig {
  format: GameFormat;
  objective: EconomicObjective;
  datasetPrefs?: string[];
  /**
   * Published dataset version to read. The store does not substitute another
   * version when this is omitted or does not match.
   */
  datasetVersion?: string;
  rakeModelId?: string | null;
  adviceMode?: "immediate" | "decide-first" | "facts-only";
  adviceLevel?: "beginner" | "intermediate" | "advanced";
  /** Set by an MTT session when a tournament context exists. Cash leaves this unset. */
  tournamentContextId?: string | null;
}

export interface DecisionSnapshot {
  kind: "decision-snapshot";
  id: string;
  handArchiveId: string;
  frame: number;
  observation: PlayerObservation;
  spot: SpotKey;
  permittedConfig: PermittedDecisionConfig;
  createdAt: string;
  schemaVersion: number;
}

export interface HeroActionTaken {
  type: "fold" | "check" | "call" | "bet" | "raise" | "all-in";
  toChips: number | null;
  amountAdded: number | null;
  unit: "chips";
  allIn: boolean;
}

export interface LegalActionSpec {
  type: "fold" | "check" | "call" | "bet" | "raise";
  minTo?: number;
  maxTo?: number;
  callAmount?: number;
  checkWasAvailable?: boolean;
}

export interface StrategyAction {
  type: "fold" | "check" | "call" | "bet" | "raise" | "all-in";
  sizeTag?: string;
  toChips?: number;
  frequency: number;
}

export interface StrategyMix {
  actions: StrategyAction[];
}

export interface StrategyNode {
  spot: SpotKey;
  handKey: string;
  mix: StrategyMix;
  evByAction?: Record<string, number>;
  evUnit?: "chips" | "bb" | "money";
  provenanceId: string;
  dataCompleteness:
    | "complete"
    | "freqs-without-ev"
    | "ev-without-freqs"
    | "structure-only"
    | "partial-hands"
    | "unknown";
}

export type DecisionGrade =
  | "optimal"
  | "mixed-ok"
  | "inaccurate"
  | "blunder"
  | "ungraded";

export interface GradingResult {
  grade: DecisionGrade;
  method:
    | "solver-ev"
    | "solver-frequency"
    | "baseline-frequency"
    | "heuristic-scoring"
    | "none";
  inMix: boolean | null;
  frequencySelected?: number;
  frequencyDeviation?: number;
  evLoss?: number;
  evUnit?: "chips" | "bb" | "money";
  evLossAvailable: boolean;
  unavailableReason?:
    | "no-baseline"
    | "unmapped-action"
    | "missing-ev"
    | "incomplete-node"
    | "unit-mismatch"
    | "objective-mismatch"
    | "format-mismatch"
    | "comparability-failed"
    | "policy-thresholds-unresolved";
  policyId: string;
  policyVersion: string;
  provenanceId?: string;
  datasetVersion?: string;
}

/**
 * Shape for OD-4. The active grade keeps these fields null until a package
 * contains comparable EV. The decided numbers live in `OD4_OWNER_THRESHOLDS`.
 */
export interface GradingPolicyShape {
  policyId: string;
  policyVersion: string;
  epsilonNum: number | null;
  deltaIndiff: number | null;
  epsilonFreq: number | null;
  epsilonFreqSum: number | null;
  blunderEvLoss: number | null;
  nearestSizeFallback: boolean; // OD-10 default off
}

/**
 * Owner decision OD-4, in big blinds. The grader does not read this object.
 * `iter640` and the preflop shelf have no EV, and a chip loss must not be
 * compared with a bb threshold. Frequency is visibility only, not a grade.
 */
export const OD4_OWNER_THRESHOLDS = {
  epsilonNumBb: 0.01,
  deltaIndiffBb: 0.05,
  epsilonFreq: 0.05,
  blunderEvLossBb: 0.25,
  exploitabilityMaxBbPer100: 0.1,
} as const;

/** Active grade. Classification stays off while the EV export is absent. */
export const UNRESOLVED_GRADING_POLICY: GradingPolicyShape = {
  policyId: "od4-unresolved",
  policyVersion: "0",
  epsilonNum: null,
  deltaIndiff: null,
  epsilonFreq: null,
  epsilonFreqSum: null,
  blunderEvLoss: null,
  nearestSizeFallback: false,
};

export interface DecisionRecord {
  id: string;
  at: string;
  source: "table" | "drill" | "review" | "external-import";
  decideFirst: boolean;
  snapshotRef: string;
  spot: SpotKey;
  heroHandClass: string;
  heroComboId?: number | null;
  legalActions: LegalActionSpec[];
  heroAction: HeroActionTaken;
  sizeMapStatus: "mapped" | "unmapped" | "fallback" | "n/a";
  baselineMix?: StrategyMix | null;
  provenanceId?: string;
  datasetId?: string;
  datasetVersion?: string;
  strategySource?: string;
  qualityLabel?: BaselineQualityLabel;
  grading: GradingResult;
  gradingRevision: number;
}

export type RecommendationSource =
  | "strategy-baseline"
  | "heuristic-scoring"
  | "facts-only"
  | "insufficient-data";

export type StrategyLookupMissReason =
  | "no-dataset"
  | "format-mismatch"
  | "objective-mismatch"
  | "node-missing"
  | "unknown-required-field"
  | "validation-failed"
  | "hand-key-missing";

export interface StrategyLookupHit {
  kind: "hit";
  node: StrategyNode;
  provenance: StrategyProvenance;
}

export interface StrategyLookupMiss {
  kind: "miss";
  reason: StrategyLookupMissReason;
  detail?: string;
}

export type StrategyLookupResult = StrategyLookupHit | StrategyLookupMiss;

export const DECISION_SNAPSHOT_SCHEMA = 1;
export const DATASET_MANIFEST_SCHEMA = 1;
export const PLAYER_MODEL_SCHEMA = 1;
