import { useEffect, useMemo, useRef, useState } from "react";
import { aggregateDecisions, attemptRegrade } from "../../academy/analytics.js";
import { bootstrapAcademy } from "../../academy/bootstrap.js";
import {
  checkMathAnswer,
  checkMixAwareness,
  createCallEvDrill,
  createMixAwarenessDrill,
  createOutsDrill,
  createPotOddsDrill,
  type MathDrill,
  type MixAwarenessDrill,
} from "../../academy/drills.js";
import { runDiagnostic } from "../../academy/diagnostic.js";
import { exploitFromDecisions } from "../../academy/exploit.js";
import { separateEconomicDisplays } from "../../academy/mtt.js";
import { buildNextStudyPlan } from "../../academy/next-study.js";
import { CURRICULUM_V1, getNode, isMastered, prerequisitesMet } from "../../academy/curriculum.js";
import { createSrsItem, dueSrsItems, reviewSrsItem, upsertSrs } from "../../academy/srs.js";
import { ensurePlayerModel, recordCheckpoint } from "../../academy/player-model.js";
import { buildHandReplay, type HandReplay } from "../../academy/archive-replay.js";
import { openStoredReview } from "../../academy/review-open.js";
import { buildStudyPath } from "../../academy/study-path.js";
import { gradeSliceAnswer, POT_ODDS_SHARE_NOTE, repeatTopics, sliceChecks } from "../../academy/slice-check.js";
import { formatReviewAt, misconceptionLabel, nodeStatusRu, studentFacingCode } from "../../academy/progress-copy.js";
import { parseBackupText } from "../../persist/backup.js";
import { nodeKnowledge } from "../../academy/node-knowledge.js";
import {
  masteryBlockReason,
  nextPracticeTask,
  practiceTasks,
  publishedRowsForTask,
  recordTaskSuccess,
  type PracticeTask,
} from "../../academy/node-practice.js";
import {
  gradeRangeConstruction,
  rangeConstructionTasks,
  recordRangeConstruction,
  type RangeConstructionTask,
} from "../../academy/range-construction.js";
import { parseCards } from "../../domain/card.js";
import { drillCalculatorHash } from "../calc/drill-link.js";
import {
  addSessionNote,
  noteMisconception,
  recordRetentionAnswer,
  reassessmentSchedule,
  transferReport,
} from "../../academy/teaching.js";
import { icmEquities } from "../../math/icm.js";
import { coverageMap, postflopPracticeSpots } from "../../strategy/postflop.js";
import { STUDY_DEAL_ID } from "../../academy/study-deal.js";
import { HandImportPanel } from "./HandImportPanel.js";
import { LibraryQueryPanel } from "./LibraryQueryPanel.js";
import { EDUCATIONAL_6MAX_PREFLOP_VERSION } from "../../strategy/datasets/educational-6max-preflop.js";
import type { DecisionRecord } from "../../strategy/types.js";
import {
  ACADEMY_SETTINGS_DEFAULT,
  emptyPlayerModel,
  type PlayerModel,
  type SkillLayer,
} from "../../persist/types.js";

type DrillFeedback = { ok: boolean; detail: string } | null;

function cardLayer(nodeId: string): SkillLayer {
  return nodeId.startsWith("foundations-") ? "knowledge" : "recognition";
}

function studyReady(model: PlayerModel, nodeId: string): boolean {
  const node = getNode(nodeId);
  return !!node && prerequisitesMet(model, node);
}

function waitingCopy(model: PlayerModel, nodeId: string): string {
  const node = getNode(nodeId);
  const missing = (node?.prerequisites ?? []).filter((id) => !isMastered(model, id));
  if (missing.length > 0) {
    return `Сначала нужны: ${missing.map((id) => getNode(id)?.titleRu ?? id).join(", ")}.`;
  }
  return masteryBlockReason(nodeId) ?? "Предыдущие узлы ещё не закрыты.";
}

