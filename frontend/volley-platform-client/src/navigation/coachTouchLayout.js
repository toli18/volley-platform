/** Phone and tablet layout for the coach app. Desktop with a mouse stays above this. */
export const COACH_TOUCH_LAYOUT_QUERY =
  "(max-width: 1280px), (max-width: 1400px) and (pointer: coarse), (max-width: 1400px) and (hover: none)";

export function matchesCoachTouchLayout() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(COACH_TOUCH_LAYOUT_QUERY).matches;
}
