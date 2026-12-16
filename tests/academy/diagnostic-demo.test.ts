import { describe, expect, it } from "vitest";
import { runDiagnostic } from "../../src/academy/diagnostic.js";
import { emptyPlayerModel } from "../../src/persist/types.js";
import { isMastered } from "../../src/academy/curriculum.js";

describe("diagnostic live vs demo", () => {
  it("empty answers do not update model", () => {
    const base = emptyPlayerModel();
    const { model, result } = runDiagnostic(base, [], { mode: "live" });
    expect(result).toBeNull();
    expect(model.diagnostic).toBeUndefined();
    expect(model.appliedEvidenceIds ?? []).toHaveLength(0);
  });

  it("demo mode does not mutate durable profile", () => {
    const base = emptyPlayerModel();
    const { model, result } = runDiagnostic(
      base,
      [{ nodeId: "foundations-pot-odds", correct: true, layer: "knowledge" }],
      { mode: "demo", runId: "demo-1" },
    );
    expect(result?.mode).toBe("demo");
    expect(model.diagnostic).toBeUndefined();
    expect(model.evidenceByNode["foundations-pot-odds"]).toBeUndefined();
    expect(isMastered(model, "foundations-pot-odds")).toBe(false);
  });

  it("live answers update profile; repeat evidence id is idempotent", () => {
    const base = emptyPlayerModel();
    const answers = [
      {
        nodeId: "foundations-pot-odds",
        correct: true,
        layer: "knowledge" as const,
        evidenceId: "live-1:foundations-pot-odds:knowledge",
      },
    ];
    const first = runDiagnostic(base, answers, { mode: "live", runId: "live-1" });
    expect(first.result?.mode).toBe("live");
    expect(first.model.diagnostic).toBeDefined();
    const n1 = first.model.appliedEvidenceIds?.length ?? 0;
    const second = runDiagnostic(first.model, answers, { mode: "live", runId: "live-1" });
    expect(second.model.appliedEvidenceIds?.length).toBe(n1);
  });
});
