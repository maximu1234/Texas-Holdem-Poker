import { useState } from "react";
import type { OutcomeEvResult } from "../../math/odds.js";
import { hashParam, hashScreen } from "../calc/drill-link.js";
import { runEv, type EvPreset } from "../calc/views.js";
import { formatChips, formatShare } from "../format.js";
import { Facts, Pending, ToolScreen } from "../ToolScreen.js";

const EMPTY = { pot: "", toCall: "", equity: "", fold: "", loss: "", potWon: "" };

function seededEv(): typeof EMPTY {
  if (hashScreen() !== "ev") return EMPTY;
  return {
    ...EMPTY,
    pot: hashParam("pot"),
    toCall: hashParam("call"),
    equity: hashParam("equity"),
  };
}

export function EvCalculator() {
  const [preset, setPreset] = useState<EvPreset>("call");
  const [fields, setFields] = useState(seededEv);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OutcomeEvResult | null>(null);

  function update(key: keyof typeof EMPTY, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
    setResult(null);
    setError(null);
  }

  function switchPreset(next: EvPreset) {
    setPreset(next);
    setFields(EMPTY);
    setResult(null);
    setError(null);
  }

  function calculate() {
    try {
      const next = runEv(preset, fields);
      if (!next) {
        setResult(null);
        setError(
          preset === "call"
            ? "Нужны банк, колл и эквити. Пустая эквити не заменяется нулём."
            : "Частота фолда не задана, расчёт не выполнен.",
        );
        return;
      }
      setResult(next);
      setError(null);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : "Расчёт не выполнен");
    }
  }

  return (
    <ToolScreen
      title="Калькулятор EV"
      lead="Среднее число фишек по исходам, которые вы задаёте сами. EV фолда относительно текущего решения равно нулю. Уже вложенные фишки в расчёт не входят."
      entry={
        <>
          <div className="choice">
            {(
              [
                ["call", "Колл"],
                ["bluff", "Чистый блеф"],
                ["semibluff", "Полублеф"],
              ] as const
            ).map(([id, label]) => (
              <label key={id}>
                <input type="radio" name="ev-preset" checked={preset === id} onChange={() => switchPreset(id)} />
                {label}
              </label>
            ))}
          </div>
          {preset === "call" ? (
            <>
              <Field label="Банк до нашего колла" value={fields.pot} onChange={(value) => update("pot", value)} />
              <Field label="Сумма колла" value={fields.toCall} onChange={(value) => update("toCall", value)} />
              <Field label="Эквити, %" value={fields.equity} onChange={(value) => update("equity", value)} />
            </>
          ) : null}
          {preset === "bluff" ? (
            <>
              <Field label="Частота фолда, %" value={fields.fold} onChange={(value) => update("fold", value)} />
              <Field label="Банк, если соперник сбросил" value={fields.pot} onChange={(value) => update("pot", value)} />
              <Field label="Потеря, если соперник коллировал" value={fields.loss} onChange={(value) => update("loss", value)} />
            </>
          ) : null}
          {preset === "semibluff" ? (
            <>
              <Field label="Частота фолда, %" value={fields.fold} onChange={(value) => update("fold", value)} />
              <Field label="Банк, если соперник сбросил" value={fields.potWon} onChange={(value) => update("potWon", value)} />
              <Field label="Эквити при колле, %" value={fields.equity} onChange={(value) => update("equity", value)} />
              <Field label="Банк после колла соперника" value={fields.pot} onChange={(value) => update("pot", value)} />
              <Field label="Сумма колла" value={fields.toCall} onChange={(value) => update("toCall", value)} />
            </>
          ) : null}
          <p className="hint">Частота фолда остаётся пустой, пока вы её не введёте. 30 означает 30 %.</p>
          <button type="button" onClick={calculate}>
            Посчитать EV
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
                  { label: "Что рассчитано", value: "ожидаемая ценность введённых исходов" },
                  { label: "EV", value: formatChips(result.ev), testId: "ev-value" },
                  { label: "EV фолда", value: formatChips(result.foldEv), testId: "ev-fold" },
                  { label: "Единицы", value: "фишки" },
                  { label: "Погрешность", value: "нет, это сумма заданных исходов" },
                ]}
              />
              <div className="table-scroll">
                <table className="outcomes">
                  <caption>Исходы</caption>
                  <thead>
                    <tr>
                      <th>Исход</th>
                      <th>Вероятность</th>
                      <th>Фишки</th>
                      <th>Вклад</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.outcomes.map((outcome) => (
                      <tr key={outcome.label}>
                        <td>{outcome.label}</td>
                        <td>{formatShare(outcome.probability)}</td>
                        <td>{formatChips(outcome.chips)}</td>
                        <td>{formatChips(outcome.contribution)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <Pending>Результата ещё нет.</Pending>
          )}
        </>
      }
    />
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label>
      {label}
      <input inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
