import type { AdviceLevel, AdviceMode, TrainerPanelView, TrainerSettings } from "./trainer-port.js";

const MODE_OPTIONS: { id: AdviceMode; label: string }[] = [
  { id: "decide-first", label: "Сначала ход" },
  { id: "immediate", label: "Сразу совет" },
  { id: "facts-only", label: "Только факты" },
];

const LEVEL_OPTIONS: { id: AdviceLevel; label: string }[] = [
  { id: "beginner", label: "Новичок" },
  { id: "intermediate", label: "Средний" },
  { id: "advanced", label: "Продвинутый" },
];

export interface TrainerPanelProps {
  view: TrainerPanelView;
  settings: TrainerSettings;
  onEnabled: (enabled: boolean) => void;
  onCollapsed: (collapsed: boolean) => void;
  onMode: (mode: AdviceMode) => void;
  onLevel: (level: AdviceLevel) => void;
}

/**
 * Панель тренера. Текст и числа приходят из TrainerPort (DTO).
 * Не импортирует coach / engine / observation / ai.
 */
export function TrainerPanel({
  view,
  settings,
  onEnabled,
  onCollapsed,
  onMode,
  onLevel,
}: TrainerPanelProps) {
  if (!view.show) return null;

  return (
    <aside className="trainer-panel" data-trainer="1" aria-label="Панель тренера">
      <header className="trainer-panel-head">
        <div className="trainer-panel-title-row">
          <h2 className="trainer-panel-title">{view.collapsed ? "Тренер" : view.titleRu || "Тренер"}</h2>
          <div className="trainer-panel-toggles">
            <button
              type="button"
              className="trainer-icon-btn"
              aria-expanded={!view.collapsed}
              aria-label={view.collapsed ? "Развернуть тренер" : "Свернуть тренер"}
              onClick={() => onCollapsed(!settings.collapsed)}
            >
              {view.collapsed ? "▸" : "▾"}
            </button>
            <button
              type="button"
              className="trainer-icon-btn"
              aria-pressed={!settings.enabled}
              aria-label="Выключить тренер"
              onClick={() => onEnabled(false)}
            >
              Выкл
            </button>
          </div>
        </div>
        {!view.collapsed ? (
          <div className="trainer-panel-controls">
            <label className="trainer-field">
              Режим
              <select
                value={settings.mode}
                aria-label="Режим тренера"
                onChange={(event) => onMode(event.target.value as AdviceMode)}
              >
                {MODE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="trainer-field">
              Уровень
              <select
                value={settings.level}
                aria-label="Уровень тренера"
                onChange={(event) => onLevel(event.target.value as AdviceLevel)}
              >
                {LEVEL_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </header>
      {!view.collapsed ? (
        <div className="trainer-panel-body" data-trainer-phase={view.phase}>
          <p className="trainer-status">{view.statusRu}</p>
          {view.factLines.length > 0 ? (
            <ul className="trainer-facts">
              {view.factLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          {view.recommendationRu ? (
            <p className="trainer-recommendation" data-trainer-recommendation="1">
              {view.recommendationRu}
            </p>
          ) : null}
          {view.alternativeLines.length > 0 ? (
            <ul className="trainer-alts">
              {view.alternativeLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}

/** Кнопка включения, когда тренер выключен — единственный артефакт «выкл» вне панели. */
export function TrainerEnableChip({ onEnable }: { onEnable: () => void }) {
  return (
    <button type="button" className="trainer-enable-chip" onClick={onEnable}>
      Включить тренер
    </button>
  );
}
