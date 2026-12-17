import { useEffect, useRef, useState } from "react";
import type { Card } from "../../domain/card.js";
import { cardKey } from "../../domain/card.js";
import type { RandomSource } from "../../domain/random.js";
import { formatCard, RANK_LABEL } from "../format.js";
import { seatAnchors } from "./bot-table-layout.js";
import {
  seatName,
  type EngineFace,
  type SeatCards,
  type SeatPicture,
  type TableStreet,
} from "./model.js";
import { chipBounds, isLegalSize, PRESET_PERCENTS, quotePreset, type SizeLimits } from "./presets.js";
import { ANIMATION_MS, HeadsUpTable, type AnimationSpeed } from "./session.js";
import {
  ACADEMY_DECISION_NOT_SAVED_RU,
  recordTableHeroDecision,
} from "../../academy/table-bridge.js";
import { TrainerEnableChip, TrainerPanel } from "./TrainerPanel.js";
import { TrainerPort } from "./trainer-port.js";

const STREET_LABEL: Record<TableStreet, string> = {
  preflop: "Префлоп",
  flop: "Флоп",
  turn: "Тёрн",
  river: "Ривер",
};

const SPEEDS: { id: AnimationSpeed; label: string }[] = [
  { id: "slow", label: "Медленно" },
  { id: "normal", label: "Обычно" },
  { id: "fast", label: "Быстро" },
  { id: "instant", label: "Мгновенно" },
];

const SUIT_SYMBOL = { s: "♠", h: "♥", d: "♦", c: "♣" } as const;

function limitsOf(engine: EngineFace): SizeLimits | null {
  if (!engine.sizing) return null;
  return {
    kind: engine.sizing.kind,
    minTo: engine.sizing.minTo,
    maxTo: engine.sizing.maxTo,
    toCall: engine.toCall,
    streetBet: engine.streetBet,
  };
}

function CardFace({ card, large }: { card: Card; large?: boolean }) {
  const label = formatCard(card);
  return (
    <span
      className={`card-face suit-${card.suit}${large ? " card-face-lg" : ""}`}
      aria-label={label}
      title={label}
    >
      <span className="card-corner">
        <span className="card-rank">{RANK_LABEL[card.rank]}</span>
        <span className="card-suit">{SUIT_SYMBOL[card.suit]}</span>
      </span>
    </span>
  );
}

function ChipPile({ amount }: { amount: number }) {
  if (amount <= 0) return null;
  const n = Math.min(5, Math.max(1, Math.ceil(amount / 20)));
  return (
    <span className="pt-chips" title={`${amount}`}>
      <span className="pt-chip-stack" aria-hidden="true">
        {Array.from({ length: n }, (_, index) => (
          <span key={index} className={`pt-chip pt-chip-${index % 4}`} />
        ))}
      </span>
      <span className="pt-chip-amount">{amount}</span>
    </span>
  );
}

function HoleCards({ cards, large }: { cards: SeatCards; large?: boolean }) {
  if (cards.kind === "back") {
    return (
      <span className={`pt-hole${large ? " pt-hole-hero" : ""}`}>
        <span className={`card-back${large ? " card-back-lg" : ""}`} role="img" aria-label="закрытая карта" />
        <span className={`card-back${large ? " card-back-lg" : ""}`} role="img" aria-label="закрытая карта" />
      </span>
    );
  }
  return (
    <span className="pt-hole pt-hole-open">
      {cards.cards.map((card) => (
        <CardFace key={cardKey(card)} card={card} large />
      ))}
    </span>
  );
}

function seatZone(left: number, top: number): "n" | "s" | "e" | "w" {
  if (left <= 28) return "w";
  if (left >= 72) return "e";
  if (top >= 62) return "s";
  if (top <= 38) return "n";
  if (left >= 55) return "e";
  return "w";
}

