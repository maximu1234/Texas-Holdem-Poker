import { useEffect, useMemo, useState } from "react";
import { aggregateDecisions, attemptRegrade } from "../../academy/analytics.js";
import { bootstrapAcademy } from "../../academy/bootstrap.js";
import {
  checkMathAnswer,
  checkMixAwareness,
  createMixAwarenessDrill,
  createPotOddsDrill,
  type MixAwarenessDrill,
} from "../../academy/drills.js";
import { runDiagnostic } from "../../academy/diagnostic.js";
import { exploitFromDecisions } from "../../academy/exploit.js";
import { separateEconomicDisplays } from "../../academy/mtt.js";
import { buildNextStudyPlan } from "../../academy/next-study.js";
import { CURRICULUM_V1, getNode, isMastered } from "../../academy/curriculum.js";
import { createSrsItem, dueSrsItems, upsertSrs } from "../../academy/srs.js";
import { applyLayerEvidence, ensurePlayerModel } from "../../academy/player-model.js";
import {
  addSessionNote,
  noteMisconception,
  recordRetentionAnswer,
  reassessmentSchedule,
  transferReport,
} from "../../academy/teaching.js";
import { icmEquities } from "../../math/icm.js";
import { coverageMap, postflopPracticeSpots } from "../../strategy/postflop.js";
import type { DecisionRecord } from "../../strategy/types.js";
import {
  ACADEMY_SETTINGS_DEFAULT,
  emptyPlayerModel,
  type PlayerModel,
} from "../../persist/types.js";

type DrillFeedback = { ok: boolean; detail: string } | null;

