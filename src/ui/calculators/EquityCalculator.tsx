import { useMemo, useState } from "react";
import type { Card } from "../../domain/card.js";
import type { EquityOptions } from "../../math/equity.js";
import { emptyRange, type RangeModel } from "../../math/range.js";
import type { MatchupSeat } from "../../math/range-equity.js";
import { calculateMatchup } from "../calc/matchup-job.js";
import { useAsyncResult } from "../calc/useAsyncResult.js";
import { CardPicker } from "../cards/CardPicker.js";
import { selectionError, type CardGroups, type SlotSpec } from "../cards/selection.js";
import { EquityReadout } from "../EquityReadout.js";
import { formatCardList } from "../format.js";
import { RangeGrid } from "../range/RangeGrid.js";
import { Pending, ToolScreen } from "../ToolScreen.js";

interface OpponentRow {
  id: number;
  kind: "hand" | "range";
  range: RangeModel | null;
  note: string;
}

const BOARD_SLOT: SlotSpec = {
  id: "board",
  title: "Борд",
  hint: "0, 3, 4 или 5 карт",
  min: 0,
  max: 5,
  counts: [0, 3, 4, 5],
};
const DEAD_SLOT: SlotSpec = {
  id: "dead",
  title: "Мёртвые карты",
  hint: "этих карт нет в колоде",
  min: 0,
  max: 10,
};

