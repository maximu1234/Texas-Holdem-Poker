import type { Card } from "../domain/card.js";
import { Deck } from "../domain/deck.js";
import { compareHands, evaluate, type HandValue } from "../domain/hand.js";
import type { RandomSource } from "../domain/random.js";
import type { ObservationCursor, PlayerObservation } from "../observation/types.js";
import { buildPots, refundUncalled, splitAmount, type PotShare } from "./pots.js";

export type Street = "preflop" | "flop" | "turn" | "river";

/** Торговля, победа без вскрытия или вскрытие после добора борда. */
export type Phase = "betting" | "uncontested" | "showdown";

export type PlayerAction =
  | { seat: number; type: "fold" }
  | { seat: number; type: "check" }
  | { seat: number; type: "call" }
  | { seat: number; type: "bet"; to: number }
  | { seat: number; type: "raise"; to: number };

export type LegalAction =
  | { type: "fold"; checkWasAvailable: boolean }
  | { type: "check" }
  | { type: "call"; amount: number }
  | { type: "bet"; minTo: number; maxTo: number }
  | { type: "raise"; minTo: number; maxTo: number };

export interface ActionLogEntry {
  seat: number;
  street: Street;
  action: PlayerAction;
  checkWasAvailable: boolean;
}

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
  shares: PotShare[];
}

export interface RevealedHand {
  seat: number;
  holeCards: Card[];
  value: HandValue;
}

interface PlayerState {
  stack: number;
  streetBet: number;
  contributed: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
}

interface Frame {
  street: Street;
  phase: Phase;
  board: Card[];
  pot: number;
  actor: number | null;
  currentBet: number;
  players: PlayerState[];
  log: ActionLogEntry[];
  legalActions: LegalAction[];
  settledPots: PotResult[] | null;
}

export interface HandConfig {
  stacks: number[];
  button: number;
  smallBlind: number;
  bigBlind: number;
  /** Dead chips posted by every seat before blinds. Omit or 0 for cash. */
  ante?: number;
  random?: RandomSource;
  /** When set, this exact deck is dealt. A normal hand leaves it unset and shuffles. */
  deck?: readonly Card[];
}

const STREETS: readonly Street[] = ["preflop", "flop", "turn", "river"];

/**
 * Одна раздача: торги, банки и вскрытие.
 * Колода и чужие карты наружу не отдаются. Снимок места строит readObservation.
 */
export class Hand {
  readonly #players: PlayerState[];
  readonly #holes: Card[][];
  readonly #deck: Deck;
  readonly #button: number;
  readonly #smallBlind: number;
  readonly #bigBlind: number;
  readonly #ante: number;
  readonly #log: ActionLogEntry[] = [];
  #board: Card[] = [];
  #pot = 0;
  #street: Street = "preflop";
  #phase: Phase = "betting";
  #currentBet = 0;
  #lastFullRaiseSize: number;
  #lastFullBetLevel = 0;
  #actor: number | null = null;
  #pots: PotResult[] = [];
  #revealed: RevealedHand[] = [];
  #frames: Frame[] = [];

