import type {
  BaselineQualityLabel,
  EvidenceKind,
  StrategyProvenance,
  StudyAuthorization,
} from "./types.js";

const BASELINE_LABELS: readonly BaselineQualityLabel[] = [
  "solver-gto",
  "solver-approximation",
  "heuristic",
  "educational-chart",
];

const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  "population-prior",
  "personal-stats",
  "tagged-opponent",
  "manual",
];

/** Forbidden tokens in heuristic / educational / non-GTO paths. */
const FORBIDDEN_GTO = /\bGTO\b/i;

export function isBaselineQualityLabel(value: string): value is BaselineQualityLabel {
  return (BASELINE_LABELS as readonly string[]).includes(value);
}

export function isEvidenceKind(value: string): value is EvidenceKind {
  return (EVIDENCE_KINDS as readonly string[]).includes(value);
}

/**
 * Study authorization never upgrades quality to solver-gto.
 * Returns a corrected label if an illegal upgrade was attempted.
 */
export function resolveQualityLabel(input: {
  requested: BaselineQualityLabel;
  studyAuthorization: StudyAuthorization;
  hasOwnerConfirmedLicenseMaterials: boolean;
  hasDocumentedToolVersion: boolean;
  hasConvergenceMetadata: boolean;
  validationPassed: boolean;
}): BaselineQualityLabel {
  if (input.requested !== "solver-gto") return input.requested;
  const canClaim =
    input.hasOwnerConfirmedLicenseMaterials &&
    input.hasDocumentedToolVersion &&
    input.hasConvergenceMetadata &&
    input.validationPassed;
  // Authorization alone is insufficient.
  if (!canClaim || !input.studyAuthorization.allowed) {
    return "solver-approximation";
  }
  return "solver-gto";
}

export function assertNoGtoClaimUnlessSolverGto(
  text: string,
  qualityLabel: BaselineQualityLabel | null | undefined,
): void {
  if (qualityLabel === "solver-gto") return;
  if (FORBIDDEN_GTO.test(text)) {
    throw new Error(
      `Текст не должен содержать «GTO» при qualityLabel=${qualityLabel ?? "absent"}`,
    );
  }
}

/** Allowed UI wording matrix (tests encode this). */
export function allowedBaselineWording(label: BaselineQualityLabel): {
  maySayGto: boolean;
  softLabelRu: string;
} {
  switch (label) {
    case "solver-gto":
      return { maySayGto: true, softLabelRu: "solver GTO (подтверждённый источник)" };
    case "solver-approximation":
      return { maySayGto: false, softLabelRu: "приближение солвера (не GTO-утверждение)" };
    case "educational-chart":
      return { maySayGto: false, softLabelRu: "учебный чарт" };
    case "heuristic":
      return { maySayGto: false, softLabelRu: "эвристика" };
  }
}

export function provenanceAllowsGtoWording(p: StrategyProvenance): boolean {
  return p.qualityLabel === "solver-gto" && p.validationStatus === "passed";
}

export function evidenceCannotBeBaselineLabel(kind: EvidenceKind): boolean {
  return isEvidenceKind(kind) && !isBaselineQualityLabel(kind);
}
