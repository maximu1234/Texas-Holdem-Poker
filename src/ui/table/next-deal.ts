/**
 * План следующей сдачи. Индекс баттона относится к короткому массиву stacks.
 * handSeatToStableId[i] — постоянный номер места i.
 */
export interface DealPlan {
  stacks: number[];
  button: number;
  handSeatToStableId: number[];
}

function isLiveStack(stack: number): boolean {
  return Number.isInteger(stack) && stack >= 1;
}

/**
 * Следующая сдача по постоянным номерам. Номер места — индекс ряда стеков.
 * Место со стеком меньше 1 в сдачу не входит. Баттон шагает по часовой стрелке
 * и не остаётся на прежнем номере. Меньше двух живых мест — null.
 */
export function nextDeal(stacks: readonly number[], previousButtonId: number): DealPlan | null {
  if (!Array.isArray(stacks) || stacks.length < 2 || stacks.length > 10) {
    throw new Error("За столом должно быть от 2 до 10 мест");
  }
  if (!Number.isInteger(previousButtonId) || previousButtonId < 0 || previousButtonId >= stacks.length) {
    throw new Error("Прежний баттон должен указывать на место стола");
  }
  const handSeatToStableId = stacks.flatMap((stack, id) => (isLiveStack(stack) ? [id] : []));
  if (handSeatToStableId.length < 2) return null;
  let nextButtonId: number | null = null;
  for (let step = 1; step < stacks.length; step += 1) {
    const id = (previousButtonId + step) % stacks.length;
    if (isLiveStack(stacks[id])) {
      nextButtonId = id;
      break;
    }
  }
  if (nextButtonId === null) return null;
  return {
    stacks: handSeatToStableId.map((id) => stacks[id]),
    button: handSeatToStableId.indexOf(nextButtonId),
    handSeatToStableId,
  };
}
