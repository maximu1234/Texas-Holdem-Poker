import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type {
  AcademyBackup,
  AcademySettings,
  HandArchiveEntry,
  PlayerModel,
  TrainerProgressThin,
} from "./types.js";

export interface StorageAdapter {
  readonly name: string;
  getSettings(): Promise<AcademySettings | null>;
  saveSettings(settings: AcademySettings): Promise<void>;
  getProgress(): Promise<TrainerProgressThin | null>;
  saveProgress(progress: TrainerProgressThin): Promise<void>;
  getPlayerModel(): Promise<PlayerModel | null>;
  savePlayerModel(model: PlayerModel): Promise<void>;
  appendDecision(record: DecisionRecord): Promise<void>;
  listDecisions(): Promise<DecisionRecord[]>;
  saveSnapshot(snapshot: DecisionSnapshot): Promise<void>;
  getSnapshot(id: string): Promise<DecisionSnapshot | null>;
  saveArchive(entry: HandArchiveEntry): Promise<void>;
  getArchive(id: string): Promise<HandArchiveEntry | null>;
  listArchives(): Promise<HandArchiveEntry[]>;
  exportBackup(): Promise<AcademyBackup>;
  importBackup(backup: AcademyBackup, mode: "merge" | "replace"): Promise<{ imported: number; skipped: number }>;
}
