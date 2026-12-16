import type { PlayerModel, SkillLayer, SrsItem } from "../persist/types.js";

/** Simple SM-2-like spacing — numeric defaults are suggestions, not OD-11 law. */
const SUGGESTED_INITIAL_DAYS = 1;

export function createSrsItem(input: {
  id: string;
  nodeId: string;
  skillLayer: SkillLayer;
  now?: Date;
}): SrsItem {
  const now = input.now ?? new Date();
  const due = new Date(now.getTime() + SUGGESTED_INITIAL_DAYS * 86400000);
  return {
    id: input.id,
    nodeId: input.nodeId,
    skillLayer: input.skillLayer,
    dueAt: due.toISOString(),
    stability: 1,
  };
}

export function reviewSrsItem(
  item: SrsItem,
  result: "pass" | "fail",
  now = new Date(),
): SrsItem {
  const stability =
    result === "pass" ? Math.min(60, item.stability * 2) : Math.max(1, item.stability * 0.5);
  const due = new Date(now.getTime() + stability * 86400000);
  return {
    ...item,
    stability,
    dueAt: due.toISOString(),
    lastResult: result,
  };
}

export function dueSrsItems(model: PlayerModel, now = new Date()): SrsItem[] {
  const t = now.getTime();
  return model.srs.filter((i) => Date.parse(i.dueAt) <= t);
}

export function upsertSrs(model: PlayerModel, item: SrsItem): PlayerModel {
  const next = structuredClone(model);
  const idx = next.srs.findIndex((s) => s.id === item.id);
  if (idx >= 0) next.srs[idx] = item;
  else next.srs.push(item);
  return next;
}