export function EquityCalculator() {
  const [heroKind, setHeroKind] = useState<"hand" | "range">("hand");
  const [heroRange, setHeroRange] = useState<RangeModel | null>(null);
  const [heroNote, setHeroNote] = useState("Диапазон ещё не задан.");
  const [opponents, setOpponents] = useState<OpponentRow[]>([{ id: 1, kind: "hand", range: null, note: "Диапазон ещё не задан." }]);
  const [nextId, setNextId] = useState(2);
  const [groups, setGroups] = useState<CardGroups>({ hero: [], board: [], dead: [] });
  const [editor, setEditor] = useState<"hero" | number | null>(null);
  const [method, setMethod] = useState<"auto" | "enumerated" | "monte_carlo">("auto");
  const [thread, setThread] = useState<"worker" | "page" | null>(null);
  const [seed, setSeed] = useState("");
  const [entered, setEntered] = useState("");
  const job = useAsyncResult<Parameters<typeof EquityReadout>[0]["result"]>();

  const slots = useMemo(() => buildSlots(heroKind, opponents), [heroKind, opponents]);
  const roster = rosterIssue(heroKind, heroRange, opponents, groups);
  const seedIssue = seedIssueOf(seed);
  const problem = selectionError(slots, groups) ?? roster ?? seedIssue;
  const editing = editorView(editor, heroKind, heroRange, heroNote, opponents, groups, {
    setHeroRange: (range) => {
      setHeroRange(range);
      touch();
    },
    setHeroNote,
    setOpponentRange: (id, range) => {
      setOpponents((rows) => rows.map((row) => (row.id === id ? { ...row, range } : row)));
      touch();
    },
    setOpponentNote: (id, note) => {
      setOpponents((rows) => rows.map((row) => (row.id === id ? { ...row, note } : row)));
    },
  });

  function touch() {
    job.reset();
    setEntered("");
  }

  function updateGroups(next: CardGroups) {
    setGroups(next);
    touch();
  }

  function chooseHero(kind: "hand" | "range") {
    setHeroKind(kind);
    if (kind === "range") setGroups((current) => ({ ...current, hero: [] }));
    if (kind !== "range") setEditor((current) => (current === "hero" ? null : current));
    touch();
  }

  function chooseOpponent(id: number, kind: "hand" | "range") {
    setOpponents((rows) => rows.map((row) => (row.id === id ? { ...row, kind } : row)));
    if (kind === "range") setGroups((current) => ({ ...current, [`opp-${id}`]: [] }));
    if (kind !== "range") setEditor((current) => (current === id ? null : current));
    touch();
  }

  function addOpponent() {
    if (opponents.length >= 9) return;
    const id = nextId;
    setNextId(id + 1);
    setOpponents((rows) => [...rows, { id, kind: "hand", range: null, note: "Диапазон ещё не задан." }]);
    setGroups((current) => ({ ...current, [`opp-${id}`]: [] }));
    touch();
  }

  function removeOpponent(id: number) {
    if (opponents.length <= 1) return;
    setOpponents((rows) => rows.filter((row) => row.id !== id));
    setGroups((current) => {
      const next = { ...current };
      delete next[`opp-${id}`];
      return next;
    });
    setEditor((current) => (current === id ? null : current));
    touch();
  }

  async function calculate() {
    if (problem) return;
    const hero = heroSeat(heroKind, groups.hero ?? [], heroRange);
    const rivals = opponentSeats(opponents, groups);
    if (!hero || rivals.length < 1) return;
    const options: EquityOptions = { method };
    const parsedSeed = parseSeed(seed);
    if (parsedSeed !== undefined) options.seed = parsedSeed;
    setEntered(describeTable(heroKind, heroRange, opponents, groups, rivals.length + 1, seed));
    await job.start((report, shouldStop) =>
      calculateMatchup(
        { hero, opponents: rivals, board: groups.board ?? [], dead: groups.dead ?? [] },
        options,
        (port) => {
          setThread("worker");
          report(port);
        },
        shouldStop,
        () => setThread("page"),
      ),
    );
  }

  return (
    <ToolScreen
      title="Калькулятор эквити"
      lead="Доля банка героя. У героя и у каждого оппонента — конкретная рука или диапазон. Оппонентов от одного до девяти."
      entry={
        <>
          <section className="players" aria-label="Участники">
            <div className="player">
              <strong>Игрок 1</strong>
              <span>герой</span>
              <KindSwitch name="hero-kind" label="Игрок 1" kind={heroKind} onKind={chooseHero} />
              {heroKind === "range" ? (
                <button type="button" onClick={() => setEditor("hero")}>
                  Править диапазон игрока 1
                </button>
              ) : null}
              {heroKind === "range" && heroRange ? <span>{rangeLabel(heroRange)}</span> : null}
            </div>
            {opponents.map((opponent, index) => {
              const number = index + 2;
              return (
                <div className="player" key={opponent.id}>
                  <strong>Игрок {number}</strong>
                  <KindSwitch
                    name={`opp-kind-${opponent.id}`}
                    label={`Игрок ${number}`}
                    kind={opponent.kind}
                    onKind={(kind) => chooseOpponent(opponent.id, kind)}
                  />
                  {opponent.kind === "range" ? (
                    <button type="button" onClick={() => setEditor(opponent.id)}>
                      Править диапазон игрока {number}
                    </button>
                  ) : null}
                  {opponent.kind === "range" && opponent.range ? <span>{rangeLabel(opponent.range)}</span> : null}
                  <button
                    type="button"
                    onClick={() => removeOpponent(opponent.id)}
                    disabled={opponents.length === 1}
                    aria-label={`Удалить игрока ${number}`}
                  >
                    Удалить
                  </button>
                </div>
              );
            })}
            <div className="row-actions">
              <button type="button" onClick={addOpponent} disabled={opponents.length >= 9}>
                Добавить оппонента
              </button>
            </div>
          </section>
          <CardPicker slots={slots} groups={groups} onGroups={updateGroups} />
          <div className="fields">
            <label>
              Способ
              <select
                aria-label="Способ"
                value={method}
                onChange={(event) => {
                  setMethod(event.target.value as typeof method);
                  touch();
                }}
              >
                <option value="auto">авто</option>
                <option value="monte_carlo">Монте-Карло</option>
                <option value="enumerated">полный перебор</option>
              </select>
            </label>
            <label>
              Зерно выборки
              <input
                aria-label="Зерно выборки"
                value={seed}
                onChange={(event) => {
                  setSeed(event.target.value);
                  touch();
                }}
                inputMode="numeric"
              />
            </label>
          </div>
          {problem ? <p className="error">{problem}</p> : <p className="hint">{describeTable(heroKind, heroRange, opponents, groups, countPlayers(heroKind, heroRange, opponents, groups), seed)}</p>}
          <div className="row-actions">
            <button type="button" onClick={() => void calculate()} disabled={problem !== null || job.loading}>
              Посчитать эквити
            </button>
            {job.loading ? (
              <button type="button" onClick={job.cancel}>
                Остановить
              </button>
            ) : null}
          </div>
          <p className="hint">Пустая строка не участвует. Результат — доля банка с учётом дележа. Полный перебор ограничен 20 000 раскладами, дальше идёт выборка.</p>
          {editing ? (
            <RangeGrid
              title={editing.title}
              range={editing.range}
              blockers={editing.blockers}
              note={editing.note}
              onRange={editing.onRange}
              onNote={editing.onNote}
            />
          ) : null}
        </>
      }
      result={
        <>
          {job.loading ? (
            <p className="loading" role="status">
              {thread === "page" ? "Считаем в этом окне…" : "Считаем в фоновом потоке…"}
            </p>
          ) : null}
          {job.error ? <p className="error" role="alert">{job.error}</p> : null}
          {job.result ? <EquityReadout result={job.result} entered={entered} /> : null}
          {!job.loading && !job.result && !job.error ? (
            <Pending>Результата ещё нет. Пустой ввод не считается нулём.</Pending>
          ) : null}
        </>
      }
    />
  );
}

