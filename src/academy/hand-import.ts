/**
 * Manual tier-1 hand import. The file is a local action list, not a site history.
 * Grades are written only after the whole list replays. A later street stays
 * out of an earlier observation because the engine frame is read before that street.
 */
import { parseCard, type Card } from "../domain/card.js";
import { standardDeck } from "../domain/deck.js";
import { Hand, type PlayerAction, type Street } from "../engine/hand.js";
import type { StorageAdapter } from "../persist/adapter.js";
import { archiveHand } from "../persist/archive.js";
import type { StrategyStore } from "../strategy/store.js";
import type { DecisionRecord, HeroActionTaken } from "../strategy/types.js";
import { clearProcessedDecisionKeys, decisionRecordId, processDecision } from "./learning-loop.js";

const STREETS: readonly Street[] = ["preflop", "flop", "turn", "river"];
const FORMATS = ["hu-cash", "6max-cash"] as const;

export interface ImportedAction {
  street: Street;
  seat: number;
  type: "fold" | "check" | "call" | "bet" | "raise";
  toChips?: number;
}

export interface ImportedHandFile {
  id: string;
  format: (typeof FORMATS)[number];
  smallBlind: number;
  bigBlind: number;
  stacks: number[];
  button: number;
  heroSeat: number;
  holes: string[][];
  board: string[];
  actions: ImportedAction[];
}

export type ImportResult =
  | { ok: true; records: DecisionRecord[] }
  | { ok: false; reason: "unsupported-format" | "incomplete" | "illegal-action" | "inconsistent-board" | "duplicate-card"; detail: string };

