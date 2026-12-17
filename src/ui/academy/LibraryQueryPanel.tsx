import { useState } from "react";
import { lookupLibraryHand, readLibraryHost, type LibraryHostStatus } from "../../strategy/postflop-library/client.js";
import {
  PILOT_DATASET_ID,
  PILOT_DATASET_VERSION,
  pilotRootSpot,
  pilotTurnDonkSpot,
} from "../../strategy/postflop-library/pilot.js";
import type { StrategyLookupResult } from "../../strategy/types.js";

function describe(result: StrategyLookupResult): string {
  if (result.kind === "miss") {
    return `Промах: ${result.reason}${result.detail ? ` (${result.detail})` : ""}. Частоты не подставлены.`;
  }
  const actions = result.node.mix.actions
    .map((action) => `${action.type} ${action.frequency}`)
    .join(", ");
  return `Версия ${result.provenance.datasetVersion}. ${result.provenance.qualityLabel}. ${result.node.dataCompleteness}. ${actions}`;
}

export function LibraryQueryPanel() {
  const [status, setStatus] = useState<LibraryHostStatus | null>(null);
  const [statusText, setStatusText] = useState("Процесс ещё не опрошен.");
  const [result, setResult] = useState("Запроса ещё не было.");

  async function refresh() {
    const next = await readLibraryHost();
    setStatus(next);
    if (!next) {
      setStatusText("Локальный процесс недоступен. Стратегия не подменяется.");
      return;
    }
    const pilot = next.packages.find(
      (item) => item.datasetId === PILOT_DATASET_ID && item.datasetVersion === PILOT_DATASET_VERSION,
    );
    setStatusText(
      pilot?.available
        ? `Пакет ${pilot.datasetId}, версия ${pilot.datasetVersion}. Метка: ${pilot.qualityLabel}. Узлов решения: ${pilot.decisionNodes}. Присутствующих рук: ${pilot.presentHands}. Пустых слотов: ${pilot.absentHandSlots}. Не опубликованный эталон.`
        : "Процесс отвечает, этот пакет в каталоге не найден.",
    );
  }

  async function ask(handKey: string, spot: ReturnType<typeof pilotRootSpot>, version: string) {
    const lookup = await lookupLibraryHand({
      datasetId: PILOT_DATASET_ID,
      datasetVersion: version,
      handKey,
      spot,
    });
    setResult(describe(lookup));
  }

  return (
    <section className="academy-hub__section" data-testid="library-query">
      <h2>Постфлоп-библиотека</h2>
      <p className="academy-hub__note">
        Один флоп Ah Kd 2c в том же дереве, что терн и ривер. Солверное приближение, не опубликованный эталон.
        Запрос с этой панели не записывает историю. Оценку за столом даёт тот же пакет, если спот ему соответствует.
      </p>
      <p data-testid="library-status">{statusText}</p>
      <button type="button" onClick={() => void refresh()}>
        Проверить процесс
      </button>
      <button type="button" data-testid="library-root" onClick={() => void ask("2h2d", pilotRootSpot(), PILOT_DATASET_VERSION)}>
        Запросить корень, 2h2d
      </button>
      <button
        type="button"
        data-testid="library-absent"
        onClick={() => void ask("3c2d", pilotTurnDonkSpot(), PILOT_DATASET_VERSION)}
      >
        Запросить отсутствующую руку
      </button>
      <button type="button" data-testid="library-version" onClick={() => void ask("2h2d", pilotRootSpot(), "iter999")}>
        Запросить другую версию
      </button>
      <p data-testid="library-result">{result}</p>
      {status?.packages.length === 0 ? <p>Каталог процесса пуст.</p> : null}
    </section>
  );
}
