import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Card } from "../../domain/card.js";
import { cardKey } from "../../domain/card.js";
import { formatCard, RANK_LABEL } from "../format.js";

const SUIT_SYMBOL = { s: "♠", h: "♥", d: "♦", c: "♣" } as const;
import {
  ALL_ARCHETYPES,
  ARCHETYPE_LABEL_RU,
  buildManualSeats,
  defaultBotArchetypes,
  DIFFICULTY_LABEL_RU,
  BOT_BIG_BLIND,
  BOT_SMALL_BLIND,
  BOT_STACK,
  presetById,
  TABLE_PRESETS,
  type ArchetypeId,
  type Difficulty,
  type TablePresetId,
} from "./bot-presets.js";
import { seatAnchors } from "./bot-table-layout.js";
import type { RandomSource } from "../../domain/random.js";
import {
  BotSession,
  createCryptoDeckFactory,
  type BotSeatView,
  type BotSessionConfig,
  type BotSessionSnapshot,
  type SeatRecord,
} from "./bot-session.js";
import { chipBounds, isLegalSize, PRESET_PERCENTS, quotePreset, type SizeLimits } from "./presets.js";
import {
  playSoundsForSnapshotDiff,
  setTableSoundsMuted,
  tableSoundsMuted,
  unlockTableSounds,
} from "./table-sounds.js";
import { STUDY_DEAL_ID, STUDY_DEAL_TITLE, studyDeck } from "../../academy/study-deal.js";
import {
  ACADEMY_DECISION_NOT_SAVED_RU,
  recordTableHeroDecision,
  review6maxTableDecision,
  type TableChartReview,
} from "../../academy/table-bridge.js";
import { TrainerEnableChip, TrainerPanel } from "./TrainerPanel.js";
import { TrainerPort } from "./trainer-port.js";

/** Test-only deal and bot script. Production start() ignores this while it is null. */
export interface BotTableTestHook {
  createDeckRandom: () => RandomSource;
  decideFn: NonNullable<BotSessionConfig["decideFn"]>;
  seats: SeatRecord[];
  buttonId: number;
  botPauseMs?: number;
}

let botTableTestHook: BotTableTestHook | null = null;

export function setBotTableHooksForTests(hook: BotTableTestHook | null): void {
  botTableTestHook = hook;
}

/** Пауза перед ходом бота на экране — чтобы было видно, кто ходит. */
const BOT_THINK_MS = 1500;

const STREET_LABEL = {
  preflop: "Префлоп",
  flop: "Флоп",
  turn: "Тёрн",
  river: "Ривер",
} as const;

type SetupMode = "preset" | "manual";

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

