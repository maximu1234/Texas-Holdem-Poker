import { useState } from "react";
import { parseCards, type Rank, type Suit } from "../../domain/card.js";
import type { HandCategory } from "../../domain/hand.js";
import { hashParam, hashScreen } from "../calc/drill-link.js";
import { CardPicker } from "../cards/CardPicker.js";
import { emptyGroups, selectionError, type CardGroups, type SlotSpec } from "../cards/selection.js";
import { runOuts, TARGETS, type OutsView } from "../calc/views.js";
import { formatCard, formatCardList, formatCount, formatMethod, formatPoints, formatShare } from "../format.js";
import { Facts, Pending, ToolScreen } from "../ToolScreen.js";

const SLOTS: readonly SlotSpec[] = [
  { id: "hero", title: "Карман", hint: "ровно 2 карты", min: 2, max: 2 },
  { id: "board", title: "Борд", hint: "3 карты на флопе или 4 на тёрне", min: 3, max: 4, counts: [3, 4] },
];

function seededOuts(): CardGroups {
  const empty = emptyGroups(SLOTS);
  if (hashScreen() !== "outs") return empty;
  try {
    const hole = hashParam("hole");
    const board = hashParam("board");
    return {
      ...empty,
      hero: hole ? parseCards(hole) : [],
      board: board ? parseCards(board) : [],
    };
  } catch {
    return empty;
  }
}

export function OutsCalculator() {
  const seeded = seededOuts();
  const [groups, setGroups] = useState<CardGroups>(seeded);
  const fromDrill = (seeded.hero?.length ?? 0) > 0;
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OutsView | null>(null);
  const problem = selectionError(SLOTS, groups) ?? (target === "" ? "Категория не выбрана." : null);
  const label = TARGETS.find((item) => item.id === target)?.label ?? "";

  function calculate() {
    if (!target || selectionError(SLOTS, groups)) return;
    try {
      setResult(runOuts(groups.hero ?? [], groups.board ?? [], target as HandCategory));
      setError(null);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : "Расчёт не выполнен");
    }
  }

  return (
    <ToolScreen
      title="Калькулятор аутсов"
      lead="Список карт, которые доводят руку до выбранной категории, точная вероятность и рядом правило 2 и 4. Без диапазона соперника это не чистые выигрышные аутсы и не доля банка."
      entry={
        <>
          <CardPicker
            slots={SLOTS}
            groups={groups}
            onGroups={(next) => {
              setGroups(next);
              setResult(null);
              setError(null);
            }}
          />
          <label>
            Категория
            <select
              aria-label="Категория аутсов"
              value={target}
              onChange={(event) => {
                setTarget(event.target.value);
                setResult(null);
              }}
            >
              <option value="">Выберите категорию</option>
              {TARGETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          {fromDrill ? (
            <p className="hint">Пример из упражнения Academy. Карты можно убрать или заменить. Категорию выберите сами.</p>
          ) : null}
          {problem ? <p className="hint">{problem}</p> : null}
          <button type="button" onClick={calculate} disabled={problem !== null}>
            Показать аутсы
          </button>
        </>
      }
      result={
        <>
          {error ? <p className="error" role="alert">{error}</p> : null}
          {result ? (
            <>
              <Facts
                rows={[
                  { label: "Что введено", value: `Карман ${formatCardList(groups.hero ?? [])}. Борд ${formatCardList(groups.board ?? [])}. Категория: ${label}.` },
                  { label: "Что рассчитано", value: "карты до категории и точная вероятность" },
                  { label: "Аутсов", value: formatCount(result.exact.outs), testId: "outs-count" },
                  { label: "Точная вероятность на следующей карте", value: `${result.exact.outs} / ${result.exact.unseen}, ${formatShare(result.exact.nextCard)}`, testId: "outs-next" },
                  {
                    label: "Точная вероятность к риверу",
                    value: result.exact.twoCards === null ? "осталась одна карта" : formatShare(result.exact.twoCards),
                    testId: "outs-river",
                  },
                  { label: "Метод точного расчёта", value: formatMethod(result.exact.method) },
                  { label: "Погрешность точного расчёта", value: "нет" },
                ]}
              />
              <aside className="heuristic">
                <h3>Правило 2 и 4</h3>
                <Facts
                  rows={[
                    { label: "Метод", value: formatMethod(result.heuristic.method), testId: "outs-heuristic-method" },
                    { label: "Одна карта, эвристика", value: formatShare(result.heuristic.oneCard), testId: "outs-heuristic-one" },
                    { label: "Две карты, эвристика", value: formatShare(result.heuristic.twoCards), testId: "outs-heuristic-two" },
                    { label: "Разница на следующей карте", value: formatPoints(result.nextGap), testId: "outs-gap-next" },
                    {
                      label: "Разница к риверу",
                      value: result.riverGap === null ? "к риверу точная вероятность не считается" : formatPoints(result.riverGap),
                      testId: "outs-gap-river",
                    },
                  ]}
                />
                <p>Эвристика стоит рядом с точной вероятностью и её не заменяет.</p>
              </aside>
              <p>
                Карты:{" "}
                {result.exact.cards.map((card) => formatCard({ rank: card.rank as Rank, suit: card.suit as Suit })).join(" ") || "нет"}.
              </p>
            </>
          ) : (
            <Pending>Результата ещё нет. Категория сама не подставляется.</Pending>
          )}
        </>
      }
    />
  );
}
