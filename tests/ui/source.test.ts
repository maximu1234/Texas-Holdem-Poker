import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe("границы калькуляторов", () => {
  it("экраны не содержат своей формулы и не зовут стол, ботов и тренера", () => {
    const files = filesUnder("src/ui").filter((file) => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/from ["'][^"']*\/(engine|observation|ai|coach)\b/);
      expect(source).not.toMatch(/(?<![\w])(equity|outsToCategory|potOdds|callEv|ruleOfTwoAndFour|outcomeEv|equityBetweenRanges|equityAgainstRange)\(/);
      expect(source).not.toMatch(/(?:^|[^\p{L}])(коллируй|сбрасывай|фолди|поставьте)(?:[^\p{L}]|$)/iu);
      expect(source).not.toMatch(/\bGTO\b/);
    }
  });
});
