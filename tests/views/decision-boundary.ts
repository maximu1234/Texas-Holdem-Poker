import { chooseAction } from "../../src/ai/policy.js";
import { advise } from "../../src/coach/advice.js";
import type { Deck } from "../../src/domain/deck.js";
import type { Hand } from "../../src/engine/hand.js";
import type { PlayerObservation, ShowdownView } from "../../src/observation/types.js";

declare const observation: PlayerObservation;
declare const showdown: ShowdownView;
declare const hand: Hand;
declare const deck: Deck;

chooseAction(observation);
advise(observation);

// @ts-expect-error ShowdownView нельзя передать в политику бота
chooseAction(showdown);

// @ts-expect-error ShowdownView нельзя передать в функцию совета
advise(showdown);

// @ts-expect-error полное состояние раздачи нельзя передать в политику бота
chooseAction(hand);

// @ts-expect-error полное состояние раздачи нельзя передать в функцию совета
advise(hand);

// @ts-expect-error колоду нельзя передать в политику бота
chooseAction(deck);

// @ts-expect-error колоду нельзя передать в функцию совета
advise(deck);