function HuSeat({
  seat,
  left,
  top,
  isHero,
  isWinner,
}: {
  seat: SeatPicture;
  left: number;
  top: number;
  isHero: boolean;
  isWinner: boolean;
}) {
  const zone = seatZone(left, top);
  const name = seatName(seat.seat);
  const handNameRu = seat.cards.kind === "open" ? seat.cards.nameRu : null;
  const classes = [
    "pt-seat",
    `pt-zone-${zone}`,
    isHero ? "pt-seat-hero seat-hero" : "seat-opponent",
    seat.acting ? "acting" : "",
    seat.folded ? "pt-folded" : "",
    seat.allIn ? "pt-allin" : "",
    isWinner ? "pt-winner" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      className={classes}
      style={{ left: `${left}%`, top: `${top}%` }}
      data-seat={seat.seat}
      data-winner={isWinner ? "1" : "0"}
      aria-label={isHero ? "Герой" : "Соперник"}
    >
      <div className="pt-identity-block">
        <div className="pt-who">
          <div
            className={`pt-avatar${seat.acting ? " pt-avatar-turn" : ""}${isWinner ? " pt-avatar-win" : ""}`}
            aria-hidden="true"
          >
            {name.slice(-1)}
          </div>
          <div className="pt-info">
            <span className="pt-seat-name">{name}</span>
            <span className="pt-seat-stack">Стек {seat.stack}</span>
          </div>
          <div className="pt-pucks" aria-hidden="true">
            {seat.isButton ? <span className="pt-puck pt-btn">D</span> : null}
            {seat.isSmallBlind ? <span className="pt-puck pt-sb">SB</span> : null}
            {seat.isBigBlind ? <span className="pt-puck pt-bb">BB</span> : null}
          </div>
        </div>
        <div className="pt-cards-stack">
          <HoleCards cards={seat.cards} large={isHero} />
          {handNameRu ? <p className="pt-hand-name">{handNameRu}</p> : null}
        </div>
      </div>
      <div className="pt-seat-bet" data-action-slot>
        {seat.streetBet > 0 ? <ChipPile amount={seat.streetBet} /> : null}
        {isWinner ? <span className="pt-action-tag pt-win-tag">Выиграл</span> : null}
        {!isWinner && seat.folded ? <span className="pt-action-tag">Фолд</span> : null}
        {!isWinner && !seat.folded && seat.allIn ? <span className="pt-action-tag">Олл-ин</span> : null}
      </div>
    </section>
  );
}

