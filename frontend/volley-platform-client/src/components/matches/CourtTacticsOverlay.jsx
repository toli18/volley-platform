import { useRef } from "react";

import { clampHitter, logicalToViewY, viewToLogicalY } from "../../utils/courtViewMap";
import { blockFunnel, defenseShots, pickBlockers } from "../../utils/courtTacticsMath";

function point(p) {
  return `${p.x},${p.y}`;
}

export default function CourtTacticsOverlay({
  hitter,
  onHitterChange,
  players = [],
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

  const blockers = pickBlockers(players);
  const shadows = shadowOn ? blockers.map((b) => blockFunnel(hitter, b.x)) : [];
  const arrows = arrowsOn ? defenseShots(hitter, blockers) : [];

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
        viewBox="0 -33.3 100 133.3"
        preserveAspectRatio="none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <marker id="courtTacticsArrow" markerUnits="userSpaceOnUse" markerWidth="2.2" markerHeight="2.2" refX="1.9" refY="1.1" orient="auto">
            <path d="M0,0 L2.2,1.1 L0,2.2 Z" fill="#ffffff" />
          </marker>
          <marker id="courtTacticsDrawArrow" markerUnits="userSpaceOnUse" markerWidth="3.2" markerHeight="3.2" refX="2.6" refY="1.6" orient="auto">
            <path d="M0,0 L3.2,1.6 L0,3.2 Z" fill="#f8fafc" />
          </marker>
        </defs>
        {shadows.map((poly, idx) => (
          <polygon
            key={`shadow-${idx}`}
            points={poly.map(point).join(" ")}
            className="courtTacticsShadow"
            fill="rgba(226, 232, 240, 0.24)"
            stroke="rgba(255, 255, 255, 0.55)"
            strokeWidth="0.45"
          />
        ))}
        {arrows.map((row, idx) => (
          <g key={`arr-${idx}`}>
            <polyline
              points={[row.from, row.via, row.to].map(point).join(" ")}
              className="courtTacticsDefendArrow"
              fill="none"
              stroke="#ffffff"
              strokeWidth="0.65"
              markerEnd="url(#courtTacticsArrow)"
            />
            <circle
              cx={row.to.x}
              cy={row.to.y}
              r="1.6"
              className="courtTacticsDefendTarget"
              fill="rgba(16, 185, 129, 0.85)"
              stroke="#ffffff"
              strokeWidth="0.45"
            />
          </g>
        ))}
        {(drawings || []).map((row, idx) =>
          row.kind === "pencil" ? (
            <polyline
              key={`pen-${idx}`}
              points={(row.points || []).map(point).join(" ")}
              className="courtTacticsInk"
              vectorEffect="non-scaling-stroke"
            />
          ) : (
            <line
              key={`ink-${idx}`}
              x1={row.from?.x}
              y1={row.from?.y}
              x2={row.to?.x}
              y2={row.to?.y}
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