export function AcademyHubScreen() {
  const runtime = useMemo(() => bootstrapAcademy(), []);
  const [model, setModel] = useState<PlayerModel>(emptyPlayerModel());
  const [status, setStatus] = useState("Загрузка…");

  const potDrill = useMemo(() => createPotOddsDrill(100, 50), []);
  const outsDrill = useMemo(() => {
    const hole = parseCards("As Ks");
    return createOutsDrill([hole[0]!, hole[1]!], parseCards("Qs Js 2c"));
  }, []);
  const callDrill = useMemo(() => createCallEvDrill(0.4, 100, 50), []);
  const [potAnswer, setPotAnswer] = useState("");
  const [potFeedback, setPotFeedback] = useState<DrillFeedback>(null);
  const [potAttempted, setPotAttempted] = useState(false);
  const [outsAnswer, setOutsAnswer] = useState("");
  const [outsFeedback, setOutsFeedback] = useState<DrillFeedback>(null);
  const [outsAttempted, setOutsAttempted] = useState(false);
  const [callAnswer, setCallAnswer] = useState("");
  const [callFeedback, setCallFeedback] = useState<DrillFeedback>(null);
  const [callAttempted, setCallAttempted] = useState(false);
  const [selectedStudy, setSelectedStudy] = useState<string | null>(null);
  const [reviewLines, setReviewLines] = useState<string[] | null>(null);
  const [replay, setReplay] = useState<HandReplay | null>(null);
  const [viewFrame, setViewFrame] = useState<number | null>(null);
  const [gradedFrame, setGradedFrame] = useState<number | null>(null);
  const [srsNode, setSrsNode] = useState<string | null>(null);
  const [srsMsg, setSrsMsg] = useState<string | null>(null);
  const [practiceMsg, setPracticeMsg] = useState<string | null>(null);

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
  const [rangeTaskId, setRangeTaskId] = useState<string | null>(null);
  const [rangeSelected, setRangeSelected] = useState<string[]>([]);
  const [rangeFeedback, setRangeFeedback] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [sliceFeedback, setSliceFeedback] = useState<Record<string, string>>({});
  const backupFile = useRef<HTMLInputElement>(null);
  const checks = useMemo(() => sliceChecks(runtime.store), [runtime.store]);
  const topics = useMemo(() => repeatTopics(model, runtime.store), [model, runtime.store]);
  const akoRows = useMemo(() => {
    const task = practiceTasks("cash6-preflop-unopened", runtime.store).find((item) =>
      item.id.endsWith(":mix:UTG:AKo"),
    );
    return task ? publishedRowsForTask(runtime.store, task) : [];
  }, [runtime.store]);
  const nowMs = Date.now();
  const readyReviews = model.srs.filter(
    (item) => Date.parse(item.dueAt) <= nowMs && studyReady(model, item.nodeId),
  );
  const waitingReviews = model.srs.filter(
    (item) => Date.parse(item.dueAt) <= nowMs && !studyReady(model, item.nodeId),
  );
  const upcomingReviews = model.srs
    .filter((item) => Date.parse(item.dueAt) > nowMs)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  useEffect(() => {
    let cancelled = false;
    let ticket = 0;
    let ready = false;

    async function loadStored() {
      const mine = ++ticket;
      const existing = await runtime.adapter.getPlayerModel();
      const decisions = await runtime.adapter.listDecisions();
      if (cancelled || mine !== ticket) return;
      setModel(ensurePlayerModel(existing));
      setRecords(decisions);
      if (ready) return;
      ready = true;
      const settings = (await runtime.adapter.getSettings()) ?? ACADEMY_SETTINGS_DEFAULT;
      await runtime.adapter.saveSettings(settings);
      if (cancelled || mine !== ticket) return;
      const ds = runtime.store.get(
        runtime.educationalDatasetId,
        EDUCATIONAL_6MAX_PREFLOP_VERSION,
      );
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
    }

    void loadStored();
    const onHash = () => {
      const id = window.location.hash.replace(/^#/, "").split("?")[0] ?? "";
      if (id === "trainer") void loadStored();
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", onHash);
    };
  }, [runtime]);

  const plan = useMemo(() => buildNextStudyPlan(model), [model]);
  const path = useMemo(
    () => buildStudyPath({ model, plan, store: runtime.store, records }),
    [model, plan, runtime.store, records],
  );
  const due = useMemo(() => dueSrsItems(model), [model]);
  const evidenceIds = model.appliedEvidenceIds ?? [];
  const selectedLayers = selectedStudy
    ? (model.evidenceByNode[selectedStudy]?.layers ?? [])
    : [];
  const activeTask = selectedStudy
    ? nextPracticeTask(selectedStudy, selectedLayers, runtime.store, evidenceIds)
    : null;
  const srsTask = srsNode
    ? nextPracticeTask(
        srsNode,
        model.evidenceByNode[srsNode]?.layers ?? [],
        runtime.store,
        evidenceIds,
      ) ??
      practiceTasks(srsNode, runtime.store).find((task) => task.layer === "application") ??
      null
    : null;
  const analytics = useMemo(() => aggregateDecisions(records), [records]);
  const exploit = useMemo(() => exploitFromDecisions(records), [records]);
  const coverage = useMemo(() => coverageMap(runtime.store), [runtime.store]);
  const postflopSpots = useMemo(() => postflopPracticeSpots(runtime.store), [runtime.store]);
  const transfer = transferReport(model);
  const rangeTasks = useMemo(() => rangeConstructionTasks(runtime.store), [runtime.store]);
  const rangeTask =
    rangeTasks.find((task) => task.id === rangeTaskId) ?? rangeTasks[0] ?? null;
  const schedule = reassessmentSchedule();

  function chooseRangeTask(task: RangeConstructionTask) {
    setRangeTaskId(task.id);
    setRangeSelected([]);
    setRangeFeedback(null);
  }

  function toggleRangeHand(hand: string) {
    setRangeSelected((current) =>
      current.includes(hand) ? current.filter((item) => item !== hand) : [...current, hand],
    );
  }

  async function submitRange() {
    if (!rangeTask) return;
    const ok = gradeRangeConstruction(rangeTask, rangeSelected);
    if (!ok) {
      setRangeFeedback("Набор не совпал с опубликованными классами этой линии.");
      return;
    }
    await persist(recordRangeConstruction(ensurePlayerModel(model), rangeTask));
    setRangeFeedback(
      "Диапазон совпал с учебным чартом. Recognition и application не поставлены.",
    );
  }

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
    const task = practiceTasks("foundations-pot-odds", runtime.store).find(
      (item) => item.layer === "knowledge",
    );
    const checked = task ? gradeSliceAnswer(task, raw) : null;
    const ok = checked?.ok ?? checkMathAnswer(potDrill, value);
    setPotAttempted(true);
    setPotFeedback({
      ok,
      detail: checked
        ? ok
          ? `${checked.explanationRu} Записан слой knowledge. Узел не закрыт.`
          : checked.explanationRu
        : ok
          ? "Ответ совпал с существующей проверкой."
          : "Ответ не совпал с существующей проверкой.",
    });
    if (ok && task) {
      await persist(recordTaskSuccess(ensurePlayerModel(model), task, runtime.store));
    } else if (!ok) {
      const next = noteMisconception(ensurePlayerModel(model), {
        id: "pot-odds-formula",
        pattern: "Ошибка в проверке знания",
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
    const mixTask = practiceTasks("cash6-preflop-unopened", runtime.store).find(
      (task) => task.kind === "multi" && task.id.endsWith(":UTG:AKo"),
    );
    const checked = mixTask ? gradeSliceAnswer(mixTask, mixSelected.join(",")) : null;
    const ok = checked?.ok ?? checkMixAwareness(mixDrill, mixSelected);
    setMixAttempted(true);
    setMixFeedback({
      ok,
      detail: checked
        ? ok
          ? `${checked.explanationRu} Набор действий записан. Распознавание линии этим не закрыто.`
          : checked.explanationRu
        : ok
          ? `Верно: ${mixDrill.correctInMixActions.join(", ")}.`
          : `Неверно. В миксе: ${mixDrill.correctInMixActions.join(", ")}.`,
    });
    if (ok) {
      if (mixTask) {
        await persist(recordTaskSuccess(ensurePlayerModel(model), mixTask, runtime.store));
      } else {
        await persist(recordCheckpoint(ensurePlayerModel(model), `mix-awareness:${mixDrill.id}`));
      }
    }
  }

  async function submitMathDrill(
    drill: MathDrill,
    raw: string,
    nodeId: string,
    attempted: boolean,
    setFeedback: (value: DrillFeedback) => void,
    setAttempted: (value: boolean) => void,
  ) {
    if (attempted) return;
    const value = Number(raw.trim().replace(",", "."));
    if (!Number.isFinite(value)) {
      setFeedback({ ok: false, detail: "Введите число." });
      return;
    }
    const outsTask =
      drill.kind === "math-outs"
        ? practiceTasks("foundations-outs", runtime.store).find((item) => item.layer === "knowledge")
        : undefined;
    const checked = outsTask ? gradeSliceAnswer(outsTask, raw.trim().replace(",", ".")) : null;
    const ok = checked?.ok ?? checkMathAnswer(drill, value);
    setAttempted(true);
    if (ok && drill.kind === "math-call-ev") {
      await persist(recordCheckpoint(ensurePlayerModel(model), `math:${drill.id}`));
    } else if (ok && drill.kind === "math-outs") {
      const task = practiceTasks("foundations-outs", runtime.store).find(
        (item) => item.layer === "knowledge",
      );
      if (task) await persist(recordTaskSuccess(ensurePlayerModel(model), task, runtime.store));
    } else if (ok) {
      const task = practiceTasks(nodeId, runtime.store).find((item) => item.id === `${nodeId}:knowledge`);
      if (task) await persist(recordTaskSuccess(ensurePlayerModel(model), task, runtime.store));
    }
    setFeedback({
      ok,
      detail:
        !ok && checked
          ? checked.explanationRu
          : ok
            ? drill.kind === "math-call-ev"
              ? `Верно: ${drill.expected}. Это EV колла. Требуемое эквити не закрыто.`
              : drill.kind === "math-outs"
                ? `Верно: ${drill.expected}. Записан подсчёт аутсов. Фолд или колл из этого числа не следует.`
                : `Верно: ${drill.expected}. Записан слой knowledge. Узел не закрыт.`
            : `Неверно. Ожидалось ${drill.expected}`,
    });
  }

  async function openReview(record: DecisionRecord) {
    const snapshot = await runtime.adapter.getSnapshot(record.snapshotRef);
    if (!snapshot) {
      setReplay(null);
      setViewFrame(null);
      setGradedFrame(null);
      setReviewLines(["Снимок решения не найден."]);
      return;
    }
    const archive = await runtime.adapter.getArchive(snapshot.handArchiveId);
    const nextReplay = buildHandReplay({ snapshot, archive });
    setReplay(nextReplay);
    setViewFrame(nextReplay.gradedFrame);
    setGradedFrame(nextReplay.gradedFrame);
    setReviewLines(openStoredReview({ record, snapshot, store: runtime.store }).lines);
  }

  useEffect(() => {
    if (records.length === 0) {
      setReplay(null);
      setReviewLines(null);
      setViewFrame(null);
      setGradedFrame(null);
      return;
    }
    const latest = records.reduce((best, item) => (item.at >= best.at ? item : best));
    void openReview(latest);
  }, [records, runtime]);

  async function submitPractice(task: PracticeTask, answer: string) {
    const checked = gradeSliceAnswer(task, answer);
    let next = ensurePlayerModel(model);
    const hadLayer = next.evidenceByNode[task.nodeId]?.layers.includes(task.layer) ?? false;
    if (checked.ok) {
      next = recordTaskSuccess(next, task, runtime.store);
    } else {
      next = noteMisconception(next, {
        id: `miss-${task.id}`,
        pattern: misconceptionLabel(`practice-miss-${task.layer}`),
      });
    }
    await persist(next);
    const committed =
      checked.ok && !hadLayer && (next.evidenceByNode[task.nodeId]?.layers.includes(task.layer) ?? false);
    const closed =
      committed &&
      isMastered(next, task.nodeId) &&
      nextPracticeTask(
        task.nodeId,
        next.evidenceByNode[task.nodeId]?.layers ?? [],
        runtime.store,
        next.appliedEvidenceIds ?? [],
      ) == null;
    setPracticeMsg(
      checked.ok
        ? `${checked.explanationRu} ${
            committed
              ? `записан слой ${task.layer}.${closed ? " Узел закрыт." : " Следующее задание — для недостающего слоя."}`
              : `Проверка записана. Слой ${task.layer} ещё не поставлен.`
          }`
        : checked.explanationRu,
    );
  }

  async function submitSrs(answer: string) {
    if (!srsNode || !srsTask) {
      setSrsMsg("Для этого узла нет проверочной карточки. Повторение не засчитано.");
      return;
    }
    const item = due.find((entry) => entry.nodeId === srsNode);
    if (!item) {
      setSrsMsg("Карточка уже не в сроке.");
      return;
    }
    const checked = gradeSliceAnswer(srsTask, answer);
    const reviewed = reviewSrsItem(item, checked.ok ? "pass" : "fail");
    let next = upsertSrs(ensurePlayerModel(model), reviewed);
    if (checked.ok) {
      next = recordTaskSuccess(next, srsTask, runtime.store);
    } else {
      next = noteMisconception(next, {
        id: `srs-${srsNode}`,
        pattern: `Ошибка повторения: ${getNode(srsNode)?.titleRu ?? "учебный узел"}`,
      });
    }
    await persist(next);
    const stillOpen = nextPracticeTask(
      srsNode,
      next.evidenceByNode[srsNode]?.layers ?? [],
      runtime.store,
      next.appliedEvidenceIds ?? [],
    );
    const when = formatReviewAt(reviewed.dueAt);
    setSrsMsg(
      checked.ok
        ? `${checked.explanationRu} Следующее повторение: ${when}.${stillOpen ? " Узел не закрыт этим ответом." : ""}`
        : `${checked.explanationRu} Срок повторения обновлён: ${when}.`,
    );
    setSrsNode(null);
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

    const plannedModel =
      diagMode === "live"
        ? result.gapNodeIds.reduce(
            (current, gap) =>
              upsertSrs(
                current,
                createSrsItem({
                  id: `srs-${gap}`,
                  nodeId: gap,
                  skillLayer: cardLayer(gap),
                }),
              ),
            next,
          )
        : model;
    const first = buildNextStudyPlan(plannedModel).items[0];
    const firstTitle = first ? (getNode(first.nodeId)?.titleRu ?? first.nodeId) : "нет открытого задания";
    const summary = `${result.summary} Первое задание: ${firstTitle}.`;
    if (diagMode === "live") {
      if (plannedModel.diagnostic) plannedModel.diagnostic.summary = summary;
      await persist(plannedModel);
    }
    setDiagMsg(summary);
  }

  async function saveCopy() {
    try {
      const backup = await runtime.adapter.exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "academy-backup.json";
      link.click();
      URL.revokeObjectURL(url);
      setBackupMsg("Копия сохранена в файл.");
    } catch (error) {
      setBackupMsg(error instanceof Error ? error.message : "Копию сохранить не удалось.");
    }
  }

  async function restoreCopy(file: File) {
    try {
      const backup = parseBackupText(await file.text());
      const result = await runtime.adapter.importBackup(backup, "merge");
      setModel(ensurePlayerModel(await runtime.adapter.getPlayerModel()));
      setRecords(await runtime.adapter.listDecisions());
      setBackupMsg(`Копия возвращена. Новых решений: ${result.imported}. Уже были: ${result.skipped}.`);
    } catch (error) {
      setBackupMsg(error instanceof Error ? error.message : "Копию вернуть не удалось.");
    }
  }

  return (
    <main className="academy-hub">
      <h1>Personal Poker Academy</h1>
      <p className="academy-hub__status">{status}</p>
      <p>
        <button
          type="button"
          data-testid="study-deal-ahkd2c"
          onClick={() => {
            sessionStorage.setItem("academy-study-deal", STUDY_DEAL_ID);
            window.location.hash = "#bots";
          }}
        >
          Учебная раздача Ah Kd 2c
        </button>
      </p>
      <LibraryQueryPanel />
      <HandImportPanel
        store={runtime.store}
        adapter={runtime.adapter}
        onImported={() => {
          void runtime.adapter.listDecisions().then(setRecords);
        }}
      />

      <section className="academy-hub__section" data-testid="study-path">
        <h2>Учебный путь</h2>
        <p className="academy-hub__note">
          Закрыто по записанным слоям: {path.masteredCount}. Отметки ниже повторяют evidence профиля.
        </p>
        {path.current ? (
          <>
            <p data-testid="path-task">
              Сейчас: {path.current.titleRu}
            </p>
            <p data-testid="path-reason">Почему в плане: {path.current.reason}</p>
            <p data-testid="path-exercise">Упражнение: {path.current.exerciseRu}</p>
            <p data-testid="path-chart">{path.current.chartRu}</p>
            <button type="button" onClick={() => setSelectedStudy(path.current?.nodeId ?? null)}>
              Перейти к упражнению
            </button>
          </>
        ) : (
          <p data-testid="path-task">Автоматический план пуст.</p>
        )}
        <h3>Почему узлы остаются открытыми</h3>
        {path.openNodes.length === 0 ? <p>Незакрытых узлов нет.</p> : null}
        <ul>
          {path.openNodes.map((node) => (
            <li key={node.nodeId} data-testid={`path-open-${node.nodeId}`}>
              <strong>{node.titleRu}.</strong> {node.reason}
            </li>
          ))}
        </ul>
        <h3>Последнее решение за столом</h3>
        {path.latestDecision ? (
          <p data-testid="path-decision">
            {path.latestDecision.action} · {path.latestDecision.grade}
          </p>
        ) : (
          <p data-testid="path-no-decision">Сохранённых решений за столом нет.</p>
        )}
        <ArchiveFrames
          replay={replay}
          viewFrame={viewFrame}
          gradedFrame={gradedFrame}
          onView={setViewFrame}
        />
        {reviewLines ? (
          <article data-testid="review-report">
            <p className="academy-hub__note">
              Оценка взята только из снимка кадра {gradedFrame ?? "—"}. Просмотр другого кадра её не меняет.
            </p>
            {reviewLines.map((line, index) => (
              <p key={`${index}-${line}`}>{line}</p>
            ))}
          </article>
        ) : null}
      </section>

      <section className="academy-hub__section" data-testid="academy-backup">
        <h2>Копия архива</h2>
        <p className="academy-hub__note">
          Это копия архива Academy на этом устройстве. Истории с покерных сайтов сюда не принимаются.
        </p>
        <button type="button" onClick={() => void saveCopy()}>
          Сохранить копию
        </button>
        <button type="button" onClick={() => backupFile.current?.click()}>
          Вернуть копию
        </button>
        <input
          ref={backupFile}
          data-testid="backup-file"
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void restoreCopy(file);
          }}
        />
        {backupMsg ? (
          <p role="alert" data-testid="backup-message">
            {backupMsg}
          </p>
        ) : null}
      </section>

      <section className="academy-hub__section" data-testid="slice-check">
        <h2>Проверка среза</h2>
        <p className="academy-hub__note">
          Сверка идёт по всем уже существующим заданиям узлов. Стол остаётся открытым. Mastery эта сверка не записывает.
        </p>
        <h3>Темы на повтор</h3>
        {topics.length === 0 ? <p>Незакрытых узлов в профиле нет.</p> : null}
        <ul>
          {topics.map((topic) => (
            <li key={topic.nodeId} data-testid={`slice-repeat-${topic.nodeId}`}>
              <strong>{topic.titleRu}.</strong> {topic.reason}
            </li>
          ))}
        </ul>
        {checks.map((node) => (
          <div key={node.nodeId}>
            <h3>{node.titleRu}</h3>
            {node.tasks.map((task) => (
              <SliceExampleQuestion
                key={task.id}
                task={task}
                rows={publishedRowsForTask(runtime.store, task)}
                feedback={sliceFeedback[task.id] ?? null}
                onGrade={(answer) => {
                  const result = gradeSliceAnswer(task, answer);
                  setSliceFeedback((current) => ({ ...current, [task.id]: result.explanationRu }));
                }}
              />
            ))}
          </div>
        ))}
      </section>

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
        <p className="academy-hub__note">
          Самооценка только ставит учебные задачи. Recognition и application она не записывает.
        </p>
        <button type="button" onClick={() => void submitDiagnostic()}>
          Сдать диагностику
        </button>
        {diagMsg ? <p>{diagMsg}</p> : null}
        {model.diagnostic && diagMode === "live" ? (
          <p className="academy-hub__note">Диагностика сохранена в этом профиле.</p>
        ) : null}
        <ul>
          {plan.items.map((item) => (
            <li key={item.nodeId}>
              <strong>{getNode(item.nodeId)?.titleRu ?? item.nodeId}</strong> — {item.reason}{" "}
              <button type="button" onClick={() => setSelectedStudy(item.nodeId)}>
                Упражнение
              </button>
            </li>
          ))}
        </ul>
        {selectedStudy && nodeKnowledge(selectedStudy) ? (
          <p data-testid="node-knowledge">{nodeKnowledge(selectedStudy)}</p>
        ) : null}
        <p data-testid="study-drill">
          {selectedStudy
            ? `${getNode(selectedStudy)?.titleRu ?? selectedStudy}. ${nodeStatusRu(model, selectedStudy, runtime.store)}${activeTask ? ` Следующее: ${activeTask.layer}.` : " Следующего задания нет."}`
            : "Выберите упражнение в плане."}
        </p>
        {selectedStudy && activeTask ? (
          <div data-testid="node-practice">
            <PracticeFields
              key={activeTask.id}
              task={activeTask}
              rows={publishedRowsForTask(runtime.store, activeTask)}
              inputLabel="Ответ задания"
              buttonLabel="Проверить задание"
              onGrade={(answer) => void submitPractice(activeTask, answer)}
            />
          </div>
        ) : null}
        {selectedStudy && !activeTask ? (
          <p data-testid="node-practice">
            {isMastered(model, selectedStudy)
              ? "Узел закрыт. Это задание больше не повторяется."
              : masteryBlockReason(selectedStudy) ??
                "Для недостающего слоя нет честной проверки в загруженных данных."}
          </p>
        ) : null}
        {practiceMsg ? <p data-testid="practice-feedback">{practiceMsg}</p> : null}
      </section>

      <section className="academy-hub__section">
        <h2>Упражнение: пот-оддсы</h2>
        <p>{potDrill.promptRu}</p>
        <p className="academy-hub__note">{POT_ODDS_SHARE_NOTE}</p>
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
        <a href={drillCalculatorHash("odds")}>Калькулятор пот-оддсов с этим примером</a>
        {potFeedback ? <p data-testid="pot-feedback">{potFeedback.detail}</p> : null}
      </section>

      <section className="academy-hub__section">
        <h2>Упражнение: mix-awareness</h2>
        {mixDrill ? (
          <>
            <p>{mixDrill.promptRu}</p>
            <ChartRows rows={akoRows} />
            {(["fold", "check", "call", "raise"] as const).map((action) => (
              <label key={action} style={{ marginRight: "0.75rem" }}>
                <input
                  type="checkbox"
                  checked={mixSelected.includes(action)}
                  disabled={mixAttempted}
                  onChange={() => toggleMix(action)}
                />{" "}
                {action === "fold" ? "фолд" : action === "check" ? "чек" : action === "call" ? "колл" : "рейз"}
              </label>
            ))}
            <button type="button" disabled={mixAttempted} onClick={() => void submitMix()}>
              Проверить микс
            </button>
            {mixFeedback ? <p data-testid="mix-feedback">{mixFeedback.detail}</p> : null}
          </>
        ) : (
          <p>Микс AKo недоступен в текущем датасете.</p>
        )}
      </section>

      <section className="academy-hub__section">
        <h2>Сборка диапазона</h2>
        {rangeTask ? (
          <>
            <label>
              Линия{" "}
              <select
                aria-label="Линия диапазона"
                value={rangeTask.id}
                onChange={(event) => {
                  const next = rangeTasks.find((task) => task.id === event.target.value);
                  if (next) chooseRangeTask(next);
                }}
              >
                {rangeTasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.position} · {task.line}
                  </option>
                ))}
              </select>
            </label>
            <p>{rangeTask.promptRu}</p>
            <div>
              {rangeTask.chartHands.map((hand) => (
                <label key={hand} style={{ marginRight: "0.75rem" }}>
                  <input
                    type="checkbox"
                    aria-label={`Класс ${hand}`}
                    checked={rangeSelected.includes(hand)}
                    onChange={() => toggleRangeHand(hand)}
                  />{" "}
                  {hand}
                </label>
              ))}
            </div>
            <button type="button" onClick={() => void submitRange()}>
              Собрать диапазон
            </button>
            {rangeFeedback ? <p data-testid="range-feedback">{rangeFeedback}</p> : null}
          </>
        ) : (
          <p>В загруженном чарте нет рук для сборки диапазона.</p>
        )}
      </section>

      <section className="academy-hub__section">
        <h2>Упражнение: аутсы</h2>
        <p>{outsDrill.promptRu} As Ks на Qs Js 2c.</p>
        <input
          type="text"
          inputMode="decimal"
          value={outsAnswer}
          disabled={outsAttempted}
          onChange={(e) => setOutsAnswer(e.target.value)}
          aria-label="Ответ аутсы"
        />
        <button
          type="button"
          disabled={outsAttempted}
          onClick={() =>
            void submitMathDrill(
              outsDrill,
              outsAnswer,
              "foundations-outs",
              outsAttempted,
              setOutsFeedback,
              setOutsAttempted,
            )
          }
        >
          Проверить аутсы
        </button>
        <a href={drillCalculatorHash("outs")}>Калькулятор аутсов с этим примером</a>
        {outsFeedback ? (
          <p data-testid="outs-feedback">{outsFeedback.detail}</p>
        ) : null}
      </section>

      <section className="academy-hub__section">
        <h2>Упражнение: EV колла</h2>
        <p>{callDrill.promptRu}</p>
        <input
          type="text"
          inputMode="decimal"
          value={callAnswer}
          disabled={callAttempted}
          onChange={(e) => setCallAnswer(e.target.value)}
          aria-label="Ответ EV колла"
        />
        <button
          type="button"
          disabled={callAttempted}
          onClick={() =>
            void submitMathDrill(
              callDrill,
              callAnswer,
              "foundations-pot-odds",
              callAttempted,
              setCallFeedback,
              setCallAttempted,
            )
          }
        >
          Проверить EV колла
        </button>
        <a href={drillCalculatorHash("ev")}>Калькулятор EV с этим примером</a>
        <p className="academy-hub__note">
          В упражнении эквити 0.4. Поле калькулятора ждёт проценты, поэтому туда подставляется 40.
        </p>
        {callFeedback ? (
          <p data-testid="call-feedback">{callFeedback.detail}</p>
        ) : null}
      </section>

      <section className="academy-hub__section">
        <h2>Решения</h2>
        {records.length === 0 ? (
          <p>Сохранённых решений нет.</p>
        ) : (
          <ul data-testid="decision-list">
            {records.map((record) => (
              <li key={record.id}>
                <button type="button" onClick={() => void openReview(record)}>
                  {record.heroAction.type} · {record.grading.grade}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="academy-hub__note">Разбор выбранного решения показан в учебном пути выше.</p>
      </section>

      <section className="academy-hub__section">
        <h2>Повторение</h2>
        <p data-testid="srs-schedule">
          {model.srs.length === 0
            ? "Сейчас сдавать нечего: повторение ещё не назначено."
            : readyReviews.length === 0
              ? `Сейчас сдавать нечего.${
                  upcomingReviews[0]
                    ? ` Ближайшее повторение: ${formatReviewAt(upcomingReviews[0].dueAt)} — ${getNode(upcomingReviews[0].nodeId)?.titleRu ?? upcomingReviews[0].nodeId}.`
                    : ""
                }`
              : `Можно сдать карточек: ${readyReviews.length}.`}
        </p>
        {waitingReviews.map((item) => (
          <p key={item.id}>
            Повторение «{getNode(item.nodeId)?.titleRu ?? item.nodeId}» назначено на {formatReviewAt(item.dueAt)}.{" "}
            {waitingCopy(model, item.nodeId)}
          </p>
        ))}
        {readyReviews.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setSrsNode(item.nodeId);
              setSrsMsg(null);
            }}
          >
            Карточка {getNode(item.nodeId)?.titleRu ?? item.nodeId}
          </button>
        ))}
        {srsTask ? (
          <PracticeFields
            key={srsTask.id}
            task={srsTask}
            rows={publishedRowsForTask(runtime.store, srsTask)}
            inputLabel="Ответ карточки"
            buttonLabel="Сдать карточку"
            onGrade={(answer) => void submitSrs(answer)}
          />
        ) : srsNode ? (
          <p>Для этого узла нет проверочной карточки. Повторение не засчитано.</p>
        ) : null}
        {srsMsg ? <p data-testid="srs-feedback">{srsMsg}</p> : null}
      </section>

      <section className="academy-hub__section">
        <h2>Curriculum</h2>
        <ul>
          {CURRICULUM_V1.map((n) => {
            return (
              <li key={n.id} data-node={n.id} data-mastered={isMastered(model, n.id) ? "yes" : "no"}>
                {n.titleRu} {isMastered(model, n.id) ? "✓" : ""}{" "}
                <span data-testid={`node-progress-${n.id}`}>{nodeStatusRu(model, n.id, runtime.store)}</span>{" "}
                <button type="button" onClick={() => setSelectedStudy(n.id)}>
                  Открыть
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="academy-hub__section">
        <h2>Постфлоп-библиотека</h2>
        <p data-testid="postflop-coverage">
          {postflopSpots.length === 0
            ? "Библиотека постфлопа пуста. Загруженного покрытия нет, и это не полный постфлоп."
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
        <p data-testid="leak-gate">Утечки: {studentFacingCode(analytics.leakGate.blockedReason)}.</p>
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
          Авто-рекомендация exploit: выключена ({studentFacingCode(exploit.reason)}). Наблюдений: {exploit.observationCount}.
          Fold rate: {exploit.foldRate == null ? "нет" : exploit.foldRate.toFixed(2)}. Источник:{" "}
          {exploit.evidence.kind}.
        </p>
      </section>

      <section className="academy-hub__section">
        <h2>Перенос и перепроверка</h2>
        <p data-testid="transfer-status">
          Количественный перенос: {studentFacingCode(transfer.quantitative)} ({studentFacingCode(transfer.reason)}). Заметок: {transfer.noteCount}.
          Расписание: {studentFacingCode(schedule.reason)}.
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
            Ошибки: {model.misconceptions.map((item) => `${misconceptionLabel(item.pattern)}×${item.n}`).join(", ")}
          </p>
        ) : null}
      </section>

      <p className="academy-hub__note">
        Baseline label: educational-chart. Солверный эталон не утверждается. Решения за столом
        пишутся в Academy до хода движка.
      </p>
    </main>
  );
}

function ChartRows(props: { rows: { position: string; hand: string; actions: string[] }[] }) {
  if (props.rows.length === 0) return null;
  return (
    <ul>
      {props.rows.map((row) => (
        <li key={`${row.position}-${row.hand}`} data-testid={`chart-row-${row.position}-${row.hand}`}>
          {row.position}, {row.hand}: {row.actions.join(", ")}. Числовые частоты не показаны.
        </li>
      ))}
    </ul>
  );
}

function PracticeFields(props: {
  task: PracticeTask;
  rows: { position: string; hand: string; actions: string[] }[];
  inputLabel: string;
  buttonLabel: string;
  onGrade: (answer: string) => void;
}) {
  const [choice, setChoice] = useState("");
  const [multi, setMulti] = useState<string[]>([]);
  const [number, setNumber] = useState("");
  const answer =
    props.task.kind === "number" ? number : props.task.kind === "multi" ? multi.join(",") : choice;
  return (
    <div data-practice-layer={props.task.layer}>
      <p>{props.task.checksRu}</p>
      <p>{props.task.promptRu}</p>
      {props.task.id === "foundations-pot-odds:knowledge" ? (
        <p className="academy-hub__note">{POT_ODDS_SHARE_NOTE}</p>
      ) : null}
      <ChartRows rows={props.rows} />
      {props.task.kind === "number" ? (
        <input
          type="text"
          inputMode="decimal"
          aria-label={props.inputLabel}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
      ) : props.task.kind === "multi" ? (
        props.task.choices?.map((option) => (
          <label key={option.id} style={{ display: "block" }}>
            <input
              type="checkbox"
              checked={multi.includes(option.id)}
              onChange={() =>
                setMulti((current) =>
                  current.includes(option.id)
                    ? current.filter((item) => item !== option.id)
                    : [...current, option.id],
                )
              }
            />{" "}
            {option.labelRu}
          </label>
        ))
      ) : (
        props.task.choices?.map((option) => (
          <label key={option.id} style={{ display: "block" }}>
            <input
              type="radio"
              name={`${props.buttonLabel}-${props.task.id}`}
              checked={choice === option.id}
              onChange={() => setChoice(option.id)}
            />{" "}
            {option.labelRu}
          </label>
        ))
      )}
      <button type="button" onClick={() => props.onGrade(answer)}>
        {props.buttonLabel}
      </button>
    </div>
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

function SliceExampleQuestion(props: {
  task: PracticeTask;
  rows: { position: string; hand: string; actions: string[] }[];
  feedback: string | null;
  onGrade: (answer: string) => void;
}) {
  const [number, setNumber] = useState("");
  const [choice, setChoice] = useState("");
  const [multi, setMulti] = useState<string[]>([]);
  const answer =
    props.task.kind === "number" ? number : props.task.kind === "multi" ? multi.join(" ") : choice;
  return (
    <div className="slice-question">
      <p>{props.task.promptRu}</p>
      {props.task.id === "foundations-pot-odds:knowledge" ? (
        <p className="academy-hub__note">{POT_ODDS_SHARE_NOTE}</p>
      ) : null}
      <ChartRows rows={props.rows} />
      {props.task.kind === "number" ? (
        <input
          aria-label={`Ответ ${props.task.id}`}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
      ) : props.task.kind === "multi" ? (
        props.task.choices?.map((option) => (
          <label key={option.id}>
            <input
              type="checkbox"
              name={`slice-${props.task.id}`}
              aria-label={`Сверка ${props.task.id}: ${option.labelRu}`}
              checked={multi.includes(option.id)}
              onChange={() =>
                setMulti((current) =>
                  current.includes(option.id)
                    ? current.filter((item) => item !== option.id)
                    : [...current, option.id],
                )
              }
            />{" "}
            {option.labelRu}
          </label>
        ))
      ) : (
        props.task.choices?.map((option) => (
          <label key={option.id}>
            <input
              type="radio"
              name={`slice-${props.task.id}`}
              aria-label={`Сверка ${props.task.id}: ${option.labelRu}`}
              checked={choice === option.id}
              onChange={() => setChoice(option.id)}
            />{" "}
            {option.labelRu}
          </label>
        ))
      )}
      <button type="button" aria-label={`Сверить ${props.task.id}`} onClick={() => props.onGrade(answer)}>
        Сверить
      </button>
      {props.feedback ? <p data-testid={`slice-feedback-${props.task.id}`}>{props.feedback}</p> : null}
    </div>
  );
}

function ArchiveFrames(props: {
  replay: HandReplay | null;
  viewFrame: number | null;
  gradedFrame: number | null;
  onView: (frame: number) => void;
}) {
  if (!props.replay) return null;
  const shown = props.replay.frames.find((frame) => frame.frame === props.viewFrame) ?? props.replay.frames[0];
  return (
    <div data-testid="archive-frames">
      <div className="frame-switch" role="group" aria-label="Сохранённые кадры">
        {props.replay.frames.map((frame) => (
          <button
            key={frame.frame}
            type="button"
            data-graded={frame.graded ? "yes" : "no"}
            aria-current={frame.frame === props.viewFrame ? "true" : undefined}
            onClick={() => props.onView(frame.frame)}
          >
            Кадр {frame.frame}
            {frame.graded ? " · оценка" : ""}
          </button>
        ))}
      </div>
      {props.replay.missingNeighborsRu ? <p>{props.replay.missingNeighborsRu}</p> : null}
      {props.replay.potRecordRu ? <p data-testid="pot-record">{props.replay.potRecordRu}</p> : null}
      {props.replay.showdownRu ? <p>{props.replay.showdownRu}</p> : null}
      {shown ? (
        <article className="archive-frame" data-testid="archive-view" data-frame={shown.frame}>
          <p>
            {shown.streetRu}. Банк {shown.pot}. До колла {shown.toCall}.
            {shown.frame === props.gradedFrame ? " Это кадр оценки." : " Это соседний сохранённый кадр."}
          </p>
          <p>Карман героя: {shown.hole}. Борд: {shown.board}.</p>
          <ul className="archive-stacks">
            {shown.seats.map((seat) => (
              <li key={seat.seat}>
                Место {seat.seat}: стек {seat.stack}, ставка улицы {seat.streetBet}
                {seat.folded ? ", фолд" : ""}
              </li>
            ))}
          </ul>
          {shown.actions.length === 0 ? <p>{shown.actionsNoteRu}</p> : null}
          {shown.actions.length > 0 ? (
            <>
              <ul>
                {shown.actions.map((action) => (
                  <li key={action}>{action}</li>
                ))}
              </ul>
              <p>{shown.actionsNoteRu}</p>
            </>
          ) : null}
        </article>
      ) : null}
    </div>
  );
}
