/** Logical court y: opponent 3m line -33.3, net 0, our end line 100. */
export const OPP_DEPTH = 33.3;
export const COURT_SPAN = 133.3;
/** Full court: opponent end line -100, our end line 100. */
export const FULL_OPP_DEPTH = 100;
export const FULL_COURT_SPAN = 200;

function courtDepth(fullCourt) {
  return fullCourt ? FULL_OPP_DEPTH : OPP_DEPTH;
}

function courtSpan(fullCourt) {
  return fullCourt ? FULL_COURT_SPAN : COURT_SPAN;
}

export function logicalToViewY(y, fullCourt = false) {
  return ((Number(y) + courtDepth(fullCourt)) / courtSpan(fullCourt)) * 100;
}

export function viewToLogicalY(topPct, fullCourt = false) {
  return (Number(topPct) / 100) * courtSpan(fullCourt) - courtDepth(fullCourt);
}

export function clampHitter(x, y) {
  return {
    x: Math.min(94, Math.max(6, Number(x) || 50)),
    y: Math.min(-4, Math.max(-20, Number(y) || -8)),
  };
}

export function clampAttacker(x, y) {
  return {
    x: Math.min(96, Math.max(4, Number(x) || 50)),
    y: Math.min(-4, Math.max(-96, Number(y) || -12)),
  };
}

export function hitterBesideAttacker(attacker) {
  const next = clampAttacker(attacker?.x, attacker?.y);
  return {
    x: Math.min(94, Math.max(6, next.x)),
    y: Math.min(-4, next.y + 3),
  };
}
