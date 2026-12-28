/** Прехвърля текущия live корт към тактическата дъска и пази пътя за връщане. */

export const LIVE_BOARD_HANDOFF_KEY = "vp-live-board-handoff";

export function saveLiveBoardHandoff(payload) {
  try {
    sessionStorage.setItem(LIVE_BOARD_HANDOFF_KEY, JSON.stringify(payload || {}));
  } catch {
    /* ignore quota / private mode */
  }
}

export function readLiveBoardHandoff() {
  try {
    const raw = sessionStorage.getItem(LIVE_BOARD_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearLiveBoardHandoff() {
  try {
    sessionStorage.removeItem(LIVE_BOARD_HANDOFF_KEY);
  } catch {
    /* ignore */
  }
}

/** Live корт: мрежа горе, x/y в %. Дъска landscape: нашият отбор е отляво, мрежата е вдясно от половината. */
export function mapLivePlayersToBoard(players, { width, height, orientation = "landscape" } = {}) {
  const w = Number(width) || 1000;
  const h = Number(height) || 560;
  const pad = Math.round(Math.min(w, h) * 0.06);
  const courtW = w - pad * 2;
  const courtH = h - pad * 2;
  return (players || []).map((player, index) => {
    const xPct = Math.min(100, Math.max(0, Number(player.x) || 50)) / 100;
    const yPct = Math.min(100, Math.max(0, Number(player.y) || 50)) / 100;
    let x;
    let y;
    if (orientation === "portrait") {
      x = pad + xPct * courtW;
      y = pad + yPct * (courtH / 2);
    } else {
      x = pad + (1 - yPct) * (courtW / 2);
      y = pad + xPct * courtH;
    }
    return {
      id: `live-${player.athlete_id || player.zone || index}`,
      team: "a",
      num: Number(player.jersey_number) || index + 1,
      x: Math.round(x),
      y: Math.round(y),
    };
  });
}

export function formatLiveSelectedName(player) {
  const parts = String(player?.athlete_name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const jersey = player?.jersey_number != null ? `#${player.jersey_number}` : "";
  if (!parts.length) return jersey;
  const first = parts[0];
  const initial = parts.length > 1 ? ` ${parts[1][0]}.` : "";
  return `${jersey} ${first}${initial}`.trim();
}
