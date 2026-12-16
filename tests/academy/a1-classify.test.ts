import { describe, expect, it } from "vitest";
import {
  buildPostflopLine,
  classifyPreflopLine,
  classifySpotKey,
  isPostflopLine,
} from "../../src/strategy/classify.js";
import { normalizePosition } from "../../src/strategy/position.js";
import { buildDecisionSnapshot } from "../../src/strategy/snapshot.js";
import {
  bbOptionHero,
  CONFIG_6MAX,
  facingOpenBb,
  postflopSrpIp,
  unopenedUtgAa,
} from "./fixtures.js";

describe("A1 spot classification + DecisionSnapshot", () => {
  it("classifies unopened, facing-open, bb-option", () => {
    expect(classifyPreflopLine(unopenedUtgAa())).toBe("unopened");
    expect(classifyPreflopLine(facingOpenBb())).toBe("facing-open");
    expect(classifyPreflopLine(bbOptionHero())).toBe("bb-option");
  });

  it("PostflopLine.potType never admits unopened", () => {
    const line = buildPostflopLine(postflopSrpIp());
    expect(line.potType).not.toBe("unopened");
    expect(line.lineTag).toBe("");
    expect(isPostflopLine(line)).toBe(true);
  });

  it("normalizes HU / 6-max / 9-max positions", () => {
    expect(normalizePosition("hu-cash", 0, 2).position).toBe("HU_BTN");
    expect(normalizePosition("hu-cash", 1, 2).position).toBe("HU_BB");
    expect(normalizePosition("6max-cash", 0, 6).position).toBe("BTN");
    expect(normalizePosition("6max-cash", 3, 6).position).toBe("UTG");
    expect(normalizePosition("9max-cash", 3, 9).position).toBe("UTG");
  });

  it("builds R5 DecisionSnapshot without Showdown", () => {
    const snap = buildDecisionSnapshot(unopenedUtgAa(), CONFIG_6MAX);
    expect(snap.kind).toBe("decision-snapshot");
    expect(snap.observation.kind).toBe("player-observation");
    expect(snap.spot.line).toBe("unopened");
    expect(JSON.stringify(snap)).not.toMatch(/showdown-view/);
  });

  it("rejects ShowdownView for snapshot", () => {
    expect(() =>
      buildDecisionSnapshot(
        { kind: "showdown-view" } as never,
        CONFIG_6MAX,
      ),
    ).toThrow(/R5/);
  });
});
