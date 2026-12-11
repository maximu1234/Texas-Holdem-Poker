import type { Card } from "../domain/card.js";
import type { EquityInput, EquityOptions } from "../math/equity.js";
import type { RangeModel } from "../math/range.js";
import type { MatchupEquityInput, MatchupEquityResult, RangeEquityResult } from "../math/range-equity.js";
import type { EquityResult } from "../math/types.js";
import type { EquityJob, EquityJobRequest, EquityJobResponse } from "./equity-handler.js";

export interface EquityPort {
  postMessage(message: EquityJob): void;
  addEventListener(type: "message", listener: (event: { data: EquityJobResponse }) => void): void;
  addEventListener(type: "error" | "messageerror", listener: (event: { message?: string }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: EquityJobResponse }) => void): void;
  removeEventListener(type: "error" | "messageerror", listener: (event: { message?: string }) => void): void;
  terminate(): void;
}

interface PendingJob {
  resolve: (result: EquityResult | RangeEquityResult | MatchupEquityResult) => void;
  reject: (error: Error) => void;
}

interface PortBinding {
  jobs: Map<number, PendingJob>;
  onMessage: (event: { data: EquityJobResponse }) => void;
  onFailure: (event: { message?: string }) => void;
  onMessageError: (event: { message?: string }) => void;
}

const bindings = new WeakMap<EquityPort, PortBinding>();
const stopped = new WeakSet<EquityPort>();
let nextJobId = 1;

/** Браузерный воркер Vite: отдельный модуль с тем же расчётом, что и прямой вызов. */
export function createEquityWorker(): EquityPort {
  if (typeof Worker === "undefined") throw new Error("Браузерный Worker недоступен");
  let worker: EquityPort;
  try {
    worker = new Worker(new URL("./equity.worker.ts", import.meta.url), { type: "module" }) as EquityPort;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Не удалось запустить воркер эквити";
    throw new Error(`Не удалось запустить воркер эквити: ${reason}`);
  }
  bind(worker);
  return worker;
}

/** Считает эквити известных рук в переданном воркере. Сам перебор здесь не выполняется. */
export function requestEquity(port: EquityPort, input: EquityInput, options?: EquityOptions): Promise<EquityResult> {
  return send<EquityResult>(port, { input, options });
}

/** Рука против одного диапазона. Расчёт остаётся в ядре, клиент только передаёт задание. */
export function requestEquityAgainstRange(
  port: EquityPort,
  hero: readonly Card[],
  range: RangeModel,
  board: readonly Card[],
  options?: EquityOptions & { blockers?: readonly Card[] },
): Promise<RangeEquityResult> {
  return send<RangeEquityResult>(port, { kind: "against-range", hero, range, board, options });
}

/** Общий расчёт: герой и оппоненты, каждый рукой или диапазоном. Перебор остаётся в ядре. */
export function requestEquityMatchup(
  port: EquityPort,
  input: MatchupEquityInput,
  options?: EquityOptions,
): Promise<MatchupEquityResult> {
  return send<MatchupEquityResult>(port, { kind: "matchup", input, options });
}

/** Диапазон против одного диапазона. Третий диапазон сюда не добавляется. */
export function requestEquityBetweenRanges(
  port: EquityPort,
  heroRange: RangeModel,
  villainRange: RangeModel,
  board: readonly Card[],
  options?: EquityOptions & { blockers?: readonly Card[] },
): Promise<RangeEquityResult> {
  return send<RangeEquityResult>(port, { kind: "between-ranges", heroRange, villainRange, board, options });
}

function send<T>(port: EquityPort, job: EquityJobRequest): Promise<T> {
  if (stopped.has(port)) return Promise.reject(new Error("Воркер эквити уже остановлен"));
  const binding = bind(port);
  const id = nextJobId;
  nextJobId += 1;
  return new Promise((resolve, reject) => {
    binding.jobs.set(id, {
      resolve: (result) => resolve(result as T),
      reject,
    });
    try {
      port.postMessage({ ...job, id } as EquityJob);
    } catch (error) {
      stopped.add(port);
      failAll(port, error instanceof Error ? error : new Error("Не удалось отправить задание воркеру"));
    }
  });
}

/** Снимает обработчики, отклоняет незавершённые задания и останавливает поток. */
export function closeEquityWorker(port: EquityPort): void {
  stopped.add(port);
  failAll(port, new Error("Воркер эквити закрыт"));
  port.terminate();
}

function bind(port: EquityPort): PortBinding {
  const existing = bindings.get(port);
  if (existing) return existing;
  const jobs = new Map<number, PendingJob>();
  const onMessage = (event: { data: EquityJobResponse }) => {
    const data = event.data;
    if (!data || typeof data.id !== "number") return;
    const job = jobs.get(data.id);
    if (!job) return;
    jobs.delete(data.id);
    if (data.ok) job.resolve(data.result);
    else job.reject(new Error(data.message));
  };
  const onFailure = (event: { message?: string }) => {
    stopped.add(port);
    failAll(port, new Error(event.message || "Воркер эквити остановился с ошибкой"));
  };
  const onMessageError = () => {
    failAll(port, new Error("Сообщение воркера не удалось прочитать"));
  };
  port.addEventListener("message", onMessage);
  port.addEventListener("error", onFailure);
  port.addEventListener("messageerror", onMessageError);
  const binding = { jobs, onMessage, onFailure, onMessageError };
  bindings.set(port, binding);
  return binding;
}

function releaseIfIdle(port: EquityPort): void {
  const binding = bindings.get(port);
  if (!binding || binding.jobs.size > 0) return;
  port.removeEventListener("message", binding.onMessage);
  port.removeEventListener("error", binding.onFailure);
  port.removeEventListener("messageerror", binding.onMessageError);
  bindings.delete(port);
}

function failAll(port: EquityPort, error: Error): void {
  const binding = bindings.get(port);
  if (!binding) return;
  const jobs = [...binding.jobs.values()];
  binding.jobs.clear();
  releaseIfIdle(port);
  for (const job of jobs) job.reject(error);
}
