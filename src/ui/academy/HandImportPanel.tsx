import { useState } from "react";
import { importPlayedHand } from "../../academy/hand-import.js";
import type { StorageAdapter } from "../../persist/adapter.js";
import type { StrategyStore } from "../../strategy/store.js";

/**
 * Local hand file. The panel does not read a poker-site history and does not
 * send the text off the machine.
 */
export function HandImportPanel(props: {
  store: StrategyStore;
  adapter: StorageAdapter;
  onImported: () => void;
}) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState("Вставьте JSON раздачи. Чужой формат и оборванная история остаются без оценки.");

  async function submit() {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      setMessage("Файл не разбирается как JSON. Оценка не ставится.");
      return;
    }
    const result = await importPlayedHand({
      hand: body,
      adapter: props.adapter,
      store: props.store,
    });
    if (!result.ok) {
      setMessage(result.detail);
      return;
    }
    const graded = result.records.filter((record) => record.grading.grade !== "ungraded").length;
    setMessage(
      `Сохранено решений: ${result.records.length}. С оценкой по опубликованному ряду: ${graded}. Поздняя улица в прежнюю запись не входит.`,
    );
    props.onImported();
  }

  return (
    <section className="academy-hub__section" data-testid="hand-import">
      <h2>Импорт раздачи</h2>
      <p className="academy-hub__note">
        Локальный JSON: hu-cash или 6max-cash. Ставка и рейз задаются целым toChips. Это не файл покер-рума.
      </p>
      <textarea
        data-testid="hand-import-text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={6}
        spellCheck={false}
      />
      <p>
        <button type="button" data-testid="hand-import-submit" onClick={() => void submit()}>
          Разобрать раздачу
        </button>
      </p>
      <p data-testid="hand-import-result">{message}</p>
    </section>
  );
}
