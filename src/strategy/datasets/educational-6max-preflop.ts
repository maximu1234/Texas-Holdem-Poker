/**
 * Owner-authored educational preflop chart for Academy A3 acceptance.
 * qualityLabel: educational-chart — NEVER solver-gto.
 * Coverage is explicitly scoped; gaps → miss.
 */
import { syncContentHash } from "../hash.js";
import { mix, validateAndBuildDataset, type ImportNodeInput } from "../import.js";
import { nodeKey, type PublishedDataset } from "../store.js";
import type { DatasetManifest, PreflopLine, SpotKey, StrategyProvenance } from "../types.js";

const DATASET_ID = "edu-6max-cash-preflop-100bb";
const DATASET_VERSION = "1.0.0";

export const EDUCATIONAL_6MAX_PREFLOP_VERSION = DATASET_VERSION;

function baseSpot(
  position: string,
  line: PreflopLine,
): SpotKey {
  return {
    format: "6max-cash",
    objective: "chip-ev",
    street: "preflop",
    heroPosition: position,
    participants: 6,
    activeCount: line === "unopened" ? 6 : 2,
    line,
    stacksBb: [100, 100, 100, 100, 100, 100],
    effectiveStackBb: 100,
    effectiveStackMethod: "mw-hero-vs-active-min",
    actionHistoryKey: `edu:${line}:${position}`,
    unknownFlags: [],
  };
}

/** Compact educational mixes — frequencies are teaching aids, not solver output. */
function buildNodes(): ImportNodeInput[] {
  const nodes: ImportNodeInput[] = [];

  const rfi: Array<[string, string, number, number]> = [
    // position, handKey, raiseFreq, foldFreq (call=0 for pure RFI open)
    ["UTG", "AA", 1, 0],
    ["UTG", "KK", 1, 0],
    ["UTG", "QQ", 1, 0],
    ["UTG", "AKs", 1, 0],
    ["UTG", "AKo", 0.75, 0.25],
    ["UTG", "72o", 0, 1],
    ["HJ", "AA", 1, 0],
    ["HJ", "JJ", 1, 0],
    ["HJ", "ATs", 0.6, 0.4],
    ["HJ", "72o", 0, 1],
    ["CO", "AA", 1, 0],
    ["CO", "99", 0.85, 0.15],
    ["CO", "KTo", 0.4, 0.6],
    ["BTN", "AA", 1, 0],
    ["BTN", "55", 0.7, 0.3],
    ["BTN", "J9s", 0.55, 0.45],
    ["SB", "AA", 1, 0],
    ["SB", "AJo", 0.5, 0.5],
    ["BB", "AA", 1, 0],
  ];

  for (const [pos, hand, raiseF, foldF] of rfi) {
    // Class-level mixes: no sizeTag (OD-10 off — absolute chips cannot map to tags).
    const actions =
      raiseF >= 1
        ? mix(["raise", 1])
        : foldF >= 1
          ? mix(["fold", 1])
          : mix(["raise", raiseF], ["fold", foldF]);
    nodes.push({
      spot: baseSpot(pos, "unopened"),
      handKey: hand,
      mix: actions,
      dataCompleteness: "freqs-without-ev",
    });
  }

  // Facing open — BB defend samples
  const vsOpen: Array<[string, number, number, number]> = [
    ["AA", 0, 0.2, 0.8], // fold, call, raise
    ["AKs", 0, 0.35, 0.65],
    ["22", 0.15, 0.85, 0],
    ["72o", 1, 0, 0],
  ];
  for (const [hand, f, c, r] of vsOpen) {
    const parts: Array<["fold" | "call" | "raise", number, string?]> = [];
    if (f > 0) parts.push(["fold", f]);
    if (c > 0) parts.push(["call", c]);
    if (r > 0) parts.push(["raise", r]);
    nodes.push({
      spot: baseSpot("BB", "facing-open"),
      handKey: hand,
      mix: mix(...parts),
      dataCompleteness: "freqs-without-ev",
    });
  }

  // Facing 3bet — BTN sample
  nodes.push({
    spot: baseSpot("BTN", "facing-3bet"),
    handKey: "AA",
    mix: mix(["raise", 0.25], ["call", 0.75]),
    dataCompleteness: "freqs-without-ev",
  });
  nodes.push({
    spot: baseSpot("BTN", "facing-3bet"),
    handKey: "72o",
    mix: mix(["fold", 1]),
    dataCompleteness: "freqs-without-ev",
  });

  // BB option
  nodes.push({
    spot: baseSpot("BB", "bb-option"),
    handKey: "AA",
    mix: mix(["raise", 1]),
    dataCompleteness: "freqs-without-ev",
  });
  nodes.push({
    spot: baseSpot("BB", "bb-option"),
    handKey: "72o",
    mix: mix(["check", 1]),
    dataCompleteness: "freqs-without-ev",
  });

  return nodes;
}

