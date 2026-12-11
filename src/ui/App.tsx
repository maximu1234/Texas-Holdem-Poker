import { useEffect, useState } from "react";
import { EquityCalculator } from "./calculators/EquityCalculator.js";
import { EvCalculator } from "./calculators/EvCalculator.js";
import { HitCalculator } from "./calculators/HitCalculator.js";
import { OutsCalculator } from "./calculators/OutsCalculator.js";
import { PotCalculator } from "./calculators/PotCalculator.js";
import { RangeAnalyzer } from "./calculators/RangeAnalyzer.js";

export const TOOLS = [
  { id: "equity", label: "Эквити" },
  { id: "hit", label: "Шанс руки" },
  { id: "odds", label: "Пот-оддсы" },
  { id: "outs", label: "Аутсы" },
  { id: "ev", label: "EV" },
  { id: "range", label: "Диапазон" },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];

function readTool(): ToolId {
  const id = window.location.hash.replace(/^#/, "");
  return TOOLS.some((tool) => tool.id === id) ? (id as ToolId) : "equity";
}

export function App() {
  const [tool, setTool] = useState<ToolId>(readTool);

  useEffect(() => {
    const sync = () => setTool(readTool());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  return (
    <div className="app">
      <header className="top">
        <p className="brand">Учебные калькуляторы</p>
        <nav aria-label="Калькуляторы">
          {TOOLS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={tool === item.id ? "page" : undefined}
              onClick={() => setTool(item.id)}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>
      {tool === "equity" ? <EquityCalculator /> : null}
      {tool === "hit" ? <HitCalculator /> : null}
      {tool === "odds" ? <PotCalculator /> : null}
      {tool === "outs" ? <OutsCalculator /> : null}
      {tool === "ev" ? <EvCalculator /> : null}
      {tool === "range" ? <RangeAnalyzer /> : null}
      <footer>
        <p>Экраны считают без игрового стола. Боты и тренер к ним не подключены.</p>
      </footer>
    </div>
  );
}
