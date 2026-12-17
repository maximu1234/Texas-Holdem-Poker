import { comboHandKey } from "../strategy/canonical.js";
import { readSnapshotObservation } from "../strategy/snapshot.js";
import { nodeKey, type StrategyStore } from "../strategy/store.js";
import type {
  DecisionRecord,
  DecisionSnapshot,
  StrategyLookupMissReason,
  StrategyNode,
} from "../strategy/types.js";

export interface RecordedStrategyHit {
  kind: "hit";
  node: StrategyNode;
  provenanceId: string;
  datasetId: string;
  datasetVersion: string;
  handKey: string;
  qualityLabel: string;
}

export type RecordedStrategyLookup =
  | RecordedStrategyHit
  | {
      kind: "miss";
      reason: StrategyLookupMissReason;
      detail?: string;
      handKey: string;
    };

/**
 * Read the strategy for a saved decision from its frozen SpotKey.
 * The observation is not classified again. Another dataset version is not a substitute.
 * Postflop hand identity is the combo on the saved hole cards. A 169-class is preflop only.
 */
export function lookupRecordedStrategy(input: {
  record: DecisionRecord;
  snapshot: DecisionSnapshot;
  store: StrategyStore;
}): RecordedStrategyLookup {
  const spot = input.record.spot;
  if (input.snapshot.id !== input.record.snapshotRef) {
    return { kind: "miss", reason: "unknown-required-field", detail: "snapshot-ref", handKey: "" };
  }
  if (spot.unknownFlags.length > 0) {
    return {
      kind: "miss",
      reason: "unknown-required-field",
      detail: spot.unknownFlags.join(","),
      handKey: "",
    };
  }

  const view = readSnapshotObservation(input.snapshot);
  const handKey = spot.street === "preflop" ? input.record.heroHandClass : comboHandKey(view.holeCards);
  if (!handKey) return { kind: "miss", reason: "hand-key-missing", handKey: "" };
  if (!input.record.datasetVersion || !input.record.provenanceId) {
    const configured = input.snapshot.permittedConfig.datasetVersion;
    if (configured) {
      const probed = input.store.getBaseline(
        spot,
        handKey,
        input.snapshot.permittedConfig.datasetPrefs,
        configured,
      );
      if (probed.kind === "miss") return { ...probed, handKey };
    }
    return {
      kind: "miss",
      reason: "unknown-required-field",
      detail: input.record.datasetVersion ? "provenance" : "dataset-version",
      handKey,
    };
  }

  const version = input.record.datasetVersion;
  const manifest = input.store
    .list()
    .find(
      (item) =>
        item.datasetVersion === version && item.provenance.id === input.record.provenanceId,
    );
  if (!manifest) {
    const sameDataset = input.record.datasetId
      ? input.store.list().some((item) => item.datasetId === input.record.datasetId)
      : false;
    if (!sameDataset && input.record.baselineMix) {
      return { kind: "miss", reason: "no-dataset", detail: "not-in-browser-store", handKey };
    }
    return {
      kind: "miss",
      reason: input.store.list().length === 0 ? "no-dataset" : "unknown-required-field",
      detail: "dataset-version",
      handKey,
    };
  }
  const dataset = input.store.get(manifest.datasetId, version);
  if (!dataset) {
    return { kind: "miss", reason: "unknown-required-field", detail: "dataset-version", handKey };
  }
  if (dataset.manifest.format !== spot.format) {
    return { kind: "miss", reason: "format-mismatch", handKey };
  }
  if (dataset.manifest.objective !== spot.objective) {
    return { kind: "miss", reason: "objective-mismatch", handKey };
  }

  const node = dataset.nodes.get(nodeKey(spot, handKey));
  if (node) {
    return {
      kind: "hit",
      node,
      provenanceId: dataset.provenance.id,
      datasetId: manifest.datasetId,
      datasetVersion: version,
      handKey,
      qualityLabel: dataset.provenance.qualityLabel,
    };
  }
  const spotExists = [...dataset.nodes.values()].some(
    (stored) => nodeKey(stored.spot, "") === nodeKey(spot, ""),
  );
  if (spotExists) return { kind: "miss", reason: "hand-key-missing", handKey };
  return { kind: "miss", reason: "node-missing", handKey };
}
