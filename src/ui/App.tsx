import { useEffect, useState } from "react";
import { EquityCalculator } from "./calculators/EquityCalculator.js";
import { BotTableScreen } from "./table/BotTableScreen.js";
import { TableScreen } from "./table/TableScreen.js";
import { EvCalculator } from "./calculators/EvCalculator.js";
import { HitCalculator } from "./calculators/HitCalculator.js";
import { OutsCalculator } from "./calculators/OutsCalculator.js";
import { PotCalculator } from "./calculators/PotCalculator.js";
import { RangeAnalyzer } from "./calculators/RangeAnalyzer.js";
import { AcademyHubScreen } from "./academy/AcademyHubScreen.js";
import { ReferenceScreen } from "./reference/ReferenceScreen.js";

export const TOOLS = [
  { id: "equity", label: "Эквити" },
  { id: "hit", label: "Шанс руки" },
  { id: "odds", label: "Пот-оддсы" },
  { id: "outs", label: "Аутсы" },
  { id: "ev", label: "EV" },
  { id: "range", label: "Диапазон" },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];
type ScreenId = ToolId | "table" | "bots" | "trainer" | "reference";

function readScreen(): ScreenId {
  const id = window.location.hash.replace(/^#/, "").split("?")[0] ?? "";
  if (id === "table") return "table";
  if (id === "bots") return "bots";
  if (id === "trainer") return "trainer";
  if (id === "reference") return "reference";
  return TOOLS.some((tool) => tool.id === id) ? (id as ToolId) : "equity";
}

export function App() {
  const [tool, setTool] = useState<ScreenId>(readScreen);
  const [academyAlive, setAcademyAlive] = useState(readScreen() === "trainer");

  useEffect(() => {
    const sync = () => {
      const next = readScreen();
      if (next === "trainer") setAcademyAlive(true);
      setTool(next);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  return (
    <div className="app">
      <header className="top">
        <p className="brand">
          {tool === "table" || tool === "bots"
            ? "Учебный стол"
            : tool === "trainer"
            ? "Personal Poker Academy"
            : tool === "reference"
              ? "Справочник"
              : "Учебные калькуляторы"}
        </p>
        <nav aria-label="Разделы">
          <a href="#table" aria-current={tool === "table" ? "page" : undefined} onClick={() => setTool("table")}>
            Стол
          </a>
          <a href="#bots" aria-current={tool === "bots" ? "page" : undefined} onClick={() => setTool("bots")}>
            Боты
          </a>
          <a
            href="#trainer"
            aria-current={tool === "trainer" ? "page" : undefined}
            onClick={() => {
              setAcademyAlive(true);
              setTool("trainer");
            }}
          >
            Academy
          </a>
          <a
            href="#reference"
            aria-current={tool === "reference" ? "page" : undefined}
            onClick={() => setTool("reference")}
          >
            Справочник
          </a>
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
      {tool === "table" ? <TableScreen /> : null}
      {tool === "bots" ? <BotTableScreen /> : null}
      {academyAlive ? (
        <div hidden={tool !== "trainer"}>
          <AcademyHubScreen />
        </div>
      ) : null}
      {tool === "equity" ? <EquityCalculator /> : null}
      {tool === "hit" ? <HitCalculator /> : null}
      {tool === "odds" ? <PotCalculator /> : null}
      {tool === "outs" ? <OutsCalculator /> : null}
      {tool === "ev" ? <EvCalculator /> : null}
      {tool === "range" ? <RangeAnalyzer /> : null}
      {tool === "reference" ? <ReferenceScreen /> : null}
      <footer>
        <p>
          {tool === "table"
            ? "За столом одна раздача. Калькуляторы считаются отдельно и не смотрят карты стола."
            : tool === "bots"
              ? "Стол с ботами: несколько раздач, архетипы и панель тренера. Ручной стол остаётся отдельной ссылкой."
              : tool === "trainer"
                ? "Academy: диагностика, curriculum, SRS и учебные чарты с provenance."
                : "Экраны считают без игрового стола. Тренер за столом — во вкладках «Стол» и «Боты»."}
        </p>
      </footer>
    </div>
  );
}
