/** Block shadow geometry in logical court units. Net is y = 0, our end line is y = 100. */

export const BLOCK_HALF = 2.7;
export const SEAM_GAP = 1.0;
export const BLOCK_FRONT_Y = 18;
export const LINE_SPACING = 6.4;
export const SEAM_SPACING = 14;
export const ARROW_TARGET_Y = 68;

export function hitterForRays(hitter) {
  return {
    x: Number(hitter?.x) || 50,
    y: Math.min(-2, Number(hitter?.y) || -8),
  };
}

export function pickBlockers(players, hitter) {
  const hx = Number(hitter?.x) || 50;
  return (players || [])
    .filter((p) => p && Number(p.y) <= BLOCK_FRONT_Y)
    .slice()
    .sort((a, b) => Math.abs(a.x - hx) - Math.abs(b.x - hx) || a.x - b.x)
    .slice(0, 2)
    .sort((a, b) => a.x - b.x);
}

export function rayHitOurCourt(hitter, px) {
  const h = hitterForRays(hitter);
  const dx = px - h.x;
  const dy = -h.y;
  let best = null;
  const consider = (t, x, y) => {
    if (!(t > 1e-6)) return;
    if (x < -0.05 || x > 100.05 || y < -0.05 || y > 100.05) return;
    const onBound = x <= 0.05 || x >= 99.95 || y >= 99.95;
    if (!onBound) return;
    if (!best || t < best.t) {
      best = {
        t,
        x: Math.min(100, Math.max(0, x)),
        y: Math.min(100, Math.max(0, y)),
      };
    }
  };
  if (dy > 1e-9) consider((100 - h.y) / dy, h.x + ((100 - h.y) / dy) * dx, 100);
  if (Math.abs(dx) > 1e-9) {
    consider((0 - h.x) / dx, 0, h.y + ((0 - h.x) / dx) * dy);
    consider((100 - h.x) / dx, 100, h.y + ((100 - h.x) / dx) * dy);
  }
  return best;
}

function boundaryS(p) {
  if (p.x <= 0.05) return p.y;
  if (p.y >= 99.95) return 100 + p.x;
  if (p.x >= 99.95) return 200 + (100 - p.y);
  return 300 + (100 - p.x);
}

function pointOnBoundary(s) {
  const v = ((s % 400) + 400) % 400;
  if (v <= 100) return { x: 0, y: v };
  if (v <= 200) return { x: v - 100, y: 100 };
  if (v <= 300) return { x: 100, y: 100 - (v - 200) };
  return { x: 100 - (v - 300), y: 0 };
}

function crossNetX(hitter, p) {
  const h = hitterForRays(hitter);
  const dy = p.y - h.y;
  if (Math.abs(dy) < 1e-6) return null;
  const t = (0 - h.y) / dy;
  if (t <= 0) return null;
  return h.x + t * (p.x - h.x);
}

function inBlockShadow(hitter, bx, p) {
  if (!p || p.y < 0) return false;
  const x = crossNetX(hitter, p);
  if (x == null) return false;
  return x >= bx - BLOCK_HALF - 0.05 && x <= bx + BLOCK_HALF + 0.05;
}

function cornersOnArc(fromS, span, dir) {
  const corners = [];
  for (const mark of [0, 100, 200, 300]) {
    const delta = dir === 1 ? (mark - fromS + 400) % 400 : (fromS - mark + 400) % 400;
    if (delta > 0.35 && delta < span - 0.35) corners.push({ delta, pt: pointOnBoundary(mark) });
  }
  corners.sort((a, b) => a.delta - b.delta);
  return corners.map((row) => row.pt);
}

function arcSample(fromS, span, dir) {
  const mid = dir === 1 ? fromS + span / 2 : fromS - span / 2;
  return pointOnBoundary(mid);
}

