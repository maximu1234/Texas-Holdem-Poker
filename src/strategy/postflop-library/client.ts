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
  nodeCount: number;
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
export function normalizeLookupResponse(value: unknown): StrategyLookupResult {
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
  if (frequencies.some((frequency) => !Number.isFinite(frequency) || frequency < 0 || frequency > 1)) {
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
  try {
    const response = await fetch(`${url}/v1/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        datasetId: input.datasetId,
        datasetVersion: input.datasetVersion,
        handKey: input.handKey,
        spot: input.spot,
      }),
    });
    const body: unknown = await response.json();
    return normalizeLookupResponse(body);
  } catch {
    return miss("no-dataset", "helper-unavailable");
  }
}
