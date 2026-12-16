import type { NextStudyPlan, PlayerModel } from "../persist/types.js";
import { availableNodes, CURRICULUM_V1, getNode, isMastered, prerequisitesMet } from "./curriculum.js";
import { masteryBlockReason } from "./node-practice.js";
import { dueSrsItems } from "./srs.js";

/**
 * Next-study selection: due SRS → diagnostic gaps → prerequisites-ready nodes → owner focus.
 * Interleave quota: avoid only one theme when multiple tracks available.
 */
export function buildNextStudyPlan(
  model: PlayerModel,
  options?: { interleaveQuota?: number; now?: Date },
): NextStudyPlan {
  const now = options?.now ?? new Date();
  const quota = options?.interleaveQuota ?? model.preferences ? 3 : 3;
  const items: NextStudyPlan["items"] = [];
  const seen = new Set<string>();

  const push = (nodeId: string, reason: string) => {
    if (seen.has(nodeId) || isMastered(model, nodeId)) return;
    const node = getNode(nodeId);
    if (!node || !prerequisitesMet(model, node)) return;
    // A node with no honest application check stays in Curriculum, not in the automatic queue.
    if (masteryBlockReason(nodeId)) return;
    seen.add(nodeId);
    items.push({ nodeId, reason });
  };

  for (const s of dueSrsItems(model, now)) {
    push(s.nodeId, `SRS due (${s.skillLayer})`);
  }

  for (const gap of model.diagnostic?.gapNodeIds ?? []) {
    push(gap, "diagnostic gap");
  }

  for (const leak of model.leaks) {
    if (leak.reliabilityBand === "insufficient" || !leak.studyNodeId) continue;
    push(leak.studyNodeId, `leak ${leak.id}`);
  }

  const ready = availableNodes(model);
  // Interleave by track.
  const byTrack = new Map<string, typeof ready>();
  for (const n of ready) {
    const list = byTrack.get(n.trackId) ?? [];
    list.push(n);
    byTrack.set(n.trackId, list);
  }
  const tracks = [...byTrack.keys()];
  let added = 0;
  let ti = 0;
  while (added < quota && tracks.length > 0 && items.length < quota + 5) {
    const track = tracks[ti % tracks.length]!;
    const list = byTrack.get(track) ?? [];
    const node = list.shift();
    if (node) {
      push(node.id, `available (${track})`);
      added += 1;
    } else {
      tracks.splice(ti % tracks.length, 1);
      continue;
    }
    ti += 1;
  }

  if (items.length === 0) {
    const fallback = CURRICULUM_V1.find((n) => !isMastered(model, n.id) && !masteryBlockReason(n.id));
    if (fallback) push(fallback.id, "fallback next node");
  }

  return {
    items,
    generatedAt: now.toISOString(),
    diagnosticId: model.diagnostic ? `diag@${model.diagnostic.at}` : undefined,
  };
}
