import type { Card } from "../../domain/card.js";
import { cryptoRandomSource, type RandomSource } from "../../domain/random.js";
import { Hand, type PlayerAction } from "../../engine/hand.js";
import { observe } from "../../observation/observe.js";
import { showdownView } from "../../observation/showdown.js";
import type { PlayerObservation } from "../../observation/types.js";
import {
  assemblePicture,
  visiblePot,
  type EngineFace,
  type HandResult,
  type PublicSeat,
  type ShownHand,
  type TableSnapshot,
} from "./model.js";
import { isLegalSize, type SizeLimits } from "./presets.js";

export const HEADS_UP_STACK = 200;
export const HEADS_UP_SMALL_BLIND = 1;
export const HEADS_UP_BIG_BLIND = 2;

export const ANIMATION_MS = { slow: 720, normal: 320, fast: 110 } as const;
export type AnimationSpeed = keyof typeof ANIMATION_MS | "instant";

let huHandSerial = 0;

/** Stable for one HeadsUpTable instance; unique across deals and reloads. */
export function createHuHandKey(): string {
  huHandSerial += 1;
  const unique =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${huHandSerial}`;
  return `hu-${huHandSerial}-${unique}`;
}

function createHand(random: RandomSource): Hand {
  return new Hand({
    stacks: [HEADS_UP_STACK, HEADS_UP_STACK],
    button: 0,
    smallBlind: HEADS_UP_SMALL_BLIND,
    bigBlind: HEADS_UP_BIG_BLIND,
    random,
  });
}

function copyCards(cards: readonly Card[]): Card[] {
  return cards.map((card) => ({ ...card }));
}

function publicSeat(seat: PlayerObservation["seats"][number]): PublicSeat {
  return {
    seat: seat.seat,
    stack: seat.stack,
    streetBet: seat.streetBet,
    folded: seat.folded,
    allIn: seat.allIn,
    isButton: seat.isButton,
    isSmallBlind: seat.isSmallBlind,
    isBigBlind: seat.isBigBlind,
  };
}

/**
 * Одна раздача heads-up. Движок остаётся внутри.
 * Наружу выходит снимок выбранного места и, после догона картинки, итог вскрытия.
 */
export class HeadsUpTable {
  readonly #hand: Hand;
  readonly #handKey = createHuHandKey();
  #viewed: 0 | 1 = 0;
  #shown = 0;

  constructor(random: RandomSource = cryptoRandomSource()) {
    this.#hand = createHand(random);
  }

  /** Identity of this deal for Academy dedupe. Does not change mid-hand. */
  handKey(): string {
    return this.#handKey;
  }

  viewSeat(seat: number): void {
    if (seat === 0 || seat === 1) this.#viewed = seat;
  }

  behind(): boolean {
    return this.#shown < this.#hand.frameCount() - 1;
  }

  catchUp(): void {
    this.#shown = this.#hand.frameCount() - 1;
  }

  step(): void {
    const last = this.#hand.frameCount() - 1;
    if (this.#shown < last) this.#shown += 1;
  }

  actSimple(type: "fold" | "check" | "call"): void {
    const view = this.#latest();
    if (view.phase !== "betting" || view.actor !== this.#viewed) return;
    if (!view.legalActions.some((action) => action.type === type)) return;
    const action: PlayerAction = { seat: this.#viewed, type };
    this.#hand.act(action);
  }

  actSized(to: number): void {
    const view = this.#latest();
    if (view.phase !== "betting" || view.actor !== this.#viewed) return;
    const limits = this.#limits(view);
    if (!limits) return;
    const chips = to - limits.streetBet;
    if (!isLegalSize(limits, to, chips)) return;
    this.#hand.act({ seat: this.#viewed, type: limits.kind, to });
  }

  /** Observation места просмотра для TrainerPort (без Showdown). */
  observationForTrainer(): PlayerObservation {
    return this.#latest();
  }

  snapshot(): TableSnapshot {
    const last = this.#hand.frameCount() - 1;
    const shown = Math.min(this.#shown, last);
    const engine = this.#latest();
    const pictureView = observe(this.#hand, this.#viewed, { frame: shown });
    const finished = engine.phase !== "betting" && shown === last;
    const result = finished ? this.#result() : null;
    const seats = pictureView.seats.map(publicSeat);
    const shownHands: ShownHand[] = result ? this.#shownHands() : [];
    const picture = assemblePicture({
      viewedSeat: this.#viewed,
      street: pictureView.street,
      board: pictureView.board,
      pot: pictureView.pot,
      actor: pictureView.actor,
      seats,
      heroCards: copyCards(pictureView.holeCards),
      shownHands,
    });
    if (result) {
      picture.visiblePot = result.mainAmount + result.sideAmounts.reduce((sum, amount) => sum + amount, 0);
    }
    return {
      viewedSeat: this.#viewed,
      behind: shown < last,
      engineFrame: last,
      shownFrame: shown,
      engine: this.#engineFace(engine),
      picture,
      result,
    };
  }

  #latest(): PlayerObservation {
    return observe(this.#hand, this.#viewed, { frame: this.#hand.frameCount() - 1 });
  }

  #limits(view: PlayerObservation): SizeLimits | null {
    const spec = view.legalActions.find((action) => action.type === "bet" || action.type === "raise");
    if (!spec || (spec.type !== "bet" && spec.type !== "raise")) return null;
    const streetBet = view.seats[this.#viewed]?.streetBet;
    if (streetBet === undefined) return null;
    return {
      kind: spec.type,
      minTo: spec.minTo,
      maxTo: spec.maxTo,
      toCall: view.toCall,
      streetBet,
    };
  }

  #engineFace(view: PlayerObservation): EngineFace {
    const limits = this.#limits(view);
    const call = view.legalActions.find((action) => action.type === "call");
    return {
      phase: view.phase,
      street: view.street,
      actor: view.actor,
      frame: view.frame,
      stacks: [view.seats[0]?.stack ?? 0, view.seats[1]?.stack ?? 0],
      visiblePot: visiblePot(view.pot, view.seats),
      toCall: view.toCall,
      streetBet: view.seats[this.#viewed]?.streetBet ?? 0,
      canFold: view.legalActions.some((action) => action.type === "fold"),
      canCheck: view.legalActions.some((action) => action.type === "check"),
      callAmount: call && call.type === "call" ? call.amount : null,
      sizing: limits ? { kind: limits.kind, minTo: limits.minTo, maxTo: limits.maxTo } : null,
    };
  }

  #result(): HandResult {
    const view = showdownView(this.#hand);
    const [main, ...side] = view.pots;
    if (!main) throw new Error("У законченной раздачи нет банка");
    return {
      phase: view.phase,
      winners: [...main.winners],
      mainAmount: main.amount,
      shares: main.shares.map((share) => ({ ...share })),
      sideAmounts: side.map((pot) => pot.amount),
    };
  }

  #shownHands(): ShownHand[] {
    return showdownView(this.#hand).revealed.map((hand) => ({
      seat: hand.seat,
      cards: copyCards(hand.holeCards),
      nameRu: hand.nameRu,
    }));
  }
}
