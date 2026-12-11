import { useMemo, useState } from "react";
import { blockRange, emptyRange, type RangeModel } from "../../math/range.js";
import { CardPicker } from "../cards/CardPicker.js";
import { emptyGroups, selectionError, type CardGroups, type SlotSpec } from "../cards/selection.js";
import { calculateBetweenRanges } from "../calc/range-job.js";
import { useAsyncResult } from "../calc/useAsyncResult.js";
import { EquityReadout } from "../EquityReadout.js";
import { formatCardList, formatDecimal } from "../format.js";
import { RangeGrid } from "../range/RangeGrid.js";
import { Pending, ToolScreen } from "../ToolScreen.js";

const SLOTS: readonly SlotSpec[] = [
  { id: "hero", title: "Карты героя", hint: "0 или 2 карты, это блокеры", min: 0, max: 2, counts: [0, 2] },
  { id: "board", title: "Борд", hint: "0, 3, 4 или 5 карт", min: 0, max: 5, counts: [0, 3, 4, 5] },
  { id: "dead", title: "Мёртвые карты", hint: "этих карт нет в колоде", min: 0, max: 10 },
];

export function RangeAnalyzer() {
  const [heroRange, setHeroRange] = useState<RangeModel>(() => emptyRange());
  const [villainRange, setVillainRange] = useState<RangeModel>(() => emptyRange());
  const [heroNote, setHeroNote] = useState("Пустой диапазон.");
  const [villainNote, setVillainNote] = useState("Пустой диапазон.");
  const [groups, setGroups] = useState<CardGroups>(() => emptyGroups(SLOTS));
  const [entered, setEntered] = useState("");
  const [thread, setThread] = useState<"worker" | "page" | null>(null);
  const job = useAsyncResult<Parameters<typeof EquityReadout>[0]["result"]>();
  const problem = selectionError(SLOTS, groups);
  const hero = groups.hero ?? [];
  const board = groups.board ?? [];
  const dead = groups.dead ?? [];
  const blockers = useMemo(() => [...hero, ...board, ...dead], [hero, board, dead]);
  const heroView = blockRange(heroRange, blockers);
  const villainView = blockRange(villainRange, blockers);

  function calculate() {
    if (problem) return;
    setEntered(
      `Диапазон героя: ${heroNote} Диапазон соперника: ${villainNote} Карты героя ${formatCardList(hero)}. Борд ${formatCardList(board)}. Мёртвые ${formatCardList(dead)}.`,
    );
    void job.start((report) =>
      calculateBetweenRanges(
        heroRange,
        villainRange,
        board,
        [...hero, ...dead],
        (port) => {
          setThread("worker");
          report(port);
        },
        () => setThread("page"),
      ),
    );
  }

  return (
    <ToolScreen
      title="Анализатор диапазонов"
      lead="Сетка показывает объект диапазона из 1326 весов. Блокеры обнуляют эффективный вес и не увеличивают сырой. Сужение по действиям соперника здесь не делается."
      entry={
        <>
          <CardPicker
            slots={SLOTS}
            groups={groups}
            onGroups={(next) => {
              setGroups(next);
              job.reset();
            }}
          />
          {problem ? <p className="error">{problem}</p> : null}
          <div className="range-layout">
            <RangeGrid
              title="Диапазон героя"
              range={heroRange}
              blockers={blockers}
              note={heroNote}
              onRange={(next) => {
                setHeroRange(next);
                job.reset();
              }}
              onNote={setHeroNote}
            />
            <RangeGrid
              title="Диапазон соперника"
              range={villainRange}
              blockers={blockers}
              note={villainNote}
              onRange={(next) => {
                setVillainRange(next);
                job.reset();
              }}
              onNote={setVillainNote}
            />
          </div>
          <dl className="facts">
            <div>
              <dt>Сырой вес героя</dt>
              <dd>{formatDecimal(rawTotal(heroRange))}</dd>
            </div>
            <div>
              <dt>Эффективный вес героя</dt>
              <dd>{formatDecimal(heroView.totalEffectiveWeight())}</dd>
            </div>
            <div>
              <dt>Сырой вес соперника</dt>
              <dd>{formatDecimal(rawTotal(villainRange))}</dd>
            </div>
            <div>
              <dt>Эффективный вес соперника</dt>
              <dd>{formatDecimal(villainView.totalEffectiveWeight())}</dd>
            </div>
          </dl>
          <div className="row-actions">
            <button type="button" onClick={calculate} disabled={problem !== null || job.loading}>
              Посчитать эквити диапазонов
            </button>
            {job.loading ? (
              <button type="button" onClick={job.cancel}>
                Остановить
              </button>
            ) : null}
          </div>
          <p className="hint">Широкая пара диапазонов без борда на этом экране не запускается. Задайте борд или оставьте мало классов.</p>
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
            <Pending>Эквити ещё не считалось. Нулевой вес клетки сам по себе не является эквити.</Pending>
          ) : null}
        </>
      }
    />
  );
}

function rawTotal(range: RangeModel): number {
  return range.weights.reduce((sum, weight) => sum + weight, 0);
}
