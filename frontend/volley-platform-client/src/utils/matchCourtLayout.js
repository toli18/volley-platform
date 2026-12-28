/**
 * Координати 5-1 — фази Base / Serve / Serve-Receive.
 * x/y % · мрежа горе · attack line ≈ 38
 *
 * Роли: A=S, O=OP, P1=OH1, P2=OH2, C1=MB2, C2=MB1, L
 */

export const BASE_ZONE_XY = {
  4: { x: 18, y: 16 },
  3: { x: 50, y: 14 },
  2: { x: 82, y: 16 },
  5: { x: 18, y: 36 },
  6: { x: 50, y: 34 },
  1: { x: 82, y: 54 },
};

/** Front-line chips stay below the court subtitle and zone badges. */
export const FRONT_LINE_MIN_Y = 14;

const SERVE_SERVER_XY = { x: 86, y: 84 };
/** Back-row setter / opposite on serve stands inside zone 1, clear of the server. */
const SERVE_ZONE1_STACK_XY = { x: 74, y: 52 };

export const GRID_ZONE_XY = { ...BASE_ZONE_XY };

export const ROLE_LABEL_BG = {
  A: "Р",
  O: "Д",
  P1: "П1",
  P2: "П2",
  C1: "Ц2",
  C2: "Ц1",
  S1: "Р1",
  S2: "Р2",
  S3: "Р3",
  L: "Л",
};

/** PDF / EN етикети */
export const ROLE_LABEL_PDF = {
  A: "S",
  O: "OP",
  P1: "OH1",
  P2: "OH2",
  C1: "MB2",
  C2: "MB1",
  S1: "S1",
  S2: "S2",
  S3: "S3",
  L: "L",
};

/** Легална предна линия (триъгълник). */
export const FRONT_ROLES_BY_ROT = {
  1: ["O", "C1", "P1"],
  2: ["P2", "O", "C1"],
  3: ["C2", "P2", "O"],
  4: ["A", "C2", "P2"],
  5: ["P1", "A", "C2"],
  6: ["C1", "P1", "A"],
};

function clampRot(rotation) {
  const r = Number(rotation) || 1;
  if (r < 1) return 1;
  if (r > 6) return ((r - 1) % 6) + 1;
  return r;
}

export function isFrontRole(role, rotation = 1) {
  const key = String(role || "").toUpperCase();
  if (!key || key === "L") return false;
  return (FRONT_ROLES_BY_ROT[clampRot(rotation)] || []).includes(key);
}

export function roleChipLabel(role) {
  const key = String(role || "").toUpperCase();
  return ROLE_LABEL_BG[key] || ROLE_LABEL_PDF[key] || key || "";
}

/** circle | triangle | square | star — по позиция, не по предна/задна линия */
export function roleChipShape(role, _rotation = 1) {
  const key = String(role || "").toUpperCase();
  if (key === "L") return "star";
  if (key === "C1" || key === "C2") return "square"; // център
  if (key === "P1" || key === "P2") return "triangle"; // посрещач
  if (key === "A" || key === "O" || key === "S1" || key === "S2" || key === "S3") return "circle";
  return "circle";
}

/** Fallback когато няма роля — по код на позиция */
export function positionChipShape(position) {
  const key = String(position || "").toUpperCase();
  if (key === "L") return "star";
  if (key === "MB") return "square";
  if (key === "OH") return "triangle";
  if (key === "S" || key === "OPP") return "circle";
  return "circle";
}

/**
 * SERVE — предварителни атакуващи места (не FIVB стекове).
 * Посрещач: предна → з4, задна → з6
 * Диагонал / разпределител: предна → з2, задна → з1
 * Център: предна → з3, задна → з5 · Либеро → з5
 * Сервиращият (офисегашна зона 1) остава на начален удар.
 */
function serveAttackTargetZone(role, rotation, officialZone) {
  const key = String(role || "").toUpperCase();
  if (!key) return officialZone;
  if (Number(officialZone) === 1) return 1; // сервиращ
  const front = isFrontRole(key, rotation);
  if (key === "P1" || key === "P2") return front ? 4 : 6;
  if (key === "O" || key === "A" || key === "S1" || key === "S2" || key === "S3") {
    return front ? 2 : 1;
  }
  if (key === "C1" || key === "C2") return front ? 3 : 5;
  if (key === "L") return 5;
  return officialZone;
}

