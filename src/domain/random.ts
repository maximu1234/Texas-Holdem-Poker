/** Целое число из диапазона [0, maxExclusive). */
export interface RandomSource {
  nextInt(maxExclusive: number): number;
}

const UINT32_RANGE = 2 ** 32;

/**
 * Равномерное целое из [0, maxExclusive).
 * Значения источника, которые дали бы перекос по модулю, отбрасываются.
 */
export function unbiasedInt(maxExclusive: number, nextUint32: () => number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > UINT32_RANGE) {
    throw new Error("Верхняя граница случайного числа должна быть целым от 1 до 2^32");
  }
  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  while (true) {
    const value = nextUint32();
    if (!Number.isInteger(value) || value < 0 || value >= UINT32_RANGE) {
      throw new Error("Источник случайности вернул число вне диапазона uint32");
    }
    if (value < limit) return value % maxExclusive;
  }
}

export function cryptoRandomSource(): RandomSource {
  return {
    nextInt(maxExclusive: number) {
      const cryptoApi = globalThis.crypto;
      if (!cryptoApi?.getRandomValues) {
        throw new Error("Нет crypto.getRandomValues. Math.random для колоды не используется");
      }
      const buffer = new Uint32Array(1);
      return unbiasedInt(maxExclusive, () => {
        cryptoApi.getRandomValues(buffer);
        return buffer[0];
      });
    },
  };
}

/** Генератор только для тестов и будущей сверки. Игровая колода его не вызывает сама. */
export function seededRandomSource(seed: number): RandomSource {
  if (!Number.isInteger(seed)) throw new Error("Сид должен быть целым числом");
  const nextUint32 = mulberry32(seed);
  return {
    nextInt(maxExclusive: number) {
      return unbiasedInt(maxExclusive, nextUint32);
    },
  };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}
