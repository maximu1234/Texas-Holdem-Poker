import { useMemo, useState } from "react";
import type { Card } from "../../domain/card.js";
import { cardKey } from "../../domain/card.js";
import { seededRandomSource } from "../../domain/random.js";
import { formatCard } from "../format.js";
import {
  ALL_ARCHETYPES,
  ARCHETYPE_LABEL_RU,
  buildManualSeats,
  defaultBotArchetypes,
  DIFFICULTY_LABEL_RU,
  presetById,
  TABLE_PRESETS,
  type ArchetypeId,
  type Difficulty,
  type TablePresetId,
} from "./bot-presets.js";
import { BotSession, createSeededDeckFactory, type BotSeatView, type BotSessionSnapshot } from "./bot-session.js";
import { chipBounds, isLegalSize, PRESET_PERCENTS, quotePreset, type SizeLimits } from "./presets.js";

const STREET_LABEL = {
  preflop: "Префлоп",
  flop: "Флоп",
  turn: "Тёрн",
  river: "Ривер",
} as const;

type SetupMode = "preset" | "manual";

function CardFace({ card }: { card: Card }) {
  return <span className={`card-face suit-${card.suit}`}>{formatCard(card)}</span>;
}

function Hole({ seat }: { seat: BotSeatView }) {
  if (!seat.inHand && seat.stack === 0) {
    return <span className="hole muted">вне сдачи</span>;
  }
  if (seat.holeCards) {
    return (
      <span className="hole">
        {seat.holeCards.map((card) => (
          <CardFace key={cardKey(card)} card={card} />
        ))}
        {seat.handNameRu ? <span className="hand-name">{seat.handNameRu}</span> : null}
      </span>
    );
  }
  if (!seat.inHand) return <span className="hole muted">ожидает</span>;
  return (
    <span className="hole">
      <span className="card-back" role="img" aria-label="закрытая карта" />
      <span className="card-back" role="img" aria-label="закрытая карта" />
    </span>
  );
}

function limitsFromSnap(snap: BotSessionSnapshot): SizeLimits | null {
  const sized = snap.legalActions.find((action) => action.type === "bet" || action.type === "raise");
  if (!sized || (sized.type !== "bet" && sized.type !== "raise")) return null;
  const hero = snap.seats.find((seat) => seat.id === snap.heroStableId);
  if (!hero) return null;
  return {
    kind: sized.type,
    minTo: sized.minTo,
    maxTo: sized.maxTo,
    toCall: snap.toCall,
    streetBet: hero.streetBet,
  };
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
  const to = Number(raw);
  const chips = Number.isInteger(to) ? to - limits.streetBet : 0;
  const legal = Number.isInteger(to) && isLegalSize(limits, to, chips);
  return (
    <div className="sizing">
      <label>
        До
        <input value={raw} onChange={(event) => setRaw(event.target.value)} inputMode="numeric" />
      </label>
      <input
        type="range"
        min={bounds.min}
        max={bounds.max}
        value={Number.isInteger(to) ? Math.min(bounds.max, Math.max(bounds.min, to)) : bounds.min}
        onChange={(event) => setRaw(event.target.value)}
      />
      <div className="row-actions">
        {PRESET_PERCENTS.map((item) => {
          const quote = quotePreset(item.percent, visiblePot, limits);
          return (
            <button key={item.percent} type="button" disabled={!quote.legal} onClick={() => onSend(quote.to)}>
              {item.label}
            </button>
          );
        })}
        <button type="button" onClick={() => onSend(limits.maxTo)}>
          Олл-ин
        </button>
        <button type="button" disabled={!legal} onClick={() => onSend(to)}>
          Ставка
        </button>
      </div>
    </div>
  );
}

function orderedSeats(snap: BotSessionSnapshot): BotSeatView[] {
  const heroIndex = snap.seats.findIndex((seat) => seat.id === snap.heroStableId);
  if (heroIndex < 0) return snap.seats;
  return [...snap.seats.slice(heroIndex + 1), ...snap.seats.slice(0, heroIndex + 1)];
}

function setupLocked(snap: BotSessionSnapshot | null): boolean {
  return snap !== null && snap.status === "hand";
}

