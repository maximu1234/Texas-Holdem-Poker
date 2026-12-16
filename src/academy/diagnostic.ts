import type { PlayerModel } from "../persist/types.js";
import { CURRICULUM_V1, isMastered } from "./curriculum.js";
import { applyLayerEvidence, ensurePlayerModel } from "./player-model.js";

export interface DiagnosticAnswer {
  nodeId: string;
  /** Actual user correctness — never pre-filled by UI. */
  correct: boolean;
  layer: "knowledge" | "recognition" | "application";
  /** Stable id for idempotent evidence (e.g. diag-runId-nodeId-layer). */
  evidenceId?: string;
}

export interface DiagnosticResult {
  id: string;
  at: string;
  summary: string;
  placementTrackId: string;
  gapNodeIds: string[];
  strengthNodeIds: string[];
  mode: "live" | "demo";
}

export interface DiagnosticOptions {
  /** demo: compute result only; never mutate durable Player Model. */
  mode?: "live" | "demo";
  now?: Date;
  runId?: string;
}

/**
 * Initial diagnostic → track placement.
 * Empty answers → no model mutation and no durable diagnostic write.
 */
export function runDiagnostic(
  model: PlayerModel,
  answers: DiagnosticAnswer[],
  options: DiagnosticOptions = {},
): { model: PlayerModel; result: DiagnosticResult | null } {
  const mode = options.mode ?? "live";
  const now = options.now ?? new Date();
  const runId = options.runId ?? `diag-${now.getTime()}`;

  if (answers.length === 0) {
    return { model: ensurePlayerModel(model), result: null };
  }

  const strengths: string[] = [];
  const gaps: string[] = [];
  let next = ensurePlayerModel(structuredClone(model));

  for (const a of answers) {
    if (a.correct) strengths.push(a.nodeId);
    else gaps.push(a.nodeId);

    if (mode === "live") {
      const evidenceId = a.evidenceId ?? `${runId}:${a.nodeId}:${a.layer}`;
      next = applyLayerEvidence(next, {
        evidenceId,
        nodeId: a.nodeId,
        layer: a.layer,
        success: a.correct,
        at: now.toISOString(),
      });
    }
  }

  const cashStrength = strengths.some((id) => id.startsWith("cash6-"));
  const placementTrackId = cashStrength ? "cash-6max-preflop" : "foundations";

  const gapNodeIds = [...new Set(gaps)].filter((id) =>
    CURRICULUM_V1.some((n) => n.id === id),
  );

  if (!cashStrength) {
    for (const n of CURRICULUM_V1.filter((c) => c.trackId === "foundations")) {
      if (!isMastered(next, n.id) && !gapNodeIds.includes(n.id)) gapNodeIds.push(n.id);
    }
  }

  const result: DiagnosticResult = {
    id: runId,
    at: now.toISOString(),
    summary:
      mode === "demo"
        ? "Демо-диагностика (не записана в профиль)."
        : cashStrength
          ? "Диагностика: сильные ответы в cash preflop — старт с cash-6max с закрытием пробелов."
          : "Диагностика: нужны основы — старт с foundations, затем cash preflop.",
    placementTrackId,
    gapNodeIds,
    strengthNodeIds: [...new Set(strengths)],
    mode,
  };

  if (mode === "live") {
    next.diagnostic = {
      at: result.at,
      summary: result.summary,
      placementTrackId: result.placementTrackId,
      gapNodeIds: result.gapNodeIds,
    };
  }

  return { model: mode === "live" ? next : ensurePlayerModel(model), result };
}
