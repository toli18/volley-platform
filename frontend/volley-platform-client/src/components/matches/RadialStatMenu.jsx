import { useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  findStatGroup,
  gradeTone,
  isLiberoRole,
  personalGroupsForPhase,
} from "../../utils/matchStatActions";

const BTN = 48;
const RADIUS = 78;

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function placeCircle(count, cx, cy, radius) {
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (i / count) * Math.PI * 2;
    return {
      left: cx + Math.cos(angle) * radius,
      top: cy + Math.sin(angle) * radius,
      angle,
    };
  });
}

export default function RadialStatMenu({
  x,
  y,
  phase,
  zone,
  role = null,
  activeGroup = null,
  courtRef,
  hoverAction = null,
  onGroup,
  onAction,
  onBack,
}) {
  const rootRef = useRef(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const field = rootRef.current || courtRef?.current;
    if (!field) return undefined;
    const measure = () => {
      setBox({ width: field.clientWidth, height: field.clientHeight });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(field);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [courtRef, x, y, activeGroup, phase, zone, role]);

  const groups = useMemo(() => personalGroupsForPhase(phase, { zone, role }), [phase, zone, role]);
  const directServe = phase === "serve" && Number(zone) === 1 && !isLiberoRole(role);
  const group = activeGroup ? findStatGroup(activeGroup) : directServe ? findStatGroup("serve") : null;
  const grades = group?.options?.length ? group.options : null;
  const showGrades = Boolean(grades?.length);

  const layout = useMemo(() => {
    if (!box.width || !box.height) return null;
    const chipX = (Number(x) / 100) * box.width;
    const chipY = (Number(y) / 100) * box.height;
    const fit = Math.min(box.width, box.height);
    const btn = showGrades ? 56 : BTN;
    const edge = btn / 2 + 2;
    let radius = RADIUS;
    const maxRadius = Math.max(62, fit / 2 - edge);
    if (radius > maxRadius) radius = maxRadius;
    const room = Math.min(chipX, chipY, box.width - chipX, box.height - chipY) - edge;
    if (room >= 56 && room < radius) radius = room;
    const reach = radius + edge;
    const cx = clamp(chipX, Math.min(reach, box.width / 2), Math.max(Math.min(reach, box.width / 2), box.width - reach));
    const cy = clamp(chipY, Math.min(reach, box.height / 2), Math.max(Math.min(reach, box.height / 2), box.height - reach));
    const items = showGrades ? grades : groups;
    const spots = placeCircle(items.length || 1, cx, cy, radius);
    return {
      cx,
      cy,
      disc: reach * 2,
      btn,
      items: items.map((item, i) => ({ ...spots[i], item })),
    };
  }, [box, x, y, groups, grades, showGrades]);

  if (!layout) {
    return <div ref={rootRef} className="radialStatMenu" data-radial-menu="1" role="menu" aria-label="Действие и оценка" />;
  }

  return (
    <div
      ref={rootRef}
      className="radialStatMenu"
      data-radial-menu="1"
      role="menu"
      aria-label="Действие и оценка"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="radialStatMenuDisc"
        style={{ left: layout.cx, top: layout.cy, width: layout.disc, height: layout.disc }}
        aria-hidden
      />
      {showGrades ? (
        <div className="radialStatMenuHub" style={{ left: layout.cx, top: layout.cy }}>
          {directServe ? null : (
            <button type="button" className="radialStatMenuBack" aria-label="Назад към действията" onClick={() => onBack?.()}>
              ←
            </button>
          )}
          <span>{group?.label}</span>
        </div>
      ) : null}
      {layout.items.map(({ item, left, top }) => {
        if (showGrades) {
          const tone = gradeTone(item);
          return (
            <button
              key={item.action}
              type="button"
              role="menuitem"
              className={`radialStatMenuBtn radialStatMenuBtn--grade radialStatMenuBtn--${tone}${
                hoverAction === item.action ? " is-active" : ""
              }`}
              style={{ left, top, width: layout.btn, height: layout.btn }}
              data-radial-group={group?.id || "serve"}
              data-radial-action={item.action}
              aria-label={`${group?.label || "Оценка"} ${item.label}${item.hint ? ` ${item.hint}` : ""}`}
              onClick={() => onAction?.(item.action)}
            >
              <span className="radialStatMenuMark">{item.label}</span>
              {item.hint ? <span className="radialStatMenuHint">{item.hint}</span> : null}
            </button>
          );
        }
        const single = !item.options?.length;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className={`radialStatMenuBtn radialStatMenuBtn--group${item.tone ? ` radialStatMenuBtn--${item.tone}` : ""}`}
            style={{ left, top }}
            data-radial-group={item.id}
            data-radial-action={single ? item.action : undefined}
            onClick={() => {
              if (single) onAction?.(item.action);
              else onGroup?.(item.id);
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