function buildServeAttackXy(zoneRoleByRot) {
  const out = {};
  for (const [rotStr, zones] of Object.entries(zoneRoleByRot)) {
    const rot = Number(rotStr);
    const row = {};
    for (const [zoneStr, role] of Object.entries(zones)) {
      const officialZone = Number(zoneStr);
      const target = serveAttackTargetZone(role, rot, officialZone);
      // Server stands on the service line. A back-row setter or opposite
      // who attacks from zone 1 stays inside the court, apart from the server.
      if (officialZone === 1) {
        row[role] = { ...SERVE_SERVER_XY };
      } else if (target === 1) {
        row[role] = { ...SERVE_ZONE1_STACK_XY };
      } else {
        row[role] = { ...(BASE_ZONE_XY[target] || BASE_ZONE_XY[officialZone]) };
      }
    }
    row.L = { ...(BASE_ZONE_XY[5] || { x: 18, y: 62 }) };
    out[rot] = row;
  }
  return out;
}

const ZONE_ROLE_BASE = {
  1: { 4: "O", 3: "C1", 2: "P1", 5: "P2", 6: "C2", 1: "A" },
  2: { 4: "P2", 3: "O", 2: "C1", 5: "C2", 6: "A", 1: "P1" },
  3: { 4: "C2", 3: "P2", 2: "O", 5: "A", 6: "P1", 1: "C1" },
  4: { 4: "A", 3: "C2", 2: "P2", 5: "P1", 6: "C1", 1: "O" },
  5: { 4: "P1", 3: "A", 2: "C2", 5: "C1", 6: "O", 1: "P2" },
  6: { 4: "C1", 3: "P1", 2: "A", 5: "O", 6: "P2", 1: "C2" },
};

const SERVE_ROLE_XY = buildServeAttackXy(ZONE_ROLE_BASE);

/**
 * RECEIVE — PDF «Serve Receive»
 * Посрещачи в линия; S скрит зад OH; OP/MB на мрежата.
 */
const RECEIVE_ROLE_XY = {
  1: {
    O: { x: 22, y: 20 },
    C1: { x: 50, y: 18 },
    P1: { x: 72, y: 54 },
    A: { x: 84, y: 72 },
    P2: { x: 22, y: 54 },
    C2: { x: 50, y: 58 },
    L: { x: 50, y: 58 },
  },
  2: {
    P2: { x: 22, y: 48 },
    O: { x: 78, y: 16 },
    C1: { x: 86, y: 36 },
    A: { x: 58, y: 32 },
    C2: { x: 50, y: 58 },
    L: { x: 50, y: 58 },
    P1: { x: 78, y: 58 },
  },
  3: {
    C2: { x: 20, y: 20 },
    L: { x: 46, y: 72 },
    P2: { x: 28, y: 52 },
    O: { x: 82, y: 18 },
    A: { x: 40, y: 36 },
    P1: { x: 62, y: 54 },
    C1: { x: 82, y: 72 },
  },
  4: {
    A: { x: 14, y: 18 },
    C2: { x: 32, y: 34 },
    L: { x: 46, y: 72 },
    P2: { x: 62, y: 54 },
    P1: { x: 24, y: 50 },
    C1: { x: 52, y: 38 },
    O: { x: 86, y: 78 },
  },
  5: {
    P1: { x: 20, y: 48 },
    A: { x: 62, y: 16 },
    C2: { x: 78, y: 22 },
    L: { x: 42, y: 68 },
    C1: { x: 50, y: 48 },
    O: { x: 66, y: 86 },
    P2: { x: 76, y: 54 },
  },
  6: {
    C1: { x: 20, y: 18 },
    P1: { x: 26, y: 52 },
    A: { x: 68, y: 14 },
    O: { x: 34, y: 80 },
    P2: { x: 50, y: 56 },
    C2: { x: 76, y: 56 },
    L: { x: 76, y: 56 },
  },
};

/** База: роля в центъра на легалната зона. */
function buildBaseRoleXy(zoneRoleByRot) {
  const out = {};
  for (const [rot, zones] of Object.entries(zoneRoleByRot)) {
    const row = {};
    for (const [zone, role] of Object.entries(zones)) {
      const xy = BASE_ZONE_XY[Number(zone)] || { x: 50, y: 50 };
      row[role] = { ...xy };
      // L заема мястото на C в задна зона при визуализация
      if (role === "C2" || role === "C1") {
        if ([1, 5, 6].includes(Number(zone))) row.L = { ...xy };
      }
    }
    out[rot] = row;
  }
  return out;
}

