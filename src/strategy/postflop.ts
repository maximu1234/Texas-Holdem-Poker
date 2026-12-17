/**
 * Bounded postflop library (A6).
 * Line tags and board keys are assigned only when a published dataset declares them.
 * No solver nodes are shipped here. OD-1 remains open.
 */
import type { Card } from "../domain/card.js";
import type { PlayerObservation } from "../observation/types.js";
import type { StrategyStore } from "./store.js";
import type {
  BoardIsomorphismPolicy,
  DatasetManifest,
  PermittedDecisionConfig,
  PostflopLibraryCoverage,
  PostflopLine,
  StrategyNode,
} from "./types.js";

export const BOARD_ISOMORPHISM_POLICY: BoardIsomorphismPolicy = "suit-isomorphism-v1";

const SUIT_CANON = ["c", "d", "h", "s"] as const;

export interface PostflopLibrary extends PostflopLibraryCoverage {
  conflict: boolean;
}

export interface PostflopPracticeSpot {
  datasetId: string;
  handKey: string;
  lineTag: string;
  boardKey?: string;
  street: StrategyNode["spot"]["street"];
}

interface LineRule {
  tag: string;
  match: (view: PlayerObservation, line: PostflopLine) => boolean;
}

function betLegal(view: PlayerObservation): boolean {
  return view.legalActions.some((action) => action.type === "bet");
}

/**
 * Tags a dataset may list. A tag is used only if that dataset's coverage includes it.
 * The Kh8d3c control fixture is not one of these tags. Its pot type is other,
 * and its paths stay on that dataset. They are not classified as SRP or 3-bet.
 */
const LINE_RULES: LineRule[] = [
  {
    tag: "srp-ip-cbet",
    match: (view, line) =>
      line.potType === "srp" &&
      line.heroIsIp === true &&
      line.hasInitiative &&
      line.streetAggressorSeat === null &&
      !line.isMultiway &&
      betLegal(view),
  },
  {
    tag: "3bp-ip-cbet",
    match: (view, line) =>
      line.potType === "3bet-pot" &&
      line.heroIsIp === true &&
      line.hasInitiative &&
      line.streetAggressorSeat === null &&
      !line.isMultiway &&
      betLegal(view),
  },
  {
    tag: "srp-oop-facing-cbet",
    match: (view, line) =>
      line.potType === "srp" &&
      line.heroIsOop === true &&
      !line.hasInitiative &&
      line.streetAggressorSeat !== null &&
      line.streetAggressorSeat !== view.seat &&
      !line.isMultiway &&
      view.toCall > 0,
  },
];

/**
 * Suit isomorphism v1: first-seen suit maps to c, then d, h, s.
 * Rank characters stay. Order of cards is preserved (no rank sort), so
 * flop/turn/river position stays in the key.
 */
export function canonicalBoardKey(cards: readonly Card[]): string {
  const map = new Map<string, string>();
  let next = 0;
  return cards
    .map((card) => {
      let suit = map.get(card.suit);
      if (!suit) {
        suit = SUIT_CANON[next] ?? "s";
        next += 1;
        map.set(card.suit, suit);
      }
      return `${card.rank}${suit}`;
    })
    .join("");
}

export function exactBoardKey(cards: readonly Card[]): string {
  return cards.map((card) => `${card.rank}${card.suit}`).join("");
}

export function libraryFromStore(
  store: StrategyStore,
  config: PermittedDecisionConfig,
): PostflopLibrary | null {
  const ids =
    config.datasetPrefs && config.datasetPrefs.length > 0
      ? config.datasetPrefs
      : store.list().map((manifest) => manifest.datasetId);
  const version = config.datasetVersion;
  if (!version) return null;
  const matched: PostflopLibraryCoverage[] = [];
  for (const id of ids) {
    const dataset = store.get(id, version);
    if (!dataset?.manifest.postflopCoverage) continue;
    if (dataset.manifest.format !== config.format) continue;
    if (dataset.manifest.objective !== config.objective) continue;
    matched.push(dataset.manifest.postflopCoverage);
  }
  if (matched.length === 0) return null;
  const policies = new Set(matched.map((item) => item.boardPolicy));
  const lineTags = [...new Set(matched.flatMap((item) => item.lineTags))];
  const potTypes = [...new Set(matched.flatMap((item) => item.potTypes))];
  const streets = [...new Set(matched.flatMap((item) => item.streets))];
  return {
    lineTags,
    potTypes,
    streets,
    boardPolicy: matched[0]!.boardPolicy,
    conflict: policies.size > 1,
  };
}

