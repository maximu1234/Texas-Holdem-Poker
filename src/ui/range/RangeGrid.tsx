import { useState } from "react";
import type { Card } from "../../domain/card.js";
import { fullRange, openingRange, withClassWeight, type Position, type RangeModel } from "../../math/range.js";
import { formatDecimal, formatShare } from "../format.js";
import { AXIS, axisLabel, cellSnapshot, classNotation } from "./matrix.js";

const POSITIONS: readonly { id: Position; label: string }[] = [
  { id: "UTG", label: "UTG — раннее открытие" },
  { id: "HJ", label: "HJ — хиджек" },
  { id: "CO", label: "CO — катофф" },
  { id: "BTN", label: "BTN — баттон" },
  { id: "SB", label: "SB — малый блайнд" },
  { id: "BB", label: "BB — защита большого блайнда" },
];

export function RangeGrid({
  title,
  range,
  blockers,
  note,
  onRange,
  onNote,
}: {
  title: string;
  range: RangeModel;
  blockers: readonly Card[];
  note: string;
  onRange: (range: RangeModel) => void;
  onNote: (note: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const snapshot = selected ? cellSnapshot(range, blockers, selected) : null;

  function paint(notation: string, weight: number) {
    onRange(withClassWeight(range, notation, weight));
    onNote(note.includes("изменён") ? note : `${note} Веса изменены вручную.`);
    setMessage(null);
  }

  function choose(notation: string) {
    const cell = cellSnapshot(range, blockers, notation);
    setSelected(notation);
    setDraft(String(cell.weight));
    setMessage(null);
  }

  function applyDraft() {
    if (!selected) return;
    if (draft.trim() === "") {
      setMessage("Вес не задан");
      return;
    }
    const value = Number(draft.replace(",", "."));
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      setMessage("Вес клетки от 0 до 1");
      return;
    }
    paint(selected, value);
  }

  return (
    <section className="range-editor" aria-label={title}>
      <header>
        <h3>{title}</h3>
        <p>{note}</p>
        <p className="hint">
          Метка весов: {range.weightModel === "heuristic" ? "учебная эвристика" : "заданы явно"}.
          {range.position ? ` Позиция шаблона: ${range.position}.` : ""}
          {range.role === "defend" ? " Роль: защита." : ""}
          {range.role === "open" ? " Роль: открытие." : ""}
        </p>
      </header>
      <label>
        Шаблон {title}
        <select
          aria-label={`Шаблон ${title}`}
          defaultValue=""
          onChange={(event) => {
            const value = event.target.value;
            if (value === "all") {
              onRange(fullRange());
              onNote("Все комбинации с весом 1. Это не учебный шаблон позиции.");
              setSelected(null);
              return;
            }
            if (!value) return;
            onRange(openingRange(value as Position));
            onNote(`Учебный шаблон ${value}. Эвристика для занятия, без претензии на решение.`);
            setSelected(null);
          }}
        >
          <option value="">Загрузить шаблон</option>
          {POSITIONS.map((position) => (
            <option key={position.id} value={position.id}>
              {position.label}
            </option>
          ))}
          <option value="all">Все комбинации</option>
        </select>
      </label>
      <div className="matrix-scroll">
        <div className="matrix" role="grid" aria-label={`Сетка ${title}`}>
          <div className="axis-line">
            <span />
            {AXIS.map((rank) => (
              <span key={`col-${rank}`} className="axis">
                {axisLabel(rank)}
              </span>
            ))}
          </div>
          {AXIS.map((rowRank, row) => (
            <div key={`line-${rowRank}`} className="axis-line">
              <span className="axis">{axisLabel(rowRank)}</span>
              {AXIS.map((_, column) => {
                const notation = classNotation(row, column);
                const cell = cellSnapshot(range, blockers, notation);
                const shape = row === column ? "pair" : column > row ? "suited" : "offsuit";
                return (
                  <button
                    key={notation}
                    type="button"
                    className={`cell ${shape}${cell.blocked ? " blocked" : ""}${selected === notation ? " selected" : ""}`}
                    style={{ ["--w" as string]: String(cell.weight) }}
                    aria-pressed={selected === notation}
                    aria-label={`${notation}. Сырой вес ${formatDecimal(cell.weight)}. Живых ${cell.live} из ${cell.combos}.`}
                    onClick={() => choose(notation)}
                  >
                    {cell.blocked ? cell.live : cell.weight > 0 ? "●" : ""}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {snapshot ? (
        <div className="cell-panel">
          <h4>{snapshot.notation}</h4>
          <label>
            Вес клетки
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              aria-label={`Вес клетки ${title}`}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <div className="row-actions">
            <button type="button" onClick={applyDraft}>
              Записать вес
            </button>
            <button type="button" onClick={() => { setDraft("0"); paint(snapshot.notation, 0); }}>
              Обнулить
            </button>
          </div>
          <dl className="facts">
            <div>
              <dt>Сырой вес на комбинацию</dt>
              <dd>{formatDecimal(snapshot.weight)}</dd>
            </div>
            <div>
              <dt>Сумма сырых весов</dt>
              <dd>{formatDecimal(snapshot.rawSum)}</dd>
            </div>
            <div>
              <dt>Эффективный вес</dt>
              <dd>{formatDecimal(snapshot.effectiveSum)}</dd>
            </div>
            <div>
              <dt>Комбинации</dt>
              <dd>
                {snapshot.live} живых из {snapshot.combos}
              </dd>
            </div>
            <div>
              <dt>Доля диапазона</dt>
              <dd>{snapshot.share === null ? "нет живого веса" : formatShare(snapshot.share)}</dd>
            </div>
          </dl>
          {snapshot.blocked ? <p>Часть комбинаций заблокирована. Сырой вес при этом не переписывается.</p> : null}
          {message ? <p className="error" role="alert">{message}</p> : null}
        </div>
      ) : (
        <p className="hint">Выберите клетку. Пара на диагонали, выше неё одномастные, ниже разномастные.</p>
      )}
    </section>
  );
}