const BASE_ROLE_XY = buildBaseRoleXy(ZONE_ROLE_BASE);

const PHASE_ROLE_TABLE = {
  base: BASE_ROLE_XY,
  serve: SERVE_ROLE_XY,
  receive: RECEIVE_ROLE_XY,
};

/** Разпределителят влиза между зони 2 и 3, за да вдига. */
export const SETTER_ATTACK_XY = { x: 64, y: 24 };

const ATTACK_ZONE_XY = {
  4: { x: 18, y: 16 },
  3: { x: 42, y: 16 },
  2: { x: 84, y: 16 },
  5: { x: 18, y: 48 },
  6: { x: 42, y: 54 },
  1: { x: 84, y: 58 },
};

const BLOCK_ZONE_XY = {
  4: { x: 18, y: 16 },
  3: { x: 40, y: 16 },
  2: { x: 80, y: 16 },
  5: { x: 18, y: 50 },
  6: { x: 40, y: 56 },
  1: { x: 84, y: 62 },
};

const SETTER_COVER_XY = { x: 62, y: 18 };
const CHIP_GAP = 14.4;
const MICRO_MIN_Y = 16;

function roleOnCourt(slots, role) {
  const want = String(role || "").toUpperCase();
  return (slots || []).find((slot) => String(slot?.role || "").toUpperCase() === want) || null;
}

function attackZoneForRole(role, rotation, { r1Mode = "standard", weServe = false } = {}) {
  const key = String(role || "").toUpperCase();
  const rot = clampRot(rotation);
  const front = isFrontRole(key, rot);
  if (!key || key === "A") return null;
  if (rot === 1 && !weServe) {
    if (key === "C1") return 3;
    if (key === "C2" || key === "L") return 5;
    if (key === "P2") return 6;
    if (r1Mode === "oh_from_5") {
      if (key === "P1") return 4;
      if (key === "O") return 2;
    } else {
      if (key === "O") return 4;
      if (key === "P1") return 2;
    }
  }
  if (key === "P1" || key === "P2") return front ? 4 : 6;
  if (key === "C1" || key === "C2" || key === "L") return front ? 3 : 5;
  if (key === "O") return front ? 2 : 1;
  return null;
}

function separateCourtPoints(points) {
  const keys = Object.keys(points);
  for (let iter = 0; iter < 10; iter += 1) {
    for (let i = 0; i < keys.length; i += 1) {
      for (let j = i + 1; j < keys.length; j += 1) {
        const a = points[keys[i]];
        const b = points[keys[j]];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= 14) continue;
        if (dist < 0.01) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const push = (CHIP_GAP - dist) / 2;
        a.x -= (dx / dist) * push;
        a.y -= (dy / dist) * push;
        b.x += (dx / dist) * push;
        b.y += (dy / dist) * push;
      }
    }
    for (const key of keys) {
      points[key].x = Math.min(90, Math.max(10, points[key].x));
      points[key].y = Math.min(90, Math.max(MICRO_MIN_Y, points[key].y));
    }
  }
  return points;
}

function emergencySetterRole(slots, rotation) {
  if (roleOnCourt(slots, "L")) return "L";
  const backOh = ["P1", "P2"].find((role) => roleOnCourt(slots, role) && !isFrontRole(role, rotation));
  return backOh || null;
}

/**
 * 5-1 rally micro-phases. slots are the live court rows with zone + role.
 * Returns zone -> {x,y}.
 */
export function rallyZonePositions({
  slots = [],
  phase = "attack",
  rotation = 1,
  setterDug = false,
  r1Mode = "standard",
  weServe = false,
} = {}) {
  const rot = clampRot(rotation);
  const byRole = {};
  for (const slot of slots) {
    const role = String(slot?.role || "").toUpperCase();
    if (role) byRole[role] = slot;
  }
  const roles = Object.keys(byRole);
  const attackPoints = {};
  const setterFront = isFrontRole("A", rot);
  const reserveRole = setterDug ? emergencySetterRole(slots, rot) : null;

  for (const role of roles) {
    if (role === "A") continue;
    if (reserveRole && role === reserveRole) {
      attackPoints[role] = { ...SETTER_ATTACK_XY };
      continue;
    }
    const zone = attackZoneForRole(role, rot, { r1Mode, weServe });
    attackPoints[role] = { ...(ATTACK_ZONE_XY[zone] || BASE_ZONE_XY[Number(byRole[role].zone)] || { x: 50, y: 50 }) };
  }
  if (byRole.A) {
    if (!setterDug) attackPoints.A = { ...SETTER_ATTACK_XY };
    else if (setterFront) attackPoints.A = { ...SETTER_COVER_XY };
    else attackPoints.A = { ...BLOCK_ZONE_XY[1] };
  }

  const points = {};
  if (phase === "block_defense") {
    for (const role of roles) {
      if (role === "A") {
        points.A = setterFront ? { ...SETTER_COVER_XY } : { ...BLOCK_ZONE_XY[1] };
        continue;
      }
      const zone = attackZoneForRole(role, rot, { r1Mode, weServe });
      points[role] = { ...(BLOCK_ZONE_XY[zone] || attackPoints[role] || { x: 50, y: 50 }) };
    }
  } else {
    Object.assign(points, attackPoints);
  }

  separateCourtPoints(points);
  const out = {};
  for (const slot of slots) {
    const role = String(slot?.role || "").toUpperCase();
    if (role && points[role]) out[slot.zone] = { ...points[role] };
  }
  return out;
}

