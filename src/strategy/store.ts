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

function spotFingerprint(spot: SpotKey): string {
  const line =
    typeof spot.line === "string"
      ? spot.line
      : `pf:${spot.line.potType}:${spot.line.lineTag || "_"}`;
  return [
    spot.format,
    spot.objective,
    spot.street,
    spot.heroPosition,
    line,
    spot.effectiveStackMethod,
    spot.effectiveStackBb == null ? "na" : String(Math.round(spot.effectiveStackBb)),
    spot.boardKey ?? "",
    spot.anteBb == null ? "" : `ante:${spot.anteBb}`,
    spot.tournamentContextId ?? "",
  ].join("|");
}

export function nodeKey(spot: SpotKey, handKey: string): string {
  return `${spotFingerprint(spot)}\0${handKey}`;
}

/**
 * Exact SpotKey fingerprint match only.
 * No silent ±bb fuzzy stack matching (ARCHITECTURE §5.2.2).
 * Dataset-declared abstractions must be encoded in the stored SpotKey / coverage
 * at publish time — not invented at query time. OD-10 nearest-size stays off.
 */
export class StrategyStore {
  #datasets = new Map<string, PublishedDataset>();

  list(): DatasetManifest[] {
    return [...this.#datasets.values()].map((d) => d.manifest);
  }

  get(datasetId: string): PublishedDataset | undefined {
    return this.#datasets.get(datasetId);
  }

  publish(dataset: PublishedDataset): void {
    if (dataset.manifest.provenance.validationStatus === "failed") {
      throw new Error("Cannot publish dataset with validationStatus=failed");
    }
    this.#datasets.set(dataset.manifest.datasetId, dataset);
  }

  unpublish(datasetId: string): void {
    this.#datasets.delete(datasetId);
  }

  getBaseline(
    spot: SpotKey,
    handKey: string,
    prefs?: string[],
  ): StrategyLookupResult {
    if (spot.unknownFlags.includes("position-ambiguous")) {
      return { kind: "miss", reason: "unknown-required-field", detail: "position-ambiguous" };
    }
    if (spot.unknownFlags.includes("line-tag-outside-library")) {
      return { kind: "miss", reason: "unknown-required-field", detail: "line-tag-outside-library" };
    }
    if (spot.unknownFlags.includes("board-policy-conflict")) {
      return { kind: "miss", reason: "unknown-required-field", detail: "board-policy-conflict" };
    }

    const order =
      prefs && prefs.length > 0 ? prefs : [...this.#datasets.keys()];

    for (const id of order) {
      const ds = this.#datasets.get(id);
      if (!ds) continue;
      if (ds.manifest.format !== spot.format) continue;
      if (ds.manifest.objective !== spot.objective) continue;
      const key = nodeKey(spot, handKey);
      const node = ds.nodes.get(key);
      if (!node) continue;
      return { kind: "hit", node, provenance: ds.provenance };
    }

    const any = [...this.#datasets.values()];
    if (any.length === 0) return { kind: "miss", reason: "no-dataset" };
    const formatOk = any.some((d) => d.manifest.format === spot.format);
    if (!formatOk) return { kind: "miss", reason: "format-mismatch" };
    const objOk = any.some(
      (d) => d.manifest.format === spot.format && d.manifest.objective === spot.objective,
    );
    if (!objOk) return { kind: "miss", reason: "objective-mismatch" };
    return { kind: "miss", reason: "node-missing" };
  }
}

export const globalStrategyStore = new StrategyStore();