function Sizing({
  limits,
  visiblePot,
  onSend,
}: {
  limits: SizeLimits;
  visiblePot: number;
  onSend: (to: number) => void;
}) {
  const bounds = chipBounds(limits);
  const [raw, setRaw] = useState(bounds ? String(bounds.min) : "");

  if (!bounds) return null;
  const potForPreset = visiblePot;
  const chips = Number(raw);
  const whole = raw.trim() !== "" && Number.isInteger(chips);
  const draftTo = limits.streetBet + chips;
  const draftLegal = whole && isLegalSize(limits, draftTo, chips);
  const raiseText =
    limits.toCall > 0 && whole && chips >= limits.toCall ? `, рейз ${chips - limits.toCall}` : "";

  return (
    <div className="sizing pt-sizing hu-sizing">
      <div className="pt-size-presets">
        {PRESET_PERCENTS.map((preset) => {
          const quote = quotePreset(preset.percent, potForPreset, limits);
          const name =
            limits.toCall > 0
              ? `${preset.label}: ${quote.chips} фишек, рейз ${quote.raisePortion}`
              : `${preset.label}: ${quote.chips} фишек`;
          return (
            <button
              key={preset.percent}
              type="button"
              disabled={!quote.legal}
              aria-label={name}
              onClick={() => {
                if (quote.legal) onSend(quote.to);
              }}
            >
              {name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onSend(limits.maxTo)}
        >
          {limits.toCall > 0
            ? `Олл-ин: ${limits.maxTo - limits.streetBet} фишек, рейз ${limits.maxTo - limits.streetBet - limits.toCall}`
            : `Олл-ин: ${limits.maxTo - limits.streetBet} фишек`}
        </button>
      </div>
      <form
        className="size-form hu-size-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (draftLegal) onSend(draftTo);
        }}
      >
        <label className="pt-size-to hu-size-range-label">
          Размер ставки
          <input
            className="pt-size-range"
            type="range"
            min={bounds.min}
            max={bounds.max}
            step={1}
            value={whole ? Math.min(bounds.max, Math.max(bounds.min, chips)) : bounds.min}
            aria-label="Ползунок размера ставки"
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
        <label className="pt-size-to">
          Фишек сейчас
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={raw}
            aria-label="Точная сумма"
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
        <p className="size-readout">
          {whole && chips > 0
            ? `Всего ${chips} фишек${raiseText}${draftLegal ? "" : ". Не отправляется"}`
            : "Нужна целая сумма фишек"}
        </p>
        <button type="submit" disabled={!draftLegal}>
          {limits.kind === "bet" ? `Ставка ${whole ? chips : ""}` : `Рейз ${whole ? chips : ""}`}
        </button>
      </form>
    </div>
  );
}

export function TableScreen({ random }: { random?: RandomSource }) {
  const tableRef = useRef<HeadsUpTable | null>(null);
  if (tableRef.current === null) tableRef.current = new HeadsUpTable(random);
  const table = tableRef.current;
  const trainerRef = useRef<TrainerPort | null>(null);
  if (trainerRef.current === null) trainerRef.current = new TrainerPort();
  const trainer = trainerRef.current;
  const [speed, setSpeed] = useState<AnimationSpeed>("normal");
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const [trainerTick, setTrainerTick] = useState(0);
  const [academyNote, setAcademyNote] = useState<string | null>(null);
  void tick;
  void trainerTick;
  const snap = table.snapshot();
  const limits = snap.engine.actor === snap.viewedSeat ? limitsOf(snap.engine) : null;
  const trainerObs = table.observationForTrainer();
  const trainerView = trainer.build({
    observation: trainerObs,
    isHeroToAct: snap.engine.phase === "betting" && snap.engine.actor === snap.viewedSeat,
    handKey: table.handKey(),
    logLength: trainerObs.actions.length,
    withholdRecommendation: true,
    withholdKind: "library",
  });
  const trainerSettings = trainer.settings();

  function bumpTrainer() {
    setTrainerTick((value) => value + 1);
  }

  function heroAct(
    action: import("../../strategy/types.js").HeroActionTaken,
    run: () => void,
  ) {
    const obs = table.observationForTrainer();
    const handKey = table.handKey();
    trainer.captureHeroDecisionPoint(obs, handKey);
    void recordTableHeroDecision(
      {
        observation: obs,
        heroAction: action,
        handKey,
        seatCount: 2,
      },
      { format: "hu-cash" },
    )
        .then((result) => {
          if (result.recorded && result.note) setAcademyNote(result.note);
          else if (result.recorded) setAcademyNote(null);
        })
      .catch(() => {
        setAcademyNote(ACADEMY_DECISION_NOT_SAVED_RU);
      });
    run();
    refresh(true);
    bumpTrainer();
  }

  useEffect(() => {
    if (paused || speed === "instant" || !table.behind()) return;
    const id = window.setTimeout(() => {
      table.step();
      setTick((value) => value + 1);
    }, ANIMATION_MS[speed]);
    return () => window.clearTimeout(id);
  }, [paused, speed, tick, table]);

  function refresh(afterAction: boolean) {
    if (afterAction && speed === "instant" && !paused) table.catchUp();
    setTick((value) => value + 1);
  }

  function chooseSpeed(next: AnimationSpeed) {
    setSpeed(next);
    if (next === "instant" && !paused) table.catchUp();
    setTick((value) => value + 1);
  }

  function togglePause() {
    setPaused((value) => {
      const next = !value;
      if (!next && speed === "instant") table.catchUp();
      return next;
    });
    setTick((value) => value + 1);
  }

  const actorTurn = snap.engine.phase === "betting" && snap.engine.actor === snap.viewedSeat;
  const anchors = seatAnchors(2);
  const around = [snap.picture.hero, snap.picture.opponent];
  const winners = new Set(snap.result?.winners ?? []);
  const showWin = snap.result !== null;

  return (
    <article className="table-screen bot-table hu-table">
      <header className="tool-head">
        <h1>Стол</h1>
        <p>Одна раздача на двоих. Оба места ведёт один человек. Следующая сдача не начинается.</p>
      </header>
      <div
        data-testid="sync"
        data-engine-frame={snap.engineFrame}
        data-shown-frame={snap.shownFrame}
        data-engine-phase={snap.engine.phase}
        data-engine-street={snap.engine.street}
        data-engine-actor={snap.engine.actor ?? ""}
        data-stack0={snap.engine.stacks[0]}
        data-stack1={snap.engine.stacks[1]}
        data-engine-pot={snap.engine.visiblePot}
        data-behind={snap.behind ? "yes" : "no"}
      />

      <div className="pt-table-toolbar hu-toolbar">
        <p className="pt-status-line">
          {STREET_LABEL[snap.picture.street]}
          {" · "}
          банк {snap.picture.visiblePot}
          {snap.behind ? " · картинка догоняет" : ""}
        </p>
        <div className="seat-switch" role="group" aria-label="Какое место видно снизу">
          {[0, 1].map((seat) => (
            <button
              key={seat}
              type="button"
              aria-pressed={snap.viewedSeat === seat}
              onClick={() => {
                table.viewSeat(seat);
                refresh(false);
                bumpTrainer();
              }}
            >
              {seatName(seat)}
            </button>
          ))}
        </div>
        {!trainerSettings.enabled ? <TrainerEnableChip onEnable={() => { trainer.setEnabled(true); bumpTrainer(); }} /> : null}
      </div>

      <div className="pt-stage pt-stage-with-trainer">
        <div className="pt-table-wrap">
          <div className="pt-rail">
            <div className="pt-felt" data-testid="hu-felt">
              <div className="pt-center">
                <div className="pt-board board">
                  {snap.picture.board.length === 0 ? (
                    <span className="pt-board-empty">Префлоп</span>
                  ) : null}
                  {snap.picture.board.map((card) => (
                    <CardFace key={cardKey(card)} card={card} large />
                  ))}
                </div>
                <div className="pt-pot">
                  {!showWin && snap.picture.visiblePot > 0 ? (
                    <ChipPile amount={snap.picture.visiblePot} />
                  ) : null}
                  {!showWin ? (
                    <p className="pt-pot-label">Банк {snap.picture.visiblePot}</p>
                  ) : null}
                </div>
              </div>

              <div className="pt-orbit" aria-label="Места">
                {around.map((seat, index) => {
                  const anchor = anchors[index]!;
                  return (
                    <HuSeat
                      key={seat.seat}
                      seat={seat}
                      isHero={index === 0}
                      isWinner={showWin && winners.has(seat.seat)}
                      left={anchor.left}
                      top={anchor.top}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
        <TrainerPanel
          view={trainerView}
          settings={trainerSettings}
          onEnabled={(enabled) => {
            trainer.setEnabled(enabled);
            bumpTrainer();
          }}
          onCollapsed={(collapsed) => {
            trainer.setCollapsed(collapsed);
            bumpTrainer();
          }}
          onMode={(mode) => {
            trainer.setMode(mode);
            bumpTrainer();
          }}
          onLevel={(level) => {
            trainer.setLevel(level);
            bumpTrainer();
          }}
        />
      </div>

      {snap.result ? (
        <section className="result pt-pots-panel" aria-live="polite">
          <h2>Итог раздачи</h2>
          <p>Победитель: {snap.result.winners.map(seatName).join(", ")}</p>
          <p>Основной банк: {snap.result.mainAmount}</p>
          <ul>
            {snap.result.shares.map((share) => (
              <li key={share.seat}>
                Выплата {seatName(share.seat)}: {share.amount}
              </li>
            ))}
          </ul>
          {snap.result.sideAmounts.map((amount, index) => (
            <p key={amount + index}>Побочный банк: {amount}</p>
          ))}
          {snap.result.phase === "uncontested" ? <p>Без вскрытия</p> : null}
        </section>
      ) : null}

      {academyNote ? (
        <p className="hint" role="status" data-testid="academy-save-note">
          {academyNote}
        </p>
      ) : null}
      <div className="pt-controls">
        {snap.engine.phase === "betting" && !actorTurn ? (
          <p className="hint pt-wait">
            Сейчас ход {snap.engine.actor === null ? "не назначен" : seatName(snap.engine.actor)}.
            Переключите место, чтобы ходить.
          </p>
        ) : null}
        {actorTurn ? (
          <div className="pt-action-bar">
            <div className="pt-basic-actions">
              {snap.engine.canFold ? (
                <button
                  type="button"
                  onClick={() =>
                    heroAct(
                      { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
                      () => table.actSimple("fold"),
                    )
                  }
                >
                  Фолд
                </button>
              ) : null}
              {snap.engine.canCheck ? (
                <button
                  type="button"
                  onClick={() =>
                    heroAct(
                      { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
                      () => table.actSimple("check"),
                    )
                  }
                >
                  Чек
                </button>
              ) : null}
              {snap.engine.callAmount !== null ? (
                <button
                  type="button"
                  onClick={() =>
                    heroAct(
                      {
                        type: "call",
                        toChips: null,
                        amountAdded: snap.engine.callAmount,
                        unit: "chips",
                        allIn: false,
                      },
                      () => table.actSimple("call"),
                    )
                  }
                >
                  Колл {snap.engine.callAmount}
                </button>
              ) : null}
            </div>
            {limits ? (
              <Sizing
                key={`${snap.engine.frame}:${snap.viewedSeat}`}
                limits={limits}
                visiblePot={snap.engine.visiblePot}
                onSend={(to) =>
                  heroAct(
                    {
                      type: limits.kind === "bet" ? "bet" : "raise",
                      toChips: to,
                      amountAdded: null,
                      unit: "chips",
                      allIn: false,
                    },
                    () => table.actSized(to),
                  )
                }
              />
            ) : null}
          </div>
        ) : null}
      </div>

      <fieldset className="speed">
        <legend>Скорость анимации</legend>
        {SPEEDS.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name="table-speed"
              value={item.id}
              checked={speed === item.id}
              onChange={() => chooseSpeed(item.id)}
            />
            {item.label}
          </label>
        ))}
      </fieldset>
      <button type="button" aria-pressed={paused} onClick={togglePause}>
        {paused ? "Продолжить" : "Пауза"}
      </button>
    </article>
  );
}
