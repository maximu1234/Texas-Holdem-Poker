import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCards, type Card } from "../../src/domain/card.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { combinations, sampleWithoutReplacement } from "../../src/math/combine.js";
import {
  DEFAULT_ENUMERATION_BUDGET,
  DEFAULT_MONTE_CARLO_TRIALS,
  equity,
  equityAsync,
} from "../../src/math/equity.js";
import { callEv, foldEv, potOdds } from "../../src/math/odds.js";
import { hitProbability, improvingOuts, outsToCategory, ruleOfTwoAndFour } from "../../src/math/outs.js";
import { potEquity } from "../../src/math/validate.js";
import { handleEquityMessage } from "../../src/workers/equity-handler.js";
import { closeEquityWorker, createEquityWorker, requestEquity, type EquityPort } from "../../src/workers/equity-client.js";
import type { EquityJob, EquityJobResponse } from "../../src/workers/equity-handler.js";

const FLUSH_DRAW = {
  hero: parseCards("As Ks"),
  flop: parseCards("Qs Js 2c"),
};

describe("комбинаторика", () => {
  it("считает контрольные сочетания", () => {
    expect(combinations(48, 5)).toBe(1_712_304);
    expect(combinations(47, 2)).toBe(1081);
    expect(combinations(38, 2)).toBe(703);
    expect(combinations(45, 2)).toBe(990);
    expect(combinations(5, 0)).toBe(1);
  });
});

describe("аутсы и вероятность улучшения", () => {
  it("флеш-дро с флопа: 9 аутсов из 47, к риверу около 34,97%", () => {
    const result = outsToCategory(FLUSH_DRAW.hero, FLUSH_DRAW.flop, "flush");
    expect(result.kind).toBe("hit-chance");
    expect(result.method).toBe("exact");
    expect(result.outs).toBe(9);
    expect(result.unseen).toBe(47);
    expect(result.cards).toHaveLength(9);
    expect(result.cards.every((card) => card.suit === "s")).toBe(true);
    expect(result.nextCard).toBeCloseTo(9 / 47, 12);
    expect(result.twoCards).toBeCloseTo(1 - 703 / 1081, 12);
    expect(result.twoCards).toBeCloseTo(0.3497, 4);
  });

  it("флеш-дро на тёрне: 9 аутсов из 46, на ривере около 19,57%", () => {
    const result = outsToCategory(FLUSH_DRAW.hero, [...FLUSH_DRAW.flop, ...parseCards("2d")], "flush");
    expect(result.method).toBe("exact");
    expect(result.outs).toBe(9);
    expect(result.unseen).toBe(46);
    expect(result.nextCard).toBeCloseTo(9 / 46, 12);
    expect(result.nextCard).toBeCloseTo(0.1957, 4);
    expect(result.twoCards).toBeNull();
  });

  it("формула двух карт не подписывается как эквити", () => {
    const result = hitProbability(9, 47);
    expect(result.kind).toBe("hit-chance");
    expect(result.method).toBe("exact");
    expect(result.twoCards).toBeCloseTo(1 - 703 / 1081, 12);
  });

  it("улучшающие карты не называются гарантированным выигрышем", () => {
    const result = improvingOuts(FLUSH_DRAW.hero, FLUSH_DRAW.flop);
    expect(result.kind).toBe("hit-chance");
    expect(result.method).toBe("exact");
    expect(result.outs).toBeGreaterThan(9);
    expect(result.cards.some((card) => card.suit !== "s")).toBe(true);
  });
});

describe("правило 2 и 4", () => {
  it("остаётся эвристикой и не подменяет точную вероятность", () => {
    const exact = hitProbability(9, 47);
    const rough = ruleOfTwoAndFour(9);
    expect(rough.method).toBe("heuristic");
    expect(rough.kind).toBe("rule-of-2-and-4");
    expect(rough.oneCard).toBe(0.18);
    expect(rough.twoCards).toBe(0.36);
    expect(rough.oneCard).not.toBe(exact.nextCard);
    expect(rough.twoCards).not.toBe(exact.twoCards);
    expect(exact.method).toBe("exact");
  });

  it("не обрезает прикидку, когда она больше единицы", () => {
    expect(ruleOfTwoAndFour(30).twoCards).toBe(1.2);
  });
});

