/**
 * Small-field ICM (Malmuth–Harville), exact.
 * Chip EV is not an input and is not returned. Larger fields are refused
 * rather than approximated without a documented method.
 */

export interface IcmEquity {
  method: "malmuth-harville-exact";
  equities: number[];
  prizePool: number;
}

export type IcmComputation =
  | IcmEquity
  | { available: false; reason: string };

const MAX_EXACT_PLAYERS = 9;

export function icmEquities(stacks: readonly number[], payouts: readonly number[]): IcmComputation {
  if (stacks.length < 2) return { available: false, reason: "need-at-least-two-stacks" };
  if (stacks.length > MAX_EXACT_PLAYERS) {
    return { available: false, reason: "large-field-exact-icm-refused" };
  }
  if (stacks.some((stack) => !Number.isFinite(stack) || stack <= 0)) {
    return { available: false, reason: "stacks-must-be-positive" };
  }
  if (payouts.length === 0 || payouts.length > stacks.length) {
    return { available: false, reason: "payouts-length" };
  }
  if (payouts.some((prize) => !Number.isFinite(prize) || prize < 0)) {
    return { available: false, reason: "payouts-must-be-non-negative" };
  }
  for (let index = 1; index < payouts.length; index += 1) {
    if (payouts[index]! > payouts[index - 1]!) {
      return { available: false, reason: "payouts-must-be-non-increasing" };
    }
  }

  const prizePool = payouts.reduce((sum, prize) => sum + prize, 0);
  const equities = new Array<number>(stacks.length).fill(0);
  const memo = new Map<string, number[]>();

  function solve(mask: number, place: number): number[] {
    const key = `${mask}:${place}`;
    const cached = memo.get(key);
    if (cached) return cached;
    const alive: number[] = [];
    let total = 0;
    for (let seat = 0; seat < stacks.length; seat += 1) {
      if ((mask & (1 << seat)) !== 0) {
        alive.push(seat);
        total += stacks[seat]!;
      }
    }
    const row = new Array<number>(stacks.length).fill(0);
    if (alive.length === 0 || place >= payouts.length) {
      memo.set(key, row);
      return row;
    }
    if (alive.length === 1) {
      row[alive[0]!] = payouts[place] ?? 0;
      memo.set(key, row);
      return row;
    }
    for (const winner of alive) {
      const probability = stacks[winner]! / total;
      const rest = solve(mask & ~(1 << winner), place + 1);
      row[winner] += probability * (payouts[place] ?? 0);
      for (const other of alive) {
        if (other === winner) continue;
        row[other] += probability * rest[other]!;
      }
    }
    memo.set(key, row);
    return row;
  }

  const full = (1 << stacks.length) - 1;
  const solved = solve(full, 0);
  for (let seat = 0; seat < stacks.length; seat += 1) equities[seat] = solved[seat]!;
  return { method: "malmuth-harville-exact", equities, prizePool };
}
