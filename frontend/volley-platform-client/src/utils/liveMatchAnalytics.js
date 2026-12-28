/** Live аналитика само от събитията на текущия гейм. Не пипа action имената. */

import { MATCH_ACTION_LABEL, SCORE_ACTIONS } from "./matchStatActions";
import { shortPlayerName } from "./matchPositions";

const ATTACK_ACTIONS = new Set(["kill", "attack_zero", "attack_error"]);
const PASS_ACTIONS = new Set(["pass_3", "pass_2", "pass_1", "pass_error"]);
const POSITIVE_PASS = new Set(["pass_3", "pass_2"]);
const OUR_ERRORS = new Set([
  "attack_error",
  "error",
  "pass_error",
  "block_error",
  "set_error",
  "indiv_error",
  "team_error",
]);
const US_POINTS = new Set(["kill", "ace", "block", "our_point", "opp_error"]);
const OPP_POINTS = new Set([
  "attack_error",
  "error",
  "pass_error",
  "opp_point",
  "team_error",
  "indiv_error",
  "block_error",
  "set_error",
]);

export function activeSetEvents(events = []) {
  return (events || [])
    .filter((ev) => ev && (ev.undone == null || Number(ev.undone) === 0))
    .slice()
    .sort((a, b) => Number(a.id) - Number(b.id));
}

function pct(part, total) {
  if (!total) return null;
  return Math.round((part / total) * 100);
}

function ratio(part, total) {
  return {
    won: part,
    total,
    pct: pct(part, total),
    label: total ? `${pct(part, total)}%` : "—",
    frac: `${part}/${total}`,
  };
}

function pointSide(ev) {
  if (ev?.scored_for === "us" || ev?.scored_for === "opp") return ev.scored_for;
  if (US_POINTS.has(ev?.action)) return "us";
  if (OPP_POINTS.has(ev?.action)) return "opp";
  if (SCORE_ACTIONS.has(ev?.action) && ev?.scored_for) return ev.scored_for;
  return null;
}

function emptyPlayer(seed = {}) {
  return {
    athlete_id: Number(seed.athlete_id) || 0,
    jersey_number: seed.jersey_number ?? "",
    athlete_name: seed.athlete_name || "",
    role: seed.role || seed.position || "",
    actions: 0,
    kills: 0,
    attacks: 0,
    passPos: 0,
    passes: 0,
    serveAces: 0,
    serves: 0,
    blocks: 0,
    points: 0,
    errors: 0,
  };
}

