import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type { StorageAdapter } from "./adapter.js";
import { assertImportableBackup, sanitizeBackup } from "./backup.js";
import { assertArchiveGrowth, pinDecision, pinSnapshot, stageHistoricalMerge } from "./pin.js";
import {
  ACADEMY_SETTINGS_DEFAULT,
  emptyPlayerModel,
  type AcademyBackup,
  type AcademySettings,
  type HandArchiveEntry,
  type PlayerModel,
  type TrainerProgressThin,
} from "./types.js";

/** In-memory adapter for tests and the localStorage fallback. */
export class MemoryStorageAdapter implements StorageAdapter {
  readonly name = "memory";
  settings: AcademySettings | null = null;
  progress: TrainerProgressThin | null = null;
  model: PlayerModel | null = null;
  decisions: DecisionRecord[] = [];
  snapshots = new Map<string, DecisionSnapshot>();
  archives = new Map<string, HandArchiveEntry>();

  async getSettings() {
    return this.settings;
  }
  async saveSettings(settings: AcademySettings) {
    this.settings = structuredClone(settings);
  }
  async getProgress() {
    return this.progress;
  }
  async saveProgress(progress: TrainerProgressThin) {
    this.progress = structuredClone(progress);
  }
  async getPlayerModel() {
    return this.model;
  }
  async savePlayerModel(model: PlayerModel) {
    this.model = structuredClone(model);
  }
  async appendDecision(record: DecisionRecord) {
    if (pinDecision(this.decisions, record) === "same") return;
    this.decisions.push(structuredClone(record));
  }
  async listDecisions() {
    return structuredClone(this.decisions);
  }
  async saveSnapshot(snapshot: DecisionSnapshot) {
    if (pinSnapshot(this.snapshots.get(snapshot.id), snapshot) === "same") return;
    this.snapshots.set(snapshot.id, structuredClone(snapshot));
  }
  async getSnapshot(id: string) {
    const s = this.snapshots.get(id);
    return s ? structuredClone(s) : null;
  }
  async saveArchive(entry: HandArchiveEntry) {
    const existing = this.archives.get(entry.id);
    if (existing) assertArchiveGrowth(existing, entry);
    this.archives.set(entry.id, structuredClone(entry));
  }
  async getArchive(id: string) {
    const a = this.archives.get(id);
    return a ? structuredClone(a) : null;
  }
  async listArchives() {
    return structuredClone([...this.archives.values()]);
  }

  async exportBackup(): Promise<AcademyBackup> {
    const backup: AcademyBackup = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      playerModel: this.model ?? emptyPlayerModel(),
      decisions: structuredClone(this.decisions),
      snapshots: structuredClone([...this.snapshots.values()]),
      archives: structuredClone([...this.archives.values()]),
      settings: this.settings ?? ACADEMY_SETTINGS_DEFAULT,
    };
    return sanitizeBackup(backup);
  }

  async importBackup(
    backup: AcademyBackup,
    mode: "merge" | "replace",
  ): Promise<{ imported: number; skipped: number }> {
    assertImportableBackup(backup);
    const staged = stageHistoricalMerge(
      mode === "replace"
        ? { decisions: [], snapshots: new Map(), archives: new Map() }
        : { decisions: this.decisions, snapshots: this.snapshots, archives: this.archives },
      backup,
    );
    this.decisions = staged.decisions;
    this.snapshots = staged.snapshots;
    this.archives = staged.archives;
    this.model = structuredClone(backup.playerModel);
    this.settings = structuredClone(backup.settings);
    return { imported: staged.imported, skipped: staged.skipped };
  }

}

export { assertR5SafeBackup } from "./backup.js";