export function buildEducational6maxPreflopDataset(): PublishedDataset {
  const nodes = buildNodes();
  const contentHash = syncContentHash(JSON.stringify(nodes));

  const provenance: StrategyProvenance = {
    id: `${DATASET_ID}-prov`,
    datasetId: DATASET_ID,
    datasetVersion: DATASET_VERSION,
    qualityLabel: "educational-chart",
    studyAuthorization: {
      allowed: true,
      note: "Owner-authored educational chart; authorization does not imply solver-gto",
    },
    source: "owner-authored-educational-chart",
    params: { stackBb: 100, sizing: "2.5x-open" },
    licenseNote:
      "Owner-authored educational content for personal study. Not a solver export. Not GTO.",
    format: "6max-cash",
    objective: "chip-ev",
    coverageSummary:
      "6max-cash chip-ev ~100bb; lines: unopened RFI (partial hands), facing-open BB, facing-3bet BTN, bb-option; freqs-without-ev",
    contentHash,
    validationStatus: "passed",
  };

  const manifest: DatasetManifest = {
    datasetId: DATASET_ID,
    datasetVersion: DATASET_VERSION,
    provenance,
    schemaVersion: 1,
    nodeCount: nodes.length,
    contentHashes: [contentHash],
    format: "6max-cash",
    objective: "chip-ev",
    limitations: [
      "Not solver output",
      "Partial hand coverage — missing hands miss",
      "No EV tables",
      "Limped and 4bet-plus lines not covered",
      "Declared abstraction: a live 6max-cash chip-ev preflop spot matches edu:line:position at 100bb when the chips still in the hand (remaining stack plus the current street bet) are 100bb, under both hu-min and mw-hero-vs-active-min. Bet sizes are not remapped. Other formats, stacks, objectives, lines, and hands miss.",
    ],
    coverage: {
      stacksBbNominal: 100,
      stackMethod: "mw-hero-vs-active-min",
      positions: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
      lines: ["unopened", "facing-open", "facing-3bet", "bb-option"],
      actionsDeclared: ["fold", "check", "call", "raise"],
    },
  };

  const result = validateAndBuildDataset({ manifest, nodes });
  if (!result.ok) {
    throw new Error(`Educational dataset failed validation: ${result.errors.join("; ")}`);
  }
  return indexLiveStackMethod(result.dataset);
}

/**
 * The chart node is stored as edu:line:position at 100bb.
 * Live 6-max classification uses hu-min when two players remain and
 * mw-hero-vs-active-min otherwise. Both fingerprints point at the same mix.
 * No second hand, frequency, or size tag is created.
 */
function indexLiveStackMethod(dataset: PublishedDataset): PublishedDataset {
  for (const node of [...dataset.nodes.values()]) {
    if (node.spot.street !== "preflop" || typeof node.spot.line !== "string") continue;
    if (node.spot.format !== "6max-cash" || node.spot.objective !== "chip-ev") continue;
    if (node.spot.effectiveStackBb !== 100) continue;
    if (node.spot.actionHistoryKey !== `edu:${node.spot.line}:${node.spot.heroPosition}`) continue;
    const other =
      node.spot.effectiveStackMethod === "mw-hero-vs-active-min"
        ? "hu-min"
        : node.spot.effectiveStackMethod === "hu-min"
          ? "mw-hero-vs-active-min"
          : null;
    if (!other) continue;
    const aliasSpot: SpotKey = { ...node.spot, effectiveStackMethod: other };
    const key = nodeKey(aliasSpot, node.handKey);
    if (!dataset.nodes.has(key)) {
      dataset.nodes.set(key, { ...node, spot: aliasSpot });
    }
  }
  // Unopened nodes are stored at activeCount 6. A later position opens after
  // folds, so the live count is smaller. The mix does not change.
  for (const node of [...dataset.nodes.values()]) {
    if (node.spot.line !== "unopened") continue;
    for (const activeCount of [2, 3, 4, 5, 6]) {
      if (activeCount === node.spot.activeCount) continue;
      const aliasSpot: SpotKey = { ...node.spot, activeCount };
      const key = nodeKey(aliasSpot, node.handKey);
      if (dataset.nodes.has(key)) continue;
      dataset.nodes.set(key, { ...node, spot: aliasSpot });
    }
  }
  dataset.manifest.nodeCount = dataset.nodes.size;
  return dataset;
}

export const EDUCATIONAL_6MAX_PREFLOP_ID = DATASET_ID;
