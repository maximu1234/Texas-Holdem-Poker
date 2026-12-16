import { getNode, isMastered } from "./curriculum.js";
import { masteryBlockReason, practiceEvidenceId, practiceTasks } from "./node-practice.js";
import type { PlayerModel } from "../persist/types.js";
import type { StrategyStore } from "../strategy/store.js";

const LAYER_NAMES = ["knowledge", "recognition", "application"] as const;
const MASTERY_NAMES = ["recognition", "application"] as const;

/**
 * What the profile actually holds for one node.
 * A layer that is already stored is named as present.
 */
export function nodeStatusRu(model: PlayerModel, nodeId: string, store: StrategyStore): string {
  const tasks = practiceTasks(nodeId, store);
  const ids = new Set(model.appliedEvidenceIds ?? []);
  const done = tasks.filter((task) => ids.has(practiceEvidenceId(task))).length;
  const layers = model.evidenceByNode[nodeId]?.layers ?? [];
  const recorded = LAYER_NAMES.filter((layer) => layers.includes(layer));
  const missing = MASTERY_NAMES.filter((layer) => !layers.includes(layer));
  const parts = [`Проверок сдано ${done} из ${tasks.length}.`];
  parts.push(
    recorded.length > 0
      ? `Получены слои: ${recorded.join(", ")}.`
      : "Слои knowledge, recognition и application ещё не получены.",
  );
  const block = masteryBlockReason(nodeId);
  if (block) parts.push(block);
  else if (!isMastered(model, nodeId) && missing.length > 0) {
    parts.push(`Для закрытия ещё нужны: ${missing.join(", ")}.`);
  }
  return parts.join(" ");
}

/** Student-facing label. Stored ids from older sessions stay readable. */
export function misconceptionLabel(pattern: string): string {
  if (pattern === "practice-miss-knowledge" || pattern === "pot-odds-wrong-number") {
    return "Ошибка в проверке знания";
  }
  if (pattern === "practice-miss-recognition") return "Ошибка в распознавании ситуации";
  if (pattern === "practice-miss-application") return "Ошибка в применении";
  if (pattern.startsWith("srs-miss-")) {
    const nodeId = pattern.slice("srs-miss-".length);
    return `Ошибка повторения: ${getNode(nodeId)?.titleRu ?? "учебный узел"}`;
  }
  return pattern;
}

export function studentFacingCode(code: string): string {
  switch (code) {
    case "od-5-unresolved":
    case "od-5-no-leak-clusters":
      return "кластеры утечек не заданы";
    case "od-12-no-import":
      return "импорт раздач не подключён";
    case "od-11-interval-unset":
      return "срок перепроверки не задан";
    case "unavailable":
      return "недоступен";
    default:
      return code;
  }
}

export function formatReviewAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" });
}
