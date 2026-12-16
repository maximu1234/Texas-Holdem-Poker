import type { AcademyBackup } from "./types.js";

/** Envelope this build reads. A higher number is a future schema and is refused. */
export const ACADEMY_BACKUP_SCHEMA = 1;

const SECRET_KEYS = new Set([
  "seed",
  "deck",
  "deckSeed",
  "rngState",
  "mucked",
  "muckedCards",
  "foldedCards",
  "closedCards",
  "burned",
]);

const NEWER_SCHEMA_RU =
  "Копия записана более новой схемой. Эта программа читает схему 1 и более новую не принимает.";
const STRUCTURE_RU = "Структура копии не распознана.";
const SECRET_RU =
  "В копии есть seed или закрытые карты сброшенных рук. Такой файл не принимается.";

export function sanitizeBackup(backup: AcademyBackup): AcademyBackup {
  return sanitizeValue(backup) as AcademyBackup;
}

export function assertImportableBackup(backup: unknown): asserts backup is AcademyBackup {
  if (!backup || typeof backup !== "object" || Array.isArray(backup)) {
    throw new Error(STRUCTURE_RU);
  }
  const raw = backup as Partial<AcademyBackup>;
  if (typeof raw.schemaVersion !== "number" || !Number.isInteger(raw.schemaVersion)) {
    throw new Error(STRUCTURE_RU);
  }
  if (raw.schemaVersion > ACADEMY_BACKUP_SCHEMA) {
    throw new Error(NEWER_SCHEMA_RU);
  }
  if (raw.schemaVersion !== ACADEMY_BACKUP_SCHEMA) {
    throw new Error(STRUCTURE_RU);
  }
  if (!Array.isArray(raw.decisions) || !Array.isArray(raw.snapshots) || !Array.isArray(raw.archives)) {
    throw new Error(STRUCTURE_RU);
  }
  if (!raw.playerModel || typeof raw.playerModel !== "object" || !raw.settings || typeof raw.settings !== "object") {
    throw new Error(STRUCTURE_RU);
  }
  if (!raw.decisions.every((item) => hasId(item))) throw new Error(STRUCTURE_RU);
  if (!raw.snapshots.every((item) => hasId(item))) throw new Error(STRUCTURE_RU);
  if (!raw.archives.every((item) => hasId(item))) throw new Error(STRUCTURE_RU);
  if (containsSecret(raw)) throw new Error(SECRET_RU);
  assertR5SafeBackup(raw as AcademyBackup);
}

export function parseBackupText(text: string): AcademyBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Файл не является JSON.");
  }
  assertImportableBackup(raw);
  return raw;
}

export function assertR5SafeBackup(backup: AcademyBackup): void {
  for (const decision of backup.decisions) {
    const raw = JSON.stringify(decision);
    if (raw.includes("showdown-view") || raw.includes('"seed"')) {
      throw new Error("R5: DecisionRecord export must not include Showdown or seeds");
    }
  }
  for (const snapshot of backup.snapshots) {
    if (snapshot.observation.kind !== "player-observation") {
      throw new Error("R5: snapshot observation must be PlayerObservation");
    }
  }
}

function hasId(value: unknown): boolean {
  return !!value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string";
}

function containsSecret(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => containsSecret(item));
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.folded === true && Array.isArray(record.holeCards) && record.holeCards.length > 0) return true;
  for (const [key, child] of Object.entries(record)) {
    if (SECRET_KEYS.has(key)) return true;
    if (containsSecret(child)) return true;
  }
  return false;
}

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item));
  if (!value || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(source)) {
    if (SECRET_KEYS.has(key)) continue;
    next[key] = sanitizeValue(child);
  }
  if (next.folded === true && "holeCards" in next) delete next.holeCards;
  return next;
}
