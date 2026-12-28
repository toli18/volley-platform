import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { formatCameraOffset } from "../../utils/matchCamera";

import { MATCH_ACTION_LABEL, MATCH_STAT_SIDE_LEFT, MATCH_STAT_SIDE_RIGHT } from "../../utils/matchStatActions";
import { Button, EmptyState, Input } from "../../components/ui";
import axiosInstance from "../../utils/apiClient";
import { resolveApiBaseUrl } from "../../utils/apiBaseUrl";
import { API_PATHS } from "../../utils/apiPaths";
import {
  getVimeoEmbedUrl,
  getYoutubeEmbedUrl,
  isDirectVideoUrl,
  resolveMediaUrl,
} from "../../utils/drillVideo";
import { MATCH_STATUS_LABEL, shortPlayerName } from "../../utils/matchPositions";
import { normalizeError } from "../../utils/normalizeError";

const CODING_ACTIONS = [...MATCH_STAT_SIDE_LEFT, ...MATCH_STAT_SIDE_RIGHT];
const REVIEW_KIND = {
  rally_start: "Начало на разиграване",
  rally_end: "Край на разиграване",
  action: "Действие",
};
const REVIEW_ACTIONS = CODING_ACTIONS.map((row) => row.action);

function formatOffset(sec) {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function parseOffsetInput(raw) {
  const t = String(raw || "").trim();
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Math.max(0, Number(t));
  const m = t.match(/^(\d+)\s*:\s*(\d{1,2})$/);
  if (m) return Math.max(0, Number(m[1]) * 60 + Number(m[2]));
  return 0;
}

function parseOptionalOffset(raw) {
  const t = String(raw || "").trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Math.max(0, Number(t));
  const m = t.match(/^(\d+)\s*:\s*(\d{1,2})$/);
  if (!m) return Number.NaN;
  return Math.max(0, Number(m[1]) * 60 + Number(m[2]));
}

function playerLabel(p) {
  const name = shortPlayerName(p.athlete_name) || p.athlete_name || "—";
  return p.jersey_number != null ? `#${p.jersey_number} ${name}` : name;
}

function VideoFrame({ url }) {
  const resolved = resolveMediaUrl(url);
  if (!resolved) {
    return <div className="matchVideoEmpty">Поставете линк към видео (YouTube, Vimeo или директен файл).</div>;
  }
  const yt = getYoutubeEmbedUrl(resolved);
  if (yt) {
    return (
      <div className="matchVideoFrame">
        <iframe title="Мач видео" src={`${yt}?enablejsapi=1`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
      </div>
    );
  }
  const vimeo = getVimeoEmbedUrl(resolved);
  if (vimeo) {
    return (
      <div className="matchVideoFrame">
        <iframe title="Мач видео" src={vimeo} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
      </div>
    );
  }
  if (isDirectVideoUrl(resolved)) {
    return (
      <div className="matchVideoFrame">
        <video src={resolved} controls playsInline />
      </div>
    );
  }
  return (
    <div className="matchVideoEmpty">
      Линкът е записан. Отваряне:{" "}
      <a href={resolved} target="_blank" rel="noreferrer">
        отвори видео
      </a>
    </div>
  );
}

export default function CoachMatchVideoCoding() {
  const { teamId, matchId } = useParams();
  const [searchParams] = useSearchParams();
  const teamIdNum = Number(teamId);
  const matchIdNum = Number(matchId);
  const recordedVideoRef = useRef(null);

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [urlDraft, setUrlDraft] = useState("");
  const [offsetDraft, setOffsetDraft] = useState("0:00");
  const [athleteId, setAthleteId] = useState("");
  const [setId, setSetId] = useState("");
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState("pending");
  const [review, setReview] = useState(null);
  const [recordingUrl, setRecordingUrl] = useState("");
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [aiReview, setAiReview] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editAction, setEditAction] = useState("");
  const [editAthleteId, setEditAthleteId] = useState("");
  const [analyzeFrom, setAnalyzeFrom] = useState("");
  const [analyzeTo, setAnalyzeTo] = useState("");
  const fileRef = useRef(null);

  const load = async () => {
    const res = await axiosInstance.get(API_PATHS.TEAM_MATCH_VIDEO_CODING(teamIdNum, matchIdNum));
    setState(res.data);
    setUrlDraft(res.data.video_url || "");
    try {
      const reviewRes = await axiosInstance.get(API_PATHS.TEAM_MATCH_CAMERA_REVIEW(teamIdNum, matchIdNum));
      setReview(reviewRes.data);
      const sessions = reviewRes.data?.sessions || [];
      const withFile = [...sessions].reverse().find((s) => s.has_recording);
      if (withFile) setActiveSessionId((prev) => prev || withFile.id);
    } catch {
      setReview(null);
    }
    try {
      const aiRes = await axiosInstance.get(API_PATHS.TEAM_MATCH_VIDEO_REVIEW(teamIdNum, matchIdNum));
      setAiReview(aiRes.data);
      setAnalysis(aiRes.data?.analysis || null);
    } catch {
      setAiReview(null);
    }
    if (!setId && (res.data.sets || []).length) {
      // setId comes from proposals; sets summary has set_number only - we store set_id on create via backend pick
    }
    return res.data;
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        setError("");
        const data = await load();
        if (!alive) return;
        setState(data);
      } catch (err) {
        if (!alive) return;
        setError(normalizeError(err, "Неуспешно зареждане."));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamIdNum, matchIdNum]);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!activeSessionId) {
        setRecordingUrl("");
        return;
      }
      try {
        const ticketRes = await axiosInstance.post(
          API_PATHS.TEAM_MATCH_CAMERA_PLAYBACK_TICKET(teamIdNum, matchIdNum, activeSessionId),
        );
        if (!alive) return;
        const base = resolveApiBaseUrl();
        const path = API_PATHS.TEAM_MATCH_CAMERA_RECORDING_PLAY(
          teamIdNum,
          matchIdNum,
          activeSessionId,
          ticketRes.data.ticket,
        );
        setRecordingUrl(`${base}${path}`);
      } catch {
        if (alive) setRecordingUrl("");
      }
    })();
    return () => {
      alive = false;
    };
  }, [activeSessionId, teamIdNum, matchIdNum]);

  useEffect(() => {
    const t = Number(searchParams.get("t"));
    const session = Number(searchParams.get("session"));
    if (session) setActiveSessionId(session);
    if (!Number.isFinite(t) || !recordedVideoRef.current) return;
    const seek = () => {
      recordedVideoRef.current.currentTime = Math.max(0, t - 3);
    };
    recordedVideoRef.current.addEventListener("loadedmetadata", seek, { once: true });
    if (recordedVideoRef.current.readyState >= 1) seek();
  }, [searchParams, recordingUrl]);

  const seekRecorded = (offsetSec, sessionId) => {
    if (sessionId) setActiveSessionId(sessionId);
    const video = recordedVideoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, Number(offsetSec || 0) - 3);
    video.play().catch(() => {});
  };

  useEffect(() => {
    if (analysis?.status !== "running") return undefined;
    const timer = setInterval(() => {
      load().catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis?.status, teamIdNum, matchIdNum]);

  const uploadRecording = (file) =>
    run(async () => {
      if (!file) return;
      const body = new FormData();
      body.append("file", file);
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_CAMERA_RECORDING_UPLOAD(teamIdNum, matchIdNum), body, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const sessions = res.data?.sessions || [];
      const withFile = [...sessions].reverse().find((s) => s.has_recording);
      if (withFile) setActiveSessionId(withFile.id);
    });

  const startAnalysis = () => {
    const startParsed = parseOptionalOffset(analyzeFrom);
    const endParsed = parseOptionalOffset(analyzeTo);
    if (Number.isNaN(startParsed) || Number.isNaN(endParsed)) {
      setError("Времето е във формат м:с, например 9:50.");
      return;
    }
    const startSec = startParsed ?? 0;
    if (endParsed != null && endParsed <= startSec) {
      setError("Краят на отрязъка трябва да е след началото.");
      return;
    }
    run(async () => {
      if (!activeSessionId) return;
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_CAMERA_ANALYZE(teamIdNum, matchIdNum, activeSessionId), {
        start_sec: startSec,
        end_sec: endParsed,
      });
      setAnalysis(res.data);
    });
  };

  const reviewConfirm = (proposalId) =>
    run(async () => {
      await axiosInstance.post(API_PATHS.TEAM_MATCH_VIDEO_REVIEW_CONFIRM(teamIdNum, matchIdNum, proposalId));
    });

  const reviewReject = (proposalId) =>
    run(async () => {
      await axiosInstance.post(API_PATHS.TEAM_MATCH_VIDEO_REVIEW_REJECT(teamIdNum, matchIdNum, proposalId));
    });

  const reviewCorrect = (proposalId) =>
    run(async () => {
      await axiosInstance.post(API_PATHS.TEAM_MATCH_VIDEO_REVIEW_CORRECT(teamIdNum, matchIdNum, proposalId), {
        action: editAction,
        athlete_id: editAthleteId ? Number(editAthleteId) : null,
      });
      setEditingId(null);
    });

  const setOptions = useMemo(
    () =>
      (state?.sets || []).map((s) => ({
        id: s.id,
        num: s.set_number,
        label: `G${s.set_number} ${s.our_score}:${s.opp_score}`,
      })),
    [state?.sets]
  );

  const visible = useMemo(() => {
    const rows = state?.proposals || [];
    if (filter === "all") return rows;
    return rows.filter((p) => p.status === filter);
  }, [state?.proposals, filter]);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
    } catch (err) {
      setError(normalizeError(err, "Грешка при операцията."));
    } finally {
      setBusy(false);
    }
  };

  const saveUrl = () =>
    run(async () => {
      await axiosInstance.put(API_PATHS.TEAM_MATCH_VIDEO_CODING_URL(teamIdNum, matchIdNum), {
        video_url: urlDraft.trim() || null,
      });
    });

  const addProposal = (action) =>
    run(async () => {
      const body = {
        action,
        athlete_id: athleteId ? Number(athleteId) : null,
        set_id: setId ? Number(setId) : null,
        video_offset_sec: parseOffsetInput(offsetDraft),
        note: note.trim() || null,
      };
      await axiosInstance.post(API_PATHS.TEAM_MATCH_VIDEO_CODING_PROPOSALS(teamIdNum, matchIdNum), body);
      setNote("");
    });

  const approve = (id) =>
    run(async () => {
      await axiosInstance.post(API_PATHS.TEAM_MATCH_VIDEO_CODING_APPROVE(teamIdNum, matchIdNum, id));
    });

  const reject = (id) =>
    run(async () => {
      await axiosInstance.post(API_PATHS.TEAM_MATCH_VIDEO_CODING_REJECT(teamIdNum, matchIdNum, id));
    });

  if (loading) return <p className="coachMobileMuted">Зареждане...</p>;
  if (error && !state) return <EmptyState title="Грешка" description={error} />;
  if (!state) return null;

  return (
    <section className="matchReportPage matchVideoCodingPage">
      <div className="matchReportTop">
        <Link to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}/report`} className="matchLiveBack">
          ← Отчет
        </Link>
        <div className="matchReportMeta">
          <h2>Видео coding · vs {state.opponent_name || "противник"}</h2>
          <p>
            {MATCH_STATUS_LABEL[state.status] || state.status}
            {state.pending_count ? ` · ${state.pending_count} чакащи` : ""}
          </p>
        </div>
        <div className="matchReportTopActions">
          <Link to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}`} className="matchReportLinkBtn">
            Настройки
          </Link>
          <Link to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}/report`} className="matchReportLinkBtn">
            Отчет
          </Link>
        </div>
      </div>

      {error ? <p className="coachMobileError">{error}</p> : null}

      <div className="matchVideoUploadRow">
        <div>
          <strong>Запис от камерата</strong>
          <p className="coachMobileMuted">
            Качете мач, записан зад нашия отбор. Разпознаването само предлага. Статистиката влиза след потвърждение.
            За проверка на записан мач или на противник пуснете кратък отрязък.
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,video/webm,.mp4,.webm"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            uploadRecording(file);
          }}
        />
        <Button type="button" variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
          Качи запис
        </Button>
        <Button type="button" disabled={busy || !activeSessionId || analysis?.status === "running"} onClick={startAnalysis}>
          Разпознай записа
        </Button>
      </div>
      <div className="matchVideoAnalyzeRange">
        <p className="coachMobileMuted">Оставете празно за целия запис. Кратък отрязък се проверява по-бързо.</p>
        <Input
          label="От"
          value={analyzeFrom}
          onChange={(e) => setAnalyzeFrom(e.target.value)}
          placeholder="0:00"
          disabled={busy || analysis?.status === "running"}
        />
        <Input
          label="До"
          value={analyzeTo}
          onChange={(e) => setAnalyzeTo(e.target.value)}
          placeholder="края"
          disabled={busy || analysis?.status === "running"}
        />
      </div>
      {analysis?.status === "done" || analysis?.detail ? (
        <p className="matchVideoAnalyzeStatus">
          {analysis?.status === "done"
            ? `Анализът приключи. Чакащи предложения: ${aiReview?.pending_count || 0}. Потвърдете или коригирайте преди запис.`
            : analysis.detail}
          {analysis?.status === "running" ? ` · ${analysis.progress || 0}%` : ""}
        </p>
      ) : null}

      <div className="matchVideoUrlRow">
        <Input
          label="Линк към видео"
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
          placeholder="https://youtube.com/... или .mp4"
          disabled={busy}
        />
        <Button type="button" disabled={busy} onClick={saveUrl}>
          Запази линк
        </Button>
      </div>

      {recordingUrl ? (
        <div className="matchVideoFrame">
          <video ref={recordedVideoRef} src={recordingUrl} controls playsInline />
        </div>
      ) : (
        <VideoFrame url={state.video_url} />
      )}

      {(aiReview?.proposals || []).length ? (
        <div className="matchVideoAiReview">
          <div className="matchVideoAiReviewHead">
            <strong>Предложения от записа</strong>
            <span>{aiReview.pending_count} за преглед</span>
          </div>
          <p className="coachMobileMuted">Непотвърденото предложение не влиза в отчета.</p>
          <ul className="matchVideoProposalList">
            {(aiReview.proposals || []).map((row) => {
              const editing = editingId === row.id;
              const canConfirm = row.kind !== "action" || !row.needs_correction;
              return (
                <li key={row.id} className="matchVideoProposal is-pending">
                  <button
                    type="button"
                    className="matchVideoAiSeek"
                    onClick={() => seekRecorded(row.video_offset_sec, row.camera_session_id)}
                  >
                    <strong>{formatCameraOffset(row.video_offset_sec)}</strong>
                    <span>{REVIEW_KIND[row.kind] || "Предложение"}</span>
                    <span>{row.note || MATCH_ACTION_LABEL[row.action] || "Действието не е сигурно"}</span>
                    {row.jersey_number != null ? <span>№ {row.jersey_number}</span> : null}
                  </button>
                  {editing ? (
                    <div className="matchVideoAiEdit">
                      <select value={editAction} onChange={(event) => setEditAction(event.target.value)}>
                        <option value="">изберете действие</option>
                        {REVIEW_ACTIONS.map((action) => (
                          <option key={action} value={action}>
                            {MATCH_ACTION_LABEL[action] || action}
                          </option>
                        ))}
                      </select>
                      <select value={editAthleteId} onChange={(event) => setEditAthleteId(event.target.value)}>
                        <option value="">без играч</option>
                        {(state.roster || []).map((player) => (
                          <option key={player.athlete_id} value={player.athlete_id}>
                            {playerLabel(player)}
                          </option>
                        ))}
                      </select>
                      <Button type="button" size="sm" disabled={busy || !editAthleteId || !editAction} onClick={() => reviewCorrect(row.id)}>
                        Запиши корекцията
                      </Button>
                    </div>
                  ) : (
                    <div className="matchVideoProposalActions">
                      {canConfirm ? (
                        <Button type="button" size="sm" disabled={busy} onClick={() => reviewConfirm(row.id)}>
                          Потвърди
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(row.id);
                          setEditAction(row.action || "");
                          setEditAthleteId(row.athlete_id ? String(row.athlete_id) : "");
                        }}
                      >
                        Коригирай
                      </Button>
                      <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => reviewReject(row.id)}>
                        Отхвърли
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {(review?.events || []).length ? (
        <ul className="matchCameraReviewList">
          {(review.events || []).map((ev) => (
            <li key={ev.id}>
              <button type="button" onClick={() => seekRecorded(ev.video_offset_sec, ev.camera_session_id)}>
                {formatCameraOffset(ev.video_offset_sec)} · R{ev.rotation} · {MATCH_ACTION_LABEL[ev.action] || ev.action} ·{" "}
                {ev.our_score}:{ev.opp_score}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="matchVideoCodeForm">
        <div className="matchVideoCodeFields">
          <label>
            Време (м:с или сек)
            <input
              type="text"
              value={offsetDraft}
              onChange={(e) => setOffsetDraft(e.target.value)}
              disabled={busy}
              inputMode="numeric"
            />
          </label>
          <label>
            Играч
            <select value={athleteId} onChange={(e) => setAthleteId(e.target.value)} disabled={busy}>
              <option value="">(без играч)</option>
              {(state.roster || []).map((p) => (
                <option key={p.athlete_id} value={p.athlete_id}>
                  {playerLabel(p)}
                </option>
              ))}
            </select>
          </label>
          {setOptions.length ? (
            <label>
              Гейм
              <select value={setId} onChange={(e) => setSetId(e.target.value)} disabled={busy}>
                <option value="">(последен)</option>
                {setOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            Бележка
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} maxLength={255} />
          </label>
        </div>
        <p className="coachMobileMuted">Маркирай действие при текущото време. После одобри от списъка по-долу.</p>
        <div className="matchVideoActionGrid">
          {CODING_ACTIONS.map((a) => (
            <button
              key={a.action}
              type="button"
              className={`matchVideoActionBtn tone-${a.tone || "neutral"}`}
              disabled={busy}
              onClick={() => addProposal(a.action)}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div className="matchReportTabs">
        {[
          ["pending", "Чакащи"],
          ["approved", "Одобрени"],
          ["rejected", "Отхвърлени"],
          ["all", "Всички"],
        ].map(([key, label]) => (
          <button key={key} type="button" className={filter === key ? "is-active" : ""} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>

      {!visible.length ? (
        <p className="coachMobileMuted">Няма записи в тази категория.</p>
      ) : (
        <ul className="matchVideoProposalList">
          {visible.map((p) => (
            <li key={p.id} className={`matchVideoProposal is-${p.status}`}>
              <div className="matchVideoProposalMain">
                <strong>{formatOffset(p.video_offset_sec)}</strong>
                <span>{MATCH_ACTION_LABEL[p.action] || p.action}</span>
                <span>
                  {p.jersey_number != null ? `#${p.jersey_number} ` : ""}
                  {shortPlayerName(p.athlete_name) || p.athlete_name || "—"}
                </span>
                {p.set_number != null ? <span className="matchVideoProposalMeta">G{p.set_number}</span> : null}
                {p.note ? <span className="matchVideoProposalMeta">{p.note}</span> : null}
                <span className="matchVideoProposalMeta">{p.source === "ai" ? "AI" : "ръчно"}</span>
              </div>
              {p.status === "pending" ? (
                <div className="matchVideoProposalActions">
                  <Button type="button" size="sm" disabled={busy} onClick={() => approve(p.id)}>
                    Одобри
                  </Button>
                  <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => reject(p.id)}>
                    Отхвърли
                  </Button>
                </div>
              ) : (
                <span className="matchVideoProposalStatus">{p.status === "approved" ? "одобрено" : "отхвърлено"}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
