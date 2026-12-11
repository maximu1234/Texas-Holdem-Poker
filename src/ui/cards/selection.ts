import { cardKey, type Card } from "../../domain/card.js";

export interface SlotSpec {
  id: string;
  title: string;
  hint: string;
  min: number;
  max: number;
  counts?: readonly number[];
}

export type CardGroups = Record<string, Card[]>;

export function emptyGroups(slots: readonly SlotSpec[]): CardGroups {
  return Object.fromEntries(slots.map((slot) => [slot.id, []]));
}

export function usedKeys(groups: CardGroups): Set<string> {
  const keys = new Set<string>();
  for (const cards of Object.values(groups)) {
    for (const card of cards) keys.add(cardKey(card));
  }
  return keys;
}

export function addCard(
  groups: CardGroups,
  slotId: string,
  card: Card,
  slot: SlotSpec,
): { groups: CardGroups; error: string | null } {
  if (usedKeys(groups).has(cardKey(card))) {
    return { groups, error: "Эта карта уже выбрана" };
  }
  const current = groups[slotId] ?? [];
  if (current.length >= slot.max) {
    return { groups, error: `${slot.title}: больше карт не помещается` };
  }
  return { groups: { ...groups, [slotId]: [...current, card] }, error: null };
}

export function removeCard(groups: CardGroups, slotId: string, index: number): CardGroups {
  const next = (groups[slotId] ?? []).filter((_, cardIndex) => cardIndex !== index);
  return { ...groups, [slotId]: next };
}

export function selectionError(slots: readonly SlotSpec[], groups: CardGroups): string | null {
  const seen = new Set<string>();
  for (const slot of slots) {
    for (const card of groups[slot.id] ?? []) {
      const key = cardKey(card);
      if (seen.has(key)) return "Одна и та же карта выбрана дважды. Расчёт не запущен.";
      seen.add(key);
    }
    const countError = groupCountError(slot, (groups[slot.id] ?? []).length);
    if (countError) return countError;
  }
  return null;
}

export function groupCountError(slot: SlotSpec, count: number): string | null {
  if (slot.counts) {
    if (slot.counts.includes(count)) return null;
    return `${slot.title}: нужно ${joinCounts(slot.counts)} карт. Сейчас ${count}.`;
  }
  if (count < slot.min) return `${slot.title}: нужно минимум ${slot.min} ${cardsWord(slot.min)}. Сейчас ${count}.`;
  if (count > slot.max) return `${slot.title}: не больше ${slot.max} ${cardsWord(slot.max)}. Сейчас ${count}.`;
  return null;
}

function cardsWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "карта";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "карты";
  return "карт";
}

function joinCounts(counts: readonly number[]): string {
  const labels = counts.map(String);
  if (labels.length < 2) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} или ${labels[labels.length - 1]}`;
}
