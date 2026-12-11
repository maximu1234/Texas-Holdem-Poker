import { useEffect, useState } from "react";
import type { Rank, Suit } from "../../domain/card.js";
import { RANKS } from "../../domain/card.js";
import { formatCard, RANK_LABEL, SUIT_CHOICES } from "../format.js";
import { addCard, removeCard, type CardGroups, type SlotSpec } from "./selection.js";

const RANKS_HIGH = [...RANKS].reverse();

export function CardPicker({
  slots,
  groups,
  onGroups,
}: {
  slots: readonly SlotSpec[];
  groups: CardGroups;
  onGroups: (groups: CardGroups) => void;
}) {
  const [active, setActive] = useState(slots[0]?.id ?? "");
  const [rank, setRank] = useState<Rank | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!slots.some((slot) => slot.id === active)) setActive(slots[0]?.id ?? "");
  }, [slots, active]);

  const slot = slots.find((item) => item.id === active) ?? slots[0];

  function commit(suit: Suit) {
    if (!slot) return;
    if (!rank) {
      setMessage("Сначала выберите достоинство");
      return;
    }
    const outcome = addCard(groups, slot.id, { rank, suit }, slot);
    setMessage(outcome.error);
    if (outcome.error) return;
    onGroups(outcome.groups);
    const count = outcome.groups[slot.id]?.length ?? 0;
    if (slot.min === slot.max && count >= slot.max) {
      const index = slots.findIndex((item) => item.id === slot.id);
      const next = slots[index + 1];
      if (next) setActive(next.id);
    }
  }

  return (
    <div className="picker">
      <div className="slots">
        {slots.map((item) => {
          const cards = groups[item.id] ?? [];
          return (
            <div key={item.id} className={item.id === slot?.id ? "slot active" : "slot"}>
              <button
                type="button"
                aria-pressed={item.id === slot?.id}
                aria-label={`группа ${item.title}`}
                onClick={() => {
                  setActive(item.id);
                  setMessage(null);
                }}
              >
                <span className="slot-title">{item.title}</span>
                <span className="slot-hint">{item.hint}</span>
              </button>
              <span className="slot-cards">
                {cards.length === 0 ? <em>пусто</em> : null}
                {cards.map((card, index) => (
                  <span key={`${card.rank}${card.suit}`} className={`mini suit-${card.suit}`}>
                    {formatCard(card)}
                    <button
                      type="button"
                      aria-label={`убрать ${formatCard(card)}`}
                      onClick={() => {
                        onGroups(removeCard(groups, item.id, index));
                        setMessage(null);
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <div className="deck-keys">
        <div className="rank-row">
          {RANKS_HIGH.map((value) => (
            <button
              key={value}
              type="button"
              className={rank === value ? "key active" : "key"}
              aria-pressed={rank === value}
              aria-label={`достоинство ${RANK_LABEL[value]}`}
              onClick={() => {
                setRank(value);
                setMessage(null);
              }}
            >
              {RANK_LABEL[value]}
            </button>
          ))}
        </div>
        <div className="suit-row">
          {SUIT_CHOICES.map((suit) => (
            <button
              key={suit.id}
              type="button"
              className={`key suit-${suit.id}`}
              aria-label={`масть ${suit.name}`}
              onClick={() => commit(suit.id)}
            >
              {suit.symbol} {suit.name}
            </button>
          ))}
        </div>
      </div>
      {message ? (
        <p className="error" role="alert">
          {message}
        </p>
      ) : (
        <p className="hint">Сначала достоинство, затем масть. Повторная карта не добавляется.</p>
      )}
    </div>
  );
}
