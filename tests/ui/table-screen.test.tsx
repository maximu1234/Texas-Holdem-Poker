/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCard } from "../../src/ui/format.js";
import { seededRandomSource } from "../../src/domain/random.js";
import { Hand } from "../../src/engine/hand.js";
import { observe } from "../../src/observation/observe.js";
import { App } from "../../src/ui/App.js";
import { TableScreen } from "../../src/ui/table/TableScreen.js";
import { ANIMATION_MS, HEADS_UP_BIG_BLIND, HEADS_UP_SMALL_BLIND, HEADS_UP_STACK } from "../../src/ui/table/session.js";

const SEED = 11;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.location.hash = "";
});

function freshHand(seed = SEED): Hand {
  return new Hand({
    stacks: [HEADS_UP_STACK, HEADS_UP_STACK],
    button: 0,
    smallBlind: HEADS_UP_SMALL_BLIND,
    bigBlind: HEADS_UP_BIG_BLIND,
    random: seededRandomSource(seed),
  });
}

function renderTable(seed = SEED) {
  return render(<TableScreen random={seededRandomSource(seed)} />);
}

function sync() {
  return screen.getByTestId("sync").dataset;
}

function cardsOf(seat: number, seed = SEED): string[] {
  return observe(freshHand(seed), seat, { frame: 0 }).holeCards.map(formatCard);
}

function absent(cards: readonly string[]) {
  const text = document.body.textContent ?? "";
  for (const card of cards) expect(text).not.toContain(card);
}

