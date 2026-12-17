import type { ArchetypeId, BotAction, Difficulty } from "../../ai/types.js";
import { decide } from "../../ai/decide.js";
import type { Card } from "../../domain/card.js";
import { cryptoRandomSource, seededRandomSource, type RandomSource } from "../../domain/random.js";
import { Hand, type PlayerAction } from "../../engine/hand.js";
import { observe } from "../../observation/observe.js";
import { showdownView } from "../../observation/showdown.js";
import type {
  ObservedLegalAction,
  ObservedPhase,
  ObservedStreet,
  PlayerObservation,
} from "../../observation/types.js";
import {
  ARCHETYPE_LABEL_RU,
  BOT_BIG_BLIND,
  BOT_SMALL_BLIND,
  type SeatRecord,
} from "./bot-presets.js";
import { studyBotCheck } from "../../academy/study-deal.js";
import { nextDeal } from "./next-deal.js";
import { isLegalSize, type SizeLimits } from "./presets.js";

export type { SeatRecord };

/** Новый объект колоды на каждый вызов; сиды идут base, base+1, … Только тесты/воспроизведение. */
export function createSeededDeckFactory(baseSeed: number): () => RandomSource {
  if (!Number.isInteger(baseSeed)) throw new Error("Сид колоды должен быть целым");
  let serial = 0;
  return () => seededRandomSource(baseSeed + serial++);
}

/** Игровая фабрика: каждый вызов — новый crypto RNG, без фиксированного seed. */
export function createCryptoDeckFactory(): () => RandomSource {
  return () => cryptoRandomSource();
}

export type SessionStatus = "hand" | "between" | "ended" | "error";
export type EndReason = "not-enough-players" | "hero-out";

export interface BotSessionConfig {
  seats: SeatRecord[];
  difficulty: Difficulty;
  buttonId: number;
  smallBlind?: number;
  bigBlind?: number;
  /**
   * Один объект только для первой сдачи.
   * Следующая раздача без `createDeckRandom` отклоняется ошибкой — криптогенератор
   * молча не подставляется.
   */
  deckRandom?: RandomSource;
  /** Фабрика: новый объект колоды на каждую сдачу. Нужна для нескольких раздач. */
  createDeckRandom?: () => RandomSource;
  decisionRandom?: RandomSource;
  /** Тестовый шов: отказ act без правки Hand. */
  actHand?: (hand: Hand, action: PlayerAction) => void;
  /** Тестовый шов: подмена decide. */
  decideFn?: typeof decide;
  /**
   * Пауза перед каждым ходом бота (мс). 0 = как в тестах, все ходы сразу.
   * На экране ~1–2 с, чтобы было видно, кто ходит.
   */
  botPauseMs?: number;
  /** Вызов после хода/планирования паузы — экран делает refresh. */
  onUpdate?: () => void;
  /** Repeat one labeled study hand. A normal session leaves this unset. */
  studyDeal?: { deck: Card[] };
}

export interface StableShare {
  seat: number;
  amount: number;
}

export interface StablePot {
  amount: number;
  eligible: number[];
  winners: number[];
  shares: StableShare[];
}

export interface BotSeatView {
  id: number;
  stack: number;
  streetBet: number;
  folded: boolean;
  allIn: boolean;
  role: "hero" | "bot";
  archetype: ArchetypeId | null;
  archetypeLabel: string | null;
  isButton: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  acting: boolean;
  inHand: boolean;
  holeCards: Card[] | null;
  handNameRu: string | null;
  /** Последнее действие места на текущей улице (для подписи у аватара). */
  lastActionRu: string | null;
}

export interface BotSessionSnapshot {
  status: SessionStatus;
  endReason: EndReason | null;
  errorMessage: string | null;
  difficulty: Difficulty;
  dealSerial: number;
  phase: ObservedPhase | null;
  street: ObservedStreet | null;
  board: Card[];
  pot: number;
  visiblePot: number;
  toCall: number;
  actorStableId: number | null;
  heroStableId: number;
  isHeroToAct: boolean;
  logLength: number;
  /** Тип последнего хода в журнале (для звуков); null если журнал пуст. */
  lastActionType: "fold" | "check" | "call" | "bet" | "raise" | null;
  buttonStableId: number;
  seats: BotSeatView[];
  pots: StablePot[];
  legalActions: ObservedLegalAction[];
  canNextDeal: boolean;
  /** Big blind in chips. Display only; the hand already used this size. */
  bigBlind: number;
}

