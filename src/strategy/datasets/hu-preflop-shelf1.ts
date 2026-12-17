/**
 * Heads-up preflop shelf already calculated at iteration 12800.
 * A separate dataset from the 6-max educational chart. No new solve is run here.
 */
import { syncContentHash } from "../hash.js";
import { validateAndBuildDataset, type ImportNodeInput } from "../import.js";
import type { PublishedDataset } from "../store.js";
import type { PreflopLine, SpotKey, StrategyAction, StrategyProvenance } from "../types.js";
import { authorizeStudyUse } from "../postflop-library/pilot.js";
import shelf from "./hu-preflop-shelf1.json";

export const HU_PREFLOP_ID = "hu-cash-preflop-shelf1";
export const HU_PREFLOP_VERSION = "iter12800";

/** The study table posts a 2-chip big blind, so a 2.5bb raise is 5 chips. */
const CHIP_PER_BB = 2;

interface ShelfAction {
  type: StrategyAction["type"];
  toBb: number;
}

interface ShelfNode {
  line: PreflopLine;
  position: "HU_BTN" | "HU_BB";
  actions: ShelfAction[];
  strategy: number[];
}

const nodes = shelf.nodes as ShelfNode[];
const classes = shelf.classes as string[];

function spot(position: "HU_BTN" | "HU_BB", line: PreflopLine): SpotKey {
  return {
    format: "hu-cash",
    objective: "chip-ev",
    street: "preflop",
    heroPosition: position,
    participants: 2,
    activeCount: 2,
    line,
    stacksBb: [100, 100],
    effectiveStackBb: 100,
    effectiveStackMethod: "hu-min",
    actionHistoryKey: `hu-preflop:${line}:${position}`,
    unknownFlags: [],
  };
}

function buildNodes(): ImportNodeInput[] {
  const built: ImportNodeInput[] = [];
  for (const node of nodes) {
    for (let classIndex = 0; classIndex < classes.length; classIndex += 1) {
      const actions: StrategyAction[] = node.actions.map((action, actionIndex) => {
        const frequency = node.strategy[actionIndex * classes.length + classIndex] ?? 0;
        const sized = action.type === "raise" || action.type === "all-in";
        const toChips = sized ? Math.round(action.toBb * CHIP_PER_BB) : undefined;
        return {
          type: action.type,
          ...(toChips !== undefined ? { toChips, sizeTag: `${action.toBb}bb` } : {}),
          frequency,
        };
      });
      built.push({
        spot: spot(node.position, node.line),
        handKey: classes[classIndex] ?? "",
        mix: { actions },
        dataCompleteness: "freqs-without-ev",
      });
    }
  }
  return built;
}

export function buildHuPreflopDataset(): PublishedDataset {
  const imported = buildNodes();
  const contentHash = syncContentHash(JSON.stringify(imported));
  const provenance: StrategyProvenance = authorizeStudyUse({
    id: "prov-hu-preflop-shelf1-iter12800",
    datasetId: HU_PREFLOP_ID,
    datasetVersion: HU_PREFLOP_VERSION,
    qualityLabel: "solver-approximation",
    studyAuthorization: { allowed: false },
    source: "gtopen-preflop:hu-shelf1-iter12800",
    tool: "GTOpen",
    toolVersion: "1.48.5+e3f8a3912",
    params: {
      iteration: 12800,
      stoppedBy: "iteration-budget",
      openBb: 2.5,
      convergenceDeclared: false,
    },
    licenseNote:
      "Local GTOpen preflop shelf for personal study. Solver approximation. Convergence is not claimed.",
    format: "hu-cash",
    objective: "chip-ev",
    coverageSummary:
      "HU cash 100bb preflop. Lines: unopened BTN, facing open BB, facing 3-bet BTN, facing 4-bet BB. Frequencies without EV.",
    contentHash,
    validationStatus: "passed-with-warnings",
  });
  const built = validateAndBuildDataset({
    manifest: {
      datasetId: HU_PREFLOP_ID,
      datasetVersion: HU_PREFLOP_VERSION,
      provenance,
      schemaVersion: 1,
      nodeCount: imported.length,
      contentHashes: [contentHash],
      format: "hu-cash",
      objective: "chip-ev",
      limitations: [
        "solver-approximation",
        "iteration-budget-12800-not-a-convergence-criterion",
        "freqs-without-ev",
        "not-the-6max-educational-chart",
        "one-tree-open-2.5",
      ],
      coverage: {
        stacksBbNominal: 100,
        stackMethod: "hu-min",
        positions: ["HU_BTN", "HU_BB"],
        lines: ["unopened", "facing-open", "facing-3bet", "facing-4bet-plus"],
        actionsDeclared: ["fold", "call", "raise", "all-in"],
      },
    },
    nodes: imported,
  });
  if (!built.ok) {
    throw new Error(built.errors.join("; "));
  }
  return built.dataset;
}
