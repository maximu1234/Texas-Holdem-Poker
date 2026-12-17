/**
 * Reader for a plib-v1 package. It does not import GTOpen and it does not
 * build a game tree. One query inflates one zlib block.
 *
 * The on-disk layout is written by the offline builder. index.plib:
 *   "PLIB0001", u32 version, iteration, nodeCount, blockCount,
 *   u16 handCount, u8 sameCatalog, 32-byte source SHA-256,
 *   u64 uncompressed bytes, u64 compressed bytes,
 *   hand catalog (c1, c2, 4-byte key),
 *   96-byte node records, path blob, action blob, block table.
 * A node payload is hand-major f32 weights plus an absent bitset. A positive
 * finite sum is returned as probabilities. A non-positive sum is a missing
 * strategy. A negative or non-finite weight is rejected, not clipped.
 */
import { parseCard } from "../../domain/card.js";
import { canonicalComboKey } from "../canonical.js";
import { canonicalBoardKey } from "../postflop.js";
import { spotFingerprint } from "../store.js";
import type {
  DatasetManifest,
  SpotKey,
  StrategyAction,
  StrategyLookupResult,
  StrategyNode,
  StrategyProvenance,
} from "../types.js";

import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

const MAGIC = "PLIB0001";
const RECORD_BYTES = 96;
const STREETS = ["flop", "turn", "river"] as const;
const LINE_TAGS = ["", "srp-ip-cbet", "srp-oop-facing-cbet"] as const;
const KINDS = ["fold", "check", "call", "bet", "raise"] as const;

export interface LibrarySource {
  gtoPath: string;
  gtoBytes: number;
  gtoInode: number;
  gtoSha256: string;
  iteration: number;
  sizingSetId: string;
  rakeModelId: string;
  stackBucket: string;
  potType: "srp";
}

interface IntegrityFile {
  bytes: number;
  sha256: string;
}

interface IntegrityDoc {
  format: string;
  sourceSha256: string;
  decisionNodes: number;
  presentHands: number;
  absentHands: number;
  regretsCopied: number;
  files: Record<string, IntegrityFile>;
}

interface NodeRecord {
  player: number;
  street: number;
  nactions: number;
  lineTag: number;
  nhands: number;
  path: string;
  actions: ParsedAction[];
  blockIndex: number;
  rawOff: number;
  rawLen: number;
  stackBtn: number;
  stackBb: number;
  eff: number;
  pot: number;
  board: number[];
}

interface ParsedAction {
  type: StrategyAction["type"];
  sizeTag?: string;
  toChips?: number;
}

interface BlockRef {
  fileOff: number;
  compLen: number;
  rawLen: number;
  sha256: string;
}

export interface OpenedLibrary {
  directory: string;
  manifest: DatasetManifest;
  provenance: StrategyProvenance;
  source: LibrarySource;
  integrity: IntegrityDoc;
  records: NodeRecord[];
  byPath: Map<string, number>;
  handIndex: Map<string, number>;
  blocks: BlockRef[];
  bytesRead: number;
  blockFd: number;
  cache: { index: number; raw: Uint8Array } | null;
}