export function rallySetterZone({ slots = [], setterDug = false, rotation = 1 } = {}) {
  if (!setterDug) return null;
  const role = emergencySetterRole(slots, rotation);
  const slot = role ? roleOnCourt(slots, role) : null;
  return slot ? Number(slot.zone) : null;
}

/** Зона → роля (огледало на backend formation). */
const FORMATION_ZONE_ROLE = {
  base: ZONE_ROLE_BASE,
  serve: ZONE_ROLE_BASE,
  receive: ZONE_ROLE_BASE,
};

export function playerCourtPosition({
  role,
  zone,
  phase = "grid",
  rotation = 1,
  system = "5-1",
  setterDug = false,
  r1Mode = "standard",
  weServe = false,
  slots = null,
}) {
  const sys = String(system || "5-1");
  if (sys === "5-1" && (phase === "attack" || phase === "block_defense") && Array.isArray(slots)) {
    const placed = rallyZonePositions({ slots, phase, rotation, setterDug, r1Mode, weServe });
    if (placed[zone]) return { ...placed[zone] };
  }
  // Custom role XY stacks are authored for 5-1; other systems use legal zone centers.
  if (sys !== "5-1" || phase === "grid" || !PHASE_ROLE_TABLE[phase]) {
    return { ...(BASE_ZONE_XY[Number(zone)] || GRID_ZONE_XY[Number(zone)] || { x: 50, y: 50 }) };
  }
  const rot = clampRot(rotation);
  const table = PHASE_ROLE_TABLE[phase][rot] || PHASE_ROLE_TABLE[phase][1];
  const key = String(role || "").toUpperCase();
  if (key && table[key]) return liftFrontLine({ ...table[key] }, key, rot);
  if (key === "L" && table.C2) return { ...table.C2 };
  return zonePosition({ zone, phase, rotation: rot, system: sys });
}

function liftFrontLine(xy, role, rotation) {
  if (!xy || !isFrontRole(role, rotation)) return xy;
  if (Number(xy.y) >= FRONT_LINE_MIN_Y) return xy;
  return { ...xy, y: FRONT_LINE_MIN_Y };
}

export function zonePosition({ zone, phase = "grid", rotation = 1, system = "5-1" }) {
  const z = Number(zone);
  const sys = String(system || "5-1");
  if (sys !== "5-1" || phase === "grid" || !PHASE_ROLE_TABLE[phase]) {
    return { ...(BASE_ZONE_XY[z] || { x: 50, y: 50 }) };
  }
  const rot = clampRot(rotation);
  const role = FORMATION_ZONE_ROLE[phase]?.[rot]?.[z];
  const table = PHASE_ROLE_TABLE[phase][rot] || PHASE_ROLE_TABLE[phase][1];
  if (role && table[role]) return { ...table[role] };
  return { ...(BASE_ZONE_XY[z] || { x: 50, y: 50 }) };
}

export function allZonePositions({ phase = "grid", rotation = 1 }) {
  const out = {};
  for (const z of [1, 2, 3, 4, 5, 6]) {
    out[z] = zonePosition({ zone: z, phase, rotation });
  }
  return out;
}

export function nearestZone(xPct, yPct, { phase = "grid", rotation = 1 } = {}) {
  const positions = allZonePositions({ phase, rotation });
  let best = 1;
  let bestDist = Infinity;
  for (const [z, p] of Object.entries(positions)) {
    const d = (p.x - xPct) ** 2 + (p.y - yPct) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = Number(z);
    }
  }
  return best;
}
