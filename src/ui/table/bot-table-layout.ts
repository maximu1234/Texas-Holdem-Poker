/** Позиции мест на овальном столе. index 0 — герой снизу, дальше по часовой. */
export interface SeatAnchor {
  left: number;
  top: number;
}

/**
 * Точки на эллипсе в процентах орбиты (контейнер мест).
 * Угол 90° (sin=1) — низ экрана; index растёт по часовой стрелке.
 * Who у борта / на рельсе; карты и ставки к центру.
 *
 * 2–10 мест: один эллипс, шаг 360°/N.
 */
export function seatAnchors(count: number): SeatAnchor[] {
  if (!Number.isInteger(count) || count < 2 || count > 10) {
    throw new Error("На столе должно быть от 2 до 10 мест");
  }
  const rx = count <= 3 ? 50 : count <= 6 ? 58 : 60;
  const ry = count <= 3 ? 48 : count <= 6 ? 54 : 56;
  return Array.from({ length: count }, (_, index) => {
    const angle = Math.PI / 2 + (2 * Math.PI * index) / count;
    return {
      left: 50 + rx * Math.cos(angle),
      top: 50 + ry * Math.sin(angle),
    };
  });
}
