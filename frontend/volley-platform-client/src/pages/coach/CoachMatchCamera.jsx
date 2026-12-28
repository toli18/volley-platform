import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import {
  createPeer,
  formatCameraOffset,
  limitLiveVideo,
  openMatchCamera,
  parseSignalPayload,
  pickRecorderMime,
} from "../../utils/matchCamera";
import { normalizeError } from "../../utils/normalizeError";
import "./CoachMatchCamera.css";

export default function CoachMatchCamera() {
  const { teamId, matchId } = useParams();
  const teamIdNum = Number(teamId);
  const matchIdNum = Number(matchId);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const peerRef = useRef(null);
  const sessionRef = useRef(null);
  const seqRef = useRef(0);
  const queueRef = useRef(Promise.resolve());
  const signalAfterRef = useRef(0);
  const startedAtRef = useRef(null);
  const frameBusyRef = useRef(false);
  const canvasRef = useRef(null);

  const [error, setError] = useState("");
  const [status, setStatus] = useState("Камерата е готова за старт.");
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);

  const stopTracks = () => {
    streamRef.current?.getTracks?.().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const closePeer = () => {
    try {
      peerRef.current?.close();
    } catch {
      /* ignore */
    }
    peerRef.current = null;
  };

  const postSignal = async (kind, payload) => {
    const sessionId = sessionRef.current?.id;
    if (!sessionId) return;
    await axiosInstance.post(API_PATHS.TEAM_MATCH_CAMERA_SIGNAL(teamIdNum, matchIdNum, sessionId), {
      from_role: "camera",
      kind,
      payload: payload == null ? null : JSON.stringify(payload),
    });
  };

  const startPeer = async () => {
    closePeer();
    const stream = streamRef.current;
    if (!stream) return;
    const pc = createPeer();
    peerRef.current = pc;
    stream.getVideoTracks().forEach((track) => pc.addTrack(track, stream));
    pc.onicecandidate = (event) => {
      if (event.candidate) postSignal("ice", event.candidate.toJSON()).catch(() => {});
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await limitLiveVideo(pc);
    await postSignal("offer", { type: offer.type, sdp: offer.sdp });
    setStatus("Записът върви. Чакаме таблета.");
  };

  const uploadChunk = (blob, seq) => {
    queueRef.current = queueRef.current.then(async () => {
      const sessionId = sessionRef.current?.id;
      if (!sessionId || !blob || blob.size <= 0) return;
      await axiosInstance.post(
        API_PATHS.TEAM_MATCH_CAMERA_CHUNK(teamIdNum, matchIdNum, sessionId),
        blob,
        {
          params: { seq },
          headers: { "Content-Type": blob.type || "application/octet-stream" },
          transformRequest: [(data) => data],
        },
      );
    });
    return queueRef.current;
  };

  const startRecording = async () => {
    setBusy(true);
    setError("");
    try {
      const mime = pickRecorderMime();
      if (!mime) throw new Error("Този браузър не може да записва видео.");
      const stream = streamRef.current || (await openMatchCamera());
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      const res = await axiosInstance.post(API_PATHS.TEAM_MATCH_CAMERA_START(teamIdNum, matchIdNum), {
        mime_type: mime,
        camera_behind_our_team: true,
      });
      const live = res.data?.live;
      if (!live?.id) throw new Error("Записът не стартира.");
      sessionRef.current = live;
      seqRef.current = 0;
      signalAfterRef.current = 0;
      startedAtRef.current = Date.now();
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 700000 });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (!event.data || event.data.size <= 0) return;
        const seq = seqRef.current;
        seqRef.current += 1;
        uploadChunk(event.data, seq).catch((err) => {
          setError(normalizeError(err, "Видео сегментът не се качи."));
        });
      };
      recorder.start(2500);
      setRecording(true);
      setStatus("Записът върви.");
      await startPeer();
    } catch (err) {
      setError(normalizeError(err, "Камерата не стартира."));
    } finally {
      setBusy(false);
    }
  };

  const stopRecording = async () => {
    setBusy(true);
    try {
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        await new Promise((resolve) => {
          recorder.onstop = resolve;
          recorder.stop();
        });
      }
      await queueRef.current.catch(() => {});
      const sessionId = sessionRef.current?.id;
      if (sessionId) {
        await axiosInstance.post(API_PATHS.TEAM_MATCH_CAMERA_STOP(teamIdNum, matchIdNum, sessionId));
      }
      closePeer();
      setRecording(false);
      setStatus("Записът е спрян и е запазен.");
    } catch (err) {
      setError(normalizeError(err, "Записът не спря чисто."));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const stream = await openMatchCamera();
        if (!alive) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        if (alive) setError(normalizeError(err, "Разрешете камерата на телефона."));
      }
    })();
    return () => {
      alive = false;
      try {
        recorderRef.current?.stop();
      } catch {
        /* ignore */
      }
      closePeer();
      stopTracks();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!recording) return undefined;
    const tick = setInterval(() => {
      if (!startedAtRef.current) return;
      setElapsed(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    }, 1000);
    return () => clearInterval(tick);
  }, [recording]);

  useEffect(() => {
    if (!recording) return undefined;
    const sendFrame = () => {
      const sessionId = sessionRef.current?.id;
      const video = videoRef.current;
      if (!sessionId || !video || video.readyState < 2 || frameBusyRef.current) return;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      if (width < 16 || height < 16) return;
      const canvas = canvasRef.current || document.createElement("canvas");
      canvasRef.current = canvas;
      const scale = Math.min(1, 640 / width);
      canvas.width = Math.max(16, Math.round(width * scale));
      canvas.height = Math.max(16, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frameBusyRef.current = true;
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            frameBusyRef.current = false;
            return;
          }
          axiosInstance
            .post(API_PATHS.TEAM_MATCH_CAMERA_FRAME(teamIdNum, matchIdNum, sessionId), blob, {
              headers: { "Content-Type": "image/jpeg" },
              transformRequest: [(data) => data],
            })
            .catch(() => {})
            .finally(() => {
              frameBusyRef.current = false;
            });
        },
        "image/jpeg",
        0.62,
      );
    };
    const timer = setInterval(sendFrame, 800);
    return () => clearInterval(timer);
  }, [recording, teamIdNum, matchIdNum]);

  useEffect(() => {
    if (!recording) return undefined;
    const poll = setInterval(async () => {
      const sessionId = sessionRef.current?.id;
      const pc = peerRef.current;
      if (!sessionId || !pc) return;
      try {
        const res = await axiosInstance.get(API_PATHS.TEAM_MATCH_CAMERA_SIGNALS(teamIdNum, matchIdNum, sessionId), {
          params: { after_id: signalAfterRef.current },
        });
        for (const row of res.data || []) {
          signalAfterRef.current = Math.max(signalAfterRef.current, Number(row.id) || 0);
          if (row.from_role !== "viewer") continue;
          if (row.kind === "viewer-ready") {
            await startPeer();
            setStatus("Таблетът се свързва.");
          } else if (row.kind === "answer") {
            const answer = parseSignalPayload(row.payload);
            if (answer) await pc.setRemoteDescription(answer);
            setStatus("Таблетът вижда мача.");
          } else if (row.kind === "ice") {
            const ice = parseSignalPayload(row.payload);
            if (ice) await pc.addIceCandidate(ice).catch(() => {});
          }
        }
      } catch {
        /* keep recording even if signaling blips */
      }
    }, 1200);
    return () => clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, teamIdNum, matchIdNum]);

  return (
    <section className="matchCameraPage">
      <div className="matchCameraTop">
        <Link to={`/coach/teams/${teamIdNum}/matches/${matchIdNum}/live`} className="matchLiveBack">
          Към таблета
        </Link>
        <strong>Камера зад нашия отбор</strong>
        <span>{recording ? formatCameraOffset(elapsed) : "спряна"}</span>
      </div>
      <video ref={videoRef} className="matchCameraPreview" playsInline muted autoPlay />
      <p className="matchCameraStatus">{status}</p>
      {error ? <p className="matchCameraError">{error}</p> : null}
      <p className="matchCameraHint">
        Поставете телефона зад основната линия на нашия отбор, така че цялото игрище да е в кадър.
      </p>
      <div className="matchCameraActions">
        {!recording ? (
          <button type="button" className="matchCameraStart" disabled={busy} onClick={startRecording}>
            Започни записа
          </button>
        ) : (
          <button type="button" className="matchCameraStop" disabled={busy} onClick={stopRecording}>
            Спри и запази
          </button>
        )}
      </div>
    </section>
  );
}