describe("пот-оддсы и EV", () => {
  it("банк 150 и колл 50 требуют 25%", () => {
    const result = potOdds(150, 50);
    expect(result.requiredEquity).toBe(0.25);
    expect(result.pot).toBe(150);
    expect(result.toCall).toBe(50);
    expect(result.ratio).toEqual({ pot: 3, call: 1 });
  });

  it("колл при эквити 30% имеет EV +10", () => {
    const result = callEv(potEquity(0.3), 150, 50);
    expect(result.ev).toBeCloseTo(10, 10);
    expect(result.equity).toBeCloseTo(0.3, 12);
    expect(result.pot).toBe(150);
    expect(result.toCall).toBe(50);
  });

  it("фолд относительно текущего решения равен нулю", () => {
    expect(foldEv()).toEqual({ kind: "fold-ev", ev: 0 });
  });

  it("принимает нулевой колл и нулевой банк по отдельности", () => {
    expect(potOdds(100, 0).requiredEquity).toBe(0);
    expect(potOdds(0, 50).requiredEquity).toBe(1);
    expect(callEv(potEquity(0), 0, 50).ev).toBe(-50);
    expect(callEv(potEquity(1), 80, 20).ev).toBe(80);
  });

  it("отклоняет отрицательные числа, NaN, Infinity и эквити вне диапазона", () => {
    expect(() => potOdds(-1, 50)).toThrow(/отрицательн/);
    expect(() => potOdds(100, -1)).toThrow(/отрицательн/);
    expect(() => potOdds(Number.NaN, 50)).toThrow(/конечн/);
    expect(() => potOdds(Number.POSITIVE_INFINITY, 50)).toThrow(/конечн/);
    expect(() => potOdds(0, 0)).toThrow(/нулев/);
    expect(() => potEquity(1.01)).toThrow(/от 0 до 1/);
    expect(() => potEquity(-0.01)).toThrow(/от 0 до 1/);
    expect(() => potEquity(Number.NaN)).toThrow(/конечн/);
    expect(() => callEv(potEquity(0.3), Number.NEGATIVE_INFINITY, 10)).toThrow(/конечн/);
    expect(() => hitProbability(10, 9)).toThrow(/больше/);
    expect(() => hitProbability(-1, 47)).toThrow();
    expect(() => hitProbability(1.5, 47)).toThrow(/целым/);
    expect(() => hitProbability(9, 0)).toThrow();
  });
});

describe("эквити", () => {
  it("на ривере сравнивает руки точно и учитывает долю при ничьей", () => {
    const board = parseCards("As Ks Qs Js Ts");
    const chopped = equity({
      hero: parseCards("2c 3d"),
      opponents: [parseCards("4h 5s"), parseCards("6h 7d")],
      board,
    });
    expect(chopped.method).toBe("exact");
    expect(chopped.cases).toBe(1);
    expect(chopped.population).toBe(1);
    expect(chopped.equity).toBeCloseTo(1 / 3, 12);
    expect(chopped.win).toBe(0);
    expect(chopped.tie).toBe(1);
    expect(chopped.loss).toBe(0);
    expect(chopped.standardError).toBeNull();

    const won = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Kd Kh")],
      board: parseCards("2c 7d 9h Js 3c"),
    });
    expect(won.method).toBe("exact");
    expect(won.equity).toBe(1);
    expect(won.win).toBe(1);
  });

  it("на тёрне против известной руки перебирает 44 карты и делит банк пополам", () => {
    const result = equity({
      hero: parseCards("Kc Qd"),
      opponents: [parseCards("Kh Qh")],
      board: parseCards("Ah Ad Ac As"),
    });
    expect(result.method).toBe("enumerated");
    expect(result.population).toBe(44);
    expect(result.cases).toBe(44);
    expect(result.equity).toBe(0.5);
    expect(result.tie).toBe(1);
    expect(result.win).toBe(0);
    expect(result.loss).toBe(0);
  });

  it("на флопе перебирает все 990 досок", async () => {
    const result = equity({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh")],
      board: parseCards("2c 7d 9h"),
    });
    expect(result.method).toBe("enumerated");
    expect(result.cases).toBe(990);
    expect(result.population).toBe(990);
    expect(result.equity).toBeGreaterThan(0.8);
    expect(result.equity).toBeLessThan(1);
    const same = await equityAsync({
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh")],
      board: parseCards("2c 7d 9h"),
    }, { method: "enumerated" });
    expect(same).toEqual(result);
  });

  it("префлоп против известной руки не перебирает 1,7 млн в обычном режиме", () => {
    const result = equity(
      {
        hero: parseCards("As Ah"),
        opponents: [parseCards("Ks Kh")],
        board: [],
      },
      { seed: 7, trials: 400 },
    );
    expect(result.method).toBe("monte_carlo");
    expect(result.population).toBe(1_712_304);
    expect(result.cases).toBe(400);
    expect(result.reliable).toBe(false);
    expect(DEFAULT_ENUMERATION_BUDGET).toBe(20_000);
    expect(DEFAULT_MONTE_CARLO_TRIALS).toBe(10_000);
  });
});

