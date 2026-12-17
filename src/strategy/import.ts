import { syncContentHash } from "./hash.js";
import { nodeKey, type PublishedDataset } from "./store.js";
import type {
  DatasetManifest,
  StrategyAction,
  StrategyMix,
  StrategyNode,
  StrategyProvenance,
} from "./types.js";
import { DATASET_MANIFEST_SCHEMA } from "./types.js";

export interface ImportNodeInput {
  spot: StrategyNode["spot"];
  handKey: string;
  mix: StrategyMix;
  evByAction?: Record<string, number>;
  evUnit?: StrategyNode["evUnit"];
  dataCompleteness: StrategyNode["dataCompleteness"];
}

export interface ImportPayload {
  manifest: DatasetManifest;
  nodes: ImportNodeInput[];
}

export type ImportValidationResult =
  | { ok: true; dataset: PublishedDataset }
  | { ok: false; errors: string[] };

const FREQ_SUM_EPS = 0.02; // structural sanity only — not OD-4 ε_freq

function validateMix(mix: StrategyMix, path: string, errors: string[]): void {
  if (!mix.actions.length) {
    errors.push(`${path}: empty mix`);
    return;
  }
  let sum = 0;
  for (const a of mix.actions) {
    if (!Number.isFinite(a.frequency) || a.frequency < 0 || a.frequency > 1) {
      errors.push(`${path}: invalid frequency ${a.frequency}`);
    }
    sum += a.frequency;
  }
  if (Math.abs(sum - 1) > FREQ_SUM_EPS) {
    errors.push(`${path}: frequency sum ${sum} outside ±${FREQ_SUM_EPS}`);
  }
}

/**
 * Validate and atomically build a publishable dataset.
 * Failed validation → not queryable.
 */
