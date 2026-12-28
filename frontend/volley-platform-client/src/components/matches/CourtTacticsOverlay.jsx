import { useRef } from "react";

import { clampHitter, logicalToViewY, viewToLogicalY } from "../../utils/courtViewMap";

const BLOCK_HALF = 6;
const VIEW_H = 133.3;

function rayHitCourt(hx, hy, tx, ty) {
  const dx = tx - hx;
  const dy = ty - hy;
  let best = null;
  const consider = (t, x, y) => {
    if (!(t > 1.001)) return;
    if (y < -0.05 || y > 100.05 || x < -0.05 || x > 100.05) return;
    if (!best || t < best.t) {
      best = { t, x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)) };
    }
  };
  if (Math.abs(dx) > 1e-6) {
    consider((0 - hx) / dx, 0, hy + ((0 - hx) / dx) * dy);
    consider((100 - hx) / dx, 100, hy + ((100 - hx) / dx) * dy);
  }
  if (dy > 1e-6) consider((100 - hy) / dy, hx + ((100 - hy) / dy) * dx, 100);
  return best;
}

function crossX(h, p) {
  const dy = p.y - h.y;
  if (Math.abs(dy) < 1e-6) return null;
  const t = (0 - h.y) / dy;
  if (t <= 0 || t >= 1) return null;
  return h.x + t * (p.x - h.x);
}