type KeyMemory = {
  action: BotAction;
  applied: boolean;
  actAttempts: number;
};

function keyOf(dealSerial: number, logLength: number): string {
  return `${dealSerial}:${logLength}`;
}

let botSessionSerial = 0;

/** Unique per BotSession so dealSerial restart does not collide across sessions. */
function nextBotSessionKey(): string {
  botSessionSerial += 1;
  const unique =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${botSessionSerial}`;
  return `bots-${botSessionSerial}-${unique}`;
}

function copyCard(card: Card): Card {
  return { ...card };
}

function formatSeatAction(action: { type: string; amount?: number; to?: number }): string {
  if (action.type === "fold") return "Фолд";
  if (action.type === "check") return "Чек";
  if (action.type === "call") return action.amount !== undefined ? `Колл ${action.amount}` : "Колл";
  if (action.type === "bet") return action.to !== undefined ? `Бет ${action.to}` : "Бет";
  if (action.type === "raise") return action.to !== undefined ? `Рейз ${action.to}` : "Рейз";
  return action.type;
}

function lastActionTypeFromLog(
  log: readonly { action: { type: string } }[],
): BotSessionSnapshot["lastActionType"] {
  const last = log[log.length - 1];
  if (!last) return null;
  const type = last.action.type;
  if (type === "fold" || type === "check" || type === "call" || type === "bet" || type === "raise") {
    return type;
  }
  return null;
}

/**
 * Сессия ботов. Hand внутри. Экран получает только снимок.
 * decide читает PlayerObservation и DecisionContext.
 */
export class BotSession {
  readonly #seats: SeatRecord[];
  readonly #difficulty: Difficulty;
  readonly #smallBlind: number;
  readonly #bigBlind: number;
  readonly #decisionRandom: RandomSource;
  readonly #makeDeckRandom: () => RandomSource;
  readonly #actHand: (hand: Hand, action: PlayerAction) => void;
  readonly #decideFn: typeof decide;
  readonly #heroId: number;
  readonly #botPauseMs: number;
  readonly #onUpdate: (() => void) | null;
  readonly #studyDeck: Card[] | null;
  readonly #studyStartStacks: number[] | null;
  readonly #studyButton: number | null;
  readonly #keys = new Map<string, KeyMemory>();

  #status: SessionStatus = "hand";
  #endReason: EndReason | null = null;
  #errorMessage: string | null = null;
  #hand: Hand | null = null;
  #dealSerial = 0;
  readonly #sessionKey = nextBotSessionKey();
  #handSeatToStableId: number[] = [];
  #buttonStableId: number;
  #settledPots: StablePot[] = [];
  #settledStacksWrittenFor = 0;
  #pumpTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: BotSessionConfig) {
    const seats = config.seats.map((seat) => ({ ...seat }));
    if (seats.length < 2 || seats.length > 10) {
      throw new Error("За столом должно быть от 2 до 10 мест");
    }
    const ids = new Set<number>();
    let heroes = 0;
    for (let index = 0; index < seats.length; index += 1) {
      const seat = seats[index];
      if (seat.id !== index) throw new Error("Постоянные номера мест идут подряд с нуля");
      if (ids.has(seat.id)) throw new Error("Номера мест повторяются");
      ids.add(seat.id);
      if (!Number.isInteger(seat.stack) || seat.stack < 1) {
        throw new Error("Стек должен быть целым и не меньше 1");
      }
      if (seat.role === "hero") {
        heroes += 1;
        if (seat.archetype !== null) throw new Error("У героя нет архетипа");
      } else {
        if (seat.archetype === null) throw new Error("У бота нужен архетип");
      }
    }
    if (heroes !== 1) throw new Error("За столом ровно один герой");
    if (!Number.isInteger(config.buttonId) || config.buttonId < 0 || config.buttonId >= seats.length) {
      throw new Error("Баттон должен указывать на место стола");
    }
    this.#seats = seats;
    this.#difficulty = config.difficulty;
    this.#smallBlind = config.smallBlind ?? BOT_SMALL_BLIND;
    this.#bigBlind = config.bigBlind ?? BOT_BIG_BLIND;
    this.#decisionRandom = config.decisionRandom ?? cryptoRandomSource();
    if (config.createDeckRandom) {
      this.#makeDeckRandom = config.createDeckRandom;
    } else if (config.deckRandom) {
      let first: RandomSource | null = config.deckRandom;
      this.#makeDeckRandom = () => {
        if (first) {
          const once = first;
          first = null;
          return once;
        }
        throw new Error(
          "Для новой раздачи нужен createDeckRandom: один deckRandom нельзя переиспользовать и нельзя молча заменить",
        );
      };
    } else {
      this.#makeDeckRandom = () => cryptoRandomSource();
    }
    this.#actHand = config.actHand ?? ((hand, action) => hand.act(action));
    this.#decideFn = config.decideFn ?? decide;
    this.#heroId = seats.find((seat) => seat.role === "hero")!.id;
    this.#botPauseMs =
      typeof config.botPauseMs === "number" && Number.isFinite(config.botPauseMs) && config.botPauseMs > 0
        ? Math.floor(config.botPauseMs)
        : 0;
    this.#onUpdate = config.onUpdate ?? null;
    this.#studyDeck = config.studyDeal
      ? config.studyDeal.deck.map((card) => ({ rank: card.rank, suit: card.suit }))
      : null;
    this.#studyStartStacks = this.#studyDeck ? seats.map((seat) => seat.stack) : null;
    this.#studyButton = this.#studyDeck ? config.buttonId : null;
    this.#buttonStableId = config.buttonId;
    this.#startDeal(seats.map((seat) => seat.stack), config.buttonId, Array.from({ length: seats.length }, (_, id) => id));
  }

  /** Снять таймер паузы ботов (смена сессии / размонтирование). */
  dispose(): void {
    this.#clearPumpTimer();
  }

  status(): SessionStatus {
    return this.#status;
  }

  endReason(): EndReason | null {
    return this.#endReason;
  }

  errorMessage(): string | null {
    return this.#errorMessage;
  }

  dealSerial(): number {
    return this.#dealSerial;
  }

  difficulty(): Difficulty {
    return this.#difficulty;
  }

  pump(): void {
    if (this.#botPauseMs > 0) {
      this.#scheduleBotPump();
      return;
    }
    this.#pumpSync();
  }

  actHero(action: Exclude<PlayerAction, { seat: number }> | BotAction): void {
    if (this.#status !== "hand" || !this.#hand) return;
    if (this.#hand.phase() !== "betting") return;
    const actor = this.#hand.actor();
    if (actor === null) return;
    const stableId = this.#handSeatToStableId[actor];
    if (this.#seatById(stableId).role !== "hero") return;
    this.#clearPumpTimer();
    const playerAction = { ...action, seat: actor } as PlayerAction;
    try {
      this.#actHand(this.#hand, playerAction);
    } catch (error) {
      this.#fail(error);
      this.#onUpdate?.();
      return;
    }
    if (this.#hand.phase() !== "betting") this.#finishHand();
    else this.pump();
    this.#onUpdate?.();
  }

  actHeroSized(to: number): void {
    if (this.#status !== "hand" || !this.#hand) return;
    const view = this.#heroObservation();
    if (!view || view.phase !== "betting" || view.actor !== view.seat) return;
    const limits = this.#limits(view);
    if (!limits) return;
    const chips = to - limits.streetBet;
    if (!isLegalSize(limits, to, chips)) return;
    this.actHero({ type: limits.kind, to });
  }

  nextHand(): void {
    if (this.#status !== "between") return;
    this.#clearPumpTimer();
    if (this.#studyDeck && this.#studyStartStacks && this.#studyButton !== null) {
      for (const seat of this.#seats) seat.stack = this.#studyStartStacks[seat.id] ?? seat.stack;
      this.#startDeal(
        [...this.#studyStartStacks],
        this.#studyButton,
        Array.from({ length: this.#seats.length }, (_, id) => id),
      );
      this.#onUpdate?.();
      return;
    }
    const stacks = this.#seats.map((seat) => seat.stack);
    const plan = nextDeal(stacks, this.#buttonStableId);
    if (!plan) {
      this.#status = "ended";
      this.#endReason = "not-enough-players";
      this.#onUpdate?.();
      return;
    }
    const nextButtonStable = plan.handSeatToStableId[plan.button];
    this.#startDeal(plan.stacks, nextButtonStable, plan.handSeatToStableId);
    this.#onUpdate?.();
  }

  /**
   * Тестовый шов: записать итоговые стеки и выбрать between/ended
   * без повторной раздачи. Production-экран не вызывает.
   */
  testingSettleStacks(stacks: readonly number[], buttonStableId: number): void {
    if (stacks.length !== this.#seats.length) {
      throw new Error("Число стеков должно совпадать с посадкой");
    }
    for (let index = 0; index < stacks.length; index += 1) {
      const stack = stacks[index];
      if (!Number.isInteger(stack) || stack < 0) throw new Error("Стек теста должен быть целым и не меньше 0");
      this.#seats[index].stack = stack;
    }
    this.#buttonStableId = buttonStableId;
    this.#hand = null;
    this.#settledPots = [];
    const live = this.#seats.filter((seat) => seat.stack >= 1);
    if (live.length < 2) {
      this.#status = "ended";
      this.#endReason = "not-enough-players";
      return;
    }
    if (this.#seatById(this.#heroId).stack < 1) {
      this.#status = "ended";
      this.#endReason = "hero-out";
      return;
    }
    this.#status = "between";
    this.#endReason = null;
  }

  /** Снимок для экрана и тестов. decide не вызывает. */
  snapshot(): BotSessionSnapshot {
    const hand = this.#hand;
    const heroId = this.#heroId;
    if (!hand) {
      return this.#idleSnapshot();
    }
    const last = hand.frameCount() - 1;
    const heroIndex = this.#handSeatToStableId.indexOf(heroId);
    const heroView =
      heroIndex >= 0 ? observe(hand, heroIndex, { frame: last }) : null;
    const finished = hand.phase() !== "betting";
    let revealedByStable = new Map<number, { cards: Card[]; nameRu: string }>();
    if (finished && this.#status !== "error") {
      try {
        const showdown = showdownView(hand);
        revealedByStable = new Map(
          showdown.revealed.map((handShown) => [
            this.#handSeatToStableId[handShown.seat],
            {
              cards: handShown.holeCards.map(copyCard),
              nameRu: handShown.nameRu,
            },
          ]),
        );
      } catch {
        revealedByStable = new Map();
      }
    }
    const actorHand = hand.actor();
    const actorStableId = actorHand === null ? null : this.#handSeatToStableId[actorHand];
    const seatsInHand = new Set(this.#handSeatToStableId);
    const board = heroView ? heroView.board.map(copyCard) : hand.board().map(copyCard);
    const pot = heroView?.pot ?? hand.pot();
    const streetBets = this.#seats.map((seat) => {
      const index = this.#handSeatToStableId.indexOf(seat.id);
      if (index < 0 || !heroView) return 0;
      return heroView.seats[index]?.streetBet ?? 0;
    });
    const visiblePot = pot + streetBets.reduce((sum, value) => sum + value, 0);
    const street = heroView?.street ?? hand.street();
    const log = hand.log();
    // Последнее действие места в журнале целиком — не только текущей улицы.
    // Иначе закрывающий чек/колл сразу пропадает: улица уже сменилась, а плашки нет.
    const lastActionByStable = new Map<number, string>();
    for (let index = log.length - 1; index >= 0; index -= 1) {
      const entry = log[index];
      const stable = this.#handSeatToStableId[entry.seat];
      if (lastActionByStable.has(stable)) continue;
      lastActionByStable.set(stable, formatSeatAction(entry.action));
    }
    const seats: BotSeatView[] = this.#seats.map((seat) => {
      const index = this.#handSeatToStableId.indexOf(seat.id);
      const inHand = seatsInHand.has(seat.id);
      const observed = index >= 0 && heroView ? heroView.seats[index] : null;
      const revealed = revealedByStable.get(seat.id) ?? null;
      const isHero = seat.id === heroId;
      let holeCards: Card[] | null = null;
      let handNameRu: string | null = null;
      if (isHero && heroView) {
        holeCards = heroView.holeCards.map(copyCard);
        handNameRu = revealed?.nameRu ?? null;
      } else if (revealed) {
        holeCards = revealed.cards;
        handNameRu = revealed.nameRu;
      }
      const label =
        this.#difficulty === "teaching" && seat.role === "bot" && seat.archetype
          ? ARCHETYPE_LABEL_RU[seat.archetype]
          : null;
      const folded = observed?.folded ?? false;
      const allIn = observed?.allIn ?? seat.stack === 0;
      let lastActionRu = lastActionByStable.get(seat.id) ?? null;
      if (!lastActionRu && allIn && inHand) lastActionRu = "Олл-ин";
      if (!lastActionRu && folded) lastActionRu = "Фолд";
      return {
        id: seat.id,
        stack: inHand && observed ? observed.stack : seat.stack,
        streetBet: observed?.streetBet ?? 0,
        folded,
        allIn,
        role: seat.role,
        archetype: seat.archetype,
        archetypeLabel: label,
        isButton: observed?.isButton ?? seat.id === this.#buttonStableId,
        isSmallBlind: observed?.isSmallBlind ?? false,
        isBigBlind: observed?.isBigBlind ?? false,
        acting: actorStableId === seat.id,
        inHand,
        holeCards,
        handNameRu,
        lastActionRu,
      };
    });
    const legal =
      heroView && heroView.phase === "betting" && heroView.actor === heroView.seat
        ? heroView.legalActions.map((action) => ({ ...action }))
        : [];
    return {
      status: this.#status,
      endReason: this.#endReason,
      errorMessage: this.#errorMessage,
      difficulty: this.#difficulty,
      dealSerial: this.#dealSerial,
      phase: heroView?.phase ?? hand.phase(),
      street: heroView?.street ?? hand.street(),
      board,
      pot,
      visiblePot,
      toCall: heroView?.toCall ?? 0,
      actorStableId,
      heroStableId: heroId,
      isHeroToAct:
        this.#status === "hand" &&
        hand.phase() === "betting" &&
        actorStableId === heroId,
      logLength: hand.log().length,
      lastActionType: lastActionTypeFromLog(hand.log()),
      buttonStableId: this.#buttonStableId,
      seats,
      pots: this.#settledPots.map((potItem) => ({
        amount: potItem.amount,
        eligible: [...potItem.eligible],
        winners: [...potItem.winners],
        shares: potItem.shares.map((share) => ({ ...share })),
      })),
      legalActions: legal,
      canNextDeal: this.#status === "between",
      bigBlind: this.#bigBlind,
    };
  }

  #idleSnapshot(): BotSessionSnapshot {
    return {
      status: this.#status,
      endReason: this.#endReason,
      errorMessage: this.#errorMessage,
      difficulty: this.#difficulty,
      dealSerial: this.#dealSerial,
      phase: null,
      street: null,
      board: [],
      pot: 0,
      visiblePot: 0,
      toCall: 0,
      actorStableId: null,
      heroStableId: this.#heroId,
      isHeroToAct: false,
      logLength: 0,
      lastActionType: null,
      buttonStableId: this.#buttonStableId,
      seats: this.#seats.map((seat) => ({
        id: seat.id,
        stack: seat.stack,
        streetBet: 0,
        folded: false,
        allIn: seat.stack === 0,
        role: seat.role,
        archetype: seat.archetype,
        archetypeLabel:
          this.#difficulty === "teaching" && seat.role === "bot" && seat.archetype
            ? ARCHETYPE_LABEL_RU[seat.archetype]
            : null,
        isButton: seat.id === this.#buttonStableId,
        isSmallBlind: false,
        isBigBlind: false,
        acting: false,
        inHand: false,
        holeCards: null,
        handNameRu: null,
        lastActionRu: null,
      })),
      pots: this.#settledPots.map((potItem) => ({
        amount: potItem.amount,
        eligible: [...potItem.eligible],
        winners: [...potItem.winners],
        shares: potItem.shares.map((share) => ({ ...share })),
      })),
      legalActions: [],
      canNextDeal: this.#status === "between",
      bigBlind: this.#bigBlind,
    };
  }

  #startDeal(stacks: number[], buttonStableId: number, handSeatToStableId: number[]): void {
    this.#clearPumpTimer();
    const button = handSeatToStableId.indexOf(buttonStableId);
    if (button < 0) throw new Error("Баттон не входит в сдачу");
    // RNG до мутаций: отказ factory не портит between/ended.
    const deckRandom = this.#studyDeck ? null : this.#makeDeckRandom();
    this.#handSeatToStableId = [...handSeatToStableId];
    this.#buttonStableId = buttonStableId;
    this.#dealSerial += 1;
    this.#keys.clear();
    this.#settledPots = [];
    this.#status = "hand";
    this.#endReason = null;
    this.#errorMessage = null;
    this.#hand = new Hand({
      stacks: [...stacks],
      button,
      smallBlind: this.#smallBlind,
      bigBlind: this.#bigBlind,
      ...(this.#studyDeck ? { deck: this.#studyDeck } : { random: deckRandom ?? undefined }),
    });
    if (this.#studyDeck) {
      const bigBlindSeat = button === 0 ? 1 : 0;
      this.#actHand(this.#hand, { seat: button, type: "raise", to: 5 });
      this.#actHand(this.#hand, { seat: bigBlindSeat, type: "call" });
    }
    if (this.#hand.phase() !== "betting") {
      this.#finishHand();
      return;
    }
    this.pump();
  }

  #applyBotTurn(): void {
    if (this.#status !== "hand" || !this.#hand) return;
    if (this.#hand.phase() !== "betting") return;
    const actor = this.#hand.actor();
    if (actor === null) return;
    const stableId = this.#handSeatToStableId[actor];
    const seat = this.#seatById(stableId);
    if (seat.role !== "bot" || seat.archetype === null) return;

    const logLength = this.#hand.log().length;
    const key = keyOf(this.#dealSerial, logLength);
    let memory = this.#keys.get(key);
    if (memory?.applied) return;

    if (!memory) {
      const frame = this.#hand.frameCount() - 1;
      let view: PlayerObservation;
      try {
        view = observe(this.#hand, actor, { frame });
      } catch (error) {
        this.#fail(error);
        return;
      }
      let action: BotAction;
      try {
        const scripted = this.#studyDeck ? studyBotCheck(view) : null;
        action = scripted ?? this.#decideFn(view, {
          archetype: seat.archetype,
          difficulty: this.#difficulty,
          random: this.#decisionRandom,
        });
      } catch (error) {
        this.#fail(error);
        return;
      }
      memory = { action, applied: false, actAttempts: 0 };
      this.#keys.set(key, memory);
      if (!this.#actionLegal(view, action)) {
        this.#fail(new Error("Действие бота вне списка законных"));
        return;
      }
    }

    const playerAction = { ...memory.action, seat: actor } as PlayerAction;
    try {
      this.#actHand(this.#hand, playerAction);
      memory.applied = true;
      memory.actAttempts += 1;
    } catch (error) {
      memory.actAttempts += 1;
      if (memory.actAttempts >= 2) {
        this.#fail(error);
        return;
      }
      try {
        this.#actHand(this.#hand, playerAction);
        memory.applied = true;
      } catch (second) {
        this.#fail(second);
      }
    }
  }

  #actionLegal(view: PlayerObservation, action: BotAction): boolean {
    const legal = view.legalActions.find((item) => item.type === action.type);
    if (!legal) return false;
    if (action.type !== "bet" && action.type !== "raise") return true;
    if (legal.type !== "bet" && legal.type !== "raise") return false;
    if (!Number.isInteger(action.to) || action.to < legal.minTo || action.to > legal.maxTo) {
      return false;
    }
    return true;
  }

  #finishHand(): void {
    if (!this.#hand) return;
    if (this.#settledStacksWrittenFor === this.#dealSerial) return;
    this.#settledStacksWrittenFor = this.#dealSerial;
    for (let index = 0; index < this.#handSeatToStableId.length; index += 1) {
      const stableId = this.#handSeatToStableId[index];
      this.#seatById(stableId).stack = this.#hand.stack(index);
    }
    try {
      const showdown = showdownView(this.#hand);
      this.#settledPots = showdown.pots.map((pot) => ({
        amount: pot.amount,
        eligible: pot.eligible.map((seat) => this.#handSeatToStableId[seat]),
        winners: pot.winners.map((seat) => this.#handSeatToStableId[seat]),
        shares: pot.shares.map((share) => ({
          seat: this.#handSeatToStableId[share.seat],
          amount: share.amount,
        })),
      }));
    } catch {
      this.#settledPots = [];
    }
    const live = this.#seats.filter((seat) => seat.stack >= 1);
    if (live.length < 2) {
      this.#status = "ended";
      this.#endReason = "not-enough-players";
      return;
    }
    const hero = this.#seatById(this.#heroId);
    if (hero.stack < 1) {
      this.#status = "ended";
      this.#endReason = "hero-out";
      return;
    }
    this.#status = "between";
  }

  #fail(error: unknown): void {
    this.#clearPumpTimer();
    this.#status = "error";
    this.#errorMessage = error instanceof Error ? error.message : String(error);
  }

  #pumpSync(): void {
    if (this.#status !== "hand" || !this.#hand) return;
    for (;;) {
      if (this.#status !== "hand" || !this.#hand || this.#hand.phase() !== "betting") break;
      const actor = this.#hand.actor();
      if (actor === null) break;
      const stableId = this.#handSeatToStableId[actor];
      if (this.#seatById(stableId).role === "hero") return;
      this.#applyBotTurn();
      if (this.#status !== "hand") return;
      if (this.#hand.phase() !== "betting") {
        this.#finishHand();
        return;
      }
    }
    if (this.#status === "hand" && this.#hand && this.#hand.phase() !== "betting") this.#finishHand();
  }

  #botIsToAct(): boolean {
    if (this.#status !== "hand" || !this.#hand || this.#hand.phase() !== "betting") return false;
    const actor = this.#hand.actor();
    if (actor === null) return false;
    return this.#seatById(this.#handSeatToStableId[actor]).role === "bot";
  }

  #clearPumpTimer(): void {
    if (this.#pumpTimer === null) return;
    clearTimeout(this.#pumpTimer);
    this.#pumpTimer = null;
  }

  /** Пауза, затем один ход бота; снова планирует, пока ход не у героя / конец раздачи. */
  #scheduleBotPump(): void {
    if (this.#pumpTimer !== null) return;
    if (!this.#botIsToAct()) {
      if (this.#status === "hand" && this.#hand && this.#hand.phase() !== "betting") this.#finishHand();
      return;
    }
    this.#pumpTimer = setTimeout(() => {
      this.#pumpTimer = null;
      if (!this.#botIsToAct()) {
        if (this.#status === "hand" && this.#hand && this.#hand.phase() !== "betting") this.#finishHand();
        this.#onUpdate?.();
        return;
      }
      this.#applyBotTurn();
      if (this.#status === "hand" && this.#hand && this.#hand.phase() !== "betting") {
        this.#finishHand();
        this.#onUpdate?.();
        return;
      }
      this.#onUpdate?.();
      if (this.#botIsToAct()) this.#scheduleBotPump();
    }, this.#botPauseMs);
  }

  #seatById(id: number): SeatRecord {
    const seat = this.#seats.find((item) => item.id === id);
    if (!seat) throw new Error("Нет такого места");
    return seat;
  }

  /** Observation героя для TrainerPort (без Showdown). */
  observationForTrainer(): PlayerObservation | null {
    return this.#heroObservation();
  }

  /**
   * Stable id of the current deal. Changes when dealSerial advances,
   * and differs across BotSession instances that reuse dealSerial.
   */
  handKey(): string {
    return `${this.#sessionKey}:deal-${this.#dealSerial}`;
  }

  #heroObservation(): PlayerObservation | null {
    if (!this.#hand) return null;
    const index = this.#handSeatToStableId.indexOf(this.#heroId);
    if (index < 0) return null;
    return observe(this.#hand, index, { frame: this.#hand.frameCount() - 1 });
  }

  #limits(view: PlayerObservation): SizeLimits | null {
    const spec = view.legalActions.find((action) => action.type === "bet" || action.type === "raise");
    if (!spec || (spec.type !== "bet" && spec.type !== "raise")) return null;
    const streetBet = view.seats.find((seat) => seat.seat === view.seat)?.streetBet;
    if (streetBet === undefined) return null;
    return {
      kind: spec.type,
      minTo: spec.minTo,
      maxTo: spec.maxTo,
      toCall: view.toCall,
      streetBet,
    };
  }
}