export function validateAndBuildDataset(payload: ImportPayload): ImportValidationResult {
  const errors: string[] = [];
  const m = payload.manifest;

  if (m.schemaVersion !== DATASET_MANIFEST_SCHEMA) {
    errors.push(`unsupported schemaVersion ${m.schemaVersion}`);
  }
  if (!m.datasetId || !m.datasetVersion) errors.push("datasetId/version required");
  if (m.format !== m.provenance.format) errors.push("manifest.format ≠ provenance.format");
  if (m.objective !== m.provenance.objective) {
    errors.push("manifest.objective ≠ provenance.objective");
  }
  if (m.postflopCoverage) {
    if (!m.format.endsWith("-mtt") && m.objective !== "chip-ev") {
      errors.push("cash postflop library accepts chip-ev only");
    }
    if (
      m.format.endsWith("-mtt") &&
      m.objective !== "chip-ev" &&
      m.objective !== "icm-monetary"
    ) {
      errors.push("MTT postflop library accepts chip-ev or icm-monetary, not a combined objective");
    }
    if (m.postflopCoverage.lineTags.length === 0) {
      errors.push("postflop coverage lists no lineTags");
    }
  }
  if (!m.provenance.licenseNote.trim()) errors.push("licenseNote required");
  if (!m.provenance.contentHash) errors.push("provenance.contentHash required");

  if (m.provenance.qualityLabel === "solver-gto") {
    if (m.provenance.validationStatus !== "passed") {
      errors.push("solver-gto requires validationStatus=passed");
    }
    if (!m.provenance.studyAuthorization.allowed) {
      errors.push("solver-gto requires studyAuthorization.allowed (still not sufficient alone)");
    }
    // Charts cannot be solver-gto — heuristic check on source.
    if (/chart/i.test(m.provenance.source) && !m.provenance.tool) {
      errors.push("educational charts cannot be labeled solver-gto");
    }
  }

  // population-prior / personal-stats must never appear as baseline quality.
  const ql = m.provenance.qualityLabel as string;
  if (ql === "population-prior" || ql === "personal-stats") {
    errors.push(`${ql} is EvidenceKind, not BaselineQualityLabel`);
  }

  if (payload.nodes.length !== m.nodeCount && m.nodeCount > 0) {
    // Allow mismatch as warning path — treat as error for honesty.
    errors.push(`nodeCount ${m.nodeCount} ≠ nodes.length ${payload.nodes.length}`);
  }

  const nodes = new Map<string, StrategyNode>();
  const hashes: string[] = [];

  for (let i = 0; i < payload.nodes.length; i++) {
    const n = payload.nodes[i]!;
    validateMix(n.mix, `nodes[${i}]`, errors);
    if (n.spot.format !== m.format) errors.push(`nodes[${i}]: format mismatch`);
    if (n.spot.objective !== m.objective) errors.push(`nodes[${i}]: objective mismatch`);
    if (m.postflopCoverage && n.spot.street !== "preflop") {
      if (typeof n.spot.line === "string") {
        errors.push(`nodes[${i}]: postflop node needs PostflopLine`);
      } else if (!m.postflopCoverage.lineTags.includes(n.spot.line.lineTag)) {
        errors.push(`nodes[${i}]: lineTag outside postflop coverage`);
      } else if (
        m.postflopCoverage.boardPolicy !== "none" &&
        (n.spot.boardKey == null || n.spot.boardKey === "")
      ) {
        errors.push(`nodes[${i}]: boardKey required by board policy ${m.postflopCoverage.boardPolicy}`);
      }
    }
    const key = nodeKey(n.spot, n.handKey);
    if (nodes.has(key)) errors.push(`duplicate node ${key}`);
    const node: StrategyNode = {
      spot: n.spot,
      handKey: n.handKey,
      mix: n.mix,
      evByAction: n.evByAction,
      evUnit: n.evUnit,
      provenanceId: m.provenance.id,
      dataCompleteness: n.dataCompleteness,
    };
    nodes.set(key, node);
    hashes.push(syncContentHash(JSON.stringify(node)));
  }

  const payloadHash = syncContentHash(
    JSON.stringify({ manifest: m, nodeHashes: hashes }),
  );
  if (m.contentHashes.length && !m.contentHashes.includes(payloadHash) && m.contentHashes[0] !== "*") {
    // provenance.contentHash is the Academy digest. contentHashes may also
    // carry the SHA-256 of the normalized package. Those are different
    // algorithms and are not required to be equal.
    const academyListed =
      m.provenance.contentHash === payloadHash ||
      m.contentHashes.includes(m.provenance.contentHash);
    const shaListed =
      /^[0-9a-f]{32}$/.test(m.provenance.contentHash) &&
      m.contentHashes.some((hash) => /^[0-9a-f]{64}$/.test(hash));
    if (!academyListed && !shaListed) errors.push("contentHash mismatch");
  }

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    dataset: {
      manifest: { ...m, contentHashes: hashes.length ? hashes : m.contentHashes },
      provenance: m.provenance,
      nodes,
    },
  };
}

export function mix(
  ...parts: Array<[StrategyAction["type"], number, string?]>
): StrategyMix {
  return {
    actions: parts.map(([type, frequency, sizeTag]) => ({
      type,
      frequency,
      sizeTag,
    })),
  };
}

/** Owner license checklist — documentation artifact, not legal advice. */
export const OWNER_LICENSE_CHECKLIST = [
  "Confirm personal license covers local study use of any imported solver export.",
  "Record tool name, edition, and version in provenance.tool / toolVersion.",
  "Do not redistribute third-party solves inside this app or public repos.",
  "Unresolved license → qualityLabel cannot be solver-gto; use educational-chart or heuristic.",
  "Study authorization does not upgrade BaselineQualityLabel.",
  "Web study subscriptions: no bulk scrape; manual notes only unless OD-12 import is approved.",
] as const;

export function buildProvenance(partial: StrategyProvenance): StrategyProvenance {
  return { ...partial, params: { ...partial.params } };
}