class Cursor {
  private readonly view: DataView;
  constructor(
    private readonly bytes: Uint8Array,
    public i = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u8(): number {
    return this.bytes[this.i++]!;
  }
  u16(): number {
    const value = this.view.getUint16(this.i, true);
    this.i += 2;
    return value;
  }
  u32(): number {
    const value = this.view.getUint32(this.i, true);
    this.i += 4;
    return value;
  }
  u64(): number {
    const value = Number(this.view.getBigUint64(this.i, true));
    this.i += 8;
    return value;
  }
  f64(): number {
    const value = this.view.getFloat64(this.i, true);
    this.i += 8;
    return value;
  }
  bytesOf(n: number): Uint8Array {
    const slice = this.bytes.subarray(this.i, this.i + n);
    this.i += n;
    return slice;
  }
  text(n: number): string {
    return new TextDecoder().decode(this.bytesOf(n));
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function readAt(fd: number, position: number, length: number): Uint8Array {
  const buffer = new Uint8Array(length);
  let offset = 0;
  while (offset < length) {
    const got = readSync(fd, buffer, offset, length - offset, position + offset);
    if (got <= 0) throw new Error(`short read at ${position}`);
    offset += got;
  }
  return buffer;
}

function parseActions(blob: Uint8Array): ParsedAction[] {
  const cursor = new Cursor(blob);
  const count = cursor.u8();
  const actions: ParsedAction[] = [];
  for (let i = 0; i < count; i++) {
    const kind = cursor.u8();
    const tag = cursor.text(cursor.u16());
    const hasTo = cursor.u8();
    const toChips = hasTo ? cursor.f64() : undefined;
    const type = KINDS[kind];
    if (!type) throw new Error(`unknown action kind ${kind}`);
    actions.push({
      type,
      ...(tag ? { sizeTag: tag } : {}),
      ...(toChips !== undefined ? { toChips } : {}),
    });
  }
  if (cursor.i !== blob.length) throw new Error("action record has a tail");
  return actions;
}

function parseRecord(bytes: Uint8Array, paths: Uint8Array, actions: Uint8Array): NodeRecord {
  const cursor = new Cursor(bytes);
  cursor.u32();
  const player = cursor.u8();
  const street = cursor.u8();
  const nactions = cursor.u8();
  const lineTag = cursor.u8();
  const nhands = cursor.u16();
  const pathOff = cursor.u32();
  const pathLen = cursor.u16();
  const actOff = cursor.u32();
  const actLen = cursor.u16();
  const blockIndex = cursor.u32();
  const rawOff = cursor.u32();
  const rawLen = cursor.u32();
  cursor.u64();
  cursor.u32();
  cursor.u64();
  const stackBtn = cursor.f64();
  const stackBb = cursor.f64();
  const eff = cursor.f64();
  const pot = cursor.f64();
  const boardLen = cursor.u8();
  const board: number[] = [];
  for (let i = 0; i < 5; i++) {
    const card = cursor.u8();
    if (i < boardLen) board.push(card);
  }
  return {
    player,
    street,
    nactions,
    lineTag,
    nhands,
    path: new TextDecoder().decode(paths.subarray(pathOff, pathOff + pathLen)),
    actions: parseActions(actions.subarray(actOff, actOff + actLen)),
    blockIndex,
    rawOff,
    rawLen,
    stackBtn,
    stackBb,
    eff,
    pot,
    board,
  };
}

/** A package file is a regular file. A symlink is not followed. */
function readNoFollow(file: string): Uint8Array {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error("package file is not a regular file");
    const bytes = new Uint8Array(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const got = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (got <= 0) throw new Error("short read");
      offset += got;
    }
    return bytes;
  } finally {
    closeSync(fd);
  }
}

function assertListedHash(name: string, bytes: Uint8Array, integrity: IntegrityDoc): void {
  const meta = integrity.files[name];
  if (!meta) throw new Error(`${name} is missing from integrity`);
  if (bytes.byteLength !== meta.bytes) throw new Error(`${name} size mismatch`);
  if (sha256(bytes) !== meta.sha256) throw new Error(`${name} SHA-256 mismatch`);
}

/** Open a published package. Strategy blocks stay on disk. */
export function openLibrary(directory: string): OpenedLibrary {
  const manifestBytes = readNoFollow(`${directory}/manifest.json`);
  const provenanceBytes = readNoFollow(`${directory}/provenance.json`);
  const sourceBytes = readNoFollow(`${directory}/source.json`);
  const integrity = JSON.parse(new TextDecoder().decode(readNoFollow(`${directory}/integrity.json`))) as IntegrityDoc;
  const index = readNoFollow(`${directory}/index.plib`);
  assertListedHash("manifest.json", manifestBytes, integrity);
  assertListedHash("provenance.json", provenanceBytes, integrity);
  assertListedHash("source.json", sourceBytes, integrity);
  assertListedHash("index.plib", index, integrity);
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as DatasetManifest;
  const provenance = JSON.parse(new TextDecoder().decode(provenanceBytes)) as StrategyProvenance;
  const source = JSON.parse(new TextDecoder().decode(sourceBytes)) as LibrarySource;
  const magic = new TextDecoder().decode(index.subarray(0, 8));
  if (magic !== MAGIC) throw new Error(`unexpected library magic ${magic}`);
  const cursor = new Cursor(index, 8);
  const version = cursor.u32();
  if (version !== 1) throw new Error(`unsupported library version ${version}`);
  const iteration = cursor.u32();
  const nodeCount = cursor.u32();
  const blockCount = cursor.u32();
  const handCount = cursor.u16();
  const sameCatalog = cursor.u8();
  if (sameCatalog !== 1) throw new Error("split hand catalogs are not used by this reader");
  const sourceSha = [...cursor.bytesOf(32)].map((b) => b.toString(16).padStart(2, "0")).join("");
  cursor.u64();
  cursor.u64();
  const handIndex = new Map<string, number>();
  for (let i = 0; i < handCount; i++) {
    cursor.u8();
    cursor.u8();
    handIndex.set(cursor.text(4), i);
  }
  const recordsAt = cursor.i;
  cursor.i = recordsAt + nodeCount * RECORD_BYTES;
  const paths = cursor.bytesOf(cursor.u32());
  const actionBlob = cursor.bytesOf(cursor.u32());
  const blocks: BlockRef[] = [];
  for (let i = 0; i < blockCount; i++) {
    blocks.push({
      fileOff: cursor.u64(),
      compLen: cursor.u32(),
      rawLen: cursor.u32(),
      sha256: [...cursor.bytesOf(32)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    });
  }
  if (cursor.i !== index.length) throw new Error("index has a tail");
  const records: NodeRecord[] = [];
  const byPath = new Map<string, number>();
  for (let i = 0; i < nodeCount; i++) {
    const record = parseRecord(
      index.subarray(recordsAt + i * RECORD_BYTES, recordsAt + (i + 1) * RECORD_BYTES),
      paths,
      actionBlob,
    );
    records.push(record);
    byPath.set(record.path, i);
  }
  const listedBlocks = integrity.files["blocks.bin"];
  if (!listedBlocks) throw new Error("blocks.bin is missing from integrity");
  const blockFd = openSync(`${directory}/blocks.bin`, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const blockInfo = fstatSync(blockFd);
    if (!blockInfo.isFile()) throw new Error("package file is not a regular file");
    if (blockInfo.size !== listedBlocks.bytes) throw new Error("blocks.bin size mismatch");
    const spanned = blocks.reduce((sum, block) => sum + block.compLen, 0);
    if (spanned !== blockInfo.size) throw new Error("block table does not cover blocks.bin");
    let covered = 0;
    for (const block of blocks) {
      if (block.fileOff !== covered) throw new Error("block table has a gap");
      covered += block.compLen;
    }
    if (sourceSha !== source.gtoSha256 || sourceSha !== integrity.sourceSha256) {
      throw new Error("source SHA-256 does not match across the package");
    }
    if (sourceSha !== manifest.provenance.contentHash || JSON.stringify(manifest.provenance) !== JSON.stringify(provenance)) {
      throw new Error("manifest provenance does not match provenance.json");
    }
    if (iteration !== source.iteration) throw new Error("index iteration does not match the source");
    if (integrity.decisionNodes !== nodeCount) throw new Error("decision node count mismatch");
    if (integrity.presentHands !== manifest.nodeCount) throw new Error("present hand count mismatch");
    if (integrity.regretsCopied !== 0) throw new Error("package claims copied regrets");
    if (manifest.provenance.qualityLabel === "solver-gto") {
      throw new Error("this package is not a solver-gto publication");
    }
    return {
      directory,
      manifest,
      provenance,
      source,
      integrity,
      records,
      byPath,
      handIndex,
      blocks,
      bytesRead: index.length,
      blockFd,
      cache: null,
    };
  } catch (error) {
    closeSync(blockFd);
    throw error;
  }
}

export function closeLibrary(library: OpenedLibrary): void {
  closeSync(library.blockFd);
}

/** Recompute the sealed file hashes. This reads every strategy block. */
export function verifySealed(library: OpenedLibrary): void {
  for (const [name, meta] of Object.entries(library.integrity.files)) {
    const bytes = readNoFollow(`${library.directory}/${name}`);
    if (bytes.length !== meta.bytes) throw new Error(`${name} size mismatch`);
    if (sha256(bytes) !== meta.sha256) throw new Error(`${name} SHA-256 mismatch`);
  }
}

function inflateBlock(library: OpenedLibrary, index: number): Uint8Array {
  if (library.cache?.index === index) return library.cache.raw;
  const block = library.blocks[index];
  if (!block) throw new Error(`missing block ${index}`);
  const compressed = readAt(library.blockFd, block.fileOff, block.compLen);
  library.bytesRead += compressed.length;
  if (sha256(compressed) !== block.sha256) throw new Error(`block ${index} SHA-256 mismatch`);
  const raw = inflateSync(compressed);
  if (raw.length !== block.rawLen) throw new Error(`block ${index} inflated to ${raw.length}`);
  library.cache = { index, raw };
  return raw;
}

function cardLabel(id: number): string {
  const ranks = "23456789TJQKA";
  const suits = "cdhs";
  return `${ranks[id >> 2]!}${suits[id & 3]!}`;
}

export function spotFor(library: OpenedLibrary, record: NodeRecord): SpotKey {
  const board = record.board.map(cardLabel);
  const street = STREETS[record.street];
  if (!street) throw new Error(`bad street ${record.street}`);
  const lineTag = LINE_TAGS[record.lineTag] ?? "";
  return {
    format: library.manifest.format,
    objective: library.manifest.objective,
    street,
    heroPosition: record.player === 0 ? "HU_BB" : "HU_BTN",
    participants: 2,
    activeCount: 2,
    line: {
      potType: library.source.potType,
      lineTag,
      preflopAggressorSeat: null,
      streetAggressorSeat: null,
      hasInitiative: record.player === 1,
      heroIsIp: record.player === 1,
      heroIsOop: record.player === 0,
      isMultiway: false,
    },
    stacksBb: [record.stackBtn, record.stackBb],
    effectiveStackBb: record.eff,
    effectiveStackMethod: "hu-min",
    stackBucket: library.source.stackBucket,
    boardKey: `suit-isomorphism-v1:${canonicalBoardKey(board.map((label) => parseCard(label)))}`,
    board,
    actionHistoryKey: record.path,
    sizingSetId: library.source.sizingSetId,
    rakeModelId: library.source.rakeModelId,
    anteBb: null,
    tournamentContextId: null,
    unknownFlags: [],
  };
}

function asF32(value: number): number {
  const slot = new Float32Array(1);
  slot[0] = value;
  return slot[0]!;
}

/** Positive finite weights become probabilities. Zero stays absent. A negative weight is rejected. */
export function normalizeWeights(raw: readonly number[]): number[] | "absent" | "frequency" {
  let sum = 0;
  for (const value of raw) {
    if (!Number.isFinite(value) || value < 0) return "frequency";
    sum += value;
  }
  if (sum <= 1e-12) return "absent";
  return raw.map((value) => asF32(value / sum));
}

function frequencies(
  payload: Uint8Array,
  hand: number,
  nhands: number,
  nactions: number,
): number[] | "absent" | "absent-bit" | "frequency" {
  const bitset = Math.ceil(nhands / 8);
  const absent = (payload[3 + (hand >> 3)]! & (1 << (hand & 7))) !== 0;
  const floats = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const start = 3 + bitset + hand * nactions * 4;
  if (start < 0 || start + nactions * 4 > payload.byteLength) return "frequency";
  const raw: number[] = [];
  for (let action = 0; action < nactions; action++) {
    raw.push(floats.getFloat32(start + action * 4, true));
  }
  const normalized = normalizeWeights(raw);
  const empty = normalized === "absent";
  if (absent !== empty) return normalized === "frequency" ? "frequency" : "absent-bit";
  if (normalized === "frequency") return "frequency";
  if (normalized === "absent") return "absent";
  return normalized;
}

function nodeFrom(library: OpenedLibrary, record: NodeRecord, handKey: string, freqs: number[]): StrategyNode {
  return {
    spot: spotFor(library, record),
    handKey,
    mix: {
      actions: record.actions.map((action, index) => ({
        type: action.type,
        ...(action.sizeTag ? { sizeTag: action.sizeTag } : {}),
        ...(action.toChips !== undefined ? { toChips: action.toChips } : {}),
        frequency: freqs[index]!,
      })),
    },
    provenanceId: library.provenance.id,
    dataCompleteness: "freqs-without-ev",
  };
}

/**
 * Read one hand. A zero sum stays a miss. It is not returned as a uniform mix
 * and it is not returned as a vector of zeros.
 */
export function lookupHand(
  library: OpenedLibrary,
  spot: SpotKey,
  handKey: string,
): StrategyLookupResult {
  if (spot.unknownFlags.length > 0) {
    return { kind: "miss", reason: "unknown-required-field", detail: spot.unknownFlags.join(",") };
  }
  if (spot.format !== library.manifest.format) return { kind: "miss", reason: "format-mismatch" };
  if (spot.objective !== library.manifest.objective) return { kind: "miss", reason: "objective-mismatch" };
  const found = library.byPath.get(spot.actionHistoryKey);
  if (found === undefined) return { kind: "miss", reason: "node-missing" };
  const record = library.records[found]!;
  if (spotFingerprint(spotFor(library, record)) !== spotFingerprint(spot)) {
    return { kind: "miss", reason: "node-missing", detail: "spot-fingerprint" };
  }
  const canonicalHand = canonicalComboKey(handKey);
  if (!canonicalHand) return { kind: "miss", reason: "hand-key-missing", detail: "unknown-hand" };
  const hand = library.handIndex.get(canonicalHand);
  if (hand === undefined) return { kind: "miss", reason: "hand-key-missing", detail: "unknown-hand" };
  const raw = inflateBlock(library, record.blockIndex);
  const payload = raw.subarray(record.rawOff, record.rawOff + record.rawLen);
  const freqs = frequencies(payload, hand, record.nhands, record.nactions);
  if (freqs === "absent-bit") return { kind: "miss", reason: "validation-failed", detail: "absent-bit" };
  if (freqs === "frequency") return { kind: "miss", reason: "validation-failed", detail: "frequency" };
  if (freqs === "absent") return { kind: "miss", reason: "hand-key-missing", detail: "absent-strategy" };
  return { kind: "hit", node: nodeFrom(library, record, canonicalHand, freqs), provenance: library.provenance };
}

/** Materialize the present hands of a small package. The full solve does not fit in a Map. */
export function materializePresent(library: OpenedLibrary): StrategyNode[] {
  if (library.records.length > 10_000) {
    throw new Error("Полный пакет не материализуется в StrategyStore");
  }
  const nodes: StrategyNode[] = [];
  for (const record of library.records) {
    const raw = inflateBlock(library, record.blockIndex);
    const payload = raw.subarray(record.rawOff, record.rawOff + record.rawLen);
    for (const [handKey, hand] of library.handIndex) {
      const freqs = frequencies(payload, hand, record.nhands, record.nactions);
      if (freqs === "absent") continue;
      if (freqs === "absent-bit" || freqs === "frequency") {
        throw new Error(`strategy rejected at ${record.path} ${handKey}`);
      }
      nodes.push(nodeFrom(library, record, handKey, freqs));
    }
  }
  return nodes;
}

export class PostflopLibraryCatalog {
  #libraries = new Map<string, OpenedLibrary>();

  add(library: OpenedLibrary): void {
    const id = library.manifest.datasetId;
    const version = library.manifest.datasetVersion;
    const key = `${id}\0${version}`;
    const existing = this.#libraries.get(key);
    if (existing) {
      if (existing.provenance.contentHash !== library.provenance.contentHash) {
        throw new Error(`Cannot replace published library ${id} version ${version}`);
      }
      return;
    }
    this.#libraries.set(key, library);
  }

  /**
   * Same miss reasons as StrategyStore. datasetVersion is required.
   * Another opened version is not a substitute.
   */
  getBaseline(
    spot: SpotKey,
    handKey: string,
    datasetVersion?: string,
    prefs?: string[],
  ): StrategyLookupResult {
    if (spot.unknownFlags.length > 0) {
      return { kind: "miss", reason: "unknown-required-field", detail: spot.unknownFlags.join(",") };
    }
    if (!datasetVersion) {
      return { kind: "miss", reason: "unknown-required-field", detail: "dataset-version" };
    }
    const ids = prefs && prefs.length > 0
      ? prefs
      : [...new Set([...this.#libraries.values()].map((library) => library.manifest.datasetId))];
    if (this.#libraries.size === 0) return { kind: "miss", reason: "no-dataset" };
    let versionFound = false;
    let formatOk = false;
    let objectiveOk = false;
    let sawNode = false;
    for (const id of ids) {
      const library = this.#libraries.get(`${id}\0${datasetVersion}`);
      if (!library) continue;
      versionFound = true;
      if (library.manifest.format !== spot.format) continue;
      formatOk = true;
      if (library.manifest.objective !== spot.objective) continue;
      objectiveOk = true;
      const result = lookupHand(library, spot, handKey);
      if (result.kind === "hit") return result;
      if (result.reason === "node-missing") continue;
      sawNode = true;
      return result;
    }
    if (!versionFound) return { kind: "miss", reason: "unknown-required-field", detail: "dataset-version" };
    if (!formatOk) return { kind: "miss", reason: "format-mismatch" };
    if (!objectiveOk) return { kind: "miss", reason: "objective-mismatch" };
    if (sawNode || !handKey) return { kind: "miss", reason: "hand-key-missing" };
    return { kind: "miss", reason: "node-missing" };
  }
}