export function buildLiveAnalytics({ events = [], court = [], libero = null, rotation = 1 } = {}) {
  const rows = activeSetEvents(events);
  const players = new Map();

  const ensure = (id, seed = {}) => {
    const key = Number(id);
    if (!key) return null;
    if (!players.has(key)) players.set(key, emptyPlayer({ ...seed, athlete_id: key }));
    const row = players.get(key);
    if (seed.athlete_name) row.athlete_name = seed.athlete_name;
    if (seed.jersey_number != null) row.jersey_number = seed.jersey_number;
    if (seed.role || seed.position) row.role = seed.role || seed.position;
    return row;
  };

  for (const player of court || []) ensure(player.athlete_id, player);
  if (libero?.athlete_id) ensure(libero.athlete_id, libero);

  let kills = 0;
  let attacks = 0;
  let passPos = 0;
  let passes = 0;
  let errors = 0;
  let sideWon = 0;
  let sideTotal = 0;
  const byRotation = Array.from({ length: 6 }, (_, i) => ({ rotation: i + 1, won: 0, total: 0 }));

  for (const ev of rows) {
    const action = ev.action;
    if (ATTACK_ACTIONS.has(action)) attacks += 1;
    if (action === "kill") kills += 1;
    if (PASS_ACTIONS.has(action)) passes += 1;
    if (POSITIVE_PASS.has(action)) passPos += 1;
    if (OUR_ERRORS.has(action)) errors += 1;

    const side = pointSide(ev);
    if (side && ev.we_serve === false) {
      sideTotal += 1;
      const rot = Math.min(6, Math.max(1, Number(ev.rotation) || 1));
      byRotation[rot - 1].total += 1;
      if (side === "us") {
        sideWon += 1;
        byRotation[rot - 1].won += 1;
      }
    }

    const player = ensure(ev.athlete_id, { athlete_name: ev.athlete_name });
    if (!player) continue;
    player.actions += 1;
    if (ATTACK_ACTIONS.has(action)) player.attacks += 1;
    if (action === "kill") {
      player.kills += 1;
      player.points += 1;
    }
    if (PASS_ACTIONS.has(action)) player.passes += 1;
    if (POSITIVE_PASS.has(action)) player.passPos += 1;
    if (action === "ace" || action === "serve_in" || action === "error") player.serves += 1;
    if (action === "ace") {
      player.serveAces += 1;
      player.points += 1;
    }
    if (action === "block" || action === "block_touch") player.blocks += 1;
    if (action === "block") player.points += 1;
    if (OUR_ERRORS.has(action)) player.errors += 1;
  }

  const formByAthlete = {};
  for (const player of players.values()) {
    if (!player.actions) continue;
    const liberoRole = String(player.role || "").toUpperCase() === "L" || String(player.role || "").toUpperCase() === "Л";
    let value = null;
    let kind = "attack";
    if (liberoRole) {
      if (!player.passes) continue;
      value = pct(player.passPos, player.passes);
      kind = "receive";
    } else if (player.attacks) {
      value = pct(player.kills, player.attacks);
      kind = "attack";
    } else if (player.passes) {
      value = pct(player.passPos, player.passes);
      kind = "receive";
    } else {
      continue;
    }
    const tone = value >= 60 ? "good" : value >= 35 ? "mid" : "bad";
    formByAthlete[player.athlete_id] = {
      text: kind === "receive" ? `R${value}%` : `${value}%`,
      tone,
      value,
    };
  }

  const courtRows = (court || []).map((player) => {
    const row = players.get(Number(player.athlete_id)) || emptyPlayer(player);
    return {
      ...row,
      jersey_number: player.jersey_number ?? row.jersey_number,
      athlete_name: player.athlete_name || row.athlete_name,
      role: player.role || player.position || row.role,
      attackLabel: row.attacks ? `${row.kills}/${row.attacks}` : "—",
      passLabel: row.passes ? `${row.passPos}/${row.passes}` : "—",
      serveLabel: row.serves ? `${row.serveAces}/${row.serves}` : "—",
    };
  });

  return {
    sideOut: ratio(sideWon, sideTotal),
    attack: ratio(kills, attacks),
    receive: ratio(passPos, passes),
    errors,
    rotations: byRotation.map((item) => ({
      ...item,
      pct: pct(item.won, item.total),
      current: Number(item.rotation) === Number(rotation),
    })),
    courtRows,
    formByAthlete,
    recent: rows.slice(-6).reverse(),
    timeoutNote: buildTimeoutNote(rows, players),
  };
}

function buildTimeoutNote(rows, players) {
  const points = rows.map(pointSide).filter(Boolean);
  let oppStreak = 0;
  for (let i = points.length - 1; i >= 0; i -= 1) {
    if (points[i] !== "opp") break;
    oppStreak += 1;
  }
  if (oppStreak >= 2) return `Съперникът има серия от ${oppStreak} точки.`;

  let worst = null;
  for (const player of players.values()) {
    if (player.passes < 3) continue;
    const value = pct(player.passPos, player.passes);
    if (!worst || value < worst.value || (value === worst.value && player.passes > worst.passes)) {
      worst = { ...player, value };
    }
  }
  if (worst) {
    const name = shortPlayerName(worst.athlete_name) || worst.athlete_name || "играч";
    return `Най-ниско посрещане: #${worst.jersey_number} ${name}, ${worst.value}% от ${worst.passes}.`;
  }
  if (!points.length) return "Все още няма точки за бележка към таймаута.";
  return "Няма серия и няма посрещач с поне 3 опита.";
}

export function eventTone(action) {
  if (["kill", "ace", "block", "pass_3", "set_hash", "opp_error", "our_point"].includes(action)) return "good";
  if (["pass_2", "dig_plus", "set_plus", "serve_in"].includes(action)) return "plus";
  if (OUR_ERRORS.has(action) || action === "opp_point") return "bad";
  if (["attack_zero", "pass_1", "dig_minus", "set_minus", "block_touch"].includes(action)) return "minus";
  return "neutral";
}

export function eventCaption(ev) {
  const name = ev?.athlete_name ? shortPlayerName(ev.athlete_name) : "";
  const action = MATCH_ACTION_LABEL[ev?.action] || ev?.action || "";
  return name ? `${name} · ${action}` : action;
}
