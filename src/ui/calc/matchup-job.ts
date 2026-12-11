import type { EquityOptions } from "../../math/equity.js";
import type { MatchupEquityInput, MatchupEquityResult } from "../../math/range-equity.js";
import { createEquityWorker, requestEquityMatchup, type EquityPort } from "../../workers/equity-client.js";

const WORKER_MISSING = "Браузерный Worker недоступен";

/** Сначала фоновый поток. Если браузер его не дал, тот же расчёт подгружается отдельно от страницы. */
export async function calculateMatchup(
  input: MatchupEquityInput,
  options: EquityOptions,
  report: (port: EquityPort) => void,
  shouldStop?: () => boolean,
  onFallback?: () => void,
): Promise<MatchupEquityResult> {
  try {
    const port = createEquityWorker();
    report(port);
    return await requestEquityMatchup(port, input, options);
  } catch (error) {
    if (error instanceof Error && error.message === WORKER_MISSING) {
      onFallback?.();
      const { equityMatchupAsync } = await import("../../math/range-equity.js");
      return equityMatchupAsync(input, options, shouldStop);
    }
    throw error;
  }
}
