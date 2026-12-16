import { glossary, handReference } from "../../academy/reference.js";

/** Standalone reference. It does not read or write the player profile. */
export function ReferenceScreen() {
  const hands = handReference();
  const terms = glossary();
  return (
    <main className="reference" data-testid="reference">
      <h1>Справочник</h1>
      <p className="academy-hub__note">
        Раздел открывается отдельно от учебного пути. Просмотр не записывает mastery и не закрывает стол.
      </p>
      <section>
        <h2>Комбинации</h2>
        <p>Порядок и названия взяты из оценки руки. Старшая карта идёт первой, роял-флеш — последним.</p>
        <ol>
          {hands.map((hand) => (
            <li key={hand.category} data-testid={`hand-${hand.category}`}>
              <strong>{hand.nameRu}</strong>
              <span> Пример: {hand.cards}.</span>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h2>Словарь</h2>
        <dl>
          {terms.map((entry) => (
            <div key={entry.term}>
              <dt>{entry.term}</dt>
              <dd>{entry.text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
