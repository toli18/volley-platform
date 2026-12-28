import { useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  findStatGroup,
  personalGroupsForPhase,
} from "../../utils/matchStatActions";

const HIT = 48;
const EDGE = { xMin: 22, xMax: 78, yMin: 24, yMax: 76 };

function isEdge(x, y) {
  return x < EDGE.xMin || x > EDGE.xMax || y < EDGE.yMin || y > EDGE.yMax;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function placeRing({ count, cx, cy, radius, start, sweep, full, width, height, stagger = false }) {
  const items = [];
  const pad = HIT / 2 + 6;
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0.5 : i / (full ? count : Math.max(1, count - 1));
    const angle = start + t * sweep;
    const r = stagger && i % 2 === 1 ? radius + 56 : radius;
    let left = cx + Math.cos(angle) * r;
    let top = cy + Math.sin(angle) * r;
    left = clamp(left, pad, Math.max(pad, width - pad));
    top = clamp(top, pad, Math.max(pad, height - pad));
    items.push({ left, top, angle });
  }
  return items;
}

function circleClips(cx, cy, radius, width, height) {
  const pad = HIT / 2 + 6;
  return cx - radius < pad || cy - radius < pad || cx + radius > width - pad || cy + radius > height - pad;
}

function pointInside(cx, cy, angle, radius, width, height) {
  const pad = HIT / 2 + 6;
  const left = cx + Math.cos(angle) * radius;
  const top = cy + Math.sin(angle) * radius;
  return left >= pad && top >= pad && left <= width - pad && top <= height - pad;
}

function fitRadius(cx, cy, angle, radius, width, height) {
  let r = radius;
  for (let i = 0; i < 10; i += 1) {
    if (pointInside(cx, cy, angle, r, width, height)) return r;
    r *= 0.92;
  }
  return Math.max(72, r);
}

function fitSweep(cx, cy, inward, radius, width, height) {
  let sweep = Math.PI * 1.15;
  while (sweep > 0.7) {
    const a0 = inward - sweep / 2;
    const a1 = inward + sweep / 2;
    if (
      pointInside(cx, cy, a0, radius, width, height) &&
      pointInside(cx, cy, a1, radius, width, height) &&
      pointInside(cx, cy, inward, radius, width, height)
    ) {
      return sweep;
    }
    sweep -= 0.06;
  }
  return sweep;
}

export default function RadialStatMenu({
  x,
  y,
  phase,
  zone,
  activeGroup = null,
  courtRef,
  hoverAction = null,
  onGroup,
  onAction,
}) {
  const rootRef = useRef(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const field = courtRef?.current;
    if (!field) return undefined;
    const measure = () => {
      const r = field.getBoundingClientRect();
      setBox({ width: r.width, height: r.height });
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(field);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [courtRef, x, y, activeGroup, phase, zone]);

  const groups = useMemo(() => personalGroupsForPhase(phase, { zone }), [phase, zone]);
  const directServe = phase === "serve" && Number(zone) === 1;
  const group = activeGroup ? findStatGroup(activeGroup) : directServe ? findStatGroup("serve") : null;
  const grades = group?.options?.length ? group.options : null;

  const layout = useMemo(() => {
    if (!box.width || !box.height) return { groups: [], grades: [] };
    const cx = (Number(x) / 100) * box.width;
    const cy = (Number(y) / 100) * box.height;
    const inward = Math.atan2(box.height / 2 - cy, box.width / 2 - cx);
    const span = Math.min(box.width, box.height);
    let ring1Radius = Math.max(92, Math.min(span * 0.28, 118));
    const edge = isEdge(Number(x), Number(y)) || circleClips(cx, cy, ring1Radius, box.width, box.height);
    const ringCount = directServe ? grades?.length || 3 : groups.length;
    if (edge) {
      ring1Radius = fitRadius(cx, cy, inward, ring1Radius, box.width, box.height);
      const need = Math.max(0, ringCount - 1) * 58;
      for (let i = 0; i < 10 && ring1Radius * fitSweep(cx, cy, inward, ring1Radius, box.width, box.height) < need; i += 1) {
        const grown = fitRadius(cx, cy, inward, ring1Radius + 10, box.width, box.height);
        if (grown <= ring1Radius + 1) break;
        ring1Radius = grown;
      }
    }
    const groupOuter = edge && groups.length > 4 ? ring1Radius + 56 : ring1Radius;
    const ring2Radius = edge
      ? fitRadius(cx, cy, inward, groupOuter + 62, box.width, box.height)
      : groupOuter + 62;
    const sweep = edge ? fitSweep(cx, cy, inward, Math.max(ring1Radius, ring2Radius), box.width, box.height) : Math.PI * 2;
    const start = edge ? inward - sweep / 2 : -Math.PI / 2;
    const full = !edge;

    const groupItems = directServe
      ? []
      : placeRing({
          count: groups.length,
          cx,
          cy,
          radius: ring1Radius,
          start,
          sweep,
          full,
          width: box.width,
          height: box.height,
          stagger: edge && groups.length > 4,
        }).map((pos, i) => ({ ...pos, group: groups[i] }));

    const gradeSource = grades || [];
    const gradeItems = gradeSource.length
      ? placeRing({
          count: gradeSource.length,
          cx,
          cy,
          radius: directServe ? ring1Radius : ring2Radius,
          start,
          sweep,
          full,
          width: box.width,
          height: box.height,
        }).map((pos, i) => ({ ...pos, grade: gradeSource[i] }))
      : [];

    return { groups: groupItems, grades: gradeItems };
  }, [box, x, y, groups, grades, directServe]);

  return (
    <div
      ref={rootRef}
      className="radialStatMenu"
      data-radial-menu="1"
      role="menu"
      aria-label="Действие и оценка"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {layout.groups.map((item) => {
        const g = item.group;
        const single = !g.options?.length;
        return (
          <button
            key={g.id}
            type="button"
            role="menuitem"
            className={`radialStatMenuBtn radialStatMenuBtn--group${activeGroup === g.id ? " is-active" : ""}${
              g.tone ? ` radialStatMenuBtn--${g.tone}` : ""
            }`}
            style={{ left: item.left, top: item.top }}
            data-radial-group={g.id}
            data-radial-action={single ? g.action : undefined}
            onClick={() => {
              if (single) onAction?.(g.action);
              else onGroup?.(g.id);
            }}
          >
            {g.label}
          </button>
        );
      })}
      {layout.grades.map((item) => (
        <button
          key={item.grade.action}
          type="button"
          role="menuitem"
          className={`radialStatMenuBtn radialStatMenuBtn--grade radialStatMenuBtn--${item.grade.tone || "neutral"}${
            hoverAction === item.grade.action ? " is-active" : ""
          }`}
          style={{ left: item.left, top: item.top }}
          data-radial-group={group?.id || "serve"}
          data-radial-action={item.grade.action}
          onClick={() => onAction?.(item.grade.action)}
        >
          {item.grade.label}
        </button>
      ))}
    </div>
  );
}