function KindSwitch({
  name,
  label,
  kind,
  onKind,
}: {
  name: string;
  label: string;
  kind: "hand" | "range";
  onKind: (kind: "hand" | "range") => void;
}) {
  return (
    <>
      <label>
        <input
          type="radio"
          name={name}
          aria-label={`${label} рука`}
          checked={kind === "hand"}
          onChange={() => onKind("hand")}
        />
        Рука
      </label>
      <label>
        <input
          type="radio"
          name={name}
          aria-label={`${label} диапазон`}
          checked={kind === "range"}
          onChange={() => onKind("range")}
        />
        Диапазон
      </label>
    </>
  );
}

function buildSlots(heroKind: "hand" | "range", opponents: readonly OpponentRow[]): SlotSpec[] {
  const slots: SlotSpec[] = [];
  if (heroKind === "hand") {
    slots.push({ id: "hero", title: "Игрок 1", hint: "ровно 2 карты", min: 2, max: 2 });
  }
  opponents.forEach((opponent, index) => {
    if (opponent.kind !== "hand") return;
    slots.push({
      id: `opp-${opponent.id}`,
      title: `Игрок ${index + 2}`,
      hint: "пусто или 2 карты",
      min: 0,
      max: 2,
      counts: [0, 2],
    });
  });
  slots.push(BOARD_SLOT, DEAD_SLOT);
  return slots;
}

function rosterIssue(
  heroKind: "hand" | "range",
  heroRange: RangeModel | null,
  opponents: readonly OpponentRow[],
  groups: CardGroups,
): string | null {
  if (heroKind === "range" && !heroRange) return "Игрок 1: выберите диапазон";
  if (opponentSeats(opponents, groups).length < 1) return "Нужен хотя бы один оппонент с рукой или диапазоном";
  return null;
}

function seedIssueOf(seed: string): string | null {
  return seed.trim() !== "" && !/^-?\d+$/.test(seed.trim()) ? "Зерно выборки должно быть целым числом" : null;
}

function parseSeed(seed: string): number | undefined {
  const trimmed = seed.trim();
  if (trimmed === "") return undefined;
  return Number(trimmed);
}

function heroSeat(kind: "hand" | "range", cards: readonly Card[], range: RangeModel | null): MatchupSeat | null {
  if (kind === "hand") return cards.length === 2 ? { kind: "hand", cards } : null;
  return range ? { kind: "range", range } : null;
}

