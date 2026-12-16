import type { BotSessionSnapshot } from "./bot-session.js";

/**
 * Звуки стола: Kenney Casino Audio (CC0), https://kenney.nl/assets/casino-audio
 * Не из коммерческих румов — только свободный пак.
 */

export type TableSoundCue =
  | "shuffle"
  | "deal"
  | "board"
  | "fold"
  | "check"
  | "call"
  | "bet"
  | "raise"
  | "win"
  | "reveal";

const CUE_FILES: Record<TableSoundCue, readonly string[]> = {
  shuffle: ["card-shuffle.ogg"],
  deal: ["card-slide-1.ogg", "card-slide-2.ogg", "card-slide-3.ogg"],
  board: ["card-place-1.ogg", "card-place-2.ogg", "card-place-3.ogg"],
  fold: ["card-shove-1.ogg"],
  check: ["chip-lay-1.ogg"],
  call: ["chip-lay-2.ogg", "chips-handle-1.ogg"],
  bet: ["chips-stack-1.ogg", "chip-lay-3.ogg"],
  raise: ["chips-stack-3.ogg", "chips-stack-5.ogg"],
  win: ["chips-collide-1.ogg", "chips-collide-2.ogg"],
  reveal: ["card-fan-1.ogg", "card-slide-5.ogg"],
};

let muted = false;
let unlocked = false;
let variant = 0;
/** Только для unit-тестов: разрешить play при MODE=test. */
let allowPlayInTests = false;

function soundUrl(file: string): string {
  // Vite base "./" — относительный путь от текущей страницы.
  return `./sounds/${file}`;
}

function pickFile(cue: TableSoundCue): string {
  const files = CUE_FILES[cue];
  const file = files[variant % files.length]!;
  variant += 1;
  return file;
}

/** Разблокировка после жеста пользователя (политика браузера). */
export function unlockTableSounds(): void {
  if (unlocked || !canPlayAudio()) return;
  unlocked = true;
  try {
    const probe = new Audio(soundUrl("chip-lay-1.ogg"));
    probe.volume = 0.001;
    void probe.play().then(
      () => {
        probe.pause();
      },
      () => {
        /* жест ещё не принят — следующий клик повторит */
        unlocked = false;
      },
    );
  } catch {
    unlocked = false;
  }
}

export function setTableSoundsMuted(next: boolean): void {
  muted = next;
}

export function tableSoundsMuted(): boolean {
  return muted;
}

function isJsdom(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
}

function canPlayAudio(): boolean {
  if (muted || typeof Audio === "undefined") return false;
  // Vitest/jsdom не умеет HTMLMediaElement.play — не шумим в stderr.
  if (isJsdom() && !allowPlayInTests) return false;
  return true;
}

/** @internal тестовый шов */
export function setAllowTableSoundsInTests(next: boolean): void {
  allowPlayInTests = next;
}

export function playTableSound(cue: TableSoundCue, delayMs = 0): void {
  if (!canPlayAudio()) return;
  const run = () => {
    try {
      const audio = new Audio(soundUrl(pickFile(cue)));
      audio.volume = cue === "win" ? 0.55 : 0.42;
      void audio.play().catch(() => {
        /* автоплей запрещён до жеста */
      });
    } catch {
      /* нет кодека */
    }
  };
  if (delayMs > 0) setTimeout(run, delayMs);
  else run();
}

function playDealBurst(): void {
  playTableSound("shuffle");
  playTableSound("deal", 120);
  playTableSound("deal", 220);
  playTableSound("deal", 320);
}

function playBoardBurst(added: number): void {
  const count = Math.min(3, Math.max(1, added));
  for (let index = 0; index < count; index += 1) {
    playTableSound("board", index * 90);
  }
}

/**
 * Сравнивает два снимка и проигрывает подходящие эффекты.
 * Первый кадр (prev === null) тоже даёт звук раздачи.
 */
export function playSoundsForSnapshotDiff(
  prev: BotSessionSnapshot | null,
  next: BotSessionSnapshot,
): void {
  if (!prev || prev.dealSerial !== next.dealSerial) {
    if (next.status === "hand") playDealBurst();
    return;
  }

  if (next.board.length > prev.board.length) {
    playBoardBurst(next.board.length - prev.board.length);
  }

  if (next.logLength > prev.logLength && next.lastActionType) {
    playTableSound(next.lastActionType);
  }

  const finishedNow =
    prev.status === "hand" &&
    (next.status === "between" || next.status === "ended" || next.phase === "showdown" || next.phase === "uncontested");
  if (finishedNow) {
    playTableSound("win", 80);
    const revealedNow = next.seats.some(
      (seat) =>
        seat.role === "bot" &&
        seat.holeCards !== null &&
        !(prev.seats.find((item) => item.id === seat.id)?.holeCards),
    );
    if (revealedNow || next.phase === "showdown") playTableSound("reveal", 160);
  }
}
