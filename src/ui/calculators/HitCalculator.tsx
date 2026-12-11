import { useState } from "react";
import type { HandCategory } from "../../domain/hand.js";
import type { Rank, Suit } from "../../domain/card.js";
import { CardPicker } from "../cards/CardPicker.js";
import { emptyGroups, selectionError, type CardGroups, type SlotSpec } from "../cards/selection.js";
import { runHit, TARGETS } from "../calc/views.js";
import type { CategoryOutsResult } from "../../math/types.js";
import { formatCard, formatCardList, formatCount, formatMethod, formatShare } from "../format.js";
import { Facts, Pending, ToolScreen } from "../ToolScreen.js";

const SLOTS: readonly SlotSpec[] = [
  { id: "hero", title: "Карман", hint: "ровно 2 карты", min: 2, max: 2 },
  { id: "board", title: "Борд", hint: "3 карты на флопе или 4 на тёрне", min: 3, max: 4, counts: [3, 4] },
];

export function HitCalculator() {
  const [groups, setGroups] = useState<CardGroups>(() => emptyGroups(SLOTS));
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CategoryOutsResult | null>(null);
  const problem = selectionError(SLOTS, groups) ?? (target === "" ? "Категория не выбрана." : null);

  function calculate() {
    if (!target || selectionError(SLOTS, groups)) return;
    try {
      setResult(runHit(groups.hero ?? [], groups.board ?? [], target as HandCategory));
      setError(null);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : "Расчёт не выполнен");
    }
  }

  const label = TARGETS.find((item) => item.id === target)?.label ?? "";

  return (
    <ToolScreen
      title="Шанс собрать категорию"
      lead="Вероятность добрать выбранную категорию на следующей карте и, если остались две карты, к риверу. Доля банка против соперника здесь не считается."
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
              aria-label="Категория"
              value={target}
              onChange={(event) => {
                setTarget(event.target.value);
                setResult(null);
                setError(null);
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
          {problem ? <p className="error">{problem}</p> : null}
          <button type="button" onClick={calculate} disabled={problem !== null}>
            Посчитать шанс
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
                  { label: "Что рассчитано", value: "вероятность категории" },
                  { label: "Аутсов", value: formatCount(result.outs) },
                  { label: "На следующей карте", value: `${result.outs} / ${result.unseen}, ${formatShare(result.nextCard)}`, testId: "hit-next" },
                  {
                    label: "К риверу",
                    value: result.twoCards === null ? "осталась одна карта" : formatShare(result.twoCards),
                    testId: "hit-river",
                  },
                  { label: "Метод", value: formatMethod(result.method) },
                  { label: "Погрешность", value: "нет, расчёт точный" },
                  { label: "Единицы", value: "вероятность и число карт" },
                ]}
              />
              <p>Карты: {result.cards.map((card) => formatCard({ rank: card.rank as Rank, suit: card.suit as Suit })).join(" ") || "нет"}.</p>
            </>
          ) : (
            <Pending>Результата ещё нет. Пустая категория не заменяется нулём.</Pending>
          )}
        </>
      }
    />
  );
}
