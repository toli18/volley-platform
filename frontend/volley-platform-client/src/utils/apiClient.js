// src/utils/apiClient.js
import axiosLib from "axios";
import { resolveApiBaseUrl } from "./apiBaseUrl";

const API_BASE_URL = resolveApiBaseUrl();

export const axiosInstance = axiosLib.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
});

// legacy alias
export const axios = axiosInstance;

function getStoredToken() {
  return (
    localStorage.getItem("access_token") ||
    localStorage.getItem("token") ||
    null
  );
}

function getParentSessionToken() {
  return localStorage.getItem("parent_access_token");
}

function getTeamRoomSessionToken() {
  return localStorage.getItem("athlete_room_access_token");
}

/** Mirrors utils/auth clearAuth — kept inline to avoid circular imports (auth.js re-exports apiClient). */
function clearAuthStorage() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("token");
  localStorage.removeItem("role");
  localStorage.removeItem("user");
  localStorage.removeItem("vp_last_portal");
}

// attach token
axiosInstance.interceptors.request.use((config) => {
  const url = String(config.url || "");
  config.headers = config.headers || {};

  // Blob/binary GET не трябва да носят Content-Type: application/json.
  // Keep JSON Content-Type for POST/PUT bodies that still expect application/json.
  const method = String(config.method || "get").toLowerCase();
  if (
    (config.responseType === "blob" || config.responseType === "arraybuffer") &&
    (method === "get" || method === "head" || config.data == null || config.data === "")
  ) {
    delete config.headers["Content-Type"];
  }

  if (url.includes("/parent-portal/me")) {
    const parentToken = getParentSessionToken();
    if (parentToken) {
      config.headers.Authorization = `Bearer ${parentToken}`;
    } else {
      delete config.headers.Authorization;
    }
    return config;
  }

  if (url.includes("/athlete-room/me") || url.includes("/athlete-room/push/")) {
    const roomToken = getTeamRoomSessionToken();
    if (roomToken) config.headers.Authorization = `Bearer ${roomToken}`;
    return config;
  }

  if (
    url.includes("/parent-auth/") ||
    url.includes("/athlete-room-auth/") ||
    url.includes("/api/public/") ||
    /\/parent-portal\/[^/]+/.test(url)
  ) {
    return config;
  }

  const coachToken = getStoredToken();
  if (coachToken) config.headers.Authorization = `Bearer ${coachToken}`;
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url || "");
    const path = typeof window !== "undefined" ? window.location.pathname || "" : "";
    const isAuthLoginCall = reqUrl.includes("/auth/login");
    const isParentSessionCall = reqUrl.includes("/parent-portal/me");
    const isTeamRoomSessionCall = reqUrl.includes("/athlete-room/me");
    const isParentPublicPath = path.startsWith("/parent");
    const isTeamRoomPublicPath = path.startsWith("/room");
    if (status === 401 && typeof window !== "undefined") {
      if (isParentSessionCall || (isParentPublicPath && getParentSessionToken())) {
        localStorage.removeItem("parent_access_token");
        localStorage.removeItem("vp_last_portal");
        if (path !== "/login") {
          window.location.replace("/login?role=parent&session=expired");
        }
      } else if (isTeamRoomSessionCall || (isTeamRoomPublicPath && getTeamRoomSessionToken())) {
        localStorage.removeItem("athlete_room_access_token");
        localStorage.removeItem("vp_last_portal");
        if (path !== "/login") {
          window.location.replace("/login?role=athlete&session=expired");
        }
      } else if (getStoredToken() && !isAuthLoginCall && path !== "/login") {
        clearAuthStorage();
        window.location.replace("/login?session=expired");
      }
    }
    return Promise.reject(error);
  }
);

export const apiClient = async (path, options = {}) => {
  const method = (options.method || "GET").toUpperCase();
  const res = await axiosInstance.request({
    url: path,
    method,
    params: options.params,
    data: options.data,
    headers: options.headers,
  });
  return res.data;
};

// legacy alias expected in some places
export const apiJson = apiClient;

export default axiosInstance;