  constructor(config: HandConfig) {
    const count = config.stacks.length;
    if (count < 2 || count > 10) throw new Error("За столом должно быть от 2 до 10 игроков");
    if (!Number.isInteger(config.button) || config.button < 0 || config.button >= count) {
      throw new Error("Баттон должен указывать на занятое место");
    }
    if (!Number.isInteger(config.smallBlind) || !Number.isInteger(config.bigBlind)) {
      throw new Error("Блайнды должны быть целыми");
    }
    if (config.smallBlind < 1 || config.bigBlind < config.smallBlind) {
      throw new Error("Большой блайнд не меньше малого, малый не меньше 1");
    }
    this.#players = config.stacks.map((stack) => {
      if (!Number.isInteger(stack) || stack < 1) throw new Error("Стек должен быть целым и не меньше 1");
      return { stack, streetBet: 0, contributed: 0, folded: false, allIn: false, acted: false };
    });
    this.#button = config.button;
    this.#smallBlind = config.smallBlind;
    this.#bigBlind = config.bigBlind;
    this.#ante = config.ante ?? 0;
    if (!Number.isInteger(this.#ante) || this.#ante < 0) {
      throw new Error("Анти должно быть целым и не меньше 0");
    }
    this.#lastFullRaiseSize = config.bigBlind;
    this.#deck = config.deck ? Deck.ordered(config.deck) : Deck.shuffled(config.random);
    this.#holes = this.#players.map(() => []);
    if (this.#ante > 0) {
      for (let seat = 0; seat < count; seat += 1) this.#postDead(seat, this.#ante);
    }
    this.#postBlind(this.#smallBlindSeat(), this.#smallBlind);
    this.#postBlind(this.#bigBlindSeat(), this.#bigBlind);
    this.#currentBet = Math.max(...this.#players.map((player) => player.streetBet));
    this.#lastFullBetLevel = this.#currentBet;
    this.#dealHoleCards();
    this.#actor = this.#nextActor(this.#firstToAct());
    this.#pushFrame();
    if (this.#actor === null) this.#finishBettingRound();
  }

  actor(): number | null {
    return this.#actor;
  }

  phase(): Phase {
    return this.#phase;
  }

  street(): Street {
    return this.#street;
  }

  ante(): number {
    return this.#ante;
  }

  pot(): number {
    return this.#pot;
  }

  /** Пусто, пока раздача не закончена. Первый банк — основной, дальше сайд-поты. */
  pots(): readonly PotResult[] {
    return this.#pots.map((pot) => ({
      amount: pot.amount,
      eligible: [...pot.eligible],
      winners: [...pot.winners],
      shares: pot.shares.map((share) => ({ ...share })),
    }));
  }

  /** Руки, дошедшие до вскрытия. При победе без вскрытия список пуст. */
  revealed(): readonly RevealedHand[] {
    return this.#revealed.map((hand) => ({
      seat: hand.seat,
      holeCards: hand.holeCards.map((card) => ({ ...card })),
      value: hand.value,
    }));
  }

  stack(seat: number): number {
    return this.#player(seat).stack;
  }

  streetBet(seat: number): number {
    return this.#player(seat).streetBet;
  }

  board(): readonly Card[] {
    return this.#board.map((card) => ({ ...card }));
  }

  seatCount(): number {
    return this.#players.length;
  }

  frameCount(): number {
    return this.#frames.length;
  }

  frameSummary(frame: number): { street: Street; boardCount: number; phase: Phase } {
    const item = this.#frames[frame];
    if (!item) throw new Error("Нет такого момента раздачи");
    return { street: item.street, boardCount: item.board.length, phase: item.phase };
  }

  /**
   * Снимок одного места. Чужие карты в объект не копируются.
   * Снаружи его вызывает observe(), бот получает уже готовый снимок.
   */
  readObservation(seat: number, cursor: ObservationCursor): PlayerObservation {
    if (!Number.isInteger(cursor.frame)) throw new Error("Момент раздачи должен быть целым кадром");
    const frame = this.#frames[cursor.frame];
    if (!frame) throw new Error("Нет такого момента раздачи");
    const index = this.#index(seat);
    const player = frame.players[index];
    const count = frame.players.length;
    const smallBlindSeat = count === 2 ? this.#button : (this.#button + 1) % count;
    const bigBlindSeat = (smallBlindSeat + 1) % count;
    const pots = frame.settledPots
      ? frame.settledPots.map((pot) => ({ amount: pot.amount, eligible: [...pot.eligible] }))
      : buildPots(
          frame.players.map((item, place) => ({
            seat: place,
            contributed: item.contributed,
            folded: item.folded,
          })),
        ).map((pot) => ({ amount: pot.amount, eligible: [...pot.eligible] }));
    const view: PlayerObservation = {
      kind: "player-observation",
      seat,
      frame: cursor.frame,
      street: frame.street,
      phase: frame.phase,
      board: frame.board.map((card) => ({ ...card })),
      holeCards: this.#holes[index].map((card) => ({ ...card })),
      button: this.#button,
      smallBlind: this.#smallBlind,
      bigBlind: this.#bigBlind,
      ...(this.#ante > 0 ? { ante: this.#ante } : {}),
      actor: frame.actor,
      pot: frame.pot,
      toCall: player.folded ? 0 : Math.max(0, frame.currentBet - player.streetBet),
      activeCount: frame.players.filter((item) => !item.folded).length,
      seats: frame.players.map((item, place) => ({
        seat: place,
        stack: item.stack,
        streetBet: item.streetBet,
        contributed: item.contributed,
        folded: item.folded,
        allIn: item.allIn,
        isButton: place === this.#button,
        isSmallBlind: place === smallBlindSeat,
        isBigBlind: place === bigBlindSeat,
        seatsFromButton: (place - this.#button + count) % count,
      })),
      pots,
      actions: frame.log.map((entry) => ({
        seat: entry.seat,
        street: entry.street,
        checkWasAvailable: entry.checkWasAvailable,
        action: { ...entry.action },
      })),
      legalActions: frame.actor === seat ? frame.legalActions.map((action) => ({ ...action })) : [],
    };
    return freezeDeep(view);
  }

  log(): readonly ActionLogEntry[] {
    return this.#log.map((entry) => ({ ...entry, action: { ...entry.action } }));
  }

  legalActions(): LegalAction[] {
    if (this.#phase !== "betting" || this.#actor === null) return [];
    return this.#legal(this.#actor);
  }

  act(action: PlayerAction): void {
    if (this.#phase !== "betting" || this.#actor === null) {
      throw new Error("Сейчас нет хода");
    }
    const seat = this.#actor;
    if (action.seat !== seat) throw new Error("Сейчас ход другого игрока");
    this.#assertLegal(seat, action);
    const checkWasAvailable = this.#toCall(seat) === 0;
    this.#apply(seat, action);
    this.#log.push({ seat, street: this.#street, action: { ...action }, checkWasAvailable });
    if (this.#activeSeats().length === 1) {
      this.#settleUncontested();
      return;
    }
    const next = this.#nextActor(this.#nextSeat(seat));
    if (next === null) this.#finishBettingRound();
    else {
      this.#actor = next;
      this.#pushFrame();
    }
  }

  #legal(seat: number): LegalAction[] {
    const toCall = this.#toCall(seat);
    const player = this.#player(seat);
    const maxTo = player.streetBet + player.stack;
    const mayAggress = !player.acted;
    const actions: LegalAction[] = [{ type: "fold", checkWasAvailable: toCall === 0 }];
    if (toCall === 0) {
      actions.push({ type: "check" });
      if (player.stack > 0 && mayAggress) {
        const minTo = Math.min(maxTo, this.#lastFullRaiseSize);
        actions.push({ type: "bet", minTo, maxTo });
      }
      return actions;
    }
    actions.push({ type: "call", amount: Math.min(toCall, player.stack) });
    if (mayAggress && maxTo > this.#currentBet) {
      const fullMin = this.#currentBet + this.#lastFullRaiseSize;
      actions.push({ type: "raise", minTo: Math.min(fullMin, maxTo), maxTo });
    }
    return actions;
  }

  #assertLegal(seat: number, action: PlayerAction): void {
    const allowed = this.#legal(seat);
    if (action.type === "fold" || action.type === "check" || action.type === "call") {
      if (!allowed.some((item) => item.type === action.type)) {
        throw new Error(`Действие ${action.type} сейчас незаконно`);
      }
      return;
    }
    const spec = allowed.find((item) => item.type === action.type);
    if (!spec || (spec.type !== "bet" && spec.type !== "raise")) {
      throw new Error(`Действие ${action.type} сейчас незаконно`);
    }
    const fullRaise = this.#currentBet + this.#lastFullRaiseSize;
    if (
      Number.isInteger(action.to) &&
      action.to > this.#currentBet &&
      action.to < fullRaise &&
      action.to !== spec.maxTo
    ) {
      throw new Error("Рейз меньше минимального полного рейза");
    }
    if (!Number.isInteger(action.to) || action.to < spec.minTo || action.to > spec.maxTo) {
      throw new Error("Незаконный размер ставки");
    }
  }

  #apply(seat: number, action: PlayerAction): void {
    const player = this.#player(seat);
    if (action.type === "fold") {
      player.folded = true;
      player.acted = true;
      return;
    }
    if (action.type === "check") {
      player.acted = true;
      return;
    }
    if (action.type === "call") {
      this.#commit(seat, Math.min(this.#toCall(seat), player.stack));
      player.acted = true;
      return;
    }
    const before = this.#currentBet;
    this.#commit(seat, action.to - player.streetBet);
    const increaseFromFullLevel = action.to - this.#lastFullBetLevel;
    const full = increaseFromFullLevel >= this.#lastFullRaiseSize;
    this.#currentBet = action.to;
    if (full) {
      if (action.to - before >= this.#lastFullRaiseSize) {
        this.#lastFullRaiseSize = action.to - before;
      }
      this.#lastFullBetLevel = action.to;
      for (const other of this.#players) other.acted = false;
    }
    player.acted = true;
  }

  #commit(seat: number, amount: number): void {
    const player = this.#player(seat);
    if (amount < 0 || amount > player.stack) throw new Error("Нельзя поставить фишки сверх стека");
    player.stack -= amount;
    player.streetBet += amount;
    player.contributed += amount;
    if (player.stack === 0) player.allIn = true;
  }

  #finishBettingRound(): void {
    this.#refundUncalled();
    for (const player of this.#players) {
      this.#pot += player.streetBet;
      player.streetBet = 0;
      player.acted = false;
    }
    this.#currentBet = 0;
    this.#lastFullBetLevel = 0;
    this.#lastFullRaiseSize = this.#bigBlind;
    const contenders = this.#activeSeats();
    const canAct = contenders.filter((seat) => !this.#player(seat).allIn);
    if (canAct.length <= 1 || this.#street === "river") {
      this.#settleShowdown();
      return;
    }
    this.#street = STREETS[STREETS.indexOf(this.#street) + 1];
    const count = this.#street === "flop" ? 3 : 1;
    this.#board.push(...this.#deck.deal(count));
    this.#actor = this.#nextActor(this.#nextSeat(this.#button));
    this.#pushFrame();
    if (this.#actor === null) this.#finishBettingRound();
  }

  #settleUncontested(): void {
    this.#refundUncalled();
    for (const player of this.#players) {
      this.#pot += player.streetBet;
      player.streetBet = 0;
    }
    this.#award(false);
    this.#phase = "uncontested";
    this.#actor = null;
    this.#pushFrame();
  }

  #settleShowdown(): void {
    this.#actor = null;
    this.#runOut();
    this.#award(true);
    this.#phase = "showdown";
    this.#actor = null;
    this.#pushFrame();
  }

  #runOut(): void {
    while (this.#board.length < 5) {
      const count = this.#board.length === 0 ? 3 : 1;
      this.#board.push(...this.#deck.deal(count));
      this.#street = this.#board.length === 3 ? "flop" : this.#board.length === 4 ? "turn" : "river";
      this.#pushFrame();
    }
    this.#street = "river";
  }

  #refundUncalled(): void {
    const refund = refundUncalled(
      this.#players.map((player, seat) => ({
        seat,
        contributed: player.contributed,
        folded: player.folded,
      })),
    );
    if (!refund) return;
    const player = this.#players[refund.seat];
    if (refund.amount > player.streetBet) throw new Error("Неуравненная ставка больше ставки улицы");
    player.streetBet -= refund.amount;
    player.contributed -= refund.amount;
    player.stack += refund.amount;
    player.allIn = player.stack === 0;
  }

  #award(showCards: boolean): void {
    const layers = buildPots(
      this.#players.map((player, seat) => ({
        seat,
        contributed: player.contributed,
        folded: player.folded,
      })),
    );
    const values = new Map<number, HandValue>();
    if (showCards) {
      for (const seat of this.#activeSeats()) {
        values.set(seat, evaluate([...this.#holes[seat], ...this.#board]));
      }
      this.#revealed = this.#activeSeats().map((seat) => ({
        seat,
        holeCards: this.#holes[seat].map((card) => ({ ...card })),
        value: values.get(seat)!,
      }));
    }
    const paid = layers.reduce((sum, layer) => sum + layer.amount, 0);
    if (paid !== this.#pot) throw new Error("Слои банков не сходятся с собранными фишками");
    this.#pots = layers.map((layer) => {
      if (!showCards && layer.eligible.length !== 1) {
        throw new Error("Без вскрытия в банке должен остаться один игрок");
      }
      const winners = this.#winners(layer.eligible, values);
      const shares = splitAmount(layer.amount, winners, this.#button, this.#players.length);
      for (const share of shares) this.#players[share.seat].stack += share.amount;
      return { amount: layer.amount, eligible: layer.eligible, winners, shares };
    });
    for (const player of this.#players) player.contributed = 0;
    this.#pot = 0;
  }

  #winners(eligible: readonly number[], values: ReadonlyMap<number, HandValue>): number[] {
    if (eligible.length === 1 || values.size === 0) return [...eligible];
    let best = values.get(eligible[0]);
    if (!best) throw new Error("Нет оценки руки участника банка");
    for (const seat of eligible) {
      const value = values.get(seat);
      if (!value) throw new Error("Нет оценки руки участника банка");
      if (compareHands(value, best) > 0) best = value;
    }
    return eligible.filter((seat) => compareHands(values.get(seat)!, best) === 0);
  }

  #pushFrame(): void {
    const actor = this.#phase === "betting" ? this.#actor : null;
    this.#frames.push({
      street: this.#street,
      phase: this.#phase,
      board: this.#board.map((card) => ({ ...card })),
      pot: this.#pot,
      actor,
      currentBet: this.#currentBet,
      players: this.#players.map((player) => ({ ...player })),
      log: this.#log.map((entry) => ({ ...entry, action: { ...entry.action } })),
      legalActions: actor === null ? [] : this.#legal(actor).map((action) => ({ ...action })),
      settledPots:
        this.#phase === "betting"
          ? null
          : this.#pots.map((pot) => ({
              amount: pot.amount,
              eligible: [...pot.eligible],
              winners: [...pot.winners],
              shares: pot.shares.map((share) => ({ ...share })),
            })),
    });
  }

  #nextActor(start: number): number | null {
    for (let step = 0; step < this.#players.length; step += 1) {
      const seat = (start + step) % this.#players.length;
      const player = this.#player(seat);
      if (player.folded || player.allIn) continue;
      if (player.streetBet < this.#currentBet) return seat;
      if (!player.acted && this.#someoneCanAnswer(seat)) return seat;
    }
    return null;
  }

  #someoneCanAnswer(seat: number): boolean {
    return this.#players.some((player, index) => index !== seat && !player.folded && !player.allIn);
  }

  #dealHoleCards(): void {
    let seat = this.#nextSeat(this.#button);
    for (let round = 0; round < 2; round += 1) {
      for (let dealt = 0; dealt < this.#players.length; dealt += 1) {
        this.#holes[seat].push(...this.#deck.deal(1));
        seat = this.#nextSeat(seat);
      }
    }
  }

  #postBlind(seat: number, amount: number): void {
    this.#commit(seat, Math.min(amount, this.#player(seat).stack));
  }

  /** Ante is dead money: it enters the pot and does not create a street bet. */
  #postDead(seat: number, amount: number): void {
    const player = this.#player(seat);
    const paid = Math.min(amount, player.stack);
    if (paid <= 0) return;
    player.stack -= paid;
    player.contributed += paid;
    this.#pot += paid;
    if (player.stack === 0) player.allIn = true;
  }

  #toCall(seat: number): number {
    return this.#currentBet - this.#player(seat).streetBet;
  }

  #firstToAct(): number {
    return this.#street === "preflop" ? this.#nextSeat(this.#bigBlindSeat()) : this.#nextSeat(this.#button);
  }

  #smallBlindSeat(): number {
    return this.#players.length === 2 ? this.#button : this.#nextSeat(this.#button);
  }

  #bigBlindSeat(): number {
    return this.#nextSeat(this.#smallBlindSeat());
  }

  #activeSeats(): number[] {
    return this.#players.flatMap((player, seat) => (player.folded ? [] : [seat]));
  }

  #nextSeat(seat: number): number {
    return (seat + 1) % this.#players.length;
  }

  #player(seat: number): PlayerState {
    return this.#players[this.#index(seat)];
  }

  #index(seat: number): number {
    if (!Number.isInteger(seat) || seat < 0 || seat >= this.#players.length) {
      throw new Error("Нет такого места");
    }
    return seat;
  }
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) freezeDeep(item);
  return value;
}
