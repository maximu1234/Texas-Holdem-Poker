import { canonicalComboKey } from "../canonical.js";
import type { SpotKey, StrategyLookupMissReason, StrategyLookupResult, StrategyNode, StrategyProvenance } from "../types.js";
import { LIBRARY_HOST_URL } from "./pilot.js";

const REASONS: readonly StrategyLookupMissReason[] = [
  "no-dataset",
  "format-mismatch",
  "objective-mismatch",
  "node-missing",
  "unknown-required-field",
  "validation-failed",
  "hand-key-missing",
];

export interface LibraryHostPackage {
  datasetId: string;
  datasetVersion: string;
  qualityLabel: string;
  validationStatus: string;
  decisionNodes: number;
  presentHands: number;
  absentHandSlots: number;
  available: boolean;
}

export interface LibraryHostStatus {
  ok: boolean;
  packages: LibraryHostPackage[];
}

function miss(reason: StrategyLookupMissReason, detail?: string): StrategyLookupResult {
  return detail ? { kind: "miss", reason, detail } : { kind: "miss", reason };
}

function isReason(value: unknown): value is StrategyLookupMissReason {
  return typeof value === "string" && REASONS.includes(value as StrategyLookupMissReason);
}

/** Drop anything that is not a hit or a closed miss. A miss never keeps frequencies. */
export function normalizeLookupResponse(
  value: unknown,
  expected?: { datasetId?: string; datasetVersion?: string },
): StrategyLookupResult {
  if (!value || typeof value !== "object") return miss("validation-failed", "response");
  const body = value as {
    kind?: unknown;
    reason?: unknown;
    detail?: unknown;
    node?: StrategyNode;
    provenance?: StrategyProvenance;
  };
  if (body.kind === "miss") {
    if (!isReason(body.reason)) return miss("validation-failed", "response");
    return miss(body.reason, typeof body.detail === "string" ? body.detail : undefined);
  }
  if (body.kind !== "hit" || !body.node?.mix?.actions?.length || !body.provenance) {
    return miss("validation-failed", "response");
  }
  const frequencies = body.node.mix.actions.map((action) => action.frequency);
  const sum = frequencies.reduce((total, frequency) => total + frequency, 0);
  if (
    frequencies.some((frequency) => !Number.isFinite(frequency) || frequency < 0 || frequency > 1) ||
    sum <= 1e-12 ||
    Math.abs(sum - 1) > 1e-3
  ) {
    return miss("validation-failed", "response");
  }
  if (expected?.datasetId && body.provenance.datasetId !== expected.datasetId) {
    return miss("validation-failed", "response");
  }
  if (expected?.datasetVersion && body.provenance.datasetVersion !== expected.datasetVersion) {
    return miss("validation-failed", "response");
  }
  return { kind: "hit", node: body.node, provenance: body.provenance };
}

export async function readLibraryHost(url = LIBRARY_HOST_URL): Promise<LibraryHostStatus | null> {
  try {
    const response = await fetch(`${url}/v1/health`);
    if (!response.ok) return null;
    const body = (await response.json()) as { ok?: boolean; packages?: LibraryHostPackage[] };
    if (!body.ok || !Array.isArray(body.packages)) return null;
    return { ok: true, packages: body.packages };
  } catch {
    return null;
  }
}

export async function lookupLibraryHand(
  input: { datasetId: string; datasetVersion: string; handKey: string; spot: SpotKey },
  url = LIBRARY_HOST_URL,
): Promise<StrategyLookupResult> {
  if (!input.datasetVersion) return miss("unknown-required-field", "dataset-version");
  const handKey = canonicalComboKey(input.handKey);
  if (!handKey) return miss("hand-key-missing", "unknown-hand");
  try {
    const response = await fetch(`${url}/v1/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        datasetId: input.datasetId,
        datasetVersion: input.datasetVersion,
        handKey,
        spot: input.spot,
      }),
    });
    const body: unknown = await response.json();
    return normalizeLookupResponse(body, {
      datasetId: input.datasetId,
      datasetVersion: input.datasetVersion,
    });
  } catch {
    return miss("no-dataset", "helper-unavailable");
  }
}