export function blockShadowPolygon(hitter, bx) {
  const left = { x: bx - BLOCK_HALF, y: 0 };
  const right = { x: bx + BLOCK_HALF, y: 0 };
  const leftHit = rayHitOurCourt(hitter, left.x);
  const rightHit = rayHitOurCourt(hitter, right.x);
  if (!leftHit || !rightHit) return [];
  const s0 = boundaryS(leftHit);
  const s1 = boundaryS(rightHit);
  const forward = (s1 - s0 + 400) % 400;
  const backward = (s0 - s1 + 400) % 400;
  const forwardHit = inBlockShadow(hitter, bx, arcSample(s0, forward, 1));
  const backwardHit = inBlockShadow(hitter, bx, arcSample(s0, backward, -1));
  const dir = forwardHit && !backwardHit ? 1 : backwardHit && !forwardHit ? -1 : forward <= backward ? 1 : -1;
  const span = dir === 1 ? forward : backward;
  return [left, leftHit, ...cornersOnArc(s0, span, dir), rightHit, right];
}

export function coneLabelPoint(poly) {
  const deep = (poly || []).filter((p) => p.y >= 28);
  const src = deep.length ? deep : poly || [];
  if (!src.length) return null;
  const x = src.reduce((sum, p) => sum + p.x, 0) / src.length;
  const y = Math.min(78, Math.max(42, src.reduce((sum, p) => sum + p.y, 0) / src.length));
  return { x: Math.min(92, Math.max(8, x)), y };
}

export function rayXAtY(hitter, px, y) {
  const h = hitterForRays(hitter);
  const dx = px - h.x;
  const dy = -h.y;
  const t = (y - h.y) / dy;
  return h.x + t * dx;
}

export function seamBetween(blockers) {
  if (!blockers || blockers.length < 2) return null;
  const gap = blockers[1].x - BLOCK_HALF - (blockers[0].x + BLOCK_HALF);
  if (!(gap > SEAM_GAP)) return null;
  return {
    left: blockers[0].x + BLOCK_HALF,
    right: blockers[1].x - BLOCK_HALF,
    mid: (blockers[0].x + blockers[1].x) / 2,
    gap,
  };
}

export function openCorridors(hitter, blockers, y = ARROW_TARGET_Y) {
  const sorted = (blockers || []).slice().sort((a, b) => a.x - b.x);
  if (!sorted.length) return [{ start: 0, end: 100, mid: 50, kind: "open" }];
  const edges = sorted.map((b) => {
    const left = rayXAtY(hitter, b.x - BLOCK_HALF, y);
    const right = rayXAtY(hitter, b.x + BLOCK_HALF, y);
    return {
      left: Math.min(100, Math.max(0, Math.min(left, right))),
      right: Math.min(100, Math.max(0, Math.max(left, right))),
    };
  });
  const open = [];
  const leftEnd = Math.min(100, Math.max(0, edges[0].left));
  if (leftEnd >= 2) open.push({ start: 0, end: leftEnd, mid: leftEnd / 2, kind: "left" });
  const seam = seamBetween(sorted);
  if (seam && edges.length === 2 && edges[1].left - edges[0].right >= 1) {
    open.push({
      start: edges[0].right,
      end: edges[1].left,
      mid: (edges[0].right + edges[1].left) / 2,
      kind: "seam",
    });
  }
  const rightStart = Math.min(100, Math.max(0, edges[edges.length - 1].right));
  if (100 - rightStart >= 2) open.push({ start: rightStart, end: 100, mid: (rightStart + 100) / 2, kind: "right" });
  return open;
}

function nearestDefender(rows, x, used) {
  const free = rows.filter((row) => !used.has(row));
  const pool = free.length ? free : rows;
  if (!pool.length) return null;
  return pool.slice().sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
}

export function attackArrows(hitter, blockers, defenders) {
  const h = { x: Number(hitter?.x) || 50, y: Number(hitter?.y) || -8 };
  const corridors = openCorridors(hitter, blockers, 12);
  const seam = seamBetween(blockers);
  const rows = (defenders || []).filter(Boolean);
  const used = new Set();
  return corridors.map((corridor) => {
    const central = corridor.kind === "seam" && rows.length
      ? rows.slice().sort((a, b) => Math.abs(a.x - 50) - Math.abs(b.x - 50))[0]
      : null;
    const def = central || nearestDefender(rows, corridor.mid, used);
    if (def) used.add(def);
    const end = def || { x: corridor.mid, y: 74 };
    if (corridor.kind === "seam" && seam) {
      return { points: [h, { x: seam.mid, y: 0 }, end] };
    }
    return { points: [h, { x: corridor.mid, y: 12 }, end] };
  });
}
