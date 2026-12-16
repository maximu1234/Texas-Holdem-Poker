import type {
  DecisionRecord,
  DecisionSnapshot,
  GameFormat,
} from "../strategy/types.js";

export type SkillLayer =
  | "knowledge"
  | "understanding"
  | "recognition"
  | "application"
  | "application-timed"
  | "retention"
  | "transfer";

export interface SkillAxisState {
  axisId: string;
  layer: SkillLayer;
  estimate: number | null;
  confidence: number;
  n: number;
  lastUpdatedAt: string;
}

export interface LeakCluster {
  id: string;
  definition: string;
  opportunityCount: number;
  observationCount: number;
  reliabilityBand: "high" | "medium" | "low" | "insufficient";
  provenanceLane: "solver" | "heuristic" | "mixed" | "ungraded";
  datasetVersions: string[];
  /** Set only when a leak is allowed to drive study. Unused while OD-5 is open. */
  studyNodeId?: string;
}

export interface SrsItem {
  id: string;
  nodeId: string;
  skillLayer: SkillLayer;
  dueAt: string;
  stability: number;
  lastResult?: "pass" | "fail";
}

export interface CalibrationBucket {
  confidenceBin: string;
  predicted: number;
  observed: number;
  n: number;
}

export interface CurriculumNode {
  id: string;
  trackId: string;
  titleRu: string;
  objectives: string[];
  prerequisites: string[];
  practiceSetIds: string[];
  masteryPolicyId: string;
  reassessmentIntervalDays?: number;
  datasetIds: string[];
}

export interface NextStudyPlan {
  items: { nodeId: string; reason: string }[];
  generatedAt: string;
  diagnosticId?: string;
}

export interface PlayerModel {
  schemaVersion: number;
  axes: Record<string, SkillAxisState>;
  leaks: LeakCluster[];
  srs: SrsItem[];
  calibration: CalibrationBucket[];
  preferences: { focusFormat?: GameFormat; manualLevel?: "beginner" | "intermediate" | "advanced" };
  diagnostic?: { at: string; summary: string; placementTrackId: string; gapNodeIds: string[] };
  masteredNodeIds: string[];
  evidenceByNode: Record<
    string,
    { layers: SkillLayer[]; updatedAt: string }
  >;
  /** Idempotency keys for evidence events (decision:/drill:/diag:…). */
  appliedEvidenceIds?: string[];
  /** Wrong-answer patterns. Not mastery evidence. */
  misconceptions?: { id: string; pattern: string; n: number; updatedAt: string }[];
  /** Manual notes. Context only — not quantitative transfer. */
  sessionNotes?: { at: string; text: string }[];
}

export interface AcademySettings {
  schemaVersion: number;
  decideFirstDefault: boolean;
  interleaveQuota: number;
  focusFormat?: GameFormat;
}

export interface TrainerProgressThin {
  schemaVersion: number;
  drillsCompleted: number;
  lastDrillAt?: string;
  settings: AcademySettings;
}

/** Full hand archive entry for A4b — graders still use per-frame snapshots only. */
export interface HandArchiveFrame {
  frame: number;
  observation: DecisionSnapshot["observation"];
}

export interface HandArchiveEntry {
  id: string;
  createdAt: string;
  format: GameFormat;
  frames: HandArchiveFrame[];
  /** Narrative only — never fed to graders. */
  showdownSummary?: { phase: string; potTotal: number };
  decisionSnapshotIds: string[];
}

export interface AcademyBackup {
  schemaVersion: number;
  exportedAt: string;
  playerModel: PlayerModel;
  decisions: DecisionRecord[];
  snapshots: DecisionSnapshot[];
  archives: HandArchiveEntry[];
  settings: AcademySettings;
}

export const ACADEMY_SETTINGS_DEFAULT: AcademySettings = {
  schemaVersion: 1,
  decideFirstDefault: true,
  interleaveQuota: 3,
};

export function emptyPlayerModel(): PlayerModel {
  return {
    schemaVersion: 1,
    axes: {},
    leaks: [],
    srs: [],
    calibration: [],
    preferences: {},
    masteredNodeIds: [],
    evidenceByNode: {},
    appliedEvidenceIds: [],
    misconceptions: [],
    sessionNotes: [],
  };
}
