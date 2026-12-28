import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import MatchCourt from "../../components/matches/MatchCourt";
import MatchLiveSideStats from "../../components/matches/MatchLiveSideStats";
import {
  MATCH_ACTION_LABEL,
  actionAffectsScore,
  findStatGroup,
  isLiberoPlayer,
} from "../../utils/matchStatActions";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { formatServerToast, needsUndoConfirm, useLiveCourtPositions } from "../../utils/liveCourtPositions";
import { createLiveOfflineQueue, isLiveNetworkError } from "../../utils/liveOfflineQueue";
import { positionShort, shortPlayerName, MATCH_FORMATS } from "../../utils/matchPositions";
import { useToast } from "../../components/ToastProvider";
import { normalizeError } from "../../utils/normalizeError";
import MatchLiveCameraPanel from "../../components/matches/MatchLiveCameraPanel";
import MatchLiveProposalQueue from "../../components/matches/MatchLiveProposalQueue";
import { cameraOffsetSec } from "../../utils/matchCamera";
import { playerCourtPosition, rallyZonePositions } from "../../utils/matchCourtLayout";
import { clampCourtPct } from "../../utils/matchOverlap";
import { saveLiveBoardHandoff } from "../../utils/liveBoardHandoff";
import { buildLiveAnalytics } from "../../utils/liveMatchAnalytics";
import LiveKpiBar from "../../components/matches/LiveKpiBar";
import LiveTimeoutPanel from "../../components/matches/LiveTimeoutPanel";
import LiveOnCourtTable from "../../components/matches/LiveOnCourtTable";

const POLL_MS = 2500;

const ACTION_LABEL = MATCH_ACTION_LABEL;
const PHASES = [
  { id: "base", label: "База" },
  { id: "serve", label: "Сервис" },
  { id: "receive", label: "Посрещане" },
];

const NO_PLAYER_ACTIONS = new Set(["opp_point", "our_point", "opp_error"]);
const PASS_ACTIONS = new Set(["pass_3", "pass_2", "pass_1"]);
const DIG_ACTIONS = new Set(["dig_plus", "dig_zero", "dig_minus", "dig"]);
const RALLY_PHASES = [
  { id: null, label: "Авто" },
  { id: "attack", label: "Атака" },
  { id: "block_defense", label: "Блок" },
  { id: "base", label: "База" },
];

function deriveRallyMicro(events = [], court = []) {
  const rows = [...events].sort((a, b) => Number(a.id) - Number(b.id));
  let rallyPhase = null;
  let setterDug = false;
  for (const ev of rows) {
    if (actionAffectsScore(ev.action) || ev.scored_for === "us" || ev.scored_for === "opp") {
      rallyPhase = null;
      setterDug = false;
      continue;
    }
    if (PASS_ACTIONS.has(ev.action)) {
      rallyPhase = "attack";
      setterDug = false;
    } else if (ev.action === "attack_zero" || ev.action === "free_ball") {
      rallyPhase = "block_defense";
    } else if (DIG_ACTIONS.has(ev.action)) {
      rallyPhase = "attack";
      const player = (court || []).find((row) => Number(row.athlete_id) === Number(ev.athlete_id));
      setterDug = String(player?.role || "").toUpperCase() === "A";
    }
  }
  return { rallyPhase, setterDug };
}

const EMPTY_ROW = () => ({
  kills: 0,
  attack_zero: 0,
  attack_err: 0,
  aces: 0,
  serve_in: 0,
  serve_err: 0,
  blocks: 0,
  digs: 0,
  pass_hash: 0,
  pass_plus: 0,
  pass_minus: 0,
  pass_err: 0,
  set_hash: 0,
  set_plus: 0,
  set_minus: 0,
  set_err: 0,
  indiv_err: 0,
});

function buildStatTable({ roster = [], court = [], libero = null, events = [] }) {
  const byId = new Map();

  const ensure = (id, seed = {}) => {
    const key = Number(id);
    if (!key) return null;
    if (!byId.has(key)) {
      byId.set(key, {
        athlete_id: key,
        jersey_number: seed.jersey_number ?? "—",
        athlete_name: seed.athlete_name || "",
        position: seed.position || "",
        ...EMPTY_ROW(),
      });
    } else if (seed.athlete_name || seed.jersey_number != null || seed.position) {
      const row = byId.get(key);
      if (seed.athlete_name) row.athlete_name = seed.athlete_name;
      if (seed.jersey_number != null) row.jersey_number = seed.jersey_number;
      if (seed.position) row.position = seed.position;
    }
    return byId.get(key);
  };

  for (const p of roster) {
    ensure(p.athlete_id, p);
  }
  for (const p of court) {
    ensure(p.athlete_id, p);
  }
  if (libero) ensure(libero.athlete_id, libero);

  for (const ev of events) {
    if (!ev.athlete_id) continue;
    const row =
      ensure(ev.athlete_id, {
        athlete_name: ev.athlete_name || "",
      }) || null;
    if (!row) continue;
    switch (ev.action) {
      case "kill":
        row.kills += 1;
        break;
      case "attack_zero":
        row.attack_zero += 1;
        break;
      case "attack_error":
        row.attack_err += 1;
        break;
      case "ace":
        row.aces += 1;
        break;
      case "serve_in":
        row.serve_in += 1;
        break;
      case "error":
        row.serve_err += 1;
        break;
      case "block":
      case "block_touch":
        row.blocks += 1;
        break;
      case "dig":
      case "dig_plus":
      case "dig_zero":
      case "dig_minus":
      case "free_ball":
        row.digs += 1;
        break;
      case "pass_3":
        row.pass_hash += 1;
        break;
      case "pass_2":
        row.pass_plus += 1;
        break;
      case "pass_1":
        row.pass_minus += 1;
        break;
      case "pass_error":
        row.pass_err += 1;
        break;
      case "set_hash":
        row.set_hash = (row.set_hash || 0) + 1;
        break;
      case "set_plus":
        row.set_plus = (row.set_plus || 0) + 1;
        break;
      case "set_minus":
        row.set_minus = (row.set_minus || 0) + 1;
        break;
      case "set_error":
        row.set_err = (row.set_err || 0) + 1;
        break;
      case "indiv_error":
      case "team_error":
      case "block_error":
        row.indiv_err = (row.indiv_err || 0) + 1;
        break;
      default:
        break;
    }
  }

  return [...byId.values()].sort((a, b) => Number(a.jersey_number) - Number(b.jersey_number));
}