function fail(reason: Extract<ImportResult, { ok: false }>["reason"], detail: string): ImportResult {
  return { ok: false, reason, detail };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function labelOf(card: Card): string {
  const ranks = "23456789TJQKA";
  return `${ranks[card.rank - 2]!}${card.suit}`;
}

function cardIdentity(card: Card): string {
  return `${card.rank}${card.suit}`;
}

function readHand(value: unknown): ImportedHandFile | ImportResult {
  if (!isRecord(value)) return fail("incomplete", "Файл раздачи должен быть объектом.");
  const format = value.format;
  if (format !== "hu-cash" && format !== "6max-cash") {
    return fail("unsupported-format", "Поддерживаются только hu-cash и 6max-cash.");
  }
  if (typeof value.id !== "string" || !value.id.trim()) return fail("incomplete", "Нужен идентификатор раздачи.");
  if (!Array.isArray(value.stacks) || !Array.isArray(value.holes) || !Array.isArray(value.board) || !Array.isArray(value.actions)) {
    return fail("incomplete", "Нужны стеки, карты, борд и список действий.");
  }
  const seats = format === "hu-cash" ? 2 : 6;
  if (value.stacks.length !== seats || value.holes.length !== seats) {
    return fail("incomplete", "Число мест не совпадает с форматом.");
  }
  if (
    typeof value.smallBlind !== "number" ||
    typeof value.bigBlind !== "number" ||
    typeof value.button !== "number" ||
    typeof value.heroSeat !== "number" ||
    !Number.isInteger(value.smallBlind) ||
    !Number.isInteger(value.bigBlind) ||
    !Number.isInteger(value.button) ||
    !Number.isInteger(value.heroSeat)
  ) {
    return fail("incomplete", "Блайнды, баттон и место героя должны быть целыми.");
  }
  if (value.heroSeat < 0 || value.heroSeat >= seats) return fail("incomplete", "Место героя вне стола.");
  if (value.board.length !== 0 && value.board.length !== 3 && value.board.length !== 4 && value.board.length !== 5) {
    return fail("inconsistent-board", "Борд задаётся целиком по улицам: 0, 3, 4 или 5 карт.");
  }
  if (value.actions.length === 0) return fail("incomplete", "В раздаче нет действий.");
  const actions: ImportedAction[] = [];
  for (const item of value.actions) {
    if (!isRecord(item)) return fail("incomplete", "Действие должно быть объектом.");
    if (!STREETS.includes(item.street as Street)) return fail("incomplete", "Неизвестная улица.");
    if (typeof item.seat !== "number" || !Number.isInteger(item.seat)) return fail("incomplete", "Место действия должно быть целым.");
    if (item.type !== "fold" && item.type !== "check" && item.type !== "call" && item.type !== "bet" && item.type !== "raise") {
      return fail("incomplete", "Неизвестный тип действия.");
    }
    if ((item.type === "bet" || item.type === "raise") && (typeof item.toChips !== "number" || !Number.isInteger(item.toChips))) {
      return fail("incomplete", "Ставка и рейз требуют целый размер toChips.");
    }
    actions.push({
      street: item.street as Street,
      seat: item.seat,
      type: item.type,
      ...(typeof item.toChips === "number" ? { toChips: item.toChips } : {}),
    });
  }
  return {
    id: value.id,
    format,
    smallBlind: value.smallBlind as number,
    bigBlind: value.bigBlind as number,
    stacks: value.stacks as number[],
    button: value.button as number,
    heroSeat: value.heroSeat as number,
    holes: value.holes as string[][],
    board: value.board as string[],
    actions,
  };
}

function deckFor(hand: ImportedHandFile, holes: Card[][], board: Card[]): Card[] | ImportResult {
  const ordered: Card[] = [];
  const seen = new Set<string>();
  const push = (card: Card): ImportResult | null => {
    const key = cardIdentity(card);
    if (seen.has(key)) return fail("duplicate-card", "В раздаче повторяется карта.");
    seen.add(key);
    ordered.push(card);
    return null;
  };
  let seat = (hand.button + 1) % hand.stacks.length;
  for (let round = 0; round < 2; round += 1) {
    for (let dealt = 0; dealt < hand.stacks.length; dealt += 1) {
      const card = holes[seat]?.[round];
      if (!card) return fail("incomplete", "У места нет двух карт.");
      const duplicate = push(card);
      if (duplicate) return duplicate;
      seat = (seat + 1) % hand.stacks.length;
    }
  }
  for (const card of board) {
    const duplicate = push(card);
    if (duplicate) return duplicate;
  }
  for (const card of standardDeck()) {
    if (!seen.has(cardIdentity(card))) ordered.push(card);
  }
  return ordered;
}

function playerAction(action: ImportedAction): PlayerAction {
  if (action.type === "bet" || action.type === "raise") {
    return { seat: action.seat, type: action.type, to: action.toChips ?? 0 };
  }
  return { seat: action.seat, type: action.type };
}

function heroAction(action: ImportedAction, streetBet: number, stack: number): HeroActionTaken {
  if (action.type === "fold" || action.type === "check") {
    return { type: action.type, toChips: null, amountAdded: null, unit: "chips", allIn: false };
  }
  if (action.type === "call") {
    return { type: "call", toChips: null, amountAdded: null, unit: "chips", allIn: false };
  }
  const toChips = action.toChips ?? 0;
  const added = toChips - streetBet;
  return {
    type: action.type,
    toChips,
    amountAdded: added,
    unit: "chips",
    allIn: added === stack,
  };
}

/**
 * Replay one local hand and grade the hero's decisions.
 * Nothing is stored when the file is incomplete, illegal, or inconsistent.
 */
export async function importPlayedHand(input: {
  hand: unknown;
  adapter: StorageAdapter;
  store: StrategyStore;
  libraryUrl?: string;
}): Promise<ImportResult> {
  const parsed = readHand(input.hand);
  if ("ok" in parsed) return parsed;
  let holes: Card[][];
  let board: Card[];
  try {
    holes = parsed.holes.map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error("pair");
      return pair.map((token) => parseCard(String(token)));
    });
    board = parsed.board.map((token) => parseCard(String(token)));
  } catch {
    return fail("incomplete", "Карта записана неверно.");
  }
  const deck = deckFor(parsed, holes, board);
  if (!Array.isArray(deck)) return deck;

  let table: Hand;
  try {
    table = new Hand({
      stacks: parsed.stacks,
      button: parsed.button,
      smallBlind: parsed.smallBlind,
      bigBlind: parsed.bigBlind,
      deck,
    });
  } catch (error) {
    return fail("incomplete", error instanceof Error ? error.message : "Раздачу нельзя начать.");
  }

  const pending: Array<{ frame: number; action: ImportedAction; streetBet: number; stack: number }> = [];
  for (const action of parsed.actions) {
    if (table.phase() !== "betting") return fail("incomplete", "Действие стоит после конца раздачи.");
    if (table.street() !== action.street || table.actor() !== action.seat) {
      return fail("illegal-action", "Действие не совпадает с очередью или улицей.");
    }
    if (action.seat === parsed.heroSeat) {
      const view = table.readObservation(parsed.heroSeat, { frame: table.frameCount() - 1 });
      const seat = view.seats.find((item) => item.seat === parsed.heroSeat);
      pending.push({
        frame: view.frame,
        action,
        streetBet: seat?.streetBet ?? 0,
        stack: seat?.stack ?? 0,
      });
    }
    try {
      table.act(playerAction(action));
    } catch {
      return fail("illegal-action", "Действие не разрешено правилами в этом месте.");
    }
  }
  if (table.phase() === "betting") return fail("incomplete", "История обрывается до конца раздачи.");
  const dealt = table.board();
  if (dealt.length > parsed.board.length) return fail("inconsistent-board", "Сданных карт борда больше, чем записано.");
  for (let index = 0; index < dealt.length; index += 1) {
    if (labelOf(dealt[index]!) !== labelOf(board[index]!)) {
      return fail("inconsistent-board", "Записанный борд не совпадает со сданными картами.");
    }
  }

  const frames = pending.map((point) => ({
    point,
    observation: table.readObservation(parsed.heroSeat, { frame: point.frame }),
  }));
  for (const item of frames) {
    const limit = item.point.action.street === "preflop" ? 0 : item.point.action.street === "flop" ? 3 : item.point.action.street === "turn" ? 4 : 5;
    if (item.observation.board.length !== limit) {
      return fail("inconsistent-board", "Кадр решения содержит карту другой улицы.");
    }
  }
  const existingArchive = await input.adapter.getArchive(parsed.id);
  if (!existingArchive) {
    await archiveHand(input.adapter, {
      id: parsed.id,
      format: parsed.format,
      frames: frames.map((item) => item.observation),
    });
  }
  const records: DecisionRecord[] = [];
  for (const item of frames) {
    const saved = await processDecision({
      observation: item.observation,
      config: { format: parsed.format, objective: "chip-ev" },
      store: input.store,
      adapter: input.adapter,
      heroAction: heroAction(item.point.action, item.point.streetBet, item.point.stack),
      source: "external-import",
      decideFirst: true,
      handArchiveId: parsed.id,
      decisionKey: `${parsed.id}:${item.point.frame}:${parsed.heroSeat}`,
      libraryUrl: input.libraryUrl,
    });
    if (saved.record) records.push(saved.record);
  }
  if (records.length === 0) {
    const expected = new Set(
      frames.map((item) => decisionRecordId(`${parsed.id}:${item.point.frame}:${parsed.heroSeat}`)),
    );
    const stored = await input.adapter.listDecisions();
    return { ok: true, records: stored.filter((record) => expected.has(record.id)) };
  }
  return { ok: true, records };
}

/** Tests isolate idempotency keys. Production imports rely on the stored id. */
export function resetImportedHandKeys(): void {
  clearProcessedDecisionKeys();
}
