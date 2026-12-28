const ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];

export function pickRecorderMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function parseServerTime(value) {
  if (!value) return NaN;
  const raw = String(value);
  if (/Z$|[+-]\d{2}:\d{2}$/.test(raw)) return Date.parse(raw);
  return Date.parse(`${raw}Z`);
}

export function cameraOffsetSec(camera) {
  if (!camera?.started_at) return null;
  const started = parseServerTime(camera.started_at);
  if (!Number.isFinite(started)) return null;
  const end = camera.status === "stopped" && camera.stopped_at ? parseServerTime(camera.stopped_at) : Date.now();
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - started) / 1000));
}

export function formatCameraOffset(sec) {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function parseSignalPayload(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createPeer() {
  return new RTCPeerConnection({
    iceServers: ICE_SERVERS,
    bundlePolicy: "max-bundle",
  });
}

export async function limitLiveVideo(pc) {
  const sender = pc.getSenders().find((row) => row.track?.kind === "video");
  if (!sender) return;
  const track = sender.track;
  if (track) track.contentHint = "motion";
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = 650000;
    params.encodings[0].maxFramerate = 20;
    params.degradationPreference = "maintain-framerate";
    await sender.setParameters(params);
  } catch {
    /* some browsers apply bitrate only after negotiation */
  }
}

export async function openMatchCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Този браузър не може да отвори камерата.");
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: "environment" },
      width: { ideal: 854, max: 960 },
      height: { ideal: 480, max: 540 },
      frameRate: { ideal: 20, max: 24 },
    },
  });
}
