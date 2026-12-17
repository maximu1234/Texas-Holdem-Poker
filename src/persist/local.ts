import type { DecisionRecord, DecisionSnapshot } from "../strategy/types.js";
import type { StorageAdapter } from "./adapter.js";
import { assertImportableBackup, sanitizeBackup } from "./backup.js";
import { assertArchiveGrowth, pinDecision, pinSnapshot, stageHistoricalMerge } from "./pin.js";
import { MemoryStorageAdapter } from "./memory.js";
import {
  ACADEMY_SETTINGS_DEFAULT,
  emptyPlayerModel,
  type AcademyBackup,
  type AcademySettings,
  type HandArchiveEntry,
  type PlayerModel,
  type TrainerProgressThin,
} from "./types.js";

const PREFIX = "poker-academy.v1.";

function ls(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  const store = ls();
  if (!store) return null;
  const raw = store.getItem(PREFIX + key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  const store = ls();
  if (!store) throw new Error("localStorage unavailable");
  store.setItem(PREFIX + key, JSON.stringify(value));
}

/**
 * Thin A2 localStorage adapter for learning records.
 * The published library is the localhost helper (OD-3), not this adapter.
 * Falls back to in-memory when localStorage is missing (Node tests).
 */
export class LocalStorageAdapter implements StorageAdapter {
  readonly name = "localStorage";
  #fallback = new MemoryStorageAdapter();

  #useFallback(): boolean {
    return ls() == null;
  }

  async getSettings() {
    if (this.#useFallback()) return this.#fallback.getSettings();
    return readJson<AcademySettings>("settings");
  }
  async saveSettings(settings: AcademySettings) {
    if (this.#useFallback()) return this.#fallback.saveSettings(settings);
    writeJson("settings", settings);
  }
  async getProgress() {
    if (this.#useFallback()) return this.#fallback.getProgress();
    return readJson<TrainerProgressThin>("progress");
  }
  async saveProgress(progress: TrainerProgressThin) {
    if (this.#useFallback()) return this.#fallback.saveProgress(progress);
    writeJson("progress", progress);
  }
  async getPlayerModel() {
    if (this.#useFallback()) return this.#fallback.getPlayerModel();
    return readJson<PlayerModel>("player-model");
  }
  async savePlayerModel(model: PlayerModel) {
    if (this.#useFallback()) return this.#fallback.savePlayerModel(model);
    writeJson("player-model", model);
  }
  async appendDecision(record: DecisionRecord) {
    if (this.#useFallback()) return this.#fallback.appendDecision(record);
    const list = readJson<DecisionRecord[]>("decisions") ?? [];
    if (pinDecision(list, record) === "same") return;
    list.push(record);
    writeJson("decisions", list);
  }
  async listDecisions() {
    if (this.#useFallback()) return this.#fallback.listDecisions();
    return readJson<DecisionRecord[]>("decisions") ?? [];
  }
  async saveSnapshot(snapshot: DecisionSnapshot) {
    if (this.#useFallback()) return this.#fallback.saveSnapshot(snapshot);
    const map = readJson<Record<string, DecisionSnapshot>>("snapshots") ?? {};
    if (pinSnapshot(map[snapshot.id], snapshot) === "same") return;
    map[snapshot.id] = snapshot;
    writeJson("snapshots", map);
  }
  async getSnapshot(id: string) {
    if (this.#useFallback()) return this.#fallback.getSnapshot(id);
    const map = readJson<Record<string, DecisionSnapshot>>("snapshots") ?? {};
    return map[id] ?? null;
  }
  async saveArchive(entry: HandArchiveEntry) {
    if (this.#useFallback()) return this.#fallback.saveArchive(entry);
    const map = readJson<Record<string, HandArchiveEntry>>("archives") ?? {};
    const existing = map[entry.id];
    if (existing) assertArchiveGrowth(existing, entry);
    map[entry.id] = entry;
    writeJson("archives", map);
  }
  async getArchive(id: string) {
    if (this.#useFallback()) return this.#fallback.getArchive(id);
    const map = readJson<Record<string, HandArchiveEntry>>("archives") ?? {};
    return map[id] ?? null;
  }
  async listArchives() {
    if (this.#useFallback()) return this.#fallback.listArchives();
    const map = readJson<Record<string, HandArchiveEntry>>("archives") ?? {};
    return Object.values(map);
  }

  async exportBackup(): Promise<AcademyBackup> {
    if (this.#useFallback()) return this.#fallback.exportBackup();
    const decisions = (await this.listDecisions()).map((d) => {
      const copy = { ...d };
      return copy;
    });
    const snapMap = readJson<Record<string, DecisionSnapshot>>("snapshots") ?? {};
    return sanitizeBackup({
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      playerModel: (await this.getPlayerModel()) ?? emptyPlayerModel(),
      decisions,
      snapshots: Object.values(snapMap),
      archives: await this.listArchives(),
      settings: (await this.getSettings()) ?? ACADEMY_SETTINGS_DEFAULT,
    });
  }

  async importBackup(backup: AcademyBackup, mode: "merge" | "replace") {
    assertImportableBackup(backup);
    const store = ls();
    if (!store) return this.#fallback.importBackup(backup, mode);
    const snapRecord =
      mode === "replace" ? {} : (readJson<Record<string, DecisionSnapshot>>("snapshots") ?? {});
    const archRecord =
      mode === "replace" ? {} : (readJson<Record<string, HandArchiveEntry>>("archives") ?? {});
    const staged = stageHistoricalMerge(
      {
        decisions: mode === "replace" ? [] : ((await this.listDecisions()) ?? []),
        snapshots: new Map(Object.entries(snapRecord)),
        archives: new Map(Object.entries(archRecord)),
      },
      backup,
    );
    const keys = [
      PREFIX + "decisions",
      PREFIX + "snapshots",
      PREFIX + "archives",
      PREFIX + "player-model",
      PREFIX + "settings",
    ];
    const previous = new Map(keys.map((key) => [key, store.getItem(key)]));
    try {
      store.setItem(PREFIX + "decisions", JSON.stringify(staged.decisions));
      store.setItem(PREFIX + "snapshots", JSON.stringify(Object.fromEntries(staged.snapshots)));
      store.setItem(PREFIX + "archives", JSON.stringify(Object.fromEntries(staged.archives)));
      store.setItem(PREFIX + "player-model", JSON.stringify(backup.playerModel));
      store.setItem(PREFIX + "settings", JSON.stringify(backup.settings));
    } catch (error) {
      for (const [key, value] of previous) {
        if (value == null) store.removeItem(key);
        else store.setItem(key, value);
      }
      throw error;
    }
    return { imported: staged.imported, skipped: staged.skipped };
  }
}

/** Migrate A2 thin decision list JSON into adapter (idempotent by id). */
export async function migrateThinDecisionsToAdapter(
  adapter: StorageAdapter,
  thinRecords: DecisionRecord[],
): Promise<{ migrated: number; skipped: number }> {
  const existing = new Set((await adapter.listDecisions()).map((d) => d.id));
  let migrated = 0;
  let skipped = 0;
  for (const r of thinRecords) {
    if (existing.has(r.id)) {
      skipped += 1;
      continue;
    }
    await adapter.appendDecision(r);
    migrated += 1;
  }
  return { migrated, skipped };
}
