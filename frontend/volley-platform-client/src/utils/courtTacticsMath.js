/** Block funnel geometry in logical court units. Net is y = 0, our end line is y = 100. */

export const BLOCK_HALF = 3;
export const BLOCK_FRONT_Y = 18;
export const LINE_SPACING = 6.4;
export const SEAM_SPACING = 14;

function clampX(x) {
  return Math.min(100, Math.max(0, Number(x) || 0));
}

function hitterPoint(hitter) {
  return {
    x: Number(hitter?.x) || 50,
    y: Math.min(-0.5, Number(hitter?.y) || -8),
  };
}

export function projectFromH(hx, hy, netX, targetY) {
  const dy = 0 - hy;
  const dx = netX - hx;
  const t = (targetY - hy) / dy;
  return { x: hx + dx * t, y: targetY };
}

export function pickBlockers(players) {
  return (players || [])
    .filter((p) => p && Number(p.y) <= BLOCK_FRONT_Y)
    .slice()
    .sort((a, b) => Number(a.y) - Number(b.y) || Number(a.x) - Number(b.x))
    .slice(0, 2)
    .sort((a, b) => Number(a.x) - Number(b.x));
}

function clipRayToCourt(hitter, netX, targetY, minX, maxX) {
  const h = hitterPoint(hitter);
  const raw = projectFromH(h.x, h.y, netX, targetY);
  if (raw.x >= minX && raw.x <= maxX) return raw;
  const edge = raw.x < minX ? minX : maxX;
  const dx = netX - h.x;
  if (Math.abs(dx) < 1e-6) return null;
  const t = (edge - h.x) / dx;
  const y = h.y + t * (0 - h.y);
  if (!(y >= 0) || y > targetY + 0.05) return null;
  return { x: edge, y: Math.min(targetY, y) };
}

export function blockFunnel(hitter, bx) {
  const h = hitterPoint(hitter);
  const leftNet = Number(bx) - BLOCK_HALF;
  const rightNet = Number(bx) + BLOCK_HALF;
  const farRight = clipRayToCourt(h, rightNet, 100, 0, 100) || { x: clampX(projectFromH(h.x, h.y, rightNet, 100).x), y: 100 };
  const farLeft = clipRayToCourt(h, leftNet, 100, 0, 100) || { x: clampX(projectFromH(h.x, h.y, leftNet, 100).x), y: 100 };
  return [
    { x: clampX(leftNet), y: 0 },
    { x: clampX(rightNet), y: 0 },
    { x: clampX(farRight.x), y: farRight.y },
    { x: clampX(farLeft.x), y: farLeft.y },
  ];
}

function shotFromNet(hitter, netX, targetY) {
  const h = hitterPoint(hitter);
  const target = clipRayToCourt(h, netX, targetY, 2, 98);
  if (!target || target.x < 2 || target.x > 98) return null;
  return {
    from: { x: h.x, y: h.y },
    via: { x: netX, y: 0 },
    to: target,
  };
}

export function defenseShots(hitter, blockers) {
  const sorted = (blockers || []).slice().sort((a, b) => Number(a.x) - Number(b.x));
  if (!sorted.length) return [];
  const b1 = sorted[0];
  const b2 = sorted[sorted.length - 1];
  const shots = [];
  if (b1.x - BLOCK_HALF > 6) {
    const shortShot = shotFromNet(hitter, Math.max(2, b1.x - 10), 40);
    const longShot = shotFromNet(hitter, Math.max(4, b1.x - 5.5), 72);
    if (shortShot) shots.push(shortShot);
    if (longShot) shots.push(longShot);
  }
  if (sorted.length >= 2 && b2.x - BLOCK_HALF - (b1.x + BLOCK_HALF) >= 1.5) {
    const seam = shotFromNet(hitter, (b1.x + BLOCK_HALF + (b2.x - BLOCK_HALF)) / 2, 74);
    if (seam) shots.push(seam);
  }
  if (100 - (b2.x + BLOCK_HALF) > 3) {
    const lineShot = shotFromNet(hitter, Math.min(97, b2.x + 5.5), 70);
    if (lineShot) shots.push(lineShot);
  }
  return shots;
}
