import type { ReactNode } from "react";

export function ToolScreen({
  title,
  lead,
  entry,
  result,
}: {
  title: string;
  lead: string;
  entry: ReactNode;
  result: ReactNode;
}) {
  return (
    <article className="tool">
      <header className="tool-head">
        <h1>{title}</h1>
        <p>{lead}</p>
      </header>
      <div className="tool-grid">
        <section className="entry">
          <h2>Ввод</h2>
          {entry}
        </section>
        <section className="result" aria-live="polite">
          <h2>Результат</h2>
          {result}
        </section>
      </div>
    </article>
  );
}

export function Facts({ rows }: { rows: { label: string; value: string; testId?: string }[] }) {
  return (
    <dl className="facts">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd data-testid={row.testId}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pending({ children }: { children: string }) {
  return <p className="pending">{children}</p>;
}
