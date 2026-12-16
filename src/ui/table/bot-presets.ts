import type { ArchetypeId, Difficulty } from "../../ai/types.js";

export type { ArchetypeId, Difficulty };

export interface SeatRecord {
  id: number;
  stack: number;
  role: "hero" | "bot";
  archetype: ArchetypeId | null;
}

export const BOT_STACK = 200;
export const BOT_SMALL_BLIND = 1;
export const BOT_BIG_BLIND = 2;

export const ALL_ARCHETYPES: readonly ArchetypeId[] = [
  "nit",
  "tight-passive",
  "tag",
  "tight-aggressive",
  "lag",
  "calling-station",
  "maniac",
  "balanced",
];

export const ARCHETYPE_LABEL_RU: Record<ArchetypeId, string> = {
  nit: "Нит",
  "tight-passive": "Tight Passive",
  tag: "TAG",
  "tight-aggressive": "Tight Aggressive",
  lag: "LAG",
  "calling-station": "Коллинг-стейшен",
  maniac: "Маньяк",
  balanced: "Balanced",
};

export const DIFFICULTY_LABEL_RU: Record<Difficulty, string> = {
  teaching: "Учебная",
  medium: "Средняя",
  high: "Высокая",
};

export type TablePresetId = "teaching" | "tight" | "aggressive" | "mixed" | "heads-up";

export interface TablePreset {
  id: TablePresetId;
  label: string;
  difficulty: Difficulty;
  buttonId: number;
  seats: SeatRecord[];
}

function bot(id: number, archetype: ArchetypeId, stack = BOT_STACK): SeatRecord {
  return { id, stack, role: "bot", archetype };
}

function hero(id: number, stack = BOT_STACK): SeatRecord {
  return { id, stack, role: "hero", archetype: null };
}

/** Пресеты только заполняют места. Их можно сразу переписать. */
export const TABLE_PRESETS: readonly TablePreset[] = [
  {
    id: "teaching",
    label: "Учебный",
    difficulty: "teaching",
    buttonId: 0,
    seats: [
      hero(0),
      bot(1, "nit"),
      bot(2, "calling-station"),
      bot(3, "maniac"),
      bot(4, "tag"),
      bot(5, "balanced"),
    ],
  },
  {
    id: "tight",
    label: "Тайтовый",
    difficulty: "medium",
    buttonId: 0,
    seats: [hero(0), bot(1, "nit"), bot(2, "nit"), bot(3, "tag"), bot(4, "tight-aggressive"), bot(5, "tag")],
  },
  {
    id: "aggressive",
    label: "Агрессивный",
    difficulty: "medium",
    buttonId: 0,
    seats: [hero(0), bot(1, "lag"), bot(2, "maniac"), bot(3, "tight-aggressive"), bot(4, "lag"), bot(5, "maniac")],
  },
  {
    id: "mixed",
    label: "Смешанный",
    difficulty: "high",
    buttonId: 0,
    seats: [
      hero(0),
      bot(1, "nit"),
      bot(2, "tight-passive"),
      bot(3, "tag"),
      bot(4, "tight-aggressive"),
      bot(5, "lag"),
      bot(6, "calling-station"),
      bot(7, "maniac"),
      bot(8, "balanced"),
    ],
  },
  {
    id: "heads-up",
    label: "Heads-up",
    difficulty: "medium",
    buttonId: 0,
    seats: [hero(0), bot(1, "balanced")],
  },
];

export function presetById(id: TablePresetId): TablePreset {
  const found = TABLE_PRESETS.find((item) => item.id === id);
  if (!found) throw new Error("Нет такого пресета");
  return {
    ...found,
    seats: found.seats.map((seat) => ({ ...seat })),
  };
}

/** Ручная посадка: герой на месте 0, дальше боты с выбранными архетипами. */
export function buildManualSeats(
  seatCount: number,
  botArchetypes: readonly ArchetypeId[],
  stack = BOT_STACK,
): SeatRecord[] {
  if (!Number.isInteger(seatCount) || seatCount < 2 || seatCount > 10) {
    throw new Error("За столом должно быть от 2 до 10 мест");
  }
  if (botArchetypes.length !== seatCount - 1) {
    throw new Error("Число архетипов ботов должно быть на один меньше числа мест");
  }
  return [hero(0, stack), ...botArchetypes.map((archetype, index) => bot(index + 1, archetype, stack))];
}

export function defaultBotArchetypes(botCount: number): ArchetypeId[] {
  if (!Number.isInteger(botCount) || botCount < 1 || botCount > 9) {
    throw new Error("Ботов должно быть от 1 до 9");
  }
  return Array.from({ length: botCount }, (_, index) => ALL_ARCHETYPES[index % ALL_ARCHETYPES.length]);
}