describe("Монте-Карло", () => {
  it("повторяется с одним сидом, сообщает испытания и погрешность", () => {
    const input = {
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh")],
      board: parseCards("2c 7d 9h"),
    };
    const exact = equity(input, { method: "enumerated" });
    const first = equity(input, { method: "monte_carlo", trials: 4_000, seed: 42 });
    const second = equity(input, { method: "monte_carlo", trials: 4_000, seed: 42 });
    expect(first).toEqual(second);
    expect(first.method).toBe("monte_carlo");
    expect(first.cases).toBe(4_000);
    expect(first.population).toBe(990);
    expect(first.reliable).toBe(true);
    expect(first.standardError).not.toBeNull();
    expect(first.standardError!).toBeGreaterThan(0);
    expect(first.interval95).not.toBeNull();
    expect(first.interval95!.z).toBe(1.96);
    expect(first.interval95!.high - first.interval95!.low).toBeCloseTo(2 * 1.96 * first.standardError!, 10);
    expect(Math.abs(first.equity - exact.equity)).toBeLessThan(0.04);
  });

  it("не повторяет карты внутри испытания и не берёт уже известные", () => {
    const known = parseCards("As Ah Ks Kh");
    const deck = parseCards(
      "2c 2d 2h 2s 3c 3d 3h 3s 4c 4d 4h 4s 5c 5d 5h 5s 6c 6d 6h 6s 7c 7d 7h 7s 8c 8d 8h 8s 9c 9d 9h 9s Tc Td Th Ts Jc Jd Jh Js Qc Qd Qh Qs",
    );
    const random = seededRandomSource(99);
    for (let trial = 0; trial < 200; trial += 1) {
      const drawn = sampleWithoutReplacement(deck, 5, random);
      const keys = drawn.map((card) => `${card.rank}${card.suit}`);
      expect(new Set(keys).size).toBe(5);
      expect(keys.some((key) => known.some((card) => `${card.rank}${card.suit}` === key))).toBe(false);
    }
  });

  it("маленькая выборка помечена как ненадёжная", () => {
    const result = equity(
      {
        hero: parseCards("As Ah"),
        opponents: [parseCards("Ks Kh")],
        board: [],
      },
      { method: "monte_carlo", trials: 30, seed: 1 },
    );
    expect(result.cases).toBe(30);
    expect(result.reliable).toBe(false);
    expect(result.standardError).toBeGreaterThan(0);
  });
});

describe("выбор метода", () => {
  it("укладывается в бюджет перебором и выходит из бюджета выборкой", () => {
    const input = {
      hero: parseCards("As Ah"),
      opponents: [parseCards("Ks Kh")],
      board: parseCards("2c 7d 9h Js"),
    };
    const enumerated = equity(input, { budget: 44 });
    const sampled = equity(input, { budget: 43, trials: 200, seed: 3 });
    expect(enumerated.method).toBe("enumerated");
    expect(enumerated.cases).toBe(44);
    expect(sampled.method).toBe("monte_carlo");
    expect(sampled.cases).toBe(200);
    expect(sampled.population).toBe(44);
  });

  it("явный перебор не заменяется выборкой, а ривер остаётся точным сравнением", () => {
    const flop = equity(
      {
        hero: parseCards("As Ah"),
        opponents: [parseCards("Ks Kh")],
        board: parseCards("2c 7d 9h"),
      },
      { method: "enumerated", budget: 1 },
    );
    expect(flop.method).toBe("enumerated");
    expect(flop.cases).toBe(990);
    const river = equity(
      {
        hero: parseCards("As Ah"),
        opponents: [parseCards("Kd Kh")],
        board: parseCards("2c 7d 9h Js Qc"),
      },
      { method: "monte_carlo", trials: 500, seed: 1 },
    );
    expect(river.method).toBe("exact");
    expect(river.cases).toBe(1);
  });
});

