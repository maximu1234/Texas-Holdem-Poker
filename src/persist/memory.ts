import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type { StorageAdapter } from "./adapter.js";
import { assertImportableBackup, sanitizeBackup } from "./backup.js";
import {
  ACADEMY_SETTINGS_DEFAULT,
  emptyPlayerModel,
  type AcademyBackup,
  type AcademySettings,
  type HandArchiveEntry,
  type PlayerModel,
  type TrainerProgressThin,
} from "./types.js";

/** In-memory adapter for tests and as IndexedDB fallback. */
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
    this.decisions.push(structuredClone(record));
  }
  async listDecisions() {
    return structuredClone(this.decisions);
  }
  async saveSnapshot(snapshot: DecisionSnapshot) {
    this.snapshots.set(snapshot.id, structuredClone(snapshot));
  }
  async getSnapshot(id: string) {
    const s = this.snapshots.get(id);
    return s ? structuredClone(s) : null;
  }
  async saveArchive(entry: HandArchiveEntry) {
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
    let imported = 0;
    let skipped = 0;
    if (mode === "replace") {
      this.decisions = [];
      this.snapshots.clear();
      this.archives.clear();
      this.model = null;
    }
    this.model = structuredClone(backup.playerModel);
    this.settings = structuredClone(backup.settings);
    const existingIds = new Set(this.decisions.map((d) => d.id));
    for (const d of backup.decisions) {
      if (existingIds.has(d.id)) {
        skipped += 1;
        continue;
      }
      this.decisions.push(structuredClone(d));
      existingIds.add(d.id);
      imported += 1;
    }
    for (const s of backup.snapshots) {
      this.snapshots.set(s.id, structuredClone(s));
    }
    for (const a of backup.archives) {
      this.archives.set(a.id, structuredClone(a));
    }
    return { imported, skipped };
  }

}

export { assertR5SafeBackup } from "./backup.js";
