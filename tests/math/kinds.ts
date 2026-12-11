import { callEv, equity, hitProbability } from "../../src/math/index.js";
import { parseCards } from "../../src/domain/card.js";

const hit = hitProbability(9, 47);

// @ts-expect-error шанс улучшения нельзя подставить вместо эквити
callEv(hit.nextCard, 150, 50);

const river = equity({
  hero: parseCards("As Ah"),
  opponents: [parseCards("Kd Kh")],
  board: parseCards("2c 7d 9h Js Qc"),
});

callEv(river.equity, 150, 50);