function opponentSeats(opponents: readonly OpponentRow[], groups: CardGroups): MatchupSeat[] {
  const seats: MatchupSeat[] = [];
  for (const opponent of opponents) {
    if (opponent.kind === "hand") {
      const cards = groups[`opp-${opponent.id}`] ?? [];
      if (cards.length === 2) seats.push({ kind: "hand", cards });
      continue;
    }
    if (opponent.range) seats.push({ kind: "range", range: opponent.range });
  }
  return seats;
}

function countPlayers(
  heroKind: "hand" | "range",
  heroRange: RangeModel | null,
  opponents: readonly OpponentRow[],
  groups: CardGroups,
): number {
  const heroReady = heroKind === "hand" ? (groups.hero ?? []).length === 2 : heroRange !== null;
  return (heroReady ? 1 : 0) + opponentSeats(opponents, groups).length;
}

function describeTable(
  heroKind: "hand" | "range",
  heroRange: RangeModel | null,
  opponents: readonly OpponentRow[],
  groups: CardGroups,
  players: number,
  seed: string,
): string {
  const heroText = heroKind === "hand" ? formatCardList(groups.hero ?? []) : heroRange ? rangeLabel(heroRange) : "диапазон не задан";
  const rivalText = opponents
    .map((opponent, index) => {
      if (opponent.kind === "range") return `Игрок ${index + 2}: ${opponent.range ? rangeLabel(opponent.range) : "пустая строка"}`;
      const cards = groups[`opp-${opponent.id}`] ?? [];
      return `Игрок ${index + 2}: ${cards.length === 2 ? formatCardList(cards) : "пустая строка"}`;
    })
    .join(". ");
  const grain = seed.trim() === "" ? "зерно не задано" : `зерно ${seed.trim()}`;
  return `Участников в расчёте: ${players}. Игрок 1: ${heroText}. ${rivalText}. Борд ${formatCardList(groups.board ?? [])}. Мёртвые ${formatCardList(groups.dead ?? [])}. ${grain}.`;
}

function rangeLabel(range: RangeModel): string {
  if (range.weightModel === "heuristic" && range.position) return `учебный шаблон ${range.position}`;
  return "заданный диапазон";
}

function knownCards(heroKind: "hand" | "range", opponents: readonly OpponentRow[], groups: CardGroups, skipId: number | null): Card[] {
  const cards: Card[] = [...(groups.board ?? []), ...(groups.dead ?? [])];
  if (heroKind === "hand" && skipId !== 0) cards.push(...(groups.hero ?? []));
  for (const opponent of opponents) {
    if (opponent.kind === "hand" && opponent.id !== skipId) cards.push(...(groups[`opp-${opponent.id}`] ?? []));
  }
  return cards;
}

function editorView(
  editor: "hero" | number | null,
  heroKind: "hand" | "range",
  heroRange: RangeModel | null,
  heroNote: string,
  opponents: readonly OpponentRow[],
  groups: CardGroups,
  actions: {
    setHeroRange: (range: RangeModel) => void;
    setHeroNote: (note: string) => void;
    setOpponentRange: (id: number, range: RangeModel) => void;
    setOpponentNote: (id: number, note: string) => void;
  },
): {
  title: string;
  range: RangeModel;
  blockers: Card[];
  note: string;
  onRange: (range: RangeModel) => void;
  onNote: (note: string) => void;
} | null {
  if (editor === "hero" && heroKind === "range") {
    return {
      title: "Игрок 1",
      range: heroRange ?? emptyRange(),
      blockers: knownCards(heroKind, opponents, groups, 0),
      note: heroNote,
      onRange: actions.setHeroRange,
      onNote: actions.setHeroNote,
    };
  }
  if (typeof editor !== "number") return null;
  const index = opponents.findIndex((row) => row.id === editor);
  const opponent = opponents[index];
  if (!opponent || opponent.kind !== "range") return null;
  return {
    title: `Игрок ${index + 2}`,
    range: opponent.range ?? emptyRange(),
    blockers: knownCards(heroKind, opponents, groups, opponent.id),
    note: opponent.note,
    onRange: (range) => actions.setOpponentRange(opponent.id, range),
    onNote: (note) => actions.setOpponentNote(opponent.id, note),
  };
}
