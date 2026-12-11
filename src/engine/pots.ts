/**
 * Банки считаются по полным вкладам в раздачу.
 * Сбросивший не получает банк, но его фишки в банке остаются.
 * Верхняя часть, которую никто не уравнял, в банк не входит.
 */

export interface Contribution {
  seat: number;
  contributed: number;
  folded: boolean;
}

export interface Refund {
  seat: number;
  amount: number;
}

export interface PotLayer {
  amount: number;
  eligible: number[];
}

export interface PotShare {
  seat: number;
  amount: number;
}

/** Единственный максимум выше второго вклада возвращается поставившему. */
export function refundUncalled(players: readonly Contribution[]): Refund | null {
  let highest = 0;
  let second = 0;
  let leader = -1;
  let atHighest = 0;
  for (const player of players) {
    if (player.contributed > highest) {
      second = highest;
      highest = player.contributed;
      leader = player.seat;
      atHighest = 1;
    } else if (player.contributed === highest && highest > 0) {
      atHighest += 1;
    } else if (player.contributed > second) {
      second = player.contributed;
    }
  }
  if (atHighest !== 1 || leader < 0 || highest === second) return null;
  return { seat: leader, amount: highest - second };
}

/**
 * Уровни вкладов снизу вверх. Первый банк — основной, дальше сайд-поты.
 * Разница соседних уровней умножается на число игроков, дошедших до уровня.
 */
export function buildPots(players: readonly Contribution[]): PotLayer[] {
  const levels = [...new Set(players.map((player) => player.contributed).filter((amount) => amount > 0))].sort(
    (left, right) => left - right,
  );
  const pots: PotLayer[] = [];
  let previous = 0;
  for (const level of levels) {
    const layer = players.filter((player) => player.contributed >= level);
    const amount = (level - previous) * layer.length;
    const eligible = layer.filter((player) => !player.folded).map((player) => player.seat);
    if (amount <= 0) continue;
    if (eligible.length === 0) throw new Error("В банке нет игроков с правом на него");
    pots.push({ amount, eligible });
    previous = level;
  }
  return pots;
}

/**
 * Лишняя фишка отдаётся по одной, начиная с места слева от баттона.
 * Среди победителей этого банка раньше получает тот, кто раньше встречается в этом круге.
 */
export function splitAmount(
  amount: number,
  winners: readonly number[],
  button: number,
  seatCount: number,
): PotShare[] {
  if (!Number.isInteger(amount) || amount < 0) throw new Error("Сумма банка должна быть целой и не отрицательной");
  if (winners.length === 0) throw new Error("Банк без победителей");
  const unique = new Set(winners);
  if (unique.size !== winners.length) throw new Error("Победитель банка указан дважды");
  const base = Math.floor(amount / winners.length);
  let extra = amount % winners.length;
  const awarded = new Map<number, number>();
  for (const seat of winners) awarded.set(seat, base);
  for (let step = 1; step <= seatCount && extra > 0; step += 1) {
    const seat = (button + step) % seatCount;
    if (!awarded.has(seat)) continue;
    awarded.set(seat, (awarded.get(seat) ?? 0) + 1);
    extra -= 1;
  }
  if (extra !== 0) throw new Error("Не удалось раздать лишние фишки");
  return [...awarded.entries()].map(([seat, share]) => ({ seat, amount: share }));
}