function HoleCards({ seat, large }: { seat: BotSeatView; large?: boolean }) {
  if (!seat.inHand && seat.stack === 0) {
    return <span className="pt-hole muted">вне сдачи</span>;
  }
  if (seat.holeCards) {
    /* Открытые карты — крупные и внахлёст у всех (герой и боты). */
    return (
      <span className="pt-hole pt-hole-open">
        {seat.holeCards.map((card) => (
          <CardFace key={cardKey(card)} card={card} large />
        ))}
      </span>
    );
  }
  if (!seat.inHand) return <span className="pt-hole muted">—</span>;
  return (
    <span className={`pt-hole${large ? " pt-hole-hero" : ""}`}>
      <span className={`card-back${large ? " card-back-lg" : ""}`} role="img" aria-label="закрытая карта" />
      <span className={`card-back${large ? " card-back-lg" : ""}`} role="img" aria-label="закрытая карта" />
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

function formatBb(chips: number, bigBlind: number): string | null {
  if (!Number.isInteger(bigBlind) || bigBlind < 1 || !Number.isFinite(chips)) return null;
  const rounded = Math.round((chips / bigBlind) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ",");
  return `${text} бб`;
}

function seatDisplayName(seat: BotSeatView): string {
  if (seat.role === "hero") return "Герой";
  if (seat.archetypeLabel) return seat.archetypeLabel;
  return `Место ${seat.id + 1}`;
}

function seatInitial(seat: BotSeatView): string {
  const name = seatDisplayName(seat);
  return name.slice(0, 1).toUpperCase();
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
  bigBlind,
  onSend,
}: {
  limits: SizeLimits;
  visiblePot: number;
  bigBlind: number;
  onSend: (to: number) => void;
}) {
  const bounds = chipBounds(limits);
  const [raw, setRaw] = useState(bounds ? String(bounds.min) : "");
  if (!bounds) return null;
  const to = Number(raw);
  const chips = Number.isInteger(to) ? to - limits.streetBet : 0;
  const legal = Number.isInteger(to) && isLegalSize(limits, to, chips);
  return (
    <div className="sizing pt-sizing">
      <label className="pt-size-to">
        {limits.kind === "bet" ? "Бет до" : "Рейз до"}
        <input value={raw} onChange={(event) => setRaw(event.target.value)} inputMode="numeric" aria-label="Сумма рейза" />
        {legal && formatBb(to, bigBlind) ? <span className="hint">{formatBb(to, bigBlind)}</span> : null}
      </label>
      <input
        className="pt-size-range"
        type="range"
        min={bounds.min}
        max={bounds.max}
        value={Number.isInteger(to) ? Math.min(bounds.max, Math.max(bounds.min, to)) : bounds.min}
        onChange={(event) => setRaw(event.target.value)}
      />
      <div className="pt-size-presets">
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
          {limits.kind === "bet" ? "Бет" : "Рейз"} {legal ? to : ""}
        </button>
      </div>
    </div>
  );
}

/** Герой первым, остальные по часовой от него. */
function seatsClockwiseFromHero(snap: BotSessionSnapshot): BotSeatView[] {
  const heroIndex = snap.seats.findIndex((seat) => seat.id === snap.heroStableId);
  if (heroIndex < 0) return snap.seats;
  return [...snap.seats.slice(heroIndex), ...snap.seats.slice(0, heroIndex)];
}

function setupLocked(snap: BotSessionSnapshot | null): boolean {
  return snap !== null && snap.status === "hand";
}

/** Зона «лицом к центру»: фланги важнее верха/низа, иначе углы ломают ряд who→ставки. */
function seatZone(left: number, top: number): "n" | "s" | "e" | "w" {
  if (left <= 28) return "w";
  if (left >= 72) return "e";
  if (top >= 62) return "s";
  if (top <= 38) return "n";
  if (left >= 55) return "e";
  return "w";
}

function TableSeat({
  seat,
  left,
  top,
  isHero,
  isWinner,
  bigBlind,
}: {
  seat: BotSeatView;
  left: number;
  top: number;
  isHero: boolean;
  isWinner: boolean;
  bigBlind: number;
}) {
  const zone = seatZone(left, top);
  const classes = [
    "pt-seat",
    `pt-zone-${zone}`,
    isHero ? "pt-seat-hero seat-hero" : "seat-opponent",
    seat.acting ? "acting" : "",
    seat.folded ? "pt-folded" : "",
    !seat.inHand ? "pt-out" : "",
    seat.allIn ? "pt-allin" : "",
    isWinner ? "pt-winner" : "",
  ]
    .filter(Boolean)
    .join(" ");

  /*
    Who у борта; карты сразу «под» who (к сукну), не улетают к банку.
    Дальше к центру — puck и ставка.
  */
  return (
    <section
      className={classes}
      style={{ left: `${left}%`, top: `${top}%` }}
      data-seat={seat.id}
      data-winner={isWinner ? "1" : "0"}
      aria-label={isHero ? "Герой" : `Место ${seat.id + 1}`}
    >
      <div className="pt-identity-block">
        <div className="pt-who">
          <div
            className={`pt-avatar${seat.acting ? " pt-avatar-turn" : ""}${isWinner ? " pt-avatar-win" : ""}`}
            aria-hidden="true"
          >
            {seatInitial(seat)}
          </div>
          <div className="pt-info">
            <span className="pt-seat-name">{seatDisplayName(seat)}</span>
            <span className="pt-seat-stack">
              {seat.stack}
              {formatBb(seat.stack, bigBlind) ? <span className="pt-seat-bb">{formatBb(seat.stack, bigBlind)}</span> : null}
            </span>
          </div>
          <div className="pt-pucks" aria-hidden="true">
            {seat.isButton ? <span className="pt-puck pt-btn">D</span> : null}
            {seat.isSmallBlind ? <span className="pt-puck pt-sb">SB</span> : null}
            {seat.isBigBlind ? <span className="pt-puck pt-bb">BB</span> : null}
          </div>
        </div>
        <div className="pt-cards-stack">
          <HoleCards seat={seat} large={isHero} />
          {seat.handNameRu ? <p className="pt-hand-name">{seat.handNameRu}</p> : null}
        </div>
      </div>
      <div className="pt-seat-bet" data-action-slot>
        {seat.streetBet > 0 ? <ChipPile amount={seat.streetBet} /> : null}
        {isWinner ? <span className="pt-action-tag pt-win-tag">Выиграл</span> : null}
        {!isWinner && seat.lastActionRu ? <span className="pt-action-tag">{seat.lastActionRu}</span> : null}
      </div>
    </section>
  );
}

type PotFlyChip = {
  key: string;
  toLeft: number;
  toTop: number;
  delayMs: number;
};

function winnerIdsFromSnap(snap: BotSessionSnapshot): Set<number> {
  const ids = new Set<number>();
  for (const pot of snap.pots) {
    for (const winner of pot.winners) ids.add(winner);
  }
  return ids;
}

function buildPotFlyChips(
  winners: Array<{ id: number; left: number; top: number }>,
  dealSerial: number,
): PotFlyChip[] {
  const chips: PotFlyChip[] = [];
  winners.forEach((winner, winnerIndex) => {
    for (let index = 0; index < 5; index += 1) {
      chips.push({
        key: `${dealSerial}:${winner.id}:${index}`,
        toLeft: winner.left + (index - 2) * 1.1,
        toTop: winner.top + (index % 2 === 0 ? -1.2 : 1.2),
        delayMs: index * 55 + winnerIndex * 90,
      });
    }
  });
  return chips;
}

export function BotTableScreen() {
  const [mode, setMode] = useState<SetupMode>("preset");
  const [presetId, setPresetId] = useState<TablePresetId>("teaching");
  const [seatCount, setSeatCount] = useState(6);
  const [difficulty, setDifficulty] = useState<Difficulty>("teaching");
  const [botArchetypes, setBotArchetypes] = useState<ArchetypeId[]>(() => defaultBotArchetypes(5));
  const [session, setSession] = useState<BotSession | null>(null);
  const [tick, setTick] = useState(0);
  const [trainerTick, setTrainerTick] = useState(0);
  const [academyNote, setAcademyNote] = useState<string | null>(null);
  const [studyTitle, setStudyTitle] = useState<string | null>(null);
  const [chartReview, setChartReview] = useState<TableChartReview | null>(null);
  const [soundMuted, setSoundMuted] = useState(() => tableSoundsMuted());
  const [potFly, setPotFly] = useState<{ dealSerial: number; chips: PotFlyChip[] } | null>(null);
  const prevSnapRef = useRef<BotSessionSnapshot | null>(null);
  const trainerRef = useRef<TrainerPort | null>(null);
  if (trainerRef.current === null) trainerRef.current = new TrainerPort();
  const trainer = trainerRef.current;
  void trainerTick;

  function bumpTrainer() {
    setTrainerTick((value) => value + 1);
  }

  useEffect(() => {
    return () => {
      session?.dispose();
    };
  }, [session]);

  const snap = useMemo(() => {
    void tick;
    return session?.snapshot() ?? null;
  }, [session, tick]);

  useEffect(() => {
    if (!snap) {
      prevSnapRef.current = null;
      return;
    }
    playSoundsForSnapshotDiff(prevSnapRef.current, snap);
    prevSnapRef.current = snap;
  }, [snap]);

  function refresh() {
    setTick((value) => value + 1);
  }

  function toggleMute() {
    const next = !soundMuted;
    setSoundMuted(next);
    setTableSoundsMuted(next);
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
    unlockTableSounds();
    session?.dispose();
    prevSnapRef.current = null;
    setPotFly(null);
    trainer.resetHand();
    setChartReview(null);
    setStudyTitle(null);
    // Игра: crypto на каждую сдачу + отдельный crypto для решений ботов. Сиды — только в тестах.
    const hook = botTableTestHook;
    const createDeckRandom = hook?.createDeckRandom ?? createCryptoDeckFactory();
    const onUpdate = () => setTick((value) => value + 1);
    const paced = {
      botPauseMs: hook?.botPauseMs ?? BOT_THINK_MS,
      onUpdate,
      createDeckRandom,
      ...(hook ? { decideFn: hook.decideFn } : {}),
    };
    if (hook) {
      setSession(
        new BotSession({
          seats: hook.seats,
          difficulty: "teaching",
          buttonId: hook.buttonId,
          ...paced,
        }),
      );
    } else if (mode === "preset") {
      const preset = presetById(presetId);
      setSession(
        new BotSession({
          seats: preset.seats,
          difficulty: preset.difficulty,
          buttonId: preset.buttonId,
          ...paced,
        }),
      );
    } else {
      setSession(
        new BotSession({
          seats: buildManualSeats(seatCount, botArchetypes),
          difficulty,
          buttonId: 0,
          ...paced,
        }),
      );
    }
    setTick((value) => value + 1);
    bumpTrainer();
  }

  function startStudy() {
    unlockTableSounds();
    session?.dispose();
    prevSnapRef.current = null;
    setPotFly(null);
    trainer.resetHand();
    setChartReview(null);
    setStudyTitle(STUDY_DEAL_TITLE);
    setMode("preset");
    setPresetId("heads-up");
    const preset = presetById("heads-up");
    setSession(
      new BotSession({
        seats: preset.seats,
        difficulty: "teaching",
        buttonId: 1,
        studyDeal: { deck: studyDeck() },
        botPauseMs: BOT_THINK_MS,
        onUpdate: () => setTick((value) => value + 1),
        createDeckRandom: createCryptoDeckFactory(),
      }),
    );
    setTick((value) => value + 1);
    bumpTrainer();
  }

  useEffect(() => {
    if (sessionStorage.getItem("academy-study-deal") !== STUDY_DEAL_ID) return;
    sessionStorage.removeItem("academy-study-deal");
    startStudy();
    // The flag is read once when the bots screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function heroAct(
    action: import("../../strategy/types.js").HeroActionTaken,
    run: () => void,
  ) {
    if (!session || !snap) return;
    const handKey = session.handKey();
    const obs = session.observationForTrainer();
    trainer.captureHeroDecisionPoint(obs, handKey);
    const seatCount = snap.seats.length;
    // Academy accepts only a real pre-action observation. A missing one is skipped;
    // the engine action below still runs, and a rejected write does not block it.
    if (obs != null && seatCount === 6) {
      setChartReview(
        review6maxTableDecision({
          observation: obs,
          heroAction: action,
          format: "6max-cash",
        }),
      );
    } else {
      setChartReview(null);
    }
    if (obs != null) {
      void recordTableHeroDecision(
        {
          observation: obs,
          heroAction: action,
          handKey,
          seatCount,
        },
        {
          format: seatCount <= 2 ? "hu-cash" : seatCount <= 6 ? "6max-cash" : "9max-cash",
        },
      )
        .then((result) => {
          if (result.recorded && result.note) setAcademyNote(result.note);
          else if (result.recorded) setAcademyNote(null);
        })
        .catch(() => {
          setAcademyNote(ACADEMY_DECISION_NOT_SAVED_RU);
        });
    }
    run();
    refresh();
    bumpTrainer();
  }

  const locked = setupLocked(snap);
  const limits = snap ? limitsFromSnap(snap) : null;
  const trainerObs = session?.observationForTrainer() ?? null;
  const trainerView = trainer.build({
    observation: trainerObs,
    isHeroToAct: Boolean(snap?.isHeroToAct),
    handKey: session ? session.handKey() : "none",
    logLength: snap?.logLength ?? 0,
    withholdRecommendation: snap?.seats.length === 6 || snap?.seats.length === 2,
    withholdKind: snap?.seats.length === 2 ? "library" : "chart",
  });
  const trainerSettings = trainer.settings();
  const around = snap ? seatsClockwiseFromHero(snap) : [];
  const anchors = around.length >= 2 ? seatAnchors(around.length) : [];
  const actingSeat = snap?.seats.find((seat) => seat.acting) ?? null;
  const winnerIds = useMemo(() => (snap ? winnerIdsFromSnap(snap) : new Set<number>()), [snap]);
  const showWin = Boolean(snap && snap.pots.length > 0 && (snap.status === "between" || snap.status === "ended"));
  const winnerTargets = useMemo(() => {
    if (!showWin || around.length === 0) return [] as Array<{ id: number; left: number; top: number; seat: BotSeatView }>;
    return around.flatMap((seat, index) => {
      if (!winnerIds.has(seat.id)) return [];
      const anchor = anchors[index] ?? { left: 50, top: 50 };
      return [{ id: seat.id, left: anchor.left, top: anchor.top, seat }];
    });
  }, [showWin, around, anchors, winnerIds]);

  useEffect(() => {
    if (!snap || !showWin || winnerTargets.length === 0) return;
    if (potFly?.dealSerial === snap.dealSerial) return;
    setPotFly({
      dealSerial: snap.dealSerial,
      chips: buildPotFlyChips(
        winnerTargets.map(({ id, left, top }) => ({ id, left, top })),
        snap.dealSerial,
      ),
    });
  }, [snap, showWin, winnerTargets, potFly]);

  useEffect(() => {
    if (!snap) {
      setPotFly(null);
      return;
    }
    if (snap.status === "hand" && potFly && potFly.dealSerial !== snap.dealSerial) {
      setPotFly(null);
    }
  }, [snap, potFly]);
  return (
    <article className="table-screen bot-table">
      <header className="tool-head">
        <h1>Стол с ботами</h1>
        <p>Несколько раздач, архетипы и одна сложность. Ручной стол остаётся по ссылке «Стол».</p>
        <button type="button" className="pt-mute" onClick={toggleMute} aria-pressed={soundMuted}>
          {soundMuted ? "Звук: выключен" : "Звук: включён"}
        </button>
      </header>
      <div className="bot-setup">
        <p className="hint" data-testid="bot-table-scale">
          {mode === "preset" ? presetById(presetId).seats.length : seatCount} мест · блайнды {BOT_SMALL_BLIND}/{BOT_BIG_BLIND} · старт {BOT_STACK / BOT_BIG_BLIND} бб
          {studyTitle ? <span data-testid="study-deal-title"> · {studyTitle}</span> : null}
        </p>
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
          <div className="pt-table-toolbar">
            <p className="pt-status-line">
              {snap.street ? STREET_LABEL[snap.street] : "—"}
              {" · "}
              сдача {snap.dealSerial}
              {" · "}
              {DIFFICULTY_LABEL_RU[snap.difficulty]}
              {snap.status === "error" && snap.errorMessage ? ` · ошибка: ${snap.errorMessage}` : ""}
              {snap.endReason ? ` · конец: ${snap.endReason}` : ""}
            </p>
            {snap.canNextDeal ? (
              <button
                type="button"
                className="pt-next-deal"
                onClick={() => {
                  unlockTableSounds();
                  trainer.resetHand();
                  setChartReview(null);
                  session?.nextHand();
                  refresh();
                  bumpTrainer();
                }}
              >
                Следующая раздача
              </button>
            ) : null}
            {!trainerSettings.enabled ? (
              <TrainerEnableChip
                onEnable={() => {
                  trainer.setEnabled(true);
                  bumpTrainer();
                }}
              />
            ) : null}
          </div>

          <div className="pt-stage pt-stage-with-trainer">
            <div className="pt-table-wrap">
              <div className="pt-rail">
                <div className="pt-felt" data-testid="bot-felt">
                  <div className="pt-center">
                    <div className="pt-board board">
                      {snap.board.length === 0 ? <span className="pt-board-empty">Префлоп</span> : null}
                      {snap.board.map((card) => (
                        <CardFace key={cardKey(card)} card={card} large />
                      ))}
                    </div>
                    <div className="pt-pot">
                      {!showWin && snap.visiblePot > 0 ? <ChipPile amount={snap.visiblePot} /> : null}
                      {!showWin ? (
                        <p className="pt-pot-label">
                          Банк {snap.visiblePot}
                          {formatBb(snap.visiblePot, snap.bigBlind) ? ` · ${formatBb(snap.visiblePot, snap.bigBlind)}` : ""}
                          {snap.pot > 0 && snap.pot !== snap.visiblePot ? ` · собрано ${snap.pot}` : ""}
                        </p>
                      ) : null}
                    </div>
                    {snap.pots.length > 1 ? (
                      <p className="pt-side-hint">
                        Побочные:{" "}
                        {snap.pots
                          .slice(1)
                          .map((pot) => pot.amount)
                          .join(" · ")}
                      </p>
                    ) : null}
                  </div>

                  {potFly && potFly.dealSerial === snap.dealSerial ? (
                    <div className="pt-fly-layer" aria-hidden="true">
                      {potFly.chips.map((chip) => (
                        <span
                          key={chip.key}
                          className="pt-fly-chip"
                          style={
                            {
                              "--to-left": `${chip.toLeft}%`,
                              "--to-top": `${chip.toTop}%`,
                              animationDelay: `${chip.delayMs}ms`,
                            } as CSSProperties
                          }
                        />
                      ))}
                    </div>
                  ) : null}

                  <div className="pt-orbit" aria-label="Соперники">
                    {around.map((seat, index) => {
                      const anchor = anchors[index];
                      const isHero = seat.id === snap.heroStableId;
                      return (
                        <TableSeat
                          key={seat.id}
                          seat={seat}
                          isHero={isHero}
                          isWinner={showWin && winnerIds.has(seat.id)}
                          left={anchor.left}
                          top={anchor.top}
                          bigBlind={snap.bigBlind}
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
              onMode={(nextMode) => {
                trainer.setMode(nextMode);
                bumpTrainer();
              }}
              onLevel={(level) => {
                trainer.setLevel(level);
                bumpTrainer();
              }}
            />
          </div>

          {snap.pots.length > 0 ? (
            <section className="result pt-pots-panel" aria-live="polite" data-testid="bot-pots">
              <h2>Банки</h2>
              {snap.pots.map((pot, index) => (
                <div key={`${pot.amount}-${index}`}>
                  <p>
                    {index === 0 ? "Основной" : `Побочный ${index}`} банк: {pot.amount}
                  </p>
                  <p>
                    Победители:{" "}
                    {pot.winners
                      .map((id) => {
                        const seat = snap.seats.find((item) => item.id === id);
                        return seat ? seatDisplayName(seat) : `место ${id + 1}`;
                      })
                      .join(", ") || "—"}
                  </p>
                  <ul>
                    {pot.shares.map((share) => {
                      const seat = snap.seats.find((item) => item.id === share.seat);
                      const name = seat ? seatDisplayName(seat) : `место ${share.seat + 1}`;
                      return (
                        <li key={share.seat}>
                          Выплата {name}: {share.amount}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
              {snap.phase === "uncontested" ? <p>Без вскрытия</p> : null}
            </section>
          ) : null}

          {academyNote ? (
            <p className="hint" role="status" data-testid="academy-save-note">
              {academyNote}
            </p>
          ) : null}
          {snap && chartReview && chartReview.kind !== "not-6max" ? (
            <p className="hint table-chart-review" role="status" data-testid="table-chart-review">
              {chartReview.explanationRu}
            </p>
          ) : null}
          <div className="pt-controls">
            {snap.isHeroToAct ? (
              <div className="pt-action-bar">
                <div className="pt-basic-actions">
                  {snap.legalActions.some((action) => action.type === "fold") ? (
                    <button
                      type="button"
                      onClick={() =>
                        heroAct(
                          { type: "fold", toChips: null, amountAdded: null, unit: "chips", allIn: false },
                          () => {
                            unlockTableSounds();
                            session?.actHero({ type: "fold" });
                          },
                        )
                      }
                    >
                      Фолд
                    </button>
                  ) : null}
                  {snap.legalActions.some((action) => action.type === "check") ? (
                    <button
                      type="button"
                      onClick={() =>
                        heroAct(
                          { type: "check", toChips: null, amountAdded: null, unit: "chips", allIn: false },
                          () => {
                            unlockTableSounds();
                            session?.actHero({ type: "check" });
                          },
                        )
                      }
                    >
                      Чек
                    </button>
                  ) : null}
                  {snap.legalActions.map((action) =>
                    action.type === "call" ? (
                      <button
                        key="call"
                        type="button"
                        onClick={() =>
                          heroAct(
                            {
                              type: "call",
                              toChips: null,
                              amountAdded: action.amount,
                              unit: "chips",
                              allIn: false,
                            },
                            () => {
                              unlockTableSounds();
                              session?.actHero({ type: "call" });
                            },
                          )
                        }
                      >
                        Колл {action.amount}
                        {formatBb(action.amount, snap.bigBlind) ? ` · ${formatBb(action.amount, snap.bigBlind)}` : ""}
                      </button>
                    ) : null,
                  )}
                </div>
                {limits ? (
                  <Sizing
                    key={`${snap.dealSerial}:${snap.logLength}`}
                    limits={limits}
                    visiblePot={snap.visiblePot}
                    bigBlind={snap.bigBlind}
                    onSend={(to) =>
                      heroAct(
                        {
                          type: limits.kind === "bet" ? "bet" : "raise",
                          toChips: to,
                          amountAdded: null,
                          unit: "chips",
                          allIn: false,
                        },
                        () => {
                          unlockTableSounds();
                          session?.actHeroSized(to);
                        },
                      )
                    }
                  />
                ) : null}
            </div>
          ) : null}
            {snap.status === "ended" ? (
              <p className="hint">Сессия завершена{snap.endReason ? `: ${snap.endReason}` : ""}.</p>
            ) : null}
            {!snap.isHeroToAct && snap.status === "hand" ? (
              <p className="hint pt-wait">
                {actingSeat ? `Ходит: ${seatDisplayName(actingSeat)}` : "Ожидание хода…"}
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </article>
  );
}
