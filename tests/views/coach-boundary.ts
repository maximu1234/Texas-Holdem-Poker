import { advise, buildFacts, scoreLegalActions } from "../../src/coach/advice.js";
import type { Deck } from "../../src/domain/deck.js";
import type { Hand } from "../../src/engine/hand.js";
import type { PlayerObservation, ShowdownView } from "../../src/observation/types.js";

declare const observation: PlayerObservation;
declare const showdown: ShowdownView;
declare const hand: Hand;
declare const deck: Deck;

advise(observation);
buildFacts(observation);
scoreLegalActions(buildFacts(observation));

// @ts-expect-error ShowdownView нельзя передать в advise
advise(showdown);

// @ts-expect-error ShowdownView нельзя передать в buildFacts
buildFacts(showdown);

// @ts-expect-error Hand нельзя передать в advise
advise(hand);

// @ts-expect-error Deck нельзя передать в advise
advise(deck);

// @ts-expect-error Hand нельзя передать в buildFacts
buildFacts(hand);