describe("некорректные карты", () => {
  it("отклоняет повторы, неполную руку и невозможный борд", () => {
    const pocket: Card[] = [
      { rank: 14, suit: "s" },
      { rank: 14, suit: "s" },
    ];
    expect(() =>
      equity({ hero: pocket, opponents: [parseCards("Kd Kh")], board: [] }),
    ).toThrow(/повторяется/);
    expect(() =>
      equity({
        hero: parseCards("As Ah"),
        opponents: [parseCards("Kd Kh")],
        board: parseCards("As 2c 3d"),
      }),
    ).toThrow(/дважды/);
    expect(() =>
      equity({
        hero: parseCards("As Ah"),
        opponents: [parseCards("Kd Kh"), parseCards("Kd Qc")],
        board: [],
      }),
    ).toThrow(/дважды/);
    expect(() =>
      equity({ hero: parseCards("As"), opponents: [parseCards("Kd Kh")], board: [] }),
    ).toThrow(/две карты/);
    expect(() =>
      equity({
        hero: parseCards("As Ah"),
        opponents: [parseCards("Kd Kh")],
        board: parseCards("2c 3d"),
      }),
    ).toThrow(/0, 3, 4 или 5/);
    expect(() => equity({ hero: parseCards("As Ah"), opponents: [], board: [] })).toThrow(/соперник/);
    expect(() => outsToCategory(parseCards("As Ks"), [], "flush")).toThrow(/флопе или на тёрне/);
  });

  it("не возвращает нулевую эквити вместо ошибки", () => {
    expect(() =>
      equity({
        hero: parseCards("As Ah"),
        opponents: [parseCards("As Kd")],
        board: [],
      }),
    ).toThrow();
  });
});