function rowSummary(row) {
  const bits = [];
  if (row.kills) bits.push(`${row.kills} точки атака`);
  if (row.attack_zero) bits.push(`${row.attack_zero} атака 0`);
  if (row.attack_err) bits.push(`${row.attack_err} гр. атака`);
  if (row.aces) bits.push(`${row.aces} ас`);
  if (row.serve_in) bits.push(`${row.serve_in} серв 0`);
  if (row.serve_err) bits.push(`${row.serve_err} гр. сервис`);
  if (row.blocks) bits.push(`${row.blocks} блок`);
  if (row.digs) bits.push(`${row.digs} защита`);
  if (row.indiv_err) bits.push(`${row.indiv_err} гр. индив.`);
  const passTotal = row.pass_hash + row.pass_plus + row.pass_minus + row.pass_err;
  if (passTotal) {
    bits.push(`поср. #${row.pass_hash}/+${row.pass_plus}/−${row.pass_minus}/гр${row.pass_err}`);
  }
  const setTotal = (row.set_hash || 0) + (row.set_plus || 0) + (row.set_minus || 0) + (row.set_err || 0);
  if (setTotal) {
    bits.push(`вдиг. #${row.set_hash || 0}/+${row.set_plus || 0}/−${row.set_minus || 0}/гр${row.set_err || 0}`);
  }
  return bits.length ? bits.join(" · ") : "няма записи";
}

