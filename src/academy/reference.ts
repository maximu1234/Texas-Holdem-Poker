import { parseCards } from "../domain/card.js";
import { evaluate, type HandCategory } from "../domain/hand.js";

/** Five-card examples. Names come from evaluate(), in engine order. */
const HAND_EXAMPLES: readonly { category: HandCategory; cards: string }[] = [
  { category: "high-card", cards: "As Kd 9c 5h 3s" },
  { category: "pair", cards: "As Ah Kd 9c 3s" },
  { category: "two-pair", cards: "As Ah Kd Kc 9s" },
  { category: "trips", cards: "As Ah Ad Kd 9c" },
  { category: "straight", cards: "As Kd Qc Jh Ts" },
  { category: "flush", cards: "As Ks 9s 5s 3s" },
  { category: "full-house", cards: "As Ah Ad Ks Kh" },
  { category: "quads", cards: "As Ah Ad Ac Kd" },
  { category: "straight-flush", cards: "9s 8s 7s 6s 5s" },
  { category: "royal-flush", cards: "As Ks Qs Js Ts" },
];

export interface HandReferenceRow {
  category: HandCategory;
  /** Same string evaluate() returns for the example. */
  nameRu: string;
  cards: string;
  order: number;
}

export interface GlossaryEntry {
  term: string;
  text: string;
}

export function handReference(): HandReferenceRow[] {
  return HAND_EXAMPLES.map((example) => {
    const value = evaluate(parseCards(example.cards));
    return {
      category: value.category,
      nameRu: value.nameRu,
      cards: example.cards,
      order: value.rank[0] ?? 0,
    };
  }).sort((a, b) => a.order - b.order);
}

/**
 * Terms already used by the current screens and the existing exercises.
 * Definitions point at those materials and do not add a strategy rule.
 */
export function glossary(): GlossaryEntry[] {
  return [
    { term: "Банк", text: "Фишки, которые уже стоят в раздаче на показанном кадре." },
    { term: "Колл", text: "Доплата до текущей ставки. В упражнении пот-оддсов колл равен 50 при банке 100." },
    { term: "Пот-оддсы", text: "Цена колла относительно банка. Требуемое эквити считает та же проверка, что задание узла." },
    { term: "Эквити", text: "Доля банка, которую игрок задаёт в калькуляторе. Поле калькулятора ждёт проценты." },
    { term: "EV", text: "Среднее число фишек по исходам, которые заданы в калькуляторе. EV фолда относительно текущего решения там равно нулю." },
    { term: "Аутсы", text: "Карты, которые улучшают текущую руку. Application для этого узла не ставится: нет диапазона соперника и нет эквити против диапазона." },
    { term: "Фолд, чек, колл, рейз", text: "Действия, которые уже стоят в заданиях и на кнопках стола." },
    { term: "UTG, HJ, CO, BTN, SB, BB", text: "Места 6-max в опубликованном чарте edu-6max-cash-preflop-100bb." },
    { term: "Unopened", text: "Первый вход: ставок сверх блайндов ещё нет." },
    { term: "Facing open", text: "Ход против уже сделанного открытия." },
    { term: "Facing 3bet", text: "Ход после 3bet, а не первое открытие." },
    { term: "BB option", text: "Большой блайнд, чек доступен, ставки сверх блайндов нет." },
    { term: "Микс", text: "Набор действий, у которых частота больше нуля. Числовые частоты существующие задания не спрашивают." },
    { term: "Учебный чарт", text: "Опубликованный чарт edu-6max-cash-preflop-100bb с пометкой educational-chart." },
    { term: "ICM", text: "Денежное эквити турнирного поля. В заданиях оно записывается отдельно от chip EV." },
    { term: "Бабл", text: "До призов остались вылеты, стол ещё не финальный." },
    { term: "Финальный стол", text: "Оставшееся поле сидит за финальным столом, выплаты по местам разные." },
    { term: "Префлоп, флоп, тёрн, ривер", text: "Улицы в просмотре сохранённого кадра." },
  ];
}