export function applyPostflopLibrary(
  view: PlayerObservation,
  line: PostflopLine,
  library: PostflopLibrary,
): { line: PostflopLine; boardKey?: string; unknownFlags: string[] } {
  const unknownFlags: string[] = [];
  if (library.conflict) unknownFlags.push("board-policy-conflict");
  const streetOk = library.streets.includes(view.street as "flop" | "turn" | "river");
  const potOk = library.potTypes.includes(line.potType);
  const rule =
    streetOk && potOk
      ? LINE_RULES.find(
          (candidate) => library.lineTags.includes(candidate.tag) && candidate.match(view, line),
        )
      : undefined;
  const next: PostflopLine = {
    ...line,
    lineTag: rule?.tag ?? "",
    streetsCoded: view.actions
      .filter((entry) => entry.street === view.street)
      .map((entry) => entry.action.type)
      .join(","),
  };
  // A declared empty tag is a real node identity. It is not an unknown line.
  if (!rule && !(streetOk && potOk && library.lineTags.includes(""))) {
    unknownFlags.push("line-tag-outside-library");
  }

  let boardKey: string | undefined;
  if (library.boardPolicy === "suit-isomorphism-v1") {
    if (view.board.length === 0) unknownFlags.push("line-tag-outside-library");
    else boardKey = `${BOARD_ISOMORPHISM_POLICY}:${canonicalBoardKey(view.board)}`;
  } else if (library.boardPolicy === "exact-board") {
    if (view.board.length === 0) unknownFlags.push("line-tag-outside-library");
    else boardKey = `exact:${exactBoardKey(view.board)}`;
  }

  return {
    line: next,
    boardKey,
    unknownFlags: [...new Set(unknownFlags)],
  };
}

export interface CoverageMapEntry {
  datasetId: string;
  datasetVersion: string;
  format: string;
  objective: string;
  qualityLabel: string;
  postflop: PostflopLibraryCoverage | null;
  /** Manifest scope only — never “all NLHE”. */
  libraryComplete: boolean;
}

export function coverageMap(store: StrategyStore): CoverageMapEntry[] {
  return store.list().map((manifest) => ({
    datasetId: manifest.datasetId,
    datasetVersion: manifest.datasetVersion,
    format: manifest.format,
    objective: manifest.objective,
    qualityLabel: manifest.provenance.qualityLabel,
    postflop: manifest.postflopCoverage ?? null,
    libraryComplete: postflopLibraryIsComplete(manifest),
  }));
}

/**
 * True only when this manifest imported every visited decision node.
 * listed-paths, a missing scope, and not-a-full-tree are incomplete imports.
 * A single board can still be a complete import of that board. This is not
 * a claim that every flop, stack, or pot type exists.
 */
export function postflopLibraryIsComplete(manifest: DatasetManifest): boolean {
  if (!manifest.postflopCoverage) return false;
  const scope = manifest.provenance.params.importScope;
  const listed = manifest.limitations.some(
    (item) => item === "import-scope:listed-paths" || item.includes("not-a-full-tree"),
  );
  if (scope === "listed-paths" || listed) return false;
  return scope === "all-visited-decision-nodes";
}

export function postflopPracticeSpots(store: StrategyStore): PostflopPracticeSpot[] {
  const spots: PostflopPracticeSpot[] = [];
  for (const manifest of store.list()) {
    const dataset = store.get(manifest.datasetId, manifest.datasetVersion);
    if (!dataset?.manifest.postflopCoverage) continue;
    for (const node of dataset.nodes.values()) {
      if (node.spot.street === "preflop") continue;
      const line = node.spot.line;
      spots.push({
        datasetId: manifest.datasetId,
        handKey: node.handKey,
        lineTag: typeof line === "string" ? "" : line.lineTag,
        boardKey: node.spot.boardKey,
        street: node.spot.street,
      });
    }
  }
  return spots;
}