export function AcademyHubScreen() {
  const runtime = useMemo(() => bootstrapAcademy(), []);
  const [model, setModel] = useState<PlayerModel>(emptyPlayerModel());
  const [status, setStatus] = useState("Загрузка…");

  const potDrill = useMemo(() => createPotOddsDrill(100, 50), []);
  const [potAnswer, setPotAnswer] = useState("");
  const [potFeedback, setPotFeedback] = useState<DrillFeedback>(null);
  const [potAttempted, setPotAttempted] = useState(false);

  const [mixDrill, setMixDrill] = useState<MixAwarenessDrill | null>(null);
  const [mixSelected, setMixSelected] = useState<string[]>([]);
  const [mixFeedback, setMixFeedback] = useState<DrillFeedback>(null);
  const [mixAttempted, setMixAttempted] = useState(false);

  const [diagAnswers, setDiagAnswers] = useState({
    potOdds: null as boolean | null,
    unopened: null as boolean | null,
    facingOpen: null as boolean | null,
  });
  const [diagMode, setDiagMode] = useState<"live" | "demo">("live");
  const [diagMsg, setDiagMsg] = useState<string | null>(null);
  const [records, setRecords] = useState<DecisionRecord[]>([]);
  const [icmStacks, setIcmStacks] = useState("70, 30");
  const [icmPayouts, setIcmPayouts] = useState("100, 50");
  const [icmText, setIcmText] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [regradeText, setRegradeText] = useState<string | null>(null);
  const [retentionText, setRetentionText] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const existing = await runtime.adapter.getPlayerModel();
      setModel(ensurePlayerModel(existing));
      setRecords(await runtime.adapter.listDecisions());
      const settings = (await runtime.adapter.getSettings()) ?? ACADEMY_SETTINGS_DEFAULT;
      await runtime.adapter.saveSettings(settings);
      const ds = runtime.store.get(runtime.educationalDatasetId);
      const node = [...(ds?.nodes.values() ?? [])].find((n) => n.handKey === "AKo");
      if (node) {
        setMixDrill(
          createMixAwarenessDrill({
            id: "mix-ako-utg",
            handKey: "AKo",
            mix: node.mix,
          }),
        );
      }
      setStatus(
        `Датасет ${runtime.educationalDatasetId} (educational-chart). Persist: ${runtime.adapter.name}.`,
      );
    })();
  }, [runtime]);

  const plan = useMemo(() => buildNextStudyPlan(model), [model]);
  const due = useMemo(() => dueSrsItems(model), [model]);
  const analytics = useMemo(() => aggregateDecisions(records), [records]);
  const exploit = useMemo(() => exploitFromDecisions(records), [records]);
  const coverage = useMemo(() => coverageMap(runtime.store), [runtime.store]);
  const postflopSpots = useMemo(() => postflopPracticeSpots(runtime.store), [runtime.store]);
  const transfer = transferReport(model);
  const schedule = reassessmentSchedule();

  async function persist(next: PlayerModel) {
    setModel(next);
    await runtime.adapter.savePlayerModel(next);
  }

  function showIcm() {
    const stacks = icmStacks.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n));
    const payouts = icmPayouts.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n));
    const result = icmEquities(stacks, payouts);
    if (!("method" in result)) {
      setIcmText(result.reason);
      return;
    }
    const shown = separateEconomicDisplays({
      chipEv: null,
      icmMonetaryEv: result.equities[0] ?? null,
    });
    setIcmText(
      `${result.method}: ${result.equities.map((n) => n.toFixed(2)).join(", ")}. ` +
        `Сумма не с chip EV (combined=${String(shown.combined)}).`,
    );
  }

  async function saveNote() {
    const next = addSessionNote(ensurePlayerModel(model), noteText);
    setNoteText("");
    await persist(next);
  }

  async function submitRetention() {
    const raw = potAnswer.trim().replace(",", ".");
    const value = Number(raw);
    const ok = Number.isFinite(value) && checkMathAnswer(potDrill, value);
    const next = recordRetentionAnswer(ensurePlayerModel(model), {
      evidenceId: `retention:${potDrill.id}:${ok ? "pass" : "fail"}`,
      nodeId: "foundations-pot-odds",
      correct: ok,
    });
    setRetentionText(ok ? "Перепроверка зачтена как retention." : "Перепроверка не зачтена.");
    await persist(next);
  }

  async function submitPotOdds() {
    if (potAttempted) return;
    const raw = potAnswer.trim().replace(",", ".");
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      setPotFeedback({ ok: false, detail: "Введите число (требуемое эквити)." });
      return;
    }
    const ok = checkMathAnswer(potDrill, value);
    setPotAttempted(true);
    setPotFeedback({
      ok,
      detail: ok ? `Верно: ${potDrill.expected}` : `Неверно. Ожидалось ${potDrill.expected}`,
    });
    if (ok) {
      const next = applyLayerEvidence(ensurePlayerModel(model), {
        evidenceId: `drill:${potDrill.id}:knowledge`,
        nodeId: "foundations-pot-odds",
        layer: "knowledge",
        success: true,
      });
      await persist(next);
    } else {
      const next = noteMisconception(ensurePlayerModel(model), {
        id: "pot-odds-formula",
        pattern: "pot-odds-wrong-number",
      });
      await persist(next);
    }
  }

  async function submitMix() {
    if (!mixDrill || mixAttempted) return;
    if (mixSelected.length === 0) {
      setMixFeedback({ ok: false, detail: "Выберите хотя бы одно действие." });
      return;
    }
    const ok = checkMixAwareness(mixDrill, mixSelected);
    setMixAttempted(true);
    setMixFeedback({
      ok,
      detail: ok
        ? `Верно: ${mixDrill.correctInMixActions.join(", ")}`
        : `Неверно. В миксе: ${mixDrill.correctInMixActions.join(", ")}`,
    });
    if (ok) {
      const next = applyLayerEvidence(ensurePlayerModel(model), {
        evidenceId: `drill:${mixDrill.id}:recognition`,
        nodeId: "cash6-preflop-unopened",
        layer: "recognition",
        success: true,
      });
      await persist(next);
    }
  }

  function toggleMix(action: string) {
    if (mixAttempted) return;
    setMixSelected((prev) =>
      prev.includes(action) ? prev.filter((a) => a !== action) : [...prev, action],
    );
  }

  async function submitDiagnostic() {
    const answers = [];
    if (diagAnswers.potOdds != null) {
      answers.push({
        nodeId: "foundations-pot-odds",
        correct: diagAnswers.potOdds,
        layer: "knowledge" as const,
      });
    }
    if (diagAnswers.unopened != null) {
      answers.push({
        nodeId: "cash6-preflop-unopened",
        correct: diagAnswers.unopened,
        layer: "recognition" as const,
      });
    }
    if (diagAnswers.facingOpen != null) {
      answers.push({
        nodeId: "cash6-preflop-facing-open",
        correct: diagAnswers.facingOpen,
        layer: "application" as const,
      });
    }
    if (answers.length === 0) {
      setDiagMsg("Ответьте хотя бы на один вопрос.");
      return;
    }

    const { model: next, result } = runDiagnostic(model, answers, { mode: diagMode });
    if (!result) {
      setDiagMsg("Диагностика не выполнена.");
      return;
    }

    if (diagMode === "live") {
      let withSrs = next;
      for (const gap of result.gapNodeIds) {
        withSrs = upsertSrs(
          withSrs,
          createSrsItem({ id: `srs-${gap}`, nodeId: gap, skillLayer: "application" }),
        );
      }
      await persist(withSrs);
      setDiagMsg(result.summary);
    } else {
      setDiagMsg(result.summary);
    }
  }

  return (
    <main className="academy-hub">
      <h1>Personal Poker Academy</h1>
      <p className="academy-hub__status">{status}</p>

      <section className="academy-hub__section">
        <h2>Диагностика</h2>
        <label>
          Режим{" "}
          <select
            value={diagMode}
            onChange={(e) => setDiagMode(e.target.value as "live" | "demo")}
          >
            <option value="live">live (в профиль)</option>
            <option value="demo">demo (без записи)</option>
          </select>
        </label>
        <DiagQuestion
          label="Знаете формулу пот-оддсов?"
          value={diagAnswers.potOdds}
          onChange={(v) => setDiagAnswers((s) => ({ ...s, potOdds: v }))}
        />
        <DiagQuestion
          label="Узнаёте unopened RFI за столом?"
          value={diagAnswers.unopened}
          onChange={(v) => setDiagAnswers((s) => ({ ...s, unopened: v }))}
        />
        <DiagQuestion
          label="Уверенно играете BB vs open?"
          value={diagAnswers.facingOpen}
          onChange={(v) => setDiagAnswers((s) => ({ ...s, facingOpen: v }))}
        />
        <button type="button" onClick={() => void submitDiagnostic()}>
          Сдать диагностику
        </button>
        {diagMsg ? <p>{diagMsg}</p> : null}
        {model.diagnostic && diagMode === "live" ? (
          <p className="academy-hub__note">В профиле: {model.diagnostic.summary}</p>
        ) : null}
        <ul>
          {plan.items.map((item) => (
            <li key={item.nodeId}>
              <strong>{getNode(item.nodeId)?.titleRu ?? item.nodeId}</strong> — {item.reason}
            </li>
          ))}
        </ul>
        <p>SRS due: {due.length}</p>
      </section>

      <section className="academy-hub__section">
        <h2>Упражнение: пот-оддсы</h2>
        <p>{potDrill.promptRu}</p>
        <input
          type="text"
          inputMode="decimal"
          value={potAnswer}
          disabled={potAttempted}
          onChange={(e) => setPotAnswer(e.target.value)}
          aria-label="Ответ пот-оддсы"
        />
        <button type="button" disabled={potAttempted} onClick={() => void submitPotOdds()}>
          Проверить
        </button>
        {potFeedback ? (
          <p data-testid="pot-feedback">{potFeedback.ok ? "OK: " : "Fail: "}{potFeedback.detail}</p>
        ) : null}
      </section>

      <section className="academy-hub__section">
        <h2>Упражнение: mix-awareness</h2>
        {mixDrill ? (
          <>
            <p>{mixDrill.promptRu}</p>
            {(["fold", "check", "call", "raise"] as const).map((action) => (
              <label key={action} style={{ marginRight: "0.75rem" }}>
                <input
                  type="checkbox"
                  checked={mixSelected.includes(action)}
                  disabled={mixAttempted}
                  onChange={() => toggleMix(action)}
                />{" "}
                {action}
              </label>
            ))}
            <button type="button" disabled={mixAttempted} onClick={() => void submitMix()}>
              Проверить микс
            </button>
            {mixFeedback ? (
              <p data-testid="mix-feedback">{mixFeedback.ok ? "OK: " : "Fail: "}{mixFeedback.detail}</p>
            ) : null}
          </>
        ) : (
          <p>Микс AKo недоступен в текущем датасете.</p>
        )}
      </section>

      <section className="academy-hub__section">
        <h2>Curriculum</h2>
        <ul>
          {CURRICULUM_V1.map((n) => (
            <li key={n.id}>
              {n.titleRu} {isMastered(model, n.id) ? "✓" : "·"}
            </li>
          ))}
        </ul>
      </section>

      <section className="academy-hub__section">
        <h2>Постфлоп-библиотека</h2>
        <p data-testid="postflop-coverage">
          {postflopSpots.length === 0
            ? "Библиотека пуста: solver export не загружен (OD-1). Покрытие — это манифест, не весь постфлоп."
            : `Спотов в библиотеке: ${postflopSpots.length}.`}
        </p>
        <ul>
          {coverage.map((entry) => (
            <li key={entry.datasetId}>
              {entry.datasetId} · {entry.qualityLabel} · {entry.objective}
              {entry.postflop ? ` · lineTags ${entry.postflop.lineTags.join(", ")}` : ""}
            </li>
          ))}
        </ul>
      </section>

      <section className="academy-hub__section">
        <h2>Аналитика</h2>
        <p data-testid="analytics-lanes">
          Полосы:{" "}
          {analytics.lanes.length === 0
            ? "пока нет решений"
            : analytics.lanes.map((lane) => `${lane.method} n=${lane.n}`).join("; ")}
          . Общая точность без подписи не считается.
        </p>
        <p>
          Chip EV loss: {analytics.chipEvLoss.total ?? "нет"} ({analytics.chipEvLoss.samples}). ICM
          monetary EV loss: {analytics.icmMonetaryEvLoss.total ?? "нет"} (
          {analytics.icmMonetaryEvLoss.samples}). Серии не складываются.
        </p>
        <p data-testid="leak-gate">Утечки: {analytics.leakGate.blockedReason}.</p>
        <button
          type="button"
          onClick={() => {
            const result = attemptRegrade();
            setRegradeText(result.applied ? "применено" : result.reason);
          }}
        >
          Пересчитать оценки
        </button>
        {regradeText ? <p>{regradeText}</p> : null}
      </section>

      <section className="academy-hub__section">
        <h2>ICM</h2>
        <label>
          Стеки
          <input
            aria-label="Стеки ICM"
            value={icmStacks}
            onChange={(event) => setIcmStacks(event.target.value)}
          />
        </label>
        <label>
          Выплаты
          <input
            aria-label="Выплаты ICM"
            value={icmPayouts}
            onChange={(event) => setIcmPayouts(event.target.value)}
          />
        </label>
        <button type="button" onClick={showIcm}>
          Посчитать ICM
        </button>
        {icmText ? <p data-testid="icm-result">{icmText}</p> : null}
        <p className="academy-hub__note">PKO не готов. Кэш-стол эту формулу не использует.</p>
      </section>

      <section className="academy-hub__section">
        <h2>Baseline и exploit</h2>
        <p data-testid="exploit-panel">
          Авто-рекомендация exploit: выключена ({exploit.reason}). Наблюдений: {exploit.observationCount}.
          Fold rate: {exploit.foldRate == null ? "нет" : exploit.foldRate.toFixed(2)}. Источник:{" "}
          {exploit.evidence.kind}.
        </p>
      </section>

      <section className="academy-hub__section">
        <h2>Перенос и перепроверка</h2>
        <p data-testid="transfer-status">
          Количественный transfer: {transfer.quantitative} ({transfer.reason}). Заметок: {transfer.noteCount}.
          Расписание: {schedule.reason}.
        </p>
        <label>
          Заметка о сессии
          <input
            aria-label="Заметка о сессии"
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
          />
        </label>
        <button type="button" onClick={() => void saveNote()}>
          Сохранить заметку
        </button>
        <button type="button" onClick={() => void submitRetention()}>
          Перепроверка пот-оддсов
        </button>
        {retentionText ? <p>{retentionText}</p> : null}
        {model.misconceptions && model.misconceptions.length > 0 ? (
          <p data-testid="misconceptions">
            Ошибки паттерна: {model.misconceptions.map((item) => `${item.pattern}×${item.n}`).join(", ")}
          </p>
        ) : null}
      </section>

      <p className="academy-hub__note">
        Baseline label: educational-chart. Солверный эталон не утверждается без подтверждённого
        provenance. OD-1…OD-12 открыты. Решения за столом пишутся в Academy до хода движка.
      </p>
    </main>
  );
}

function DiagQuestion(props: {
  label: string;
  value: boolean | null;
  onChange: (v: boolean) => void;
}) {
  return (
    <fieldset>
      <legend>{props.label}</legend>
      <label>
        <input
          type="radio"
          name={props.label}
          checked={props.value === true}
          onChange={() => props.onChange(true)}
        />{" "}
        Да
      </label>{" "}
      <label>
        <input
          type="radio"
          name={props.label}
          checked={props.value === false}
          onChange={() => props.onChange(false)}
        />{" "}
        Нет
      </label>
    </fieldset>
  );
}
