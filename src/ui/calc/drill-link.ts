/** The example already used by the Academy math drills. */
export const DRILL_POT = "100";
export const DRILL_CALL = "50";
/** createCallEvDrill stores equity 0.4. The EV field is a percent, so the same value is 40. */
export const DRILL_EQUITY_PERCENT = "40";
export const DRILL_HOLE = "As Ks";
export const DRILL_BOARD = "Qs Js 2c";

export function drillCalculatorHash(kind: "odds" | "outs" | "ev"): string {
  if (kind === "odds") return `#odds?pot=${DRILL_POT}&call=${DRILL_CALL}`;
  if (kind === "outs") {
    return `#outs?hole=${encodeURIComponent(DRILL_HOLE)}&board=${encodeURIComponent(DRILL_BOARD)}`;
  }
  return `#ev?pot=${DRILL_POT}&call=${DRILL_CALL}&equity=${DRILL_EQUITY_PERCENT}`;
}

export function hashScreen(): string {
  if (typeof window === "undefined") return "";
  return window.location.hash.replace(/^#/, "").split("?")[0] ?? "";
}

export function hashParam(name: string): string {
  if (typeof window === "undefined") return "";
  const query = window.location.hash.replace(/^#/, "").split("?")[1] ?? "";
  return new URLSearchParams(query).get(name) ?? "";
}
