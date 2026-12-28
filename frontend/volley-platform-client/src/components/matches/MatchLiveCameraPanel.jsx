import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { createPeer, formatCameraOffset, parseSignalPayload } from "../../utils/matchCamera";

export default function MatchLiveCameraPanel({
  teamId,
  matchId,
  camera,
  pip = false,
  collapsed = false,
  onToggleCollapse,
  onClose,
}) {
  const videoRef = useRef(null);
  const peerRef = useRef(null);
  const afterRef = useRef(0);
  const sessionId = camera?.status === "live" ? camera.id : null;
  const [linkState, setLinkState] = useState("idle");

  useEffect(() => {
    let cancelled = false;
    const closePeer = () => {
      try {
        peerRef.current?.close();
      } catch {
        /* ignore */
      }
      peerRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    if (!sessionId) {
      closePeer();
      return undefined;
    }

    const pc = createPeer();
    peerRef.current = pc;
    afterRef.current = 0;

    pc.ontrack = (event) => {
      if (cancelled || !videoRef.current) return;
      const video = videoRef.current;
      video.srcObject = event.streams[0];
      video.playsInline = true;
      video.muted = true;
      video.play().catch(() => {});
      setLinkState("live");
    };
    pc.onconnectionstatechange = () => {
      if (cancelled) return;
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        setLinkState("connecting");
      }
    };

    const postSignal = (kind, payload) =>
      axiosInstance.post(API_PATHS.TEAM_MATCH_CAMERA_SIGNAL(teamId, matchId, sessionId), {
        from_role: "viewer",
        kind,
        payload: payload == null ? null : JSON.stringify(payload),
      });

    pc.onicecandidate = (event) => {
      if (event.candidate) postSignal("ice", event.candidate.toJSON()).catch(() => {});
    };

    postSignal("viewer-ready", null)
      .then(() => {
        if (!cancelled) setLinkState("connecting");
      })
      .catch(() => {
        if (!cancelled) setLinkState("connecting");
      });

    const poll = setInterval(async () => {
      try {
        const res = await axiosInstance.get(API_PATHS.TEAM_MATCH_CAMERA_SIGNALS(teamId, matchId, sessionId), {
          params: { after_id: afterRef.current },
        });
        for (const row of res.data || []) {
          afterRef.current = Math.max(afterRef.current, Number(row.id) || 0);
          if (row.from_role !== "camera") continue;
          if (row.kind === "offer") {
            const offer = parseSignalPayload(row.payload);
            if (!offer) continue;
            await pc.setRemoteDescription(offer);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await postSignal("answer", { type: answer.type, sdp: answer.sdp });
          } else if (row.kind === "ice") {
            const ice = parseSignalPayload(row.payload);
            if (ice) await pc.addIceCandidate(ice).catch(() => {});
          } else if (row.kind === "hangup") {
            closePeer();
            setLinkState("saved");
          }
        }
      } catch {
        if (!cancelled) setLinkState("connecting");
      }
    }, 1200);

    return () => {
      cancelled = true;
      clearInterval(poll);
      closePeer();
    };
  }, [teamId, matchId, sessionId]);

  const shownLink = sessionId ? linkState : camera?.has_recording ? "saved" : "idle";
  const label =
    shownLink === "live"
      ? "На живо"
      : shownLink === "connecting"
        ? "Свързване с телефона"
        : shownLink === "saved"
          ? "Записът е запазен"
          : "Няма камера";

  if (!sessionId && !pip) return null;
  if (pip && !sessionId) return null;

  return (
    <div className={`matchLiveCameraPanel${pip ? " matchLiveCameraPanel--pip" : ""}${collapsed ? " is-collapsed" : ""}`}>
      <div className="matchLiveCameraHead">
        <strong>Видео</strong>
        <span>
          {label}
          {camera?.elapsed_sec != null && camera.status === "live" ? ` · ${formatCameraOffset(camera.elapsed_sec)}` : ""}
        </span>
        <Link to={`/coach/teams/${teamId}/matches/${matchId}/camera`}>Телефон</Link>
        {pip ? (
          <button type="button" className="matchLiveCameraPipBtn" onClick={onToggleCollapse}>
            {collapsed ? "Уголеми" : "Свий"}
          </button>
        ) : null}
        {pip && onClose ? (
          <button type="button" className="matchLiveCameraPipBtn" onClick={onClose}>
            Затвори
          </button>
        ) : null}
      </div>
      {sessionId ? (
        <video
          ref={videoRef}
          className="matchLiveCameraVideo"
          playsInline
          muted
          autoPlay
          disablePictureInPicture
          hidden={collapsed}
        />
      ) : null}
    </div>
  );
}