function inShadow(h, bx, p) {
  if (!p || p.y < 0) return false;
  const x = crossX(h, p);
  if (x == null) return false;
  return x >= bx - BLOCK_HALF && x <= bx + BLOCK_HALF;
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

function shadowCorners(h, bx, from, to) {
  const s0 = boundaryS(from);
  const s1 = boundaryS(to);
  const forward = (s1 - s0 + 400) % 400;
  const backward = (s0 - s1 + 400) % 400;
  const dir = forward <= backward ? 1 : -1;
  const span = dir === 1 ? forward : backward;
  const corners = [];
  for (const mark of [100, 200, 300, 0]) {
    const delta = dir === 1 ? (mark - s0 + 400) % 400 : (s0 - mark + 400) % 400;
    if (delta > 0.4 && delta < span - 0.4) {
      const pt = pointOnBoundary(mark);
      if (inShadow(h, bx, pt) || pt.y >= 99) corners.push({ delta, pt });
    }
  }
  corners.sort((a, b) => a.delta - b.delta);
  return corners.map((row) => row.pt);
}

function blockShadowPolygon(h, bx) {
  const left = { x: bx - BLOCK_HALF, y: 0 };
  const right = { x: bx + BLOCK_HALF, y: 0 };
  const leftHit = rayHitCourt(h.x, h.y, left.x, left.y);
  const rightHit = rayHitCourt(h.x, h.y, right.x, right.y);
  if (!leftHit || !rightHit) return [];
  return [left, leftHit, ...shadowCorners(h, bx, leftHit, rightHit), rightHit, right];
}

function uncoveredCorridors(h, blockers, y) {
  const open = [];
  let start = null;
  for (let x = 0; x <= 100; x += 1) {
    const covered = blockers.some((bx) => inShadow(h, bx, { x, y }));
    if (!covered && start == null) start = x;
    if ((covered || x === 100) && start != null) {
      const end = covered ? x - 1 : x;
      if (end - start >= 4) open.push({ start, end, mid: (start + end) / 2 });
      start = null;
    }
  }
  return open;
}

function viewPoint(p) {
  return `${p.x},${logicalToViewY(p.y)}`;
}

export default function CourtTacticsOverlay({
  hitter,
  onHitterChange,
  blockers = [],
  defenders = [],
  shadowOn = true,
  arrowsOn = true,
  tool = "move",
  drawings = [],
  onDrawingsChange,
}) {
  const svgRef = useRef(null);
  const draftRef = useRef(null);

  const logicalFromEvent = (e) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: viewToLogicalY(((e.clientY - rect.top) / rect.height) * 100),
    };
  };

  const shadows = shadowOn ? blockers.map((bx) => blockShadowPolygon(hitter, bx)).filter((poly) => poly.length >= 3) : [];

  const arrows = [];
  if (arrowsOn) {
    for (const def of defenders) {
      if (blockers.some((bx) => inShadow(hitter, bx, def))) continue;
      const y = Math.min(92, Math.max(36, def.y));
      const corridors = uncoveredCorridors(hitter, blockers, y);
      if (!corridors.length) continue;
      let best = corridors[0];
      let bestDist = Math.abs(def.x - best.mid);
      for (const row of corridors) {
        const dist = Math.abs(def.x - row.mid);
        if (dist < bestDist) {
          best = row;
          bestDist = dist;
        }
      }
      arrows.push({ from: def, to: { x: best.mid, y } });
    }
  }

  const drawingActive = tool === "pencil" || tool === "arrow";

  const onPointerDown = (e) => {
    if (tool === "move") return;
    if (!drawingActive) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = logicalFromEvent(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draftRef.current = tool === "pencil" ? { kind: "pencil", points: [pt] } : { kind: "arrow", from: pt, to: pt };
    onDrawingsChange?.([...(drawings || []), draftRef.current]);
  };

  const onPointerMove = (e) => {
    const draft = draftRef.current;
    if (!draft) return;
    const pt = logicalFromEvent(e);
    if (!pt) return;
    const next = [...(drawings || [])];
    if (!next.length) return;
    if (draft.kind === "pencil") {
      const last = next[next.length - 1];
      next[next.length - 1] = { kind: "pencil", points: [...(last.points || []), pt] };
    } else {
      next[next.length - 1] = { kind: "arrow", from: draft.from, to: pt };
    }
    onDrawingsChange?.(next);
  };

  const onPointerUp = () => {
    draftRef.current = null;
  };

  const onHitterPointerDown = (e) => {
    if (tool !== "move") return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draftRef.current = { kind: "h" };
  };

  const placeHitter = (e) => {
    if (draftRef.current?.kind !== "h") return;
    const pt = logicalFromEvent(e);
    if (!pt) return;
    onHitterChange?.(clampHitter(pt.x, pt.y));
  };

  const onHitterPointerMove = (e) => {
    placeHitter(e);
  };

  const onHitterPointerUp = (e) => {
    placeHitter(e);
    draftRef.current = null;
  };

  return (
    <>
    <svg
      ref={svgRef}
      className={`courtTacticsOverlay${tool === "move" ? " is-active" : ""}${drawingActive ? " is-draw" : ""}`}
      viewBox={`0 0 100 ${VIEW_H}`}
      preserveAspectRatio="none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <defs>
        <marker id="courtTacticsArrow" markerUnits="userSpaceOnUse" markerWidth="3.2" markerHeight="3.2" refX="2.6" refY="1.6" orient="auto">
          <path d="M0,0 L3.2,1.6 L0,3.2 Z" fill="#fde68a" />
        </marker>
        <marker id="courtTacticsDrawArrow" markerUnits="userSpaceOnUse" markerWidth="3.2" markerHeight="3.2" refX="2.6" refY="1.6" orient="auto">
          <path d="M0,0 L3.2,1.6 L0,3.2 Z" fill="#f8fafc" />
        </marker>
      </defs>
      {shadows.map((poly, idx) => (
        <polygon
          key={`shadow-${idx}`}
          points={poly.map(viewPoint).join(" ")}
          className="courtTacticsShadow"
        />
      ))}
      {arrows.map((row, idx) => (
        <line
          key={`arr-${idx}`}
          x1={row.from.x}
          y1={logicalToViewY(row.from.y)}
          x2={row.to.x}
          y2={logicalToViewY(row.to.y)}
          className="courtTacticsDefendArrow"
          vectorEffect="non-scaling-stroke"
          markerEnd="url(#courtTacticsArrow)"
        />
      ))}
      {(drawings || []).map((row, idx) =>
        row.kind === "pencil" ? (
          <polyline
            key={`pen-${idx}`}
            points={(row.points || []).map(viewPoint).join(" ")}
            className="courtTacticsInk"
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <line
            key={`ink-${idx}`}
            x1={row.from?.x}
            y1={logicalToViewY(row.from?.y)}
            x2={row.to?.x}
            y2={logicalToViewY(row.to?.y)}
            className="courtTacticsInkArrow"
            vectorEffect="non-scaling-stroke"
            markerEnd="url(#courtTacticsDrawArrow)"
          />
        ),
      )}
    </svg>
    <button
      type="button"
      className="courtTacticsHitter"
      style={{ left: `${hitter.x}%`, top: `${logicalToViewY(hitter.y)}%` }}
      onPointerDown={onHitterPointerDown}
      onPointerMove={onHitterPointerMove}
      onPointerUp={onHitterPointerUp}
      onPointerCancel={onHitterPointerUp}
      aria-label="Нападател H"
    >
      H
    </button>
    </>
  );
}
