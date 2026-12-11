import { useEffect, useRef, useState } from "react";
import type { Card } from "../../domain/card.js";
import { cardKey } from "../../domain/card.js";
import type { RandomSource } from "../../domain/random.js";
import { formatCard } from "../format.js";
import {
  seatName,
  type EngineFace,
  type SeatCards,
  type SeatPicture,
  type TableStreet,
} from "./model.js";
import { chipBounds, isLegalSize, PRESET_PERCENTS, quotePreset, type SizeLimits } from "./presets.js";
import { ANIMATION_MS, HeadsUpTable, type AnimationSpeed } from "./session.js";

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

function Cards({ cards }: { cards: SeatCards }) {
  if (cards.kind === "back") {
    return (
      <span className="hole">
        <span className="card-back" role="img" aria-label="закрытая карта" />
        <span className="card-back" role="img" aria-label="закрытая карта" />
      </span>
    );
  }
  return (
    <span className="hole">
      {cards.cards.map((card) => (
        <CardFace key={cardKey(card)} card={card} />
      ))}
      {cards.nameRu ? <span className="hand-name">{cards.nameRu}</span> : null}
    </span>
  );
}

function CardFace({ card }: { card: Card }) {
  return <span className={`card-face suit-${card.suit}`}>{formatCard(card)}</span>;
}

function SeatBlock({ seat, place }: { seat: SeatPicture; place: "hero" | "opponent" }) {
  const marks = [
    seat.isButton ? "баттон" : null,
    seat.isSmallBlind ? "малый блайнд" : null,
    seat.isBigBlind ? "большой блайнд" : null,
    seat.acting ? "ход" : null,
    seat.folded ? "фолд" : null,
    seat.stack === 0 ? "олл-ин" : null,
  ].filter((mark): mark is string => mark !== null);
  return (
    <section className={`seat seat-${place}`} aria-label={place === "hero" ? "Герой" : "Соперник"}>
      <p className="seat-name">
        <strong>{seatName(seat.seat)}</strong>
        <span>{marks.join(" · ") || "ждёт"}</span>
      </p>
      <Cards cards={seat.cards} />
      <p className="seat-chips">
        Стек {seat.stack}
        {seat.streetBet > 0 ? ` · ставка ${seat.streetBet}` : ""}
      </p>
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
    <div className="sizing">
      <div className="row-actions">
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
      </div>
      <form
        className="size-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (draftLegal) onSend(draftTo);
        }}
      >
        <label>
          Размер ставки
          <input
            type="range"
            min={bounds.min}
            max={bounds.max}
            step={1}
            value={whole ? Math.min(bounds.max, Math.max(bounds.min, chips)) : bounds.min}
            aria-label="Ползунок размера ставки"
            onChange={(event) => setRaw(event.target.value)}
          />
        </label>
        <label>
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
      <button
        type="button"
        onClick={() => onSend(limits.maxTo)}
      >
        {limits.toCall > 0
          ? `Олл-ин: ${limits.maxTo - limits.streetBet} фишек, рейз ${limits.maxTo - limits.streetBet - limits.toCall}`
          : `Олл-ин: ${limits.maxTo - limits.streetBet} фишек`}
      </button>
    </div>
  );
}

export function TableScreen({ random }: { random?: RandomSource }) {
  const tableRef = useRef<HeadsUpTable | null>(null);
  if (tableRef.current === null) tableRef.current = new HeadsUpTable(random);
  const table = tableRef.current;
  const [speed, setSpeed] = useState<AnimationSpeed>("normal");
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const snap = table.snapshot();
  const limits = snap.engine.actor === snap.viewedSeat ? limitsOf(snap.engine) : null;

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

  return (
    <article className="table-screen">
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
      <div className="seat-switch" role="group" aria-label="Какое место видно снизу">
        {[0, 1].map((seat) => (
          <button
            key={seat}
            type="button"
            aria-pressed={snap.viewedSeat === seat}
            onClick={() => {
              table.viewSeat(seat);
              refresh(false);
            }}
          >
            {seatName(seat)}
          </button>
        ))}
      </div>
      <div className="felt-rim">
        <div className="felt">
          <SeatBlock seat={snap.picture.opponent} place="opponent" />
          <div className="board-row">
            <p>
              {STREET_LABEL[snap.picture.street]} · банк {snap.picture.visiblePot}
            </p>
            <div className="board">
              {snap.picture.board.length === 0 ? <span>Карт на столе нет</span> : null}
              {snap.picture.board.map((card) => (
                <CardFace key={cardKey(card)} card={card} />
              ))}
            </div>
            {snap.behind ? <p className="lag">Картинка догоняет раздачу</p> : null}
          </div>
          <SeatBlock seat={snap.picture.hero} place="hero" />
        </div>
      </div>
      {snap.result ? (
        <section className="result" aria-live="polite">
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
      {snap.engine.phase === "betting" && !actorTurn ? (
        <p className="hint">
          Сейчас ход {snap.engine.actor === null ? "не назначен" : seatName(snap.engine.actor)}. Переключите место, чтобы ходить.
        </p>
      ) : null}
      {actorTurn ? (
        <div className="row-actions">
          {snap.engine.canFold ? (
            <button type="button" onClick={() => { table.actSimple("fold"); refresh(true); }}>
              Фолд
            </button>
          ) : null}
          {snap.engine.canCheck ? (
            <button type="button" onClick={() => { table.actSimple("check"); refresh(true); }}>
              Чек
            </button>
          ) : null}
          {snap.engine.callAmount !== null ? (
            <button type="button" onClick={() => { table.actSimple("call"); refresh(true); }}>
              Колл {snap.engine.callAmount}
            </button>
          ) : null}
        </div>
      ) : null}
      {actorTurn && limits ? (
        <Sizing
          key={`${snap.engine.frame}:${snap.viewedSeat}`}
          limits={limits}
          visiblePot={snap.engine.visiblePot}
          onSend={(to) => {
            table.actSized(to);
            refresh(true);
          }}
        />
      ) : null}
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
