import { useState } from "react";
import { hashParam, hashScreen } from "../calc/drill-link.js";
import { runPot, type PotView } from "../calc/views.js";
import { formatChips, formatMethod, formatRatio, formatShare } from "../format.js";
import { Facts, Pending, ToolScreen } from "../ToolScreen.js";

function seededPot(): { pot: string; call: string } {
  if (hashScreen() !== "odds") return { pot: "", call: "" };
  return { pot: hashParam("pot"), call: hashParam("call") };
}

export function PotCalculator() {
  const seed = seededPot();
  const [mode, setMode] = useState<"after" | "before">("after");
  const [potAfter, setPotAfter] = useState(seed.pot);
  const [potBefore, setPotBefore] = useState("");
  const [bet, setBet] = useState("");
  const [toCall, setToCall] = useState(seed.call);
  const [equity, setEquity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PotView | null>(null);

  function change(update: () => void) {
    update();
    setResult(null);
    setError(null);
  }

  function calculate() {
    try {
      const next = runPot({ mode, potBefore, bet, potAfter, toCall, equityPercent: equity });
      if (!next) {
        setResult(null);
        setError("Нужны банк и колл. Пустые поля не заменяются нулём.");
        return;
      }
      setResult(next);
      setError(null);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : "Расчёт не выполнен");
    }
  }

  const entered =
    mode === "after"
      ? `Банк после ставки ${potAfter || "не задан"}. Колл ${toCall || "не задан"}.`
      : `Банк до ставки ${potBefore || "не задан"}. Ставка соперника ${bet || "не задана"}. Колл ${toCall || "не задан"}.`;

  return (
    <ToolScreen
      title="Калькулятор пот-оддсов"
      lead="Требуемая доля банка, чтобы колл набрал нулевое EV. Это порог из банка и колла. Ваша эквити сюда не подставляется, пока вы сами её не введёте."
      entry={
        <>
          <div className="choice">
            <label>
              <input type="radio" name="pot-mode" checked={mode === "after"} onChange={() => change(() => setMode("after"))} />
              Банк уже включает ставку
            </label>
            <label>
              <input type="radio" name="pot-mode" checked={mode === "before"} onChange={() => change(() => setMode("before"))} />
              Банк до ставки соперника
            </label>
          </div>
          {mode === "after" ? (
            <label>
              Банк после ставки, до нашего колла
              <input inputMode="decimal" value={potAfter} onChange={(event) => change(() => setPotAfter(event.target.value))} />
            </label>
          ) : (
            <>
              <label>
                Банк до ставки
                <input inputMode="decimal" value={potBefore} onChange={(event) => change(() => setPotBefore(event.target.value))} />
              </label>
              <label>
                Ставка соперника
                <input inputMode="decimal" value={bet} onChange={(event) => change(() => setBet(event.target.value))} />
              </label>
            </>
          )}
          <label>
            Сумма нашего колла
            <input inputMode="decimal" value={toCall} onChange={(event) => change(() => setToCall(event.target.value))} />
          </label>
          <label>
            Эквити, %
            <input inputMode="decimal" value={equity} onChange={(event) => change(() => setEquity(event.target.value))} />
          </label>
          <p className="hint">Поле эквити можно оставить пустым. 30 означает 30 %.</p>
          <button type="button" onClick={calculate}>
            Посчитать пот-оддсы
          </button>
        </>
      }
      result={
        <>
          {error ? <p className="error" role="alert">{error}</p> : null}
          {result ? (
            <Facts
              rows={[
                { label: "Что введено", value: `${entered} Эквити ${equity.trim() === "" ? "не введена" : `${equity} %`}.` },
                { label: "Что рассчитано", value: "требуемая эквити и отношение банка к коллу" },
                { label: "Банк в формуле", value: `${result.odds.pot} фишек` },
                { label: "Колл в формуле", value: `${result.odds.toCall} фишек` },
                { label: "Требуемая эквити", value: formatShare(result.odds.requiredEquity), testId: "required-equity" },
                { label: "Банк к коллу", value: formatRatio(result.odds.ratio), testId: "pot-ratio" },
                { label: "Метод", value: "точный расчёт" },
                { label: "Погрешность", value: "нет, отношение точное" },
                {
                  label: "EV колла",
                  value: result.call ? formatChips(result.call.ev) : "не считается: эквити не введена",
                  testId: "call-ev",
                },
                { label: "Единицы EV", value: result.call ? "фишки относительно текущего решения" : "нет" },
              ]}
            />
          ) : (
            <Pending>Результата ещё нет.</Pending>
          )}
          {result?.call ? <p className="hint">Метод EV: {formatMethod("exact")}. Уже вложенные фишки в это число не входят.</p> : null}
        </>
      }
    />
  );
}