export default function CoachMatchLive() {
  const { teamId, matchId } = useParams();
  const [searchParams] = useSearchParams();
  const viewOnly = searchParams.get("mode") === "view";
  const teamIdNum = Number(teamId);
  const matchIdNum = Number(matchId);
  const navigate = useNavigate();
  const toast = useToast();

  const [state, setState] = useState(null);
  const [roster, setRoster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [radial, setRadial] = useState(null);
  const [radialHover, setRadialHover] = useState(null);
  const [moveMode, setMoveMode] = useState(false);
  const [tacticsMode, setTacticsMode] = useState(false);
  const radialRef = useRef(null);
  radialRef.current = radial;
  const [error, setError] = useState("");
  const [phaseOverride, setPhaseOverride] = useState(null);
  const [rallyManual, setRallyManual] = useState(null);
  const [r1Mode, setR1Mode] = useState("standard");
  const [statsOpen, setStatsOpen] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [gateServe, setGateServe] = useState(true);
  const [gateRotation, setGateRotation] = useState(1);
  const [gateMode, setGateMode] = useState("start"); // start | next
  const [gateCameraBehind, setGateCameraBehind] = useState(false);
  const [shareHint, setShareHint] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [videoPipOpen, setVideoPipOpen] = useState(true);
  const [videoPipCollapsed, setVideoPipCollapsed] = useState(false);
  const [linkLocal, setLinkLocal] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const [queuedCount, setQueuedCount] = useState(0);
  const [timeoutOpen, setTimeoutOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [subSignal, setSubSignal] = useState(0);
  const [doubleSignal, setDoubleSignal] = useState(0);
  const rootRef = useRef(null);
  const offlineRef = useRef(null);

  const positionsUrl = API_PATHS.TEAM_MATCH_LIVE_POSITIONS(teamIdNum, matchIdNum);
  const { posByKey, hydrateFromServer, onPositionsChange } = useLiveCourtPositions({
    saveUrl: positionsUrl,
    enabled: !viewOnly,
  });

  const selected = useMemo(() => {
    if (!state || !selectedId) return null;
    return (state.court || []).find((p) => Number(p.athlete_id) === Number(selectedId)) || null;
  }, [state, selectedId]);

  const formatLabel = useMemo(() => {
    const code = state?.format || "bo5";
    return MATCH_FORMATS.find((f) => f.code === code)?.label || "3 от 5";
  }, [state?.format]);

  const statRows = useMemo(
    () =>
      buildStatTable({
        roster,
        court: state?.court || [],
        libero: state?.libero,
        events: state?.recent_events || [],
      }),
    [roster, state],
  );

  const rallyAuto = useMemo(
    () => deriveRallyMicro(state?.recent_events || [], state?.court || []),
    [state],
  );
  const latestEventId = state?.recent_events?.[0]?.id ?? null;

  useEffect(() => {
    setRallyManual(null);
  }, [latestEventId, state?.set?.rotation]);

  const liveAnalytics = useMemo(
    () =>
      buildLiveAnalytics({
        events: state?.recent_events || [],
        court: state?.court || [],
        libero: state?.libero,
        rotation: state?.set?.rotation ?? 1,
      }),
    [state],
  );

  useEffect(() => {
    const syncLink = () => {
      const pending = offlineRef.current?.pendingCount?.() || 0;
      setQueuedCount(pending);
      setLinkLocal(navigator.onLine === false || pending > 0);
    };
    syncLink();
    window.addEventListener("online", syncLink);
    window.addEventListener("offline", syncLink);
    return () => {
      window.removeEventListener("online", syncLink);
      window.removeEventListener("offline", syncLink);
    };
  }, [state]);

  const load = async (phase) => {
    const params = phase ? { phase } : undefined;
    const res = await axiosInstance.get(API_PATHS.TEAM_MATCH_LIVE(teamIdNum, matchIdNum), { params });
    setState(res.data);
    hydrateFromServer(res.data?.court_positions);
    return res.data;
  };

  const openGate = (mode, data) => {
    setGateMode(mode);
    setGateServe(true);
    setGateRotation(1);
    setGateCameraBehind(Boolean(data?.camera?.status === "live"));
    setGateOpen(true);
    if (data?.can_edit_lineup && mode === "next") {
      // keep defaults
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        setError("");
        const detail = await axiosInstance.get(API_PATHS.TEAM_MATCH(teamIdNum, matchIdNum));
        if (!alive) return;
        setRoster(detail.data?.roster || []);
        const data = await load();
        if (!alive) return;
        if (!viewOnly && data.needs_set_start && data.status !== "finished") {
          openGate((data.sets || []).length > 0 ? "next" : "start", data);
        }
      } catch (err) {
        if (!alive) return;
        setError(normalizeError(err, "Неуспешно зареждане на live мача."));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [teamIdNum, matchIdNum, viewOnly]);

  /** Споделен екран: периодично опресняване за втория телефон/таблет. */
  useEffect(() => {
    if (loading || !state || state.status === "finished") return undefined;
    const t = setInterval(() => {
      if (busy || gateOpen) return;
      load(phaseOverride || undefined).catch(() => {});
      offlineRef.current?.flush?.();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [loading, state?.status, state?.set?.id, busy, gateOpen, phaseOverride, teamIdNum, matchIdNum]);

  const applyLiveResult = (data, { resetPhase = false, autoGate = false } = {}) => {
    if (resetPhase) setPhaseOverride(null);
    setState(data);
    hydrateFromServer(data?.court_positions);
    if (
      autoGate &&
      data?.needs_set_start &&
      !data?.match_won_by &&
      data?.status !== "finished" &&
      (data.sets || []).some((s) => s.status === "finished")
    ) {
      openGate("next", data);
    }
  };
  const applyLiveResultRef = useRef(applyLiveResult);
  applyLiveResultRef.current = applyLiveResult;

  useEffect(() => {
    if (viewOnly) {
      offlineRef.current = null;
      return undefined;
    }
    const q = createLiveOfflineQueue({
      storageKey: `vp_live_q_${teamIdNum}_${matchIdNum}`,
      send: async (item) => {
        if (item.kind === "score") {
          const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_SCORE(teamIdNum, matchIdNum), item.body);
          return res.data;
        }
        if (item.kind === "stat") {
          const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_STAT(teamIdNum, matchIdNum), item.body);
          return res.data;
        }
        if (item.kind === "undo") {
          const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_UNDO(teamIdNum, matchIdNum));
          return res.data;
        }
        return null;
      },
      onState: (data) => applyLiveResultRef.current(data, { resetPhase: true, autoGate: true }),
      onQueued: () => toast.info("Няма мрежа — действието е в буфер."),
      onFlushed: (n) => toast.success(n === 1 ? "Синхронизирано 1 действие." : `Синхронизирани ${n} действия.`),
      onError: (err) => toast.error(normalizeError(err, "Грешка при синхронизация.")),
    });
    offlineRef.current = q;
    const onOnline = () => {
      q.flush();
    };
    window.addEventListener("online", onOnline);
    q.flush();
    return () => {
      window.removeEventListener("online", onOnline);
      if (offlineRef.current === q) offlineRef.current = null;
    };
  }, [teamIdNum, matchIdNum, viewOnly, toast]);

  const run = async (fn, { resetPhase = false, autoGate = false, queueItem = null } = {}) => {
    try {
      setBusy(true);
      const data = await fn();
      applyLiveResult(data, { resetPhase, autoGate });
      return data;
    } catch (err) {
      if (queueItem && isLiveNetworkError(err)) {
        offlineRef.current?.enqueue(queueItem);
        setQueuedCount(offlineRef.current?.pendingCount?.() || 1);
        setLinkLocal(true);
        if (resetPhase) setPhaseOverride(null);
        return { __offlineQueued: true };
      }
      toast.error(normalizeError(err, "Грешка при live действие."));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const score = (side) =>
    run(
      async () => {
        const offset = cameraOffsetSec(state?.camera);
        const body = offset == null ? { side } : { side, video_offset_sec: offset };
        const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_SCORE(teamIdNum, matchIdNum), body);
        return res.data;
      },
      {
        resetPhase: true,
        autoGate: true,
        queueItem: {
          kind: "score",
          body: (() => {
            const offset = cameraOffsetSec(state?.camera);
            return offset == null ? { side } : { side, video_offset_sec: offset };
          })(),
        },
      },
    );

  useEffect(() => {
    setRadial(null);
    setRadialHover(null);
    setSelectedId(null);
    setMoveMode(false);
  }, [phaseOverride, state?.phase, state?.set?.rotation]);

  const closeRadial = (opts) => {
    radialRef.current = null;
    setRadial(null);
    setRadialHover(null);
    if (!opts?.keepSelection) setSelectedId(null);
  };

  const undo = () => {
    closeRadial();
    if (needsUndoConfirm() && !window.confirm("Отмени последното действие?")) return;
    run(
      async () => {
        const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_UNDO(teamIdNum, matchIdNum));
        return res.data;
      },
      { resetPhase: true, queueItem: { kind: "undo", body: {} } },
    );
  };

  const recordStat = (action, athleteIdArg = null) => {
    if (tacticsMode) return;
    let athleteId = athleteIdArg ?? selectedId;
    let serverPlayer = null;
    const isServeTerminal = action === "ace" || action === "error" || action === "serve_in";
    if (isServeTerminal) {
      serverPlayer = (state?.court || []).find((s) => Number(s.zone) === 1) || null;
      if (serverPlayer?.athlete_id) {
        athleteId = serverPlayer.athlete_id;
        setSelectedId(serverPlayer.athlete_id);
      }
    }
    if (!athleteId && !NO_PLAYER_ACTIONS.has(action)) {
      toast.error("Изберете състезател от корта.");
      return;
    }
    const offset = cameraOffsetSec(state?.camera);
    const body = {
      action,
      athlete_id: athleteId || null,
      apply_score: actionAffectsScore(action),
      ...(offset == null ? {} : { video_offset_sec: offset }),
    };
    const showServeToast = isServeTerminal;
    const affectsScore = actionAffectsScore(action);
    closeRadial();
    run(
      async () => {
        const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_STAT(teamIdNum, matchIdNum), body);
        return res.data;
      },
      {
        resetPhase: affectsScore,
        autoGate: affectsScore,
        queueItem: { kind: "stat", body },
      },
    ).then((data) => {
      if (!data) return;
      if (showServeToast) toast.success(formatServerToast(serverPlayer));
      if (action === "serve_in") {
        // Рали след сервис в игра: махаме Ас/Гр.Серв до следващата точка.
        setPhaseOverride("base");
        load("base").catch(() => {});
      }
    });
  };

  const selectPhase = (phaseId) => {
    closeRadial();
    const auto = state?.set?.we_serve ? "serve" : "receive";
    if (phaseId === auto) {
      setPhaseOverride(null);
      run(() => load());
      return;
    }
    setPhaseOverride(phaseId);
    run(() => load(phaseId));
  };

  const finishMatch = ({ confirm = true } = {}) => {
    if (confirm && !window.confirm("Приключи мача окончателно?")) return;
    run(async () => {
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_FINISH(teamIdNum, matchIdNum));
      toast.success("Мачът е приключен.");
      setGateOpen(false);
      navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}/report`);
      return res.data;
    });
  };

  const confirmGate = () =>
    run(
      async () => {
        if (state?.camera?.status === "live" && !gateCameraBehind) {
          throw new Error("Потвърдете, че камерата е зад нашия отбор.");
        }
        const body = {
          we_serve: gateServe,
          rotation: gateRotation,
          camera_behind_our_team: Boolean(gateCameraBehind),
        };
        const path =
          gateMode === "next"
            ? API_PATHS.TEAM_MATCH_LIVE_NEXT_SET(teamIdNum, matchIdNum)
            : API_PATHS.TEAM_MATCH_LIVE_START(teamIdNum, matchIdNum);
        const res = await axiosInstance.post(path, body);
        setGateOpen(false);
        toast.success(gateMode === "next" ? "Нов гейм." : "Гейм 1 стартиран.");
        return res.data;
      },
      { resetPhase: true },
    );

  const openNextGate = () => openGate("next", state);

  const copyShareLink = async () => {
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_SHARE(teamIdNum, matchIdNum));
      const path = res.data?.share_path || `/watch/${res.data?.share_token}`;
      const url = `${window.location.origin}${path}`;
      await navigator.clipboard.writeText(url);
      setShareHint(url);
      setState((prev) => (prev ? { ...prev, share_token: res.data.share_token } : prev));
      toast.success("Линкът за помощник е копиран (без вход).");
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно създаване на линк."));
    } finally {
      setBusy(false);
    }
  };

  const revokePublicLink = () =>
    run(async () => {
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_SHARE_REVOKE(teamIdNum, matchIdNum));
      setShareHint("");
      toast.success("Линкът е изтрит.");
      return res.data;
    });

  const toggleFullscreen = async () => {
    if (!fullscreen) {
      setFullscreen(true);
      try {
        const el = rootRef.current;
        const req = el?.requestFullscreen || el?.webkitRequestFullscreen;
        if (req) await req.call(el);
      } catch {
        /* iOS / locked — CSS fullscreen still works */
      }
      return;
    }
    setFullscreen(false);
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) await exit.call(document);
      }
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        setFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
    };
  }, []);

  const toggleLock = () => {
    if (viewOnly) {
      toast.error("В режим преглед не можеш да заключваш.");
      return;
    }
    const next = !state?.input_locked;
    run(async () => {
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_LOCK(teamIdNum, matchIdNum), {
        locked: next,
      });
      toast.success(next ? "Въвеждането е заключено." : "Въвеждането е отключено.");
      return res.data;
    });
  };

  if (loading) return <p className="coachMobileMuted">Зареждане на live мач...</p>;
  if (error) return <p className="coachMobileMuted">{error}</p>;
  if (!state) return null;

  const mset = state.set;
  const setFinished = mset?.status === "finished";
  const matchDone = state.status === "finished" || Boolean(state.match_won_by);
  const inputLocked = Boolean(state.input_locked);
  const canWrite = !viewOnly && !inputLocked && !matchDone;
  const playing = Boolean(mset) && mset.status === "in_progress" && canWrite;
  const autoPhase = mset?.we_serve ? "serve" : "receive";
  const activePhase = phaseOverride || state.phase || autoPhase;
  const phaseLabel = PHASES.find((p) => p.id === activePhase)?.label || activePhase;
  const rallyPhase = rallyManual ?? rallyAuto.rallyPhase;
  const setterDug = Boolean(rallyAuto.setterDug);
  const rallyLabel =
    rallyPhase === "attack" ? "Атака" : rallyPhase === "block_defense" ? "Блок и защита" : rallyPhase === "base" ? "База" : null;
  const posKey = `${mset?.rotation ?? 1}:${activePhase}`;
  const positionOverrides = posByKey[posKey] || null;
  const showR1Toggle = Number(mset?.rotation) === 1 && !mset?.we_serve;
  const cameraLive = state.camera?.status === "live";
  const pendingProposalCount = (state.proposals || []).filter((row) => row.status === "pending").length;
  const openTacticalBoard = () => {
    const rallyPlaced =
      rallyPhase === "attack" || rallyPhase === "block_defense"
        ? rallyZonePositions({
            slots: state.court || [],
            phase: rallyPhase,
            rotation: mset?.rotation ?? 1,
            setterDug,
            r1Mode,
            weServe: Boolean(mset?.we_serve),
          })
        : null;
    const players = (state.court || []).map((player) => {
      const preset = rallyPlaced?.[player.zone]
        ? rallyPlaced[player.zone]
        : playerCourtPosition({
            role: player.role,
            zone: player.zone,
            phase: rallyPhase === "base" ? "base" : activePhase,
            rotation: mset?.rotation ?? 1,
            system: state.system || "5-1",
          });
      const ov = rallyPlaced ? null : positionOverrides?.[player.zone] ?? positionOverrides?.[String(player.zone)];
      const xy = ov ? clampCourtPct(ov.x, ov.y) : preset;
      return {
        athlete_id: player.athlete_id,
        zone: player.zone,
        jersey_number: player.jersey_number,
        athlete_name: player.athlete_name,
        role: player.role,
        x: xy.x,
        y: xy.y,
      };
    });
    saveLiveBoardHandoff({
      returnTo: `/coach/teams/${teamIdNum}/matches/${matchIdNum}/live`,
      rotation: mset?.rotation ?? 1,
      phase: activePhase,
      phaseLabel,
      players,
    });
    navigate("/coach-board?from=live");
  };
  const canEditPositions = (activePhase === "receive" || activePhase === "serve") && canWrite;
  const positionEditOn = Boolean(moveMode && canEditPositions);
  const nextSetNumber = (state.sets || []).length + 1;
  const gateTitle =
    gateMode === "next" ? `Гейм ${nextSetNumber} — подготовка` : "Старт на гейм 1";

  return (
    <section ref={rootRef} className={`matchLivePage${fullscreen ? " matchLivePage--fs" : ""}${tacticsMode ? " matchLivePage--tactics" : ""}`}>
      {gateOpen && !viewOnly ? (
        <div className="matchLiveGateOverlay" role="dialog" aria-modal="true" aria-label={gateTitle}>
          <div className="matchLiveGateCard">
            <h3>{gateTitle}</h3>
            <p className="matchLiveGateHint">
              {formatLabel} · геймове {state.sets_won_us ?? 0}:{state.sets_won_opp ?? 0}
              {gateMode === "next" ? " · можеш да смениш шестицата преди старт" : ""}
            </p>

            <div className="matchLiveGateField">
              <span>Започваме на</span>
              <div className="matchLiveGateToggle">
                <button
                  type="button"
                  className={gateServe ? "is-active" : ""}
                  disabled={busy}
                  onClick={() => setGateServe(true)}
                >
                  Сервис
                </button>
                <button
                  type="button"
                  className={!gateServe ? "is-active" : ""}
                  disabled={busy}
                  onClick={() => setGateServe(false)}
                >
                  Посрещане
                </button>
              </div>
            </div>

            <div className="matchLiveGateField">
              <span>Стартова ротация</span>
              <div className="matchLiveGateRots">
                {[1, 2, 3, 4, 5, 6].map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={gateRotation === r ? "is-active" : ""}
                    disabled={busy}
                    onClick={() => setGateRotation(r)}
                  >
                    R{r}
                  </button>
                ))}
              </div>
            </div>

            {state.can_edit_lineup ? (
              <Link
                to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}`}
                className="matchLiveGateLineupLink"
              >
                Промени шестицата →
              </Link>
            ) : null}

            <label className="matchLiveGateCamera">
              <input
                type="checkbox"
                checked={gateCameraBehind}
                onChange={(e) => setGateCameraBehind(e.target.checked)}
              />
              <span>Камерата е зад нашия отбор</span>
            </label>
            <Link
              to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}/camera`}
              className="matchLiveGateLineupLink"
            >
              Отвори камерата на телефона
            </Link>

            <div className="matchLiveGateActions">
              <button type="button" className="matchLiveNext" disabled={busy} onClick={confirmGate}>
                {busy ? "..." : gateMode === "next" ? "Старт на гейма" : "Започни мача"}
              </button>
              {gateMode === "next" || matchDone ? (
                <button
                  type="button"
                  className="matchLiveStop"
                  disabled={busy}
                  onClick={() => finishMatch({ confirm: false })}
                >
                  Приключи мача
                </button>
              ) : (
                <button
                  type="button"
                  className="matchLiveUndo"
                  disabled={busy}
                  onClick={() => navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}`)}
                >
                  Назад
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <div className="matchLiveHud">
      <div className="matchLiveTop">
        <Link to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}`} className="matchLiveBack">
          ← Корт
        </Link>
        <div className="matchLiveMeta">
          <strong>vs {state.opponent_name || "противник"}</strong>
          <span>
            {formatLabel} · {state.sets_won_us ?? 0}:{state.sets_won_opp ?? 0}
            {mset
              ? ` · Гейм ${mset.set_number} · R${mset.rotation} · ${
                  mset.we_serve ? "наш сервис" : "чужд сервис"
                } · ${phaseLabel}`
              : ""}
            {matchDone
              ? state.match_won_by === "us"
                ? " · победа"
                : state.match_won_by === "opp"
                  ? " · загуба"
                  : " · приключен"
              : ""}
          </span>
        </div>
        <div className="matchLiveTopActions">
          <div className="matchLiveTopActionsSafe">
            <button type="button" className="matchLiveUndo" disabled={busy || !state.can_undo || !canWrite} onClick={undo}>
              Undo
            </button>
            <button type="button" className="matchLiveStatsOpenBtn" onClick={() => setStatsOpen(true)}>
              <span className="matchLiveBtnFull">Статистика</span>
              <span className="matchLiveBtnShort" aria-hidden>
                Стат.
              </span>
            </button>
            <button
              type="button"
              className={`matchLiveStatsOpenBtn matchLiveVideoBtn${cameraLive ? " is-live" : ""}`}
              onClick={() => {
                if (cameraLive) {
                  if (!videoPipOpen) {
                    setVideoPipOpen(true);
                    setVideoPipCollapsed(false);
                    return;
                  }
                  setVideoPipCollapsed((on) => !on);
                  return;
                }
                navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}/camera`);
              }}
            >
              <span className="matchLiveVideoDot" aria-hidden />
              <span className="matchLiveBtnFull">Видео</span>
              <span className="matchLiveBtnShort" aria-hidden>
                Видео
              </span>
            </button>
            <div className="matchLiveViewSwitch" role="group" aria-label="Корт или дъска">
              <button type="button" className="is-active" aria-pressed="true">
                Корт
              </button>
              <button type="button" onClick={openTacticalBoard}>
                Дъска
              </button>
            </div>
            {canEditPositions && Boolean(mset) && mset.status === "in_progress" && !viewOnly && !matchDone ? (
              <button
                type="button"
                className={`matchLiveStatsOpenBtn matchCourtMoveBtn${moveMode ? " is-active" : ""}`}
                aria-pressed={moveMode}
                onClick={() => {
                  closeRadial();
                  setTacticsMode(false);
                  setMoveMode((on) => !on);
                }}
              >
                <span className="matchLiveBtnFull">Мести позиции</span>
                <span className="matchLiveBtnShort" aria-hidden>
                  Мести
                </span>
              </button>
            ) : null}
            <button
              type="button"
              className={`matchLiveStatsOpenBtn matchCourtTacticsBtn${tacticsMode ? " is-active" : ""}`}
              aria-pressed={tacticsMode}
              onClick={() => {
                closeRadial();
                setMoveMode(false);
                setTacticsMode((on) => !on);
              }}
            >
              <span className="matchLiveBtnFull">Блок / Защита</span>
              <span className="matchLiveBtnShort" aria-hidden>
                Блок
              </span>
            </button>
            <button type="button" className="matchLiveStatsOpenBtn" onClick={toggleFullscreen}>
              <span className="matchLiveBtnFull">{fullscreen ? "Изход екран" : "Пълен екран"}</span>
              <span className="matchLiveBtnShort" aria-hidden>
                {fullscreen ? "Изход" : "Екран"}
              </span>
            </button>
            {setFinished && state.needs_set_start && !matchDone && !viewOnly ? (
              <button type="button" className="matchLiveNext" disabled={busy || inputLocked} onClick={openNextGate}>
                <span className="matchLiveBtnFull">Следващ гейм</span>
                <span className="matchLiveBtnShort" aria-hidden>
                  Гейм+
                </span>
              </button>
            ) : null}
          </div>
          {!viewOnly && !fullscreen ? (
            <div className="matchLiveTopActionsDanger">
              {!matchDone ? (
                <button
                  type="button"
                  className={`matchLiveLockBtn${inputLocked ? " is-locked" : ""}`}
                  disabled={busy}
                  onClick={toggleLock}
                  title="Заключи въвеждането"
                >
                  <span className="matchLiveBtnFull">{inputLocked ? "Отключи" : "Заключи"}</span>
                  <span className="matchLiveBtnShort" aria-hidden>
                    {inputLocked ? "Откл." : "Закл."}
                  </span>
                </button>
              ) : null}
              <button
                type="button"
                className="matchLiveStop"
                disabled={busy || matchDone}
                onClick={() => finishMatch()}
              >
                <span className="matchLiveBtnFull">Приключи мача</span>
                <span className="matchLiveBtnShort" aria-hidden>
                  Край
                </span>
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {cameraLive && videoPipOpen ? (
        <MatchLiveCameraPanel
          teamId={teamIdNum}
          matchId={matchIdNum}
          camera={state.camera}
          pip
          collapsed={videoPipCollapsed}
          onToggleCollapse={() => setVideoPipCollapsed((on) => !on)}
          onClose={() => setVideoPipOpen(false)}
        />
      ) : null}

      {pendingProposalCount > 0 ? (
      <MatchLiveProposalQueue
        proposals={state.proposals || []}
        vision={state.vision}
        roster={roster}
        disabled={busy || !canWrite}
        onConfirm={(proposalId) =>
          run(async () => {
            const res = await axiosInstance.post(
              API_PATHS.TEAM_MATCH_LIVE_PROPOSAL_CONFIRM(teamIdNum, matchIdNum, proposalId),
            );
            return res.data;
          }, { autoGate: true })
        }
        onCorrect={(proposalId, body) =>
          run(async () => {
            const res = await axiosInstance.post(
              API_PATHS.TEAM_MATCH_LIVE_PROPOSAL_CORRECT(teamIdNum, matchIdNum, proposalId),
              body,
            );
            return res.data;
          }, { autoGate: true })
        }
        onReject={(proposalId) =>
          run(async () => {
            await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_PROPOSAL_REJECT(teamIdNum, matchIdNum, proposalId));
            const res = await axiosInstance.get(API_PATHS.TEAM_MATCH_LIVE(teamIdNum, matchIdNum));
            return res.data;
          })
        }
      />
      ) : null}

      {mset &&
      Number(mset.set_number) >= Number(state.max_sets || 5) &&
      (Number(mset.our_score) >= 8 || Number(mset.opp_score) >= 8) &&
      mset.status === "in_progress" ? (
        <div className="matchLiveCameraSwitchBanner">
          Решителен гейм: при 8 точки преместете камерата зад нашия отбор.
        </div>
      ) : null}

      <div className="matchLiveScore">
        <div className="matchLiveScoreRow">
          <div className="matchLiveScoreSide matchLiveScoreSide--us">
            <button
              type="button"
              disabled={busy || !playing}
              onClick={() => score("us")}
              title="Точка за нас (без статистика на играч)"
            >
              +
            </button>
            <div>
              <div className="matchLiveScoreLabel">НИЕ</div>
              <div className="matchLiveScoreNum">{mset?.our_score ?? 0}</div>
            </div>
          </div>
          <div className="matchLiveScoreMid">
            <div>Гейм {mset?.set_number ?? "—"}</div>
            <div className="matchLiveServePill">
              {mset ? (mset.we_serve ? "● наш сервис" : "○ чужд сервис") : "изчаква старт"}
            </div>
          </div>
          <div className="matchLiveScoreSide matchLiveScoreSide--opp">
            <div>
              <div className="matchLiveScoreLabel">OPP</div>
              <div className="matchLiveScoreNum">{mset?.opp_score ?? 0}</div>
            </div>
            <button
              type="button"
              disabled={busy || !playing}
              onClick={() => score("opp")}
              title="Точка за противника (атака / блок-аут)"
            >
              +
            </button>
          </div>
        </div>

        <div className="matchLivePhaseBar" role="tablist" aria-label="Формация">
          {PHASES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={activePhase === p.id}
              className={`matchLivePhaseBtn${activePhase === p.id ? " is-active" : ""}`}
              disabled={busy || !playing}
              onClick={() => selectPhase(p.id)}
            >
              <span className="matchLivePhaseLabel">{p.label}</span>
              {p.id === autoPhase && !phaseOverride ? <span className="matchLivePhaseAuto">auto</span> : null}
            </button>
          ))}
        </div>
      </div>
      <LiveKpiBar analytics={liveAnalytics} local={linkLocal || queuedCount > 0} />
      </div>

      {viewOnly ? <div className="matchLiveViewBanner">Режим преглед — само наблюдение</div> : null}
      {inputLocked && !matchDone ? (
        <div className="matchLiveLockBanner">Въвеждането е заключено</div>
      ) : null}

      {!matchDone && !viewOnly ? (
        <div className="matchLiveShareBar">
          <button
            type="button"
            className="matchLiveShareBtn matchLiveShareBtn--public"
            disabled={busy}
            onClick={copyShareLink}
          >
            Линк за помощник (без вход)
          </button>
          {state.share_token ? (
            <button type="button" className="matchLiveShareBtn" disabled={busy} onClick={revokePublicLink}>
              Изтрий линка
            </button>
          ) : null}
          {shareHint ? <span className="matchLiveShareHint">{shareHint}</span> : null}
        </div>
      ) : null}
      {(state.sets || []).length > 0 ? (
        <div className="matchLiveSetStrip" aria-label="Резултат по геймове">
          {(state.sets || []).map((s) => (
            <span key={s.set_number} className={s.status === "finished" ? "is-done" : "is-live"}>
              G{s.set_number} {s.our_score}:{s.opp_score}
            </span>
          ))}
        </div>
      ) : null}

      {matchDone ? (
        <div className="matchLiveMatchDone">
          Мачът е приключен · {state.sets_won_us}:{state.sets_won_opp}
          {state.match_won_by === "us" ? " (победа)" : state.match_won_by === "opp" ? " (загуба)" : ""}
          <button
            type="button"
            className="matchLiveNext"
            style={{ marginLeft: 10 }}
            onClick={() => navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}/report`)}
          >
            Отчет
          </button>
          <button
            type="button"
            className="matchLiveNext"
            style={{ marginLeft: 10 }}
            onClick={() => navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}/video`)}
          >
            Видео
          </button>
        </div>
      ) : null}

      <MatchLiveSideStats
        selected={selected}
        disabled={busy || !playing || tacticsMode}
        phase={activePhase}
        onStat={recordStat}
        onOpenBoard={null}
        onSub={
          viewOnly
            ? null
            : (outId, inId) =>
                run(async () => {
                  const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_SUB(teamIdNum, matchIdNum), {
                    out_athlete_id: outId,
                    in_athlete_id: inId,
                  });
                  toast.success("Смяната е записана.");
                  return res.data;
                })
        }
        onDoubleSub={
          viewOnly || String(state.system || "") !== "5-1"
            ? null
            : (setterInId, oppositeInId) =>
                run(async () => {
                  const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_LIVE_DOUBLE_SUB(teamIdNum, matchIdNum), {
                    setter_in_athlete_id: setterInId,
                    opposite_in_athlete_id: oppositeInId,
                  });
                  toast.success("Двойната смяна е записана.");
                  return res.data;
                })
        }
        onCloseDoubleSub={
          viewOnly || !state.double_sub?.active
            ? null
            : () =>
                run(async () => {
                  const res = await axiosInstance.post(
                    API_PATHS.TEAM_MATCH_LIVE_DOUBLE_SUB_CLOSE(teamIdNum, matchIdNum)
                  );
                  toast.success("Двойната смяна е затворена.");
                  return res.data;
                })
        }
        doubleSub={state.double_sub || null}
        court={state.court || []}
        bench={state.bench || []}
        liberoId={state.libero?.athlete_id || null}
        busy={busy}
        events={state.recent_events || []}
        subSignal={subSignal}
        doubleSignal={doubleSignal}
        analyticsRight={<LiveTimeoutPanel analytics={liveAnalytics} />}
      >
        <MatchCourt
          variant="pro"
          layout="tactical"
          size={fullscreen ? "lg" : "md"}
          phase={activePhase}
          rallyPhase={positionEditOn ? null : rallyPhase}
          setterDug={setterDug}
          r1Mode={r1Mode}
          weServe={Boolean(mset?.we_serve)}
          rotation={mset?.rotation ?? 1}
          system={state.system || "5-1"}
          slots={state.court || []}
          libero={state.libero}
          showServe={Boolean(mset?.we_serve) && activePhase === "serve" && !rallyPhase}
          title={`Ротация ${mset?.rotation ?? 1}`}
          subtitle={`${state.system} · ${rallyLabel || phaseLabel}`}
          courtHeadExtra={
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 4, marginTop: 6 }}>
              {RALLY_PHASES.map((item) => {
                const active = item.id == null ? rallyManual == null : rallyManual === item.id;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={!playing}
                    aria-pressed={active}
                    onClick={() => setRallyManual(item.id)}
                    style={{
                      minHeight: 28,
                      padding: "2px 8px",
                      borderRadius: 999,
                      border: active ? "1px solid #f8fafc" : "1px solid #334155",
                      background: active ? "#1e293b" : "transparent",
                      color: "#e2e8f0",
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
              {showR1Toggle ? (
                <button
                  type="button"
                  disabled={!playing}
                  onClick={() => setR1Mode((cur) => (cur === "oh_from_5" ? "standard" : "oh_from_5"))}
                  style={{
                    minHeight: 28,
                    padding: "2px 8px",
                    borderRadius: 999,
                    border: "1px solid #334155",
                    background: "transparent",
                    color: "#e2e8f0",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {r1Mode === "oh_from_5" ? "Р1: Зона 5→4" : "Р1: Стандарт"}
                </button>
              ) : null}
            </div>
          }
          activeZone={selected?.zone ?? radial?.zone ?? null}
          positionEditable={positionEditOn && Boolean(mset) && mset.status === "in_progress" && !viewOnly && !matchDone}
          positionOverrides={positionOverrides}
          showAlignment={positionEditOn}
          onPositionsChange={(next) => {
            onPositionsChange(posKey, next);
          }}
          radial={radial}
          tacticsMode={tacticsMode}
          onTacticsClose={() => setTacticsMode(false)}
          radialEnabled={playing && !positionEditOn && !tacticsMode}
          hoverAction={radialHover}
          onRadialOpen={(next) => {
            const tapped = (state.court || []).find((p) => Number(p.athlete_id) === Number(next.athleteId));
            const directServe = activePhase === "serve" && Number(next.zone) === 1 && !isLiberoPlayer(tapped);
            setSelectedId(next.athleteId);
            setRadialHover(null);
            setRadial({
              ...next,
              activeGroup: directServe ? "serve" : null,
            });
          }}
          onRadialGroup={(groupId) => {
            setRadial((cur) => (cur ? { ...cur, activeGroup: groupId } : cur));
          }}
          onRadialBack={() => {
            setRadial((cur) => (cur ? { ...cur, activeGroup: null } : cur));
          }}
          onRadialHover={(hit) => {
            if (!hit) {
              setRadialHover(null);
              return;
            }
            if (hit.kind === "action") setRadialHover(hit.action);
            if (hit.kind === "group") {
              const group = findStatGroup(hit.groupId);
              if (group?.options?.length) {
                setRadial((cur) => (cur ? { ...cur, activeGroup: group.id } : cur));
              }
            }
          }}
          onRadialAction={(action) => {
            const athleteId = radialRef.current?.athleteId ?? selectedId;
            recordStat(action, athleteId);
          }}
          onRadialClose={closeRadial}
          formByAthlete={liveAnalytics.formByAthlete}
        />
        <LiveOnCourtTable rows={liveAnalytics.courtRows} />
      </MatchLiveSideStats>

      {timeoutOpen ? (
        <div className="liveTimeoutSheet" role="dialog" aria-modal="true" aria-label="Таймаут">
          <button type="button" className="liveTimeoutSheetBackdrop" aria-label="Затвори таймаут" onClick={() => setTimeoutOpen(false)} />
          <LiveTimeoutPanel analytics={liveAnalytics} onClose={() => setTimeoutOpen(false)} />
        </div>
      ) : null}

      {moreOpen ? (
        <div className="liveMoreSheet" role="dialog" aria-modal="true" aria-label="Още">
          <button type="button" className="liveTimeoutSheetBackdrop" aria-label="Затвори още" onClick={() => setMoreOpen(false)} />
          <div className="liveMoreMenu">
            <button
              type="button"
              disabled={busy || (!state.double_sub?.active && (!playing || String(state.system || "") !== "5-1"))}
              onClick={() => {
                setMoreOpen(false);
                if (state.double_sub?.active) {
                  run(async () => {
                    const res = await axiosInstance.post(
                      API_PATHS.TEAM_MATCH_LIVE_DOUBLE_SUB_CLOSE(teamIdNum, matchIdNum),
                    );
                    toast.success("Двойната смяна е затворена.");
                    return res.data;
                  });
                  return;
                }
                setDoubleSignal((n) => n + 1);
              }}
            >
              Дв.смяна
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                openTacticalBoard();
              }}
            >
              Дъска
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                if (cameraLive) {
                  setVideoPipOpen(true);
                  setVideoPipCollapsed(false);
                  return;
                }
                navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}/camera`);
              }}
            >
              Видео
            </button>
            {canEditPositions ? (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  closeRadial();
                  setMoveMode((on) => !on);
                }}
              >
                Мести позиции
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {!viewOnly ? (
        <div className="liveMobileDock" role="toolbar" aria-label="Бързи действия">
          <button type="button" disabled={busy || !state.can_undo || !canWrite} onClick={undo}>
            Undo
          </button>
          <button type="button" onClick={() => setTimeoutOpen(true)}>
            Таймаут
          </button>
          <button type="button" disabled={busy || !playing} onClick={() => setSubSignal((n) => n + 1)}>
            Смяна
          </button>
          <button type="button" onClick={() => setMoreOpen(true)}>
            Още
          </button>
        </div>
      ) : null}

      {statsOpen ? (
        <div className="matchLiveStatsOverlay" role="dialog" aria-modal="true" aria-label="Статистика">
          <button type="button" className="matchLiveStatsBackdrop" aria-label="Затвори" onClick={() => setStatsOpen(false)} />
          <div className="matchLiveStatsDrawer matchLiveStatsDrawer--wide">
            <div className="matchLiveStatsDrawerHead">
              <div>
                <strong>Статистика на мача</strong>
                <div className="matchLiveStatsLegend">
                  Атака + / 0 / − · П# П+ П− посрещане · В# В+ В− вдигане · Инд− = мрежа / улавяне / двойно
                </div>
              </div>
              <button type="button" className="matchLiveStatsClose" onClick={() => setStatsOpen(false)}>
                ✕
              </button>
            </div>

            <div className="matchLiveStatTableWrap">
              <table className="matchLiveStatTable">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Име</th>
                    <th>Поз</th>
                    <th title="Точки атака">Ат+</th>
                    <th title="Атака 0 (продължава)">Ат0</th>
                    <th title="Грешки атака">Ат−</th>
                    <th title="Асове">Ас</th>
                    <th title="Сервис в игра (продължава)">Ср0</th>
                    <th title="Грешки сервис">Ср−</th>
                    <th title="Блок">Бл</th>
                    <th title="Защита">Защ</th>
                    <th title="Посрещане #">П#</th>
                    <th title="Посрещане +">П+</th>
                    <th title="Посрещане −">П−</th>
                    <th title="Грешка посрещане">Пгр</th>
                    <th title="Вдигане #">В#</th>
                    <th title="Вдигане +">В+</th>
                    <th title="Вдигане −">В−</th>
                    <th title="Грешка вдигане">Вгр</th>
                    <th title="Отборна / индивидуална грешка">Инд−</th>
                    <th>Разтълкуване</th>
                  </tr>
                </thead>
                <tbody>
                  {statRows.map((row) => (
                    <tr key={row.athlete_id}>
                      <td>{row.jersey_number}</td>
                      <td className="matchLiveStatTableName">{shortPlayerName(row.athlete_name) || row.athlete_name}</td>
                      <td>{positionShort(row.position)}</td>
                      <td>{row.kills || "·"}</td>
                      <td>{row.attack_zero || "·"}</td>
                      <td>{row.attack_err || "·"}</td>
                      <td>{row.aces || "·"}</td>
                      <td>{row.serve_in || "·"}</td>
                      <td>{row.serve_err || "·"}</td>
                      <td>{row.blocks || "·"}</td>
                      <td>{row.digs || "·"}</td>
                      <td>{row.pass_hash || "·"}</td>
                      <td>{row.pass_plus || "·"}</td>
                      <td>{row.pass_minus || "·"}</td>
                      <td>{row.pass_err || "·"}</td>
                      <td>{row.set_hash || "·"}</td>
                      <td>{row.set_plus || "·"}</td>
                      <td>{row.set_minus || "·"}</td>
                      <td>{row.set_err || "·"}</td>
                      <td>{row.indiv_err || "·"}</td>
                      <td className="matchLiveStatTableSum">{rowSummary(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {!fullscreen ? (
        <button
          type="button"
          className="matchLiveLeave"
          onClick={() => navigate(`/coach/teams/${teamIdNum}/matches/${matchIdNum}`)}
        >
          Към настройките на мача
        </button>
      ) : null}
    </section>
  );
}
