import { useEffect, useRef, useState } from "react";

import { clampAttacker, clampHitter, hitterBesideAttacker, logicalToViewY, viewToLogicalY } from "../../utils/courtViewMap";
import { blockFunnel, defenseShots, pickBlockers } from "../../utils/courtTacticsMath";

const DEFAULT_ATTACKERS = [
  { id: "n4", label: "Н4", x: 16, y: -12 },
  { id: "n3", label: "Н3", x: 50, y: -10 },
  { id: "n2", label: "Н2", x: 84, y: -12 },
];

function point(p) {
  return `${p.x},${p.y}`;
}

function nearestAttackerId(attackers, hitter) {
  const hx = Number(hitter?.x) || 50;
  const hy = Number(hitter?.y) || -8;
  return attackers
    .slice()
    .sort((a, b) => Math.hypot(a.x - hx, a.y - hy) - Math.hypot(b.x - hx, b.y - hy))[0]?.id;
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
  resetKey = 0,
}) {
  const svgRef = useRef(null);
  const draftRef = useRef(null);
  const [attackers, setAttackers] = useState(DEFAULT_ATTACKERS);
  const [activeId, setActiveId] = useState(() => nearestAttackerId(DEFAULT_ATTACKERS, hitter));

  useEffect(() => {
    setAttackers(DEFAULT_ATTACKERS);
    setActiveId(nearestAttackerId(DEFAULT_ATTACKERS, hitter));
    // Reset only when the court clear action asks for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const logicalFromEvent = (e) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: viewToLogicalY(((e.clientY - rect.top) / rect.height) * 100, true),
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
    if (!draft || draft.kind === "h" || draft.kind === "attacker") return;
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
    if (draftRef.current?.kind === "pencil" || draftRef.current?.kind === "arrow") draftRef.current = null;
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
    const next = clampHitter(pt.x, pt.y);
    onHitterChange?.(next);
    setActiveId(nearestAttackerId(attackers, next));
  };

  const onHitterPointerMove = (e) => {
    placeHitter(e);
  };

  const onHitterPointerUp = (e) => {
    placeHitter(e);
    draftRef.current = null;
  };

  const selectAttacker = (attacker) => {
    setActiveId(attacker.id);
    onHitterChange?.(hitterBesideAttacker(attacker));
  };

  const moveAttacker = (e) => {
    const draft = draftRef.current;
    if (draft?.kind !== "attacker") return;
    const pt = logicalFromEvent(e);
    if (!pt) return;
    if (Math.hypot(e.clientX - draft.x, e.clientY - draft.y) > 4) draft.moved = true;
    if (!draft.moved) return;
    setAttackers((rows) => {
      const current = rows.find((row) => row.id === draft.id);
      if (!current) return rows;
      const nextAttacker = { ...current, ...clampAttacker(pt.x, pt.y) };
      if (activeId === draft.id) onHitterChange?.(hitterBesideAttacker(nextAttacker));
      return rows.map((row) => (row.id === draft.id ? nextAttacker : row));
    });
  };

  const endAttackerDrag = () => {
    const draft = draftRef.current;
    if (draft?.kind !== "attacker") return;
    if (!draft.moved) {
      const attacker = attackers.find((row) => row.id === draft.id);
      if (attacker) selectAttacker(attacker);
    }
    draftRef.current = null;
  };

  useEffect(() => {
    const onMove = (e) => {
      if (draftRef.current?.kind === "attacker") moveAttacker(e);
      if (draftRef.current?.kind === "h") placeHitter(e);
    };
    const onUp = () => {
      if (draftRef.current?.kind === "attacker") endAttackerDrag();
      if (draftRef.current?.kind === "h") draftRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  });

  const onAttackerPointerDown = (e, attacker) => {
    if (tool !== "move") return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draftRef.current = { kind: "attacker", id: attacker.id, moved: false, x: e.clientX, y: e.clientY };
  };

  return (
    <>
      <svg
        ref={svgRef}
        className={`courtTacticsOverlay${tool === "move" ? " is-active" : ""}${drawingActive ? " is-draw" : ""}`}
        viewBox="0 -100 100 200"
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
      {attackers.map((attacker) => (
        <button
          key={attacker.id}
          type="button"
          className={`courtTacticsAttacker${activeId === attacker.id ? " is-active" : ""}`}
          style={{ left: `${attacker.x}%`, top: `${logicalToViewY(attacker.y, true)}%` }}
          onPointerDown={(e) => onAttackerPointerDown(e, attacker)}
          aria-pressed={activeId === attacker.id}
          aria-label={`Нападател ${attacker.label}`}
        >
          {attacker.label}
        </button>
      ))}
      <button
        type="button"
        className="courtTacticsHitter"
        style={{ left: `${hitter.x}%`, top: `${logicalToViewY(hitter.y, true)}%` }}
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