describe("стол heads-up", () => {
  it("показывает только карты выбранного места и прячет второе до вскрытия", async () => {
    const user = userEvent.setup();
    renderTable();
    const hero = cardsOf(0);
    const other = cardsOf(1);
    expect(hero).toHaveLength(2);
    expect(within(screen.getByRole("region", { name: "Герой" })).getByLabelText(hero[0]!)).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Герой" })).getByLabelText(hero[1]!)).toBeTruthy();
    absent(other);
    expect(screen.getAllByRole("img", { name: "закрытая карта" })).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Место 2" }));
    expect(within(screen.getByRole("region", { name: "Герой" })).getByLabelText(other[0]!)).toBeTruthy();
    absent(hero);
    expect(sync().engineActor).toBe("0");
  });

  it("кнопки и пресеты повторяют законные действия, а 100% не заменяет олл-ин", async () => {
    const user = userEvent.setup();
    renderTable();
    expect(sync().engineActor).toBe("0");
    expect(screen.queryByRole("button", { name: "Чек" })).toBeNull();
    expect(screen.getByRole("button", { name: "Фолд" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Колл 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "100%: 5 фишек, рейз 4" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "50%: 3 фишек, рейз 2" })).toBeTruthy();
    const small = screen.getByRole("button", { name: "33%: 2 фишек, рейз 1" });
    expect((small as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Всего 3 фишек, рейз 2")).toBeTruthy();
    const allIn = screen.getByRole("button", { name: "Олл-ин: 199 фишек, рейз 198" });
    expect(allIn.textContent).not.toContain("100%");

    fireEvent.click(small);
    expect(sync().stack0).toBe("199");

    await user.clear(screen.getByRole("spinbutton", { name: "Точная сумма" }));
    await user.type(screen.getByRole("spinbutton", { name: "Точная сумма" }), "500");
    expect(screen.getByText(/Не отправляется/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Рейз/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByRole("button", { name: /^Рейз/ }).closest("form")!);
    expect(sync().stack0).toBe("199");

    await user.click(screen.getByRole("button", { name: "100%: 5 фишек, рейз 4" }));
    expect(sync().stack0).toBe("194");
    expect(sync().enginePhase).toBe("betting");
  });

  it("опция большого блайнда считает пресет от текущего банка", async () => {
    const user = userEvent.setup();
    const hand = freshHand();
    renderTable();
    await user.click(screen.getByRole("button", { name: "Колл 1" }));
    hand.act({ seat: 0, type: "call" });
    await user.click(screen.getByRole("button", { name: "Место 2" }));
    expect(screen.queryByRole("button", { name: /рейз/ })).toBeNull();
    const blocked = screen.getByRole("button", { name: "33%: 1 фишек" });
    expect((blocked as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "50%: 2 фишек" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "50%: 2 фишек" }));
    hand.act({ seat: 1, type: "bet", to: 4 });
    expect(sync().stack1).toBe(String(hand.stack(1)));
    expect(hand.streetBet(1)).toBe(4);
  });

  it("на флопе ставка ниже минимума не уходит, а 50% уходит", async () => {
    const user = userEvent.setup();
    const hand = freshHand();
    renderTable();
    await user.click(screen.getByRole("radio", { name: "Мгновенно" }));
    await user.click(screen.getByRole("button", { name: "Колл 1" }));
    hand.act({ seat: 0, type: "call" });
    await user.click(screen.getByRole("button", { name: "Место 2" }));
    await user.click(screen.getByRole("button", { name: "Чек" }));
    hand.act({ seat: 1, type: "check" });
    expect(sync().engineStreet).toBe("flop");
    expect(hand.street()).toBe("flop");
    expect(hand.actor()).toBe(1);
    expect(sync().engineActor).toBe("1");
    expect((screen.getByRole("button", { name: "33%: 1 фишек" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "50%: 2 фишек" }));
    hand.act({ seat: 1, type: "bet", to: 2 });
    expect(sync().stack1).toBe(String(hand.stack(1)));
    expect(hand.streetBet(1)).toBe(2);
  });

  it("олл-ин забирает стек и не равен пресету 100%", async () => {
    const user = userEvent.setup();
    const hand = freshHand();
    renderTable();
    await user.click(screen.getByRole("button", { name: "Олл-ин: 199 фишек, рейз 198" }));
    hand.act({ seat: 0, type: "raise", to: 200 });
    expect(sync().stack0).toBe("0");
    expect(hand.stack(0)).toBe(0);
    expect(hand.streetBet(0)).toBe(200);
  });

  it("победа без вскрытия показывает выплату и не открывает чужие карты", async () => {
    const user = userEvent.setup();
    const hand = freshHand();
    const hidden = cardsOf(1);
    renderTable();
    await user.click(screen.getByRole("radio", { name: "Мгновенно" }));
    await user.click(screen.getByRole("button", { name: "Фолд" }));
    hand.act({ seat: 0, type: "fold" });
    absent(hidden);
    expect(screen.getByText("Без вскрытия")).toBeTruthy();
    const pot = hand.pots()[0];
    expect(pot).toBeTruthy();
    expect(screen.getByText(`Основной банк: ${pot?.amount}`)).toBeTruthy();
    const share = pot?.shares[0];
    expect(share).toBeTruthy();
    expect(screen.getByText(`Выплата Место ${share!.seat + 1}: ${share?.amount}`)).toBeTruthy();
    expect(hand.revealed()).toEqual([]);
    expect(sync().stack0).toBe(String(hand.stack(0)));
    expect(sync().stack1).toBe(String(hand.stack(1)));
  });

  it("раздача до шоудауна совпадает со стеками движка", async () => {
    const user = userEvent.setup();
    const hand = freshHand();
    renderTable();
    await user.click(screen.getByRole("radio", { name: "Мгновенно" }));
    for (let guard = 0; guard < 30 && hand.phase() === "betting"; guard += 1) {
      const actor = hand.actor();
      if (actor === null) break;
      await user.click(screen.getByRole("button", { name: actor === 0 ? "Место 1" : "Место 2" }));
      const check = screen.queryByRole("button", { name: "Чек" });
      const call = screen.queryByRole("button", { name: /^Колл / });
      if (check) {
        await user.click(check);
        hand.act({ seat: actor, type: "check" });
      } else if (call) {
        await user.click(call);
        hand.act({ seat: actor, type: "call" });
      } else {
        throw new Error("нет чека или колла");
      }
    }
    expect(hand.phase()).toBe("showdown");
    expect(sync().enginePhase).toBe("showdown");
    expect(screen.getByText(`Основной банк: ${hand.pots()[0]?.amount}`)).toBeTruthy();
    expect(sync().stack0).toBe(String(hand.stack(0)));
    expect(sync().stack1).toBe(String(hand.stack(1)));
    const shown = cardsOf(0).concat(cardsOf(1));
    const text = document.body.textContent ?? "";
    for (const card of shown) expect(text).toContain(card);
    expect(hand.board()).toHaveLength(5);
    expect(screen.getAllByLabelText(formatCard(hand.board()[0]!)).length).toBeGreaterThan(0);
  });

  it("ход применяется сразу, пауза не откатывает раздачу, мгновенный режим не ждёт", async () => {
    vi.useFakeTimers();
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: "Колл 1" }));
    expect(sync().stack0).toBe("198");
    expect(sync().engineFrame).toBe("1");
    expect(sync().shownFrame).toBe("0");
    expect(sync().behind).toBe("yes");
    expect(within(screen.getByRole("region", { name: "Герой" })).getByText(/Стек 199/)).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ANIMATION_MS.normal - 1);
    });
    expect(sync().shownFrame).toBe("0");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(sync().shownFrame).toBe("1");
    expect(within(screen.getByRole("region", { name: "Герой" })).getByText(/Стек 198/)).toBeTruthy();
  });

  it("пауза останавливает картинку и не возвращает стек", async () => {
    vi.useFakeTimers();
    renderTable();
    fireEvent.click(screen.getByRole("button", { name: "Пауза" }));
    fireEvent.click(screen.getByRole("button", { name: "Колл 1" }));
    expect(sync().stack0).toBe("198");
    expect(sync().shownFrame).toBe("0");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ANIMATION_MS.slow);
    });
    expect(sync().shownFrame).toBe("0");
    expect(sync().stack0).toBe("198");
    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ANIMATION_MS.normal);
    });
    expect(sync().shownFrame).toBe("1");
    expect(sync().enginePhase).toBe("betting");
    expect(sync().stack0).toBe("198");
  });

  it("буква не ходит, Tab доходит до кнопки, Enter её нажимает", async () => {
    const user = userEvent.setup();
    renderTable();
    await user.keyboard("f");
    expect(sync().enginePhase).toBe("betting");
    expect(sync().engineActor).toBe("0");
    const fold = screen.getByRole("button", { name: "Фолд" });
    expect(fold.tagName).toBe("BUTTON");
    for (let step = 0; step < 8 && document.activeElement !== fold; step += 1) await user.tab();
    expect(document.activeElement).toBe(fold);
    await user.keyboard("{Enter}");
    expect(sync().enginePhase).toBe("uncontested");
    absent(cardsOf(1));
  });

  it("открывается из меню рядом с калькуляторами", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole("heading", { name: "Калькулятор эквити" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Стол" }));
    expect(screen.getByRole("heading", { name: "Стол" })).toBeTruthy();
    expect(screen.getByText(/Одна раздача на двоих/)).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Эквити" }));
    expect(screen.getByRole("heading", { name: "Калькулятор эквити" })).toBeTruthy();
  });
});
