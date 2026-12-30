import { useEffect, useMemo, useRef, useState } from "react";

import RadialStatMenu from "./RadialStatMenu";
import CourtTacticsOverlay from "./CourtTacticsOverlay";
import { hitRadialTarget } from "./radialStatHit";
import { isFrontRole, nearestZone, playerCourtPosition, positionChipShape, rallySetterZone, rallyZonePositions, roleChipLabel, roleChipShape, zonePosition } from "../../utils/matchCourtLayout";
import { findStatGroup, isLiberoPlayer } from "../../utils/matchStatActions";
import { alignmentStatusBg, checkFormationAlignment, clampCourtPct } from "../../utils/matchOverlap";
import { positionColor, positionShort, shortPlayerName } from "../../utils/matchPositions";
import { logicalToViewY, viewToLogicalY } from "../../utils/courtViewMap";
import { LINE_SPACING, SEAM_SPACING, pickBlockers } from "../../utils/courtTacticsMath";

const LONG_PRESS_MS = 380;
const ZONES = [4, 3, 2, 5, 6, 1];
/** Max screen px from chip center to count as a hit (after 3D projection). */
const HIT_RADIUS_PX = 88;

export default function MatchCourt({
  slots = [],
  activeZone = null,
  onZoneClick,
  onSwapZones,
  rearrangeable = false,
  swapOnClick = false,
  /** Free XY drag (coach stacks). Overrides rearrangeable swap while true. */
  positionEditable = false,
  /** Optional zone → {x,y}% overrides; missing zones use layout presets. */
  positionOverrides = null,
  onPositionsChange,
  libero = null,
  editable = false,
  variant = "pro",
  /** "tactical" = perspective + precise coords; "grid" = equal slots for setup */
  layout = "tactical",
  phase = "grid",
  rallyPhase = null,
  setterDug = false,
  r1Mode = "standard",
  weServe = false,
  courtHeadExtra = null,
  rotation = 1,
  system = "5-1",
  showServe = true,
  title = "",
  subtitle = "",
  size = "md", // sm | md | lg
  showAlignment = false,
  radial = null,
  radialEnabled = false,
  hoverAction = null,
  onRadialOpen,
  onRadialGroup,
  onRadialAction,
  onRadialHover,
  onRadialClose,
  onRadialBack,
  formByAthlete = null,
  tacticsMode = false,
  onTacticsClose,
}) {
  const byZone = {};
  for (const s of slots) {
    byZone[s.zone] = s;
  }

  const isPro = variant === "pro";
  const isTactical = layout === "tactical";
  const layoutPhase = isTactical ? rallyPhase || phase || "serve" : "grid";
  const rallyLayout = layoutPhase === "attack" || layoutPhase === "block_defense";
  const freeMove = Boolean(positionEditable && isTactical && !tacticsMode);
  const radialOn = Boolean(radialEnabled && onRadialOpen && isTactical && !freeMove && !tacticsMode);
  const [tacticsTool, setTacticsTool] = useState("move");
  const [shadowOn, setShadowOn] = useState(true);
  const [arrowsOn, setArrowsOn] = useState(true);
  const [hitter, setHitter] = useState({ x: 62, y: -8 });
  const [tacticsPositions, setTacticsPositions] = useState(null);
  const [drawings, setDrawings] = useState([]);
  const [tacticsReset, setTacticsReset] = useState(0);
  const tacticsDragRef = useRef(null);
  const canInteract = Boolean(editable || onZoneClick || rearrangeable || freeMove || radialOn || tacticsMode);
  const radialGesture = useRef(null);
  const radialCommitLock = useRef(false);
  const radialOpenRef = useRef(Boolean(radial));
  const radialHoverRef = useRef(onRadialHover);
  const radialCloseRef = useRef(onRadialClose);
  radialOpenRef.current = Boolean(radial);
  const radialActionRef = useRef(onRadialAction);
  const radialGroupRef = useRef(onRadialGroup);
  radialHoverRef.current = onRadialHover;
  radialCloseRef.current = onRadialClose;
  radialActionRef.current = onRadialAction;
  radialGroupRef.current = onRadialGroup;
  const [dragFrom, setDragFrom] = useState(null);
  const [hoverZone, setHoverZone] = useState(null);
  const [selectZone, setSelectZone] = useState(null);
  const [livePos, setLivePos] = useState(null);
  const longPressTimer = useRef(null);
  const dragging = useRef(false);
  const startZone = useRef(null);
  const dragZoneRef = useRef(null);
  const moved = useRef(false);
  const livePosRef = useRef(null);
  const planeRef = useRef(null);
  const layerRef = useRef(null);
  const chipRefs = useRef({});
  const freeMoveRef = useRef(freeMove);
  freeMoveRef.current = freeMove;

  const clearLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  useEffect(() => () => clearLongPress(), []);

  const resolvedPositions = useMemo(() => {
    const out = {};
    const rallyPlaced =
      isTactical && rallyLayout && String(system || "5-1") === "5-1"
        ? rallyZonePositions({ slots, phase: layoutPhase, rotation, setterDug, r1Mode, weServe })
        : null;
    for (const z of ZONES) {
      const player = byZone[z];
      const preset = rallyPlaced?.[z]
        ? rallyPlaced[z]
        : isTactical
          ? playerCourtPosition({
              role: player?.role,
              zone: z,
              phase: layoutPhase,
              rotation,
              system,
            })
          : zonePosition({ zone: z, phase: "grid", rotation: 1, system });
      const ov = rallyLayout ? null : positionOverrides?.[z] ?? positionOverrides?.[String(z)];
      out[z] = ov ? clampCourtPct(ov.x, ov.y) : preset;
    }
    if (livePos?.zone != null) {
      out[livePos.zone] = clampCourtPct(livePos.x, livePos.y);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, isTactical, layoutPhase, rallyLayout, rotation, positionOverrides, livePos, system, setterDug, r1Mode, weServe]);

  const frozenPositionsRef = useRef(null);
  const menuOpen = Boolean(radial);
  if (!menuOpen) frozenPositionsRef.current = resolvedPositions;
  const liveChipPositions = menuOpen && frozenPositionsRef.current ? frozenPositionsRef.current : resolvedPositions;
  const chipPositions = tacticsMode && tacticsPositions ? tacticsPositions : liveChipPositions;
  const settingZone = layoutPhase === "attack" && setterDug ? rallySetterZone({ slots, setterDug, rotation }) : null;

  useEffect(() => {
    if (!tacticsMode) {
      setTacticsPositions(null);
      setDrawings([]);
      setTacticsTool("move");
      tacticsDragRef.current = null;
      return;
    }
    setTacticsPositions((prev) => prev || resolvedPositions);
  }, [tacticsMode, resolvedPositions]);

  useEffect(() => {
    if (!tacticsMode || tacticsTool !== "move") return undefined;
    const place = (e) => {
      const zone = tacticsDragRef.current;
      if (zone == null) return;
      const pct = pctFromEvent(e);
      if (!pct) return;
      const next = clampCourtPct(pct.x, pct.y);
      setTacticsPositions((prev) => ({ ...(prev || resolvedPositions), [zone]: next }));
    };
    const onMove = (e) => {
      place(e);
    };
    const onUp = (e) => {
      place(e);
      tacticsDragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tacticsMode, tacticsTool, resolvedPositions]);

  const courtPlayers = ZONES.filter((zone) => byZone[zone]).map((zone) => ({
    zone,
    ...(chipPositions[zone] || { x: 50, y: 50 }),
  }));

  const applyBlockPreset = (kind) => {
    const picked = pickBlockers(courtPlayers);
    if (picked.length < 2) return;
    const zones = picked.map((row) => row.zone);
    const next = { ...(tacticsPositions || resolvedPositions) };
    const span = kind === "seam" ? SEAM_SPACING : LINE_SPACING;
    let left = hitter.x - span / 2;
    left = Math.min(94 - span, Math.max(6, left));
    const right = left + span;
    if (kind === "diagonal") {
      next[zones[0]] = { x: left, y: 10 };
      next[zones[1]] = { x: right, y: 14 };
    } else {
      next[zones[0]] = { x: left, y: 11 };
      next[zones[1]] = { x: right, y: 11 };
    }
    setTacticsPositions(next);
    setHitter((prev) => ({ ...prev, y: -8 }));
  };

  const alignment = useMemo(() => {
    if (!showAlignment && !freeMove) return null;
    if (layoutPhase === "grid" || layoutPhase === "base" || layoutPhase === "attack" || layoutPhase === "block_defense") return null;
    // Serving team may pre-stack freely (no FIVB zone adjacency at serve contact).
    if (layoutPhase === "serve") return null;
    return checkFormationAlignment(resolvedPositions);
  }, [showAlignment, freeMove, layoutPhase, resolvedPositions]);

  const alignUi = useMemo(() => {
    if (layoutPhase === "serve" && (showAlignment || freeMove)) {
      return { tone: "ok", text: "Сервис — свободна подредба (без правило за зони)" };
    }
    return alignment ? alignmentStatusBg(alignment) : null;
  }, [layoutPhase, showAlignment, freeMove, alignment]);

  const faultZones = useMemo(() => {
    const set = new Set();
    if (!alignment?.faults) return set;
    for (const f of alignment.faults) {
      set.add(f.a);
      set.add(f.b);
    }
    return set;
  }, [alignment]);

  const warnZones = useMemo(() => {
    const set = new Set();
    if (!alignment?.warnings) return set;
    for (const w of alignment.warnings) {
      set.add(w.a);
      set.add(w.b);
    }
    return set;
  }, [alignment]);

  const finishSwap = (fromZone, toZone) => {
    if (!fromZone || !toZone || fromZone === toZone) return;
    onSwapZones?.(fromZone, toZone);
  };

  const pctFromEvent = (e) => {
    const el = layerRef.current || planeRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const topPct = ((e.clientY - rect.top) / rect.height) * 100;
    if (!isTactical) return clampCourtPct(x, topPct);
    return { x: Math.min(100, Math.max(0, x)), y: viewToLogicalY(topPct, tacticsMode) };
  };

  /** Pick chip by visual screen position (nearest center). */
  const findZoneAtClient = (clientX, clientY) => {
    let best = null;
    let bestScore = Infinity;
    for (const z of ZONES) {
      const el = chipRefs.current[z];
      if (!el) continue;
      if (!byZone[z] && !editable) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      const pad = 14;
      const inside =
        clientX >= r.left - pad &&
        clientX <= r.right + pad &&
        clientY >= r.top - pad &&
        clientY <= r.bottom + pad;
      const score = inside ? dist * 0.25 : dist;
      if (score < bestScore) {
        bestScore = score;
        best = z;
      }
    }
    if (best == null || bestScore > HIT_RADIUS_PX) return null;
    return best;
  };

  const emitPositions = (zone, xy) => {
    const zNum = Number(zone);
    const cleaned = {};
    for (const [k, v] of Object.entries(positionOverrides || {})) {
      cleaned[Number(k)] = v;
    }
    cleaned[zNum] = clampCourtPct(xy.x, xy.y);
    onPositionsChange?.(cleaned);
  };

  const endFreeDrag = (e) => {
    const zone = dragZoneRef.current ?? startZone.current;
    const didDrag = dragging.current && moved.current && zone != null;
    if (freeMoveRef.current && didDrag) {
      const pct = (e && pctFromEvent(e)) || livePosRef.current;
      if (pct) emitPositions(zone, pct);
    } else if (zone != null && !moved.current) {
      onZoneClick?.(zone);
    }
    clearLongPress();
    dragging.current = false;
    dragZoneRef.current = null;
    startZone.current = null;
    moved.current = false;
    livePosRef.current = null;
    setDragFrom(null);
    setLivePos(null);
    setHoverZone(null);
  };

  const armDrag = (zone, e) => {
    startZone.current = zone;
    dragZoneRef.current = zone;
    moved.current = false;
    dragging.current = false;
    clearLongPress();
    setSelectZone(null);

    const isTouch = e.pointerType === "touch";
    if (freeMove || rearrangeable) {
      if (freeMove) {
        dragging.current = true;
        setDragFrom(zone);
      } else if (isTouch && rearrangeable) {
        longPressTimer.current = setTimeout(() => {
          dragging.current = true;
          dragZoneRef.current = zone;
          setDragFrom(zone);
          if (typeof navigator !== "undefined" && navigator.vibrate) {
            try {
              navigator.vibrate(12);
            } catch {
              /* ignore */
            }
          }
        }, LONG_PRESS_MS);
      }
    }
  };

  useEffect(() => {
    if (!radialOn) return undefined;
    const onMove = (e) => {
      if (!radialGesture.current) return;
      if (radialGesture.current.pointerId != null && e.pointerId !== radialGesture.current.pointerId) return;
      const hit = hitRadialTarget(e.clientX, e.clientY);
      const gesture = radialGesture.current;
      if (hit?.kind === "group" && !gesture.groupPicked) {
        gesture.groupPicked = hit.groupId;
        gesture.gradeArmed = false;
        gesture.sx = e.clientX;
        gesture.sy = e.clientY;
      } else if (gesture.groupPicked && !gesture.gradeArmed && gesture.sx != null) {
        const dist = Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy);
        if (dist > 14) gesture.gradeArmed = true;
      }
      radialHoverRef.current?.(hit);
    };
    const onUp = (e) => {
      if (!radialGesture.current) return;
      if (radialGesture.current.pointerId != null && e.pointerId !== radialGesture.current.pointerId) return;
      finishRadialGesture(e);
    };
    const onCancel = (e) => {
      if (!radialGesture.current) return;
      if (radialGesture.current.pointerId != null && e.pointerId !== radialGesture.current.pointerId) return;
      radialGesture.current = null;
    };
    const onOutside = (e) => {
      if (!radialOpenRef.current) return;
      if (e.target?.closest?.("[data-radial-menu], [data-zone]")) return;
      if (radialGesture.current) return;
      const keepSelection = Boolean(
        e.target?.closest?.(".matchLiveTeamBar, .matchLiveSubOverlay, .matchLiveStatsOverlay, .matchCourtMoveBtn"),
      );
      radialCloseRef.current?.(keepSelection ? { keepSelection: true } : undefined);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, [radialOn]);

  // Window-level drag tracking — reliable on phone + desktop mouse.
  useEffect(() => {
    if (!freeMove || dragFrom == null) return undefined;

    const onMove = (e) => {
      if (startZone.current == null) return;
      moved.current = true;
      if (!dragging.current) {
        dragging.current = true;
        dragZoneRef.current = startZone.current;
      }
      const pct = pctFromEvent(e);
      const z = dragZoneRef.current ?? startZone.current;
      if (pct && z != null) {
        const clamped = clampCourtPct(pct.x, pct.y);
        const next = { zone: Number(z), x: clamped.x, y: clamped.y };
        livePosRef.current = next;
        setLivePos(next);
      }
    };

    const onUp = (e) => {
      endFreeDrag(e);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freeMove, dragFrom]);

  const openRadialFromZone = (zone, e) => {
    const player = byZone[zone];
    if (!player?.athlete_id) return;
    const pos = chipPositions[zone] || resolvedPositions[zone] || { x: 50, y: 50 };
    let x = pos.x;
    let y = pos.y;
    const field = planeRef.current;
    const chip = chipRefs.current[zone];
    if (field && chip && field.clientWidth > 0 && field.clientHeight > 0) {
      const layer = chip.offsetParent;
      const cx = (layer && field.contains(layer) ? layer.offsetLeft : 0) + chip.offsetLeft;
      const cy = (layer && field.contains(layer) ? layer.offsetTop : 0) + chip.offsetTop;
      x = (cx / field.clientWidth) * 100;
      y = (cy / field.clientHeight) * 100;
    }
    radialGesture.current = { zone, pointerId: e.pointerId };
    radialCommitLock.current = false;
    onRadialOpen?.({
      athleteId: player.athlete_id,
      zone: Number(zone),
      x,
      y,
    });
    try {
      layerRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const finishRadialGesture = (e) => {
    const gesture = radialGesture.current;
    radialGesture.current = null;
    if (!gesture) return;
    const hit = e ? hitRadialTarget(e.clientX, e.clientY) : null;
    if (hit?.kind === "action" && hit.action) {
      if (gesture.groupPicked && !gesture.gradeArmed) return;
      radialCommitLock.current = true;
      radialActionRef.current?.(hit.action);
      return;
    }
    if (hit?.kind === "group" && hit.groupId) {
      const group = findStatGroup(hit.groupId);
      if (group && !group.options?.length && group.action) {
        radialCommitLock.current = true;
        radialActionRef.current?.(group.action);
      } else radialGroupRef.current?.(hit.groupId);
    }
  };

  const commitRadialAction = (action) => {
    if (radialCommitLock.current) return;
    radialCommitLock.current = true;
    radialActionRef.current?.(action);
  };

  const onLayerPointerDown = (e) => {
    if (!canInteract || !isTactical) return;
    if (e.button != null && e.button !== 0) return;
    if (e.target?.closest?.("[data-radial-menu]")) return;
    // Chip handlers own freeMove starts; layer only for empty-court pick / rearrange.
    if (freeMove && e.target !== layerRef.current && e.target?.closest?.("[data-zone]")) return;
    e.preventDefault();
    const zone = findZoneAtClient(e.clientX, e.clientY);
    if (radialOn) {
      if (radialOpenRef.current) {
        onRadialClose?.();
        return;
      }
      if (zone == null) return;
      openRadialFromZone(zone, e);
      return;
    }
    if (zone == null) return;
    armDrag(zone, e);
  };

  const onLayerPointerMove = (e) => {
    if (!isTactical) return;
    if (radialOn) {
      if (!radialGesture.current) return;
      radialHoverRef.current?.(hitRadialTarget(e.clientX, e.clientY));
      return;
    }
    if (!rearrangeable && !freeMove) return;
    if (freeMove) return; // window listener owns freeMove
    if (startZone.current == null) return;

    const dist = Math.abs(e.movementX) + Math.abs(e.movementY);
    if (dist > 1) {
      moved.current = true;
      clearLongPress();
      if (!dragging.current && e.pointerType !== "touch") {
        dragging.current = true;
        dragZoneRef.current = startZone.current;
        setDragFrom(startZone.current);
        setSelectZone(null);
      }
    }
    if (!dragging.current) return;

    const pct = pctFromEvent(e);
    if (pct) {
      setHoverZone(nearestZone(pct.x, pct.y, { phase: layoutPhase, rotation }));
    }
  };

  const onLayerPointerUp = (e) => {
    if (!isTactical) return;
    if (radialOn) {
      finishRadialGesture(e);
      return;
    }
    if (freeMove) {
      // Window listener handles freeMove up; ignore duplicate from layer.
      return;
    }

    clearLongPress();
    const from = startZone.current;
    const dragZ = dragZoneRef.current ?? dragFrom;

    if (rearrangeable && dragging.current && dragZ != null && moved.current) {
      const pct = e ? pctFromEvent(e) : null;
      const target = pct
        ? nearestZone(pct.x, pct.y, { phase: layoutPhase, rotation })
        : hoverZone;
      if (target != null && Number(target) !== Number(dragZ)) {
        finishSwap(dragZ, target);
      } else if (from) {
        onZoneClick?.(from);
      }
      dragging.current = false;
      dragZoneRef.current = null;
      setDragFrom(null);
      setHoverZone(null);
      startZone.current = null;
      return;
    }

    dragging.current = false;
    dragZoneRef.current = null;
    setDragFrom(null);
    setLivePos(null);
    setHoverZone(null);

    if (!from) return;

    if (rearrangeable && swapOnClick) {
      if (selectZone == null) {
        setSelectZone(from);
        onZoneClick?.(from);
      } else if (selectZone === from) {
        setSelectZone(null);
      } else {
        finishSwap(selectZone, from);
        setSelectZone(null);
      }
      startZone.current = null;
      return;
    }

    onZoneClick?.(from);
    setSelectZone(null);
    startZone.current = null;
  };

  const onLayerPointerCancel = () => {
    if (radialOn) {
      radialGesture.current = null;
      return;
    }
    if (freeMove) {
      endFreeDrag(null);
      return;
    }
    clearLongPress();
    dragging.current = false;
    dragZoneRef.current = null;
    setDragFrom(null);
    setLivePos(null);
    setHoverZone(null);
    startZone.current = null;
  };

  // Chip handlers for freeMove / grid
  const onPointerDown = (zone, e) => {
    if (!canInteract) return;
    if (isTactical && !freeMove) return;
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    armDrag(zone, e);
  };

  const onPointerMove = (zone, e) => {
    if (isTactical && freeMove) return; // window listener
    if (isTactical && !freeMove) return;
    onLayerPointerMove(e);
    if (!dragging.current || freeMove) return;
    const pct = pctFromEvent(e);
    if (!pct) setHoverZone(zone);
  };

  const onPointerUp = (zone, e) => {
    if (isTactical && freeMove) return; // window listener
    if (isTactical && !freeMove) return;
    onLayerPointerUp(e);
  };

  const highlightZone = activeZone ?? selectZone;
  const onCourtIds = new Set(Object.values(byZone).map((p) => Number(p.athlete_id)));
  const showLiberoBench = libero && !onCourtIds.has(Number(libero.athlete_id));

  const faultLines = alignment?.faults || [];
  const warnLines = alignment?.legal ? alignment.warnings || [] : [];

  const zonesPaintOrder = useMemo(() => {
    return [...ZONES].sort((a, b) => {
      const ya = chipPositions[a]?.y ?? 50;
      const yb = chipPositions[b]?.y ?? 50;
      return ya - yb;
    });
  }, [chipPositions]);

  const renderSlot = (zone) => {
    const player = byZone[zone];
    const isActive = Number(highlightZone) === zone;
    const isDrag = Number(dragFrom) === zone;
    const isHover = !freeMove && dragging.current && Number(hoverZone) === zone && Number(dragFrom) !== zone;
    const isServe = showServe && zone === 1;
    const isFault = faultZones.has(zone);
    const isWarn = !isFault && warnZones.has(zone);
    const color = player ? positionColor(player.position) : undefined;
    const front = player?.role ? isFrontRole(player.role, rotation) : [2, 3, 4].includes(Number(zone));
    const shape = player?.role
      ? roleChipShape(player.role, rotation)
      : player?.position
        ? positionChipShape(player.position)
        : "circle";
    const shapeClass =
      shape === "triangle"
        ? " matchChipCircle--tri"
        : shape === "square"
          ? " matchChipCircle--sq"
          : shape === "star"
            ? " matchChipCircle--star"
            : "";
    const label =
      player?.role && layoutPhase !== "grid"
        ? roleChipLabel(player.role)
        : player
          ? positionShort(player.position)
          : null;
    const pos = chipPositions[zone] || { x: 50, y: 50 };
    const viewY = isTactical ? logicalToViewY(pos.y, tacticsMode) : pos.y;
    const stackZ = isDrag ? 40 : isActive ? 30 : 10 + Math.round(Number(pos.y) || 50);
    const edgeRight = isTactical && Number(pos.x) >= 72;
    const tacticBlockers = tacticsMode ? pickBlockers(courtPlayers) : [];
    const closeBlock = tacticBlockers.length === 2 && tacticBlockers[1].x - tacticBlockers[0].x < 10;
    const blockSide = closeBlock && tacticBlockers[0].zone === zone ? " matchChipSlot--blockLeft" : closeBlock && tacticBlockers[1].zone === zone ? " matchChipSlot--blockRight" : "";

    const style = isTactical
      ? {
          left: `${pos.x}%`,
          top: `${viewY}%`,
          zIndex: stackZ,
          transition:
            freeMove || isDrag || menuOpen
              ? "none"
              : "left 350ms cubic-bezier(0.22, 1, 0.36, 1), top 350ms cubic-bezier(0.22, 1, 0.36, 1)",
        }
      : { touchAction: rearrangeable ? "none" : undefined };

    const Tag = isTactical ? "div" : "button";
    const interactiveProps = isTactical
      ? {
          ref: (el) => {
            chipRefs.current[zone] = el;
          },
          role: canInteract ? "button" : undefined,
          tabIndex: canInteract ? 0 : undefined,
          ...(freeMove || (tacticsMode && tacticsTool === "move")
            ? {
                onPointerDown: (e) => {
                  if (tacticsMode) {
                    e.preventDefault();
                    e.stopPropagation();
                    tacticsDragRef.current = zone;
                    return;
                  }
                  onPointerDown(zone, e);
                },
                onPointerMove: (e) => onPointerMove(zone, e),
                onPointerUp: (e) => onPointerUp(zone, e),
                onPointerCancel: onLayerPointerCancel,
              }
            : {}),
        }
      : {
          type: "button",
          disabled: !canInteract,
          onPointerDown: (e) => onPointerDown(zone, e),
          onPointerMove: (e) => onPointerMove(zone, e),
          onPointerUp: (e) => onPointerUp(zone, e),
          onPointerCancel: onLayerPointerCancel,
        };

    return (
      <Tag
        key={zone}
        className={`matchChipSlot${isTactical ? " matchChipSlot--abs" : ""}${isActive ? " matchChipSlot--active" : ""}${
          player ? " matchChipSlot--filled" : ""
        }${isServe ? " matchChipSlot--serve" : ""}${isDrag ? " matchChipSlot--drag" : ""}${
          isHover ? " matchChipSlot--drop" : ""
        }${front && player ? " matchChipSlot--front" : ""}${!front && player ? " matchChipSlot--back" : ""}${
          edgeRight ? " matchChipSlot--edgeRight" : ""
        }${blockSide}${
          isFault ? " matchChipSlot--fault" : ""
        }${isWarn ? " matchChipSlot--tight" : ""}${
          radialOn && radial && Number(radial.zone) !== zone ? " matchChipSlot--dim" : ""
        }`}
        data-zone={zone}
        style={style}
        {...interactiveProps}
      >
        <span className="matchChipZoneBadge">{zone}</span>
        {player ? (
          <span className="matchChipStack">
            <span className="matchChipAvatar">
              {isActive ? <span className="matchChipSelectRing" aria-hidden /> : null}
              <span
                className={`matchChipCircle${shapeClass}`}
                style={{ background: color }}
                title={`${label || ""} · ${player.athlete_name || ""}`}
              >
                {label}
              </span>
            </span>
            <span className="matchChipTag">
              {player.jersey_number} {shortPlayerName(player.athlete_name)}
            </span>
            {formByAthlete?.[player.athlete_id] ? (
              <span className={`matchChipForm matchChipForm--${formByAthlete[player.athlete_id].tone}`}>
                {formByAthlete[player.athlete_id].text}
              </span>
            ) : null}
            {settingZone != null && Number(settingZone) === Number(zone) ? (
              <span
                className="matchChipSetMark"
                title="Вдига"
                style={{
                  marginTop: 2,
                  padding: "1px 5px",
                  borderRadius: 999,
                  background: "#f8fafc",
                  color: "#0f172a",
                  fontSize: 9,
                  fontWeight: 800,
                  lineHeight: 1.2,
                }}
              >
                Вдига
              </span>
            ) : null}
          </span>
        ) : (
          <span className={`matchChipEmpty${isActive ? " matchChipEmpty--active" : ""}`}>
            {isActive ? <span className="matchChipSelectRing" aria-hidden /> : null}
            {editable ? "+" : "—"}
          </span>
        )}
        {isServe && player ? <span className="matchChipBall" aria-hidden title="Сервис" /> : null}
      </Tag>
    );
  };

  return (
    <div
      className={`matchCourtBoard${isPro ? " matchCourtBoard--pro" : ""}${
        isTactical ? " matchCourtBoard--tactical" : ""
      }${tacticsMode ? " matchCourtBoard--tactics courtTacticsFocus" : ""} matchCourtBoard--${size}`}
    >
      {(title || subtitle) && isPro ? (
        <div className="matchCourtBoardHead">
          {title ? <div className="matchCourtBoardTitle">{title}</div> : null}
          {subtitle ? <div className="matchCourtBoardSub">{subtitle}</div> : null}
          {courtHeadExtra}
        </div>
      ) : null}

      {freeMove ? (
        <p className="matchCourtHint">
          {layoutPhase === "serve"
            ? "Влачи свободно · сервиращият остава на начален удар"
            : "Влачи за позиция · зоните трябва да са легални при контакт"}
        </p>
      ) : rearrangeable ? (
        <p className="matchCourtHint">
          {swapOnClick
            ? "Кликни двама за размяна · на таблет задръж и влачи"
            : "Влачи за размяна · на таблет задръж и влачи"}
        </p>
      ) : null}

      <div className={`matchCourtStage${isTactical ? " matchCourtStage--perspective" : ""}`}>
        <div className={`matchCourtPlane${isTactical ? " matchCourtPlane--3d" : ""}`}>
          <div className={`matchCourtNetComplex${isTactical ? " matchCourtNetComplex--infield" : ""}`} aria-hidden>
            <span className="matchCourtNetPost matchCourtNetPost--l" />
            <span className="matchCourtNetMesh" />
            <span className="matchCourtNetPost matchCourtNetPost--r" />
            <span className="matchCourtNetBall" />
          </div>

          <div
            ref={planeRef}
            className={`matchCourtField${isTactical ? " matchCourtField--tactical" : ""}${
              radialOn && radial ? " matchCourtField--menuOpen" : ""
            }`}
          >
            <div className="matchCourtGridlines" aria-hidden />
            {isTactical ? <div className="matchCourtOppZone" aria-hidden /> : null}
            {isTactical ? <div className="matchCourtNetLine" aria-hidden /> : null}
            <div className="matchCourtAttackLine" aria-hidden />
            {isTactical ? <div className="matchCourtAttackLine matchCourtAttackLine--ours" aria-hidden /> : null}
            <div className="matchCourtWatermark" aria-hidden>
              <span>VOLLEY COACH</span>
              <span>
                R{rotation} · {(layoutPhase || "base").toUpperCase()}
              </span>
            </div>

            {isTactical && (faultLines.length > 0 || warnLines.length > 0) ? (
              <svg className="matchCourtAlignSvg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                {faultLines.map((f) => {
                  const a = resolvedPositions[f.a];
                  const b = resolvedPositions[f.b];
                  if (!a || !b) return null;
                  return (
                    <line
                      key={`f-${f.a}-${f.b}`}
                      x1={a.x}
                      y1={logicalToViewY(a.y, tacticsMode)}
                      x2={b.x}
                      y2={logicalToViewY(b.y, tacticsMode)}
                      className="matchCourtAlignLine matchCourtAlignLine--fault"
                    />
                  );
                })}
                {warnLines.map((f) => {
                  const a = resolvedPositions[f.a];
                  const b = resolvedPositions[f.b];
                  if (!a || !b) return null;
                  return (
                    <line
                      key={`w-${f.a}-${f.b}`}
                      x1={a.x}
                      y1={logicalToViewY(a.y, tacticsMode)}
                      x2={b.x}
                      y2={logicalToViewY(b.y, tacticsMode)}
                      className="matchCourtAlignLine matchCourtAlignLine--warn"
                    />
                  );
                })}
              </svg>
            ) : null}

            {isTactical ? (
              <div
                ref={layerRef}
                className={`matchCourtAbsLayer${canInteract ? " matchCourtAbsLayer--pick" : ""}`}
                onPointerDown={onLayerPointerDown}
                onPointerMove={onLayerPointerMove}
                onPointerUp={onLayerPointerUp}
                onPointerCancel={onLayerPointerCancel}
              >
                {zonesPaintOrder.map((z) => renderSlot(z))}
                {tacticsMode ? (
                  <CourtTacticsOverlay
                    hitter={hitter}
                    onHitterChange={setHitter}
                    players={courtPlayers}
                    shadowOn={shadowOn}
                    arrowsOn={arrowsOn}
                    tool={tacticsTool}
                    drawings={drawings}
                    onDrawingsChange={setDrawings}
                    resetKey={tacticsReset}
                  />
                ) : null}
              </div>
            ) : (
              <>
                <div className="matchCourtRow matchCourtRow--front">{[4, 3, 2].map((z) => renderSlot(z))}</div>
                <div className="matchCourtRow matchCourtRow--back">{[5, 6, 1].map((z) => renderSlot(z))}</div>
              </>
            )}
            {radialOn && radial ? (
              <RadialStatMenu
                x={radial.x}
                y={radial.y}
                phase={phase}
                zone={radial.zone}
                role={
                  isLiberoPlayer(byZone[radial.zone])
                    ? "L"
                    : byZone[radial.zone]?.role || byZone[radial.zone]?.position || null
                }
                activeGroup={radial.activeGroup}
                courtRef={planeRef}
                hoverAction={hoverAction}
                onGroup={onRadialGroup}
                onAction={commitRadialAction}
                onBack={onRadialBack}
              />
            ) : null}
          </div>
        </div>
      </div>

      {tacticsMode ? (
        <div className="courtTacticsBar" role="toolbar" aria-label="Блок и защита">
          <button type="button" className={`courtTacticsBarBtn--lg${shadowOn ? " is-on" : ""}`} aria-pressed={shadowOn} onClick={() => setShadowOn((on) => !on)}>
            Блок-сянка
          </button>
          <button type="button" className={`courtTacticsBarBtn--lg${arrowsOn ? " is-on" : ""}`} aria-pressed={arrowsOn} onClick={() => setArrowsOn((on) => !on)}>
            Стрелки защита
          </button>
          {[
            ["move", "Мести"],
            ["pencil", "Молив"],
            ["arrow", "Стрелка"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${id === "move" ? "" : "courtTacticsBarBtn--lg "}${tacticsTool === id ? "is-on" : ""}`.trim()}
              aria-pressed={tacticsTool === id}
              onClick={() => setTacticsTool(id)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="courtTacticsBarBtn--lg"
            onClick={() => {
              setDrawings([]);
              setHitter({ x: 62, y: -8 });
              setTacticsPositions(resolvedPositions);
              setTacticsReset((n) => n + 1);
            }}
          >
            Изчисти
          </button>
          <button type="button" onClick={() => applyBlockPreset("line")}>
            Линия
          </button>
          <button type="button" onClick={() => applyBlockPreset("diagonal")}>
            Диагонал
          </button>
          <button type="button" onClick={() => applyBlockPreset("seam")}>
            Процеп
          </button>
          <button type="button" onClick={() => onTacticsClose?.()}>
            Затвори
          </button>
        </div>
      ) : null}

      {alignUi ? (
        <div className={`matchCourtAlignStatus matchCourtAlignStatus--${alignUi.tone}`} role="status">
          {alignUi.text}
        </div>
      ) : null}

      {showLiberoBench || editable ? (
        <div className="matchLiberoRow">
          <span className="matchChipCircle matchChipCircle--sm" style={{ background: positionColor("L") }}>
            Л
          </span>
          {libero && showLiberoBench ? (
            <span className="matchLiberoText">
              {libero.jersey_number} {shortPlayerName(libero.athlete_name) || libero.athlete_name}
            </span>
          ) : editable && !libero ? (
            <span className="matchLiberoText matchLiberoText--muted">без либеро</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
