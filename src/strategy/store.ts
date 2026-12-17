import type {
  DatasetManifest,
  SpotKey,
  StrategyLookupResult,
  StrategyNode,
  StrategyProvenance,
} from "./types.js";

export interface PublishedDataset {
  manifest: DatasetManifest;
  provenance: StrategyProvenance;
  /** Keyed by spotFingerprint + "\0" + handKey */
  nodes: Map<string, StrategyNode>;
}

const PUBLISHABLE_STATUS = new Set(["passed", "passed-with-warnings"]);

function exactNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "na";
  return String(value);
}

function token(value: string | number | null | undefined): string {
  if (value == null || value === "") return "";
  return String(value);
}

/**
 * Identity of a strategic situation.
 * effectiveStackBb is exact: Math.round is not used, so 99.6 and 100.4 stay apart.
 * stacksBb is part of the identity for a postflop node and for any spot that
 * declares stackBucket. A preflop chart node has neither, and the published
 * chart matches a live 100bb spot whose per-seat stacks are not the stored array.
 * Preflop actionHistoryKey is not the identity. The chart node is labeled
 * edu:line:position while a live log still carries seat numbers; the line is
 * the canonical preflop path. Postflop actionHistoryKey is the canonical path:
 * heads-up actors are HU_BTN and HU_BB, not seat numbers.
 * Seat numbers, aggressor seats, streetsCoded and hasInitiative are not a
 * second identity. board[] is used only when boardKey is absent.
 * stackBucket is the starting stack. effectiveStackBb and stacksBb are the
 * stacks at the decision.
 */
export function spotFingerprint(spot: SpotKey): string {
  const line = spot.line;
  const postflop = typeof line !== "string";
  const lineToken = postflop ? `pf:${line.potType}:${line.lineTag || "_"}` : line;
  const stacks =
    postflop || spot.stackBucket != null ? spot.stacksBb.map(exactNumber).join(",") : "";
  const ip = !postflop ? "" : line.heroIsIp == null ? "" : line.heroIsIp ? "1" : "0";
  const boardIdentity = spot.boardKey
    ? spot.boardKey
    : postflop
      ? (spot.board ?? []).join("")
      : "";
  return [
    spot.format,
    spot.objective,
    spot.street,
    spot.heroPosition,
    String(spot.participants),
    String(spot.activeCount),
    lineToken,
    postflop || spot.format === "hu-cash" ? spot.actionHistoryKey : "",
    spot.effectiveStackMethod,
    exactNumber(spot.effectiveStackBb),
    token(spot.stackBucket),
    stacks,
    boardIdentity,
    token(spot.sizingSetId),
    token(spot.rakeModelId),
    spot.anteBb == null ? "" : `ante:${exactNumber(spot.anteBb)}`,
    spot.tournamentContextId ?? "",
    ip,
    postflop ? (line.isMultiway ? "mw" : "hu") : "",
  ].join("|");
}

export function nodeKey(spot: SpotKey, handKey: string): string {
  return `${spotFingerprint(spot)}\0${handKey}`;
}

function versionKey(datasetId: string, datasetVersion: string): string {
  return `${datasetId}\0${datasetVersion}`;
}

function datasetHasSpot(dataset: PublishedDataset, fingerprint: string): boolean {
  for (const node of dataset.nodes.values()) {
    if (spotFingerprint(node.spot) === fingerprint) return true;
  }
  return false;
}

/**
 * Exact SpotKey fingerprint match only.
 * No silent ±bb fuzzy stack matching (ARCHITECTURE §5.2.2).
 * Dataset-declared abstractions must be encoded in the stored SpotKey / coverage
 * at publish time — not invented at query time. OD-10 nearest-size stays off.
 * A lookup names datasetVersion. Another published version is not a substitute.
 */
export class StrategyStore {
  #datasets = new Map<string, PublishedDataset>();

  list(): DatasetManifest[] {
    return [...this.#datasets.values()].map((d) => d.manifest);
  }

  /** One published version. Omitting the version does not choose among versions. */
  get(datasetId: string, datasetVersion: string): PublishedDataset | undefined {
    if (!datasetVersion) return undefined;
    return this.#datasets.get(versionKey(datasetId, datasetVersion));
  }

  publish(dataset: PublishedDataset): void {
    const status = dataset.manifest.provenance.validationStatus;
    if (!PUBLISHABLE_STATUS.has(status)) {
      throw new Error(`Cannot publish dataset with validationStatus=${status}`);
    }
    const id = dataset.manifest.datasetId;
    const version = dataset.manifest.datasetVersion;
    if (!id || !version) {
      throw new Error("Cannot publish dataset without datasetId and datasetVersion");
    }
    if (dataset.nodes.size !== dataset.manifest.nodeCount) {
      throw new Error(
        `Cannot publish dataset ${id} version ${version}: nodeCount ${dataset.manifest.nodeCount} ≠ nodes ${dataset.nodes.size}`,
      );
    }
    const key = versionKey(id, version);
    const existing = this.#datasets.get(key);
    if (existing) {
      if (existing.provenance.contentHash !== dataset.provenance.contentHash) {
        throw new Error(
          `Cannot replace published dataset ${id} version ${version}`,
        );
      }
      return;
    }
    this.#datasets.set(key, dataset);
  }

  unpublish(datasetId: string, datasetVersion: string): void {
    if (!datasetVersion) return;
    this.#datasets.delete(versionKey(datasetId, datasetVersion));
  }

  getBaseline(
    spot: SpotKey,
    handKey: string,
    prefs?: string[],
    datasetVersion?: string,
  ): StrategyLookupResult {
    if (spot.unknownFlags.length > 0) {
      return {
        kind: "miss",
        reason: "unknown-required-field",
        detail: spot.unknownFlags.join(","),
      };
    }
    if (!datasetVersion) {
      return { kind: "miss", reason: "unknown-required-field", detail: "dataset-version" };
    }

    const ids =
      prefs && prefs.length > 0
        ? prefs
        : [...new Set([...this.#datasets.values()].map((d) => d.manifest.datasetId))];

    let versionFound = false;
    let formatOk = false;
    let objectiveOk = false;
    let spotFound = false;

    for (const id of ids) {
      const ds = this.get(id, datasetVersion);
      if (!ds) continue;
      versionFound = true;
      if (ds.manifest.format !== spot.format) continue;
      formatOk = true;
      if (ds.manifest.objective !== spot.objective) continue;
      objectiveOk = true;
      const node = ds.nodes.get(nodeKey(spot, handKey));
      if (node) return { kind: "hit", node, provenance: ds.provenance };
      if (datasetHasSpot(ds, spotFingerprint(spot))) spotFound = true;
    }

    if (!versionFound) {
      if (this.#datasets.size === 0) return { kind: "miss", reason: "no-dataset" };
      return { kind: "miss", reason: "unknown-required-field", detail: "dataset-version" };
    }
    if (!formatOk) return { kind: "miss", reason: "format-mismatch" };
    if (!objectiveOk) return { kind: "miss", reason: "objective-mismatch" };
    if (spotFound || !handKey) return { kind: "miss", reason: "hand-key-missing" };
    return { kind: "miss", reason: "node-missing" };
  }
}

export const globalStrategyStore = new StrategyStore();
