import { decide } from "../../src/ai/decide.js";
import type { DecisionContext } from "../../src/ai/types.js";
import type { Deck } from "../../src/domain/deck.js";
import type { Hand } from "../../src/engine/hand.js";
import type { PlayerObservation, ShowdownView } from "../../src/observation/types.js";

declare const observation: PlayerObservation;
declare const context: DecisionContext;
declare const showdown: ShowdownView;
declare const hand: Hand;
declare const deck: Deck;

decide(observation, context);

// @ts-expect-error итог вскрытия нельзя передать в decide
decide(showdown, context);

// @ts-expect-error полное состояние раздачи нельзя передать в decide
decide(hand, context);

// @ts-expect-error колоду нельзя передать в decide
decide(deck, context);

// @ts-expect-error Hand не является контекстом решения
decide(observation, hand);

// @ts-expect-error колода не является контекстом решения
decide(observation, deck);

// @ts-expect-error ShowdownView не является контекстом решения
decide(observation, showdown);