describe("воркер", () => {
  const river = {
    hero: parseCards("As Ah"),
    opponents: [parseCards("Kd Kh")],
    board: parseCards("2c 7d 9h Js Qc"),
  };

  it("вызывает ту же функцию и передаёт ошибку вызывающему коду", async () => {
    const direct = equity(river);
    const handled = handleEquityMessage({ id: 1, input: river });
    expect(handled.ok).toBe(true);
    if (handled.ok) {
      expect(handled.id).toBe(1);
      expect(handled.result).toEqual(direct);
    }

    const failed = handleEquityMessage({
      id: 2,
      input: { hero: parseCards("As Ah"), opponents: [parseCards("As Kd")], board: [] },
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.id).toBe(2);

    const port = new FakePort((job) => handleEquityMessage(job));
    await expect(requestEquity(port, river)).resolves.toEqual(direct);
    closeEquityWorker(port);

    const broken = new FakePort((job) => handleEquityMessage(job));
    await expect(
      requestEquity(broken, {
        hero: parseCards("As Ah"),
        opponents: [parseCards("As Kd")],
        board: [],
      }),
    ).rejects.toThrow(/дважды/);
    await expect(requestEquity(broken, river)).resolves.toEqual(direct);
    closeEquityWorker(broken);
  });

  it("возвращает ответ воркера как есть и не считает эквити у себя", async () => {
    const direct = equity(river);
    const canned = { ...direct, cases: 12345 };
    const port = new FakePort((job) => ({ id: job.id, ok: true, result: canned }));
    await expect(requestEquity(port, river)).resolves.toEqual(canned);
    closeEquityWorker(port);
  });

  it("разводит одновременные задания по идентификаторам", async () => {
    const other = {
      hero: parseCards("2c 3d"),
      opponents: [parseCards("4h 5s")],
      board: parseCards("As Ks Qs Js Ts"),
    };
    const port = new FakePort((job) => handleEquityMessage(job));
    const [first, second] = await Promise.all([requestEquity(port, river), requestEquity(port, other)]);
    expect(first).toEqual(equity(river));
    expect(second).toEqual(equity(other));
    expect(first).not.toEqual(second);
    expect(port.listenerCount("message")).toBe(1);
    closeEquityWorker(port);
    expect(port.terminated).toBe(true);
    expect(port.listenerCount("message")).toBe(0);
    expect(port.listenerCount("error")).toBe(0);
    expect(port.listenerCount("messageerror")).toBe(0);
  });

  it("сообщает сбой запуска, битое сообщение и закрытие", async () => {
    const crashed = new FakePort((job) => handleEquityMessage(job), "error");
    await expect(requestEquity(crashed, river)).rejects.toThrow(/запустить воркер/);
    await expect(requestEquity(crashed, river)).rejects.toThrow(/уже остановлен/);

    const unreadable = new FakePort((job) => handleEquityMessage(job), "messageerror");
    await expect(requestEquity(unreadable, river)).rejects.toThrow(/не удалось прочитать/);
    closeEquityWorker(unreadable);

    const closed = new FakePort((job) => handleEquityMessage(job), "hang");
    const pending = requestEquity(closed, river);
    closeEquityWorker(closed);
    await expect(pending).rejects.toThrow(/закрыт/);
    expect(closed.terminated).toBe(true);
    expect(closed.listenerCount("message")).toBe(0);

    const blocked = new FakePort((job) => handleEquityMessage(job), "throw");
    await expect(requestEquity(blocked, river)).rejects.toThrow(/порт закрыт/);
    expect(blocked.listenerCount("message")).toBe(0);
    await expect(requestEquity(blocked, river)).rejects.toThrow(/уже остановлен/);
  });

  it("в Node не подменяет браузерный Worker", () => {
    expect(() => createEquityWorker()).toThrow(/Браузерный Worker недоступен/);
  });

  it("подключается способом Vite и не содержит второй реализации перебора", () => {
    const worker = readFileSync("src/workers/equity.worker.ts", "utf8");
    const handler = readFileSync("src/workers/equity-handler.ts", "utf8");
    const client = readFileSync("src/workers/equity-client.ts", "utf8");
    expect(worker).toContain("handleEquityMessage");
    expect(worker).not.toContain("forEachCombination");
    expect(worker).not.toContain("evaluate(");
    expect(handler).toContain("equity(");
    expect(handler).not.toContain("forEachCombination");
    expect(client).toContain('new Worker(new URL("./equity.worker.ts", import.meta.url), { type: "module" })');
    expect(client).not.toContain("equity(");
    expect(client).not.toContain("forEachCombination");
  });
});

describe("границы ядра", () => {
  it("не импортирует движок, интерфейс, ботов и тренера", () => {
    const files = [
      "src/math/budget.ts",
      "src/math/equity.ts",
      "src/math/outs.ts",
      "src/math/odds.ts",
      "src/math/combine.ts",
      "src/math/validate.ts",
      "src/math/index.ts",
      "src/math/range.ts",
      "src/math/range-equity.ts",
      "src/workers/equity-handler.ts",
      "src/workers/equity.worker.ts",
      "src/workers/equity-client.ts",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/from ["'].*\/(engine|observation|ai|coach|react)\b/);
      expect(source).not.toMatch(/from ["']react["']/);
    }
  });
});

class FakePort implements EquityPort {
  terminated = false;
  private messageListener: ((event: { data: EquityJobResponse }) => void) | null = null;
  private errorListener: ((event: { message?: string }) => void) | null = null;
  private messageErrorListener: ((event: { message?: string }) => void) | null = null;

  constructor(
    private readonly respond: (job: EquityJob) => EquityJobResponse,
    private readonly mode: "reply" | "error" | "messageerror" | "hang" | "throw" = "reply",
  ) {}

  listenerCount(type: "message" | "error" | "messageerror"): number {
    if (type === "message") return this.messageListener ? 1 : 0;
    if (type === "error") return this.errorListener ? 1 : 0;
    return this.messageErrorListener ? 1 : 0;
  }

  postMessage(message: EquityJob): void {
    if (this.mode === "throw") throw new Error("порт закрыт");
    if (this.mode === "hang") return;
    if (this.mode === "error") {
      queueMicrotask(() => this.errorListener?.({ message: "Не удалось запустить воркер эквити" }));
      return;
    }
    if (this.mode === "messageerror") {
      queueMicrotask(() => this.messageErrorListener?.({}));
      return;
    }
    const response = this.respond(message);
    queueMicrotask(() => this.messageListener?.({ data: response }));
  }

  addEventListener(type: "message", listener: (event: { data: EquityJobResponse }) => void): void;
  addEventListener(type: "error" | "messageerror", listener: (event: { message?: string }) => void): void;
  addEventListener(
    type: "message" | "error" | "messageerror",
    listener: ((event: { data: EquityJobResponse }) => void) | ((event: { message?: string }) => void),
  ): void {
    if (type === "message") this.messageListener = listener as (event: { data: EquityJobResponse }) => void;
    else if (type === "error") this.errorListener = listener as (event: { message?: string }) => void;
    else this.messageErrorListener = listener as (event: { message?: string }) => void;
  }

  removeEventListener(type: "message", listener: (event: { data: EquityJobResponse }) => void): void;
  removeEventListener(type: "error" | "messageerror", listener: (event: { message?: string }) => void): void;
  removeEventListener(
    type: "message" | "error" | "messageerror",
    listener: ((event: { data: EquityJobResponse }) => void) | ((event: { message?: string }) => void),
  ): void {
    if (type === "message" && this.messageListener === listener) this.messageListener = null;
    if (type === "error" && this.errorListener === listener) this.errorListener = null;
    if (type === "messageerror" && this.messageErrorListener === listener) this.messageErrorListener = null;
  }

  terminate(): void {
    this.terminated = true;
  }
}
