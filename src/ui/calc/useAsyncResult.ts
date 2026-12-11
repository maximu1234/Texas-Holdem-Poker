import { useRef, useState } from "react";
import { isCalculationCancelled } from "../../math/cancellation.js";
import { closeEquityWorker, type EquityPort } from "../../workers/equity-client.js";

export function useAsyncResult<T>() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<T | null>(null);
  const runId = useRef(0);
  const portRef = useRef<EquityPort | null>(null);

  function reset() {
    runId.current += 1;
    const port = portRef.current;
    portRef.current = null;
    if (port) closeEquityWorker(port);
    setLoading(false);
    setError(null);
    setResult(null);
  }

  async function start(task: (report: (port: EquityPort) => void, shouldStop: () => boolean) => Promise<T>) {
    const id = runId.current + 1;
    runId.current = id;
    const previous = portRef.current;
    portRef.current = null;
    if (previous) closeEquityWorker(previous);
    let port: EquityPort | null = null;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const value = await task(
        (next) => {
          port = next;
          portRef.current = next;
        },
        () => runId.current !== id,
      );
      if (runId.current === id) setResult(value);
    } catch (caught) {
      if (!isCalculationCancelled(caught) && runId.current === id) {
        setError(caught instanceof Error ? caught.message : "Расчёт не выполнен");
      }
    } finally {
      if (port) closeEquityWorker(port);
      if (portRef.current === port) portRef.current = null;
      if (runId.current === id) setLoading(false);
    }
  }

  function cancel() {
    runId.current += 1;
    const port = portRef.current;
    portRef.current = null;
    if (port) closeEquityWorker(port);
    setLoading(false);
  }

  return { loading, error, result, reset, start, cancel };
}
