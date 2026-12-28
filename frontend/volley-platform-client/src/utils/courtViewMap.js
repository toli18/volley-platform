/** Logical court y: opponent 3m line -33.3, net 0, our end line 100. */
export const OPP_DEPTH = 33.3;
export const COURT_SPAN = 133.3;

export function logicalToViewY(y) {
  return ((Number(y) + OPP_DEPTH) / COURT_SPAN) * 100;
}

export function viewToLogicalY(topPct) {
  return (Number(topPct) / 100) * COURT_SPAN - OPP_DEPTH;
}

export function clampHitter(x, y) {
  return {
    x: Math.min(94, Math.max(6, Number(x) || 50)),
    y: Math.min(-3, Math.max(-30, Number(y) || -16)),
  };
}