export function BotTableScreen() {
  const [mode, setMode] = useState<SetupMode>("preset");
  const [presetId, setPresetId] = useState<TablePresetId>("teaching");
  const [seatCount, setSeatCount] = useState(6);
  const [difficulty, setDifficulty] = useState<Difficulty>("teaching");
  const [botArchetypes, setBotArchetypes] = useState<ArchetypeId[]>(() => defaultBotArchetypes(5));
  const [session, setSession] = useState<BotSession | null>(null);
  const [tick, setTick] = useState(0);

  const snap = useMemo(() => {
    void tick;
    return session?.snapshot() ?? null;
  }, [session, tick]);

  function refresh() {
    setTick((value) => value + 1);
  }

  function setSeatCountSafe(count: number) {
    const next = Math.min(10, Math.max(2, count));
    setSeatCount(next);
    setBotArchetypes((prev) => {
      const bots = next - 1;
      if (prev.length === bots) return prev;
      if (prev.length < bots) return [...prev, ...defaultBotArchetypes(bots).slice(prev.length)];
      return prev.slice(0, bots);
    });
  }

  function start() {
    const createDeckRandom = createSeededDeckFactory(11);
    const decisionRandom = seededRandomSource(17);
    if (mode === "preset") {
      const preset = presetById(presetId);
      setSession(
        new BotSession({
          seats: preset.seats,
          difficulty: preset.difficulty,
          buttonId: preset.buttonId,
          createDeckRandom,
          decisionRandom,
        }),
      );
    } else {
      setSession(
        new BotSession({
          seats: buildManualSeats(seatCount, botArchetypes),
          difficulty,
          buttonId: 0,
          createDeckRandom,
          decisionRandom,
        }),
      );
    }
    setTick((value) => value + 1);
  }

  const locked = setupLocked(snap);
  const limits = snap ? limitsFromSnap(snap) : null;
  const seats = snap ? orderedSeats(snap) : [];
  const opponents = seats.filter((seat) => seat.id !== snap?.heroStableId);
  const hero = snap?.seats.find((seat) => seat.id === snap.heroStableId) ?? null;

  return (
    <article className="table-screen bot-table">
      <header className="tool-head">
        <h1>Стол с ботами</h1>
        <p>Несколько раздач, архетипы и одна сложность. Ручной стол остаётся по ссылке «Стол».</p>
      </header>
      <div className="bot-setup">
        <fieldset className="bot-mode" disabled={locked}>
          <legend>Состав</legend>
          <label>
            <input
              type="radio"
              name="bot-setup-mode"
              checked={mode === "preset"}
              onChange={() => setMode("preset")}
            />
            Пресет
          </label>
          <label>
            <input
              type="radio"
              name="bot-setup-mode"
              checked={mode === "manual"}
              onChange={() => setMode("manual")}
            />
            Вручную
          </label>
        </fieldset>
        {mode === "preset" ? (
          <label>
            Пресет
            <select
              value={presetId}
              onChange={(event) => setPresetId(event.target.value as TablePresetId)}
              disabled={locked}
            >
              {TABLE_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              Участников
              <select
                value={seatCount}
                onChange={(event) => setSeatCountSafe(Number(event.target.value))}
                disabled={locked}
                aria-label="Число участников"
              >
                {Array.from({ length: 9 }, (_, index) => index + 2).map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Сложность
              <select
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value as Difficulty)}
                disabled={locked}
                aria-label="Сложность"
              >
                {(Object.keys(DIFFICULTY_LABEL_RU) as Difficulty[]).map((level) => (
                  <option key={level} value={level}>
                    {DIFFICULTY_LABEL_RU[level]}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <button type="button" onClick={start}>
          {session ? "Новая сессия" : "Начать"}
        </button>
      </div>
      {mode === "manual" ? (
        <div className="bot-manual-seats" data-testid="bot-manual-seats">
          <p className="hint">Место 1 — герой. Остальным назначьте архетип.</p>
          {botArchetypes.map((archetype, index) => (
            <label key={index}>
              Место {index + 2}
              <select
                value={archetype}
                onChange={(event) => {
                  const next = event.target.value as ArchetypeId;
                  setBotArchetypes((prev) => prev.map((item, at) => (at === index ? next : item)));
                }}
                disabled={locked}
                aria-label={`Архетип места ${index + 2}`}
              >
                {ALL_ARCHETYPES.map((id) => (
                  <option key={id} value={id}>
                    {ARCHETYPE_LABEL_RU[id]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
      {!snap ? <p className="hint">Выберите пресет или ручную посадку и начните сессию.</p> : null}
      {snap ? (
        <>
          <div
            data-testid="bot-sync"
            data-status={snap.status}
            data-end={snap.endReason ?? ""}
            data-deal={snap.dealSerial}
            data-phase={snap.phase ?? ""}
            data-street={snap.street ?? ""}
            data-actor={snap.actorStableId ?? ""}
            data-hero={snap.heroStableId}
            data-log={snap.logLength}
            data-difficulty={snap.difficulty}
            data-seats={snap.seats.length}
          />
          <p className="hint">
            Сложность: {DIFFICULTY_LABEL_RU[snap.difficulty]}
            {snap.status === "error" && snap.errorMessage ? ` · ошибка: ${snap.errorMessage}` : ""}
            {snap.endReason ? ` · конец: ${snap.endReason}` : ""}
          </p>
          <div className="felt-rim">
            <div className="felt bot-felt">
              <div className="bot-opponents" aria-label="Соперники">
                {opponents.map((seat) => (
                  <section key={seat.id} className={`seat seat-opponent ${seat.acting ? "acting" : ""}`}>
                    <p className="seat-name">
                      <strong>Место {seat.id + 1}</strong>
                      <span>
                        {[
                          seat.archetypeLabel,
                          seat.isButton ? "баттон" : null,
                          seat.isSmallBlind ? "МБ" : null,
                          seat.isBigBlind ? "ББ" : null,
                          seat.acting ? "ход" : null,
                          seat.folded ? "фолд" : null,
                          !seat.inHand && seat.stack === 0 ? "выбыл" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "ждёт"}
                      </span>
                    </p>
                    <Hole seat={seat} />
                    <p className="seat-chips">
                      Стек {seat.stack}
                      {seat.streetBet > 0 ? ` · ставка ${seat.streetBet}` : ""}
                    </p>
                  </section>
                ))}
              </div>
              <div className="board-row">
                <p>
                  {snap.street ? STREET_LABEL[snap.street] : "—"} · банк {snap.visiblePot}
                </p>
                <div className="board">
                  {snap.board.length === 0 ? <span>Карт на столе нет</span> : null}
                  {snap.board.map((card) => (
                    <CardFace key={cardKey(card)} card={card} />
                  ))}
                </div>
              </div>
              {hero ? (
                <section className={`seat seat-hero ${hero.acting ? "acting" : ""}`} aria-label="Герой">
                  <p className="seat-name">
                    <strong>Герой · место {hero.id + 1}</strong>
                    <span>
                      {[
                        hero.isButton ? "баттон" : null,
                        hero.isSmallBlind ? "МБ" : null,
                        hero.isBigBlind ? "ББ" : null,
                        hero.acting ? "ход" : null,
                        hero.folded ? "фолд" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "ждёт"}
                    </span>
                  </p>
                  <Hole seat={hero} />
                  <p className="seat-chips">
                    Стек {hero.stack}
                    {hero.streetBet > 0 ? ` · ставка ${hero.streetBet}` : ""}
                  </p>
                </section>
              ) : null}
            </div>
          </div>
          {snap.pots.length > 0 ? (
            <section className="result" aria-live="polite" data-testid="bot-pots">
              <h2>Банки</h2>
              {snap.pots.map((pot, index) => (
                <div key={`${pot.amount}-${index}`}>
                  <p>
                    {index === 0 ? "Основной" : `Побочный ${index}`} банк: {pot.amount}
                  </p>
                  <p>Право: {pot.eligible.map((id) => `место ${id + 1}`).join(", ")}</p>
                  <p>Победители: {pot.winners.map((id) => `место ${id + 1}`).join(", ") || "—"}</p>
                  <ul>
                    {pot.shares.map((share) => (
                      <li key={share.seat}>
                        Выплата место {share.seat + 1}: {share.amount}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {snap.phase === "uncontested" ? <p>Без вскрытия</p> : null}
            </section>
          ) : null}
          {snap.isHeroToAct ? (
            <div className="row-actions">
              {snap.legalActions.some((action) => action.type === "fold") ? (
                <button
                  type="button"
                  onClick={() => {
                    session?.actHero({ type: "fold" });
                    refresh();
                  }}
                >
                  Фолд
                </button>
              ) : null}
              {snap.legalActions.some((action) => action.type === "check") ? (
                <button
                  type="button"
                  onClick={() => {
                    session?.actHero({ type: "check" });
                    refresh();
                  }}
                >
                  Чек
                </button>
              ) : null}
              {snap.legalActions.map((action) =>
                action.type === "call" ? (
                  <button
                    key="call"
                    type="button"
                    onClick={() => {
                      session?.actHero({ type: "call" });
                      refresh();
                    }}
                  >
                    Колл {action.amount}
                  </button>
                ) : null,
              )}
            </div>
          ) : null}
          {snap.isHeroToAct && limits ? (
            <Sizing
              key={`${snap.dealSerial}:${snap.logLength}`}
              limits={limits}
              visiblePot={snap.visiblePot}
              onSend={(to) => {
                session?.actHeroSized(to);
                refresh();
              }}
            />
          ) : null}
          {snap.canNextDeal ? (
            <button
              type="button"
              onClick={() => {
                session?.nextHand();
                refresh();
              }}
            >
              Следующая раздача
            </button>
          ) : null}
          {snap.status === "ended" ? (
            <p className="hint">Сессия завершена{snap.endReason ? `: ${snap.endReason}` : ""}.</p>
          ) : null}
        </>
      ) : null}
    </article>
  );
}
