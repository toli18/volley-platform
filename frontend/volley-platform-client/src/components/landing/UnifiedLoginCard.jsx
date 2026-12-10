import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { useToast } from "../ToastProvider";
import { Button, Input } from "../ui";
import PortalLoginRememberRow from "../auth/PortalLoginRememberRow";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { getParentToken, parentPortalPath, setParentToken } from "../../utils/parentAuth";
import { getTeamRoomToken, setTeamRoomToken, teamRoomPortalPath } from "../../utils/teamRoomAuth";
import {
  clearRememberedLogin,
  loadRememberedLogin,
  saveRememberedLogin,
} from "../../utils/portalLoginRemember";

const TABS = [
  { id: "coach", label: "Треньор / Клуб", role: "coach" },
  { id: "athlete", label: "Състезател", role: "athlete" },
  { id: "parent", label: "Родител", role: "parent" },
];

function roleToTab(role) {
  const r = String(role || "").toLowerCase();
  if (r === "athlete" || r === "room") return "athlete";
  if (r === "parent") return "parent";
  return "coach";
}

function CoachForm({ sessionHint }) {
  const navigate = useNavigate();
  const { user, login } = useAuth();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const landingFor = (u) => {
    const raw = u?.role;
    const role = String(raw && typeof raw === "object" ? raw.value : raw || "").toLowerCase();
    return role.includes("admin") ? "/admin" : "/";
  };

  useEffect(() => {
    if (user) navigate(landingFor(user), { replace: true });
  }, [user, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await login(email, password);
      if (result?.success) {
        toast.success("Успешен вход.");
        navigate(landingFor(result.user), { replace: true });
      } else {
        const message = result?.error || "Невалиден имейл или парола. Моля, опитай отново.";
        setError(message);
        toast.error(message);
      }
    } catch {
      const message = "Невалиден имейл или парола. Моля, опитай отново.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="landingLoginForm" onSubmit={handleSubmit}>
      {sessionHint ? <div className="uiAlert uiAlert--info">{sessionHint}</div> : null}
      {error ? <div className="uiAlert uiAlert--danger">{error}</div> : null}
      <Input
        label="Имейл"
        type="email"
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          if (error) setError("");
        }}
        required
        placeholder="ваш@имейл.com"
        autoComplete="email"
      />
      <Input
        label="Парола"
        type="password"
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          if (error) setError("");
        }}
        required
        placeholder="Въведете парола"
        autoComplete="current-password"
      />
      <Button type="submit" disabled={loading} block>
        {loading ? "Влизане..." : "Влез"}
      </Button>
    </form>
  );
}

function PhoneBirthForm({ kind, loginPath, onSuccess, sessionHint }) {
  const navigate = useNavigate();
  const remembered = loadRememberedLogin(kind);
  const [phone, setPhone] = useState(remembered.phone);
  const [birthYear, setBirthYear] = useState(remembered.birthYear);
  const [remember, setRemember] = useState(remembered.remember);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState(null);

  const isParent = kind === "parent";

  useEffect(() => {
    if (isParent && getParentToken()) {
      navigate(parentPortalPath(), { replace: true });
    }
    if (!isParent && getTeamRoomToken()) {
      navigate(teamRoomPortalPath(), { replace: true });
    }
  }, [isParent, navigate]);

  const submit = async (athleteId = null) => {
    const parent_phone = phone.trim();
    const year = Number(birthYear);
    if (!parent_phone || !Number.isFinite(year) || year < 1990 || year > 2025) {
      setError(
        isParent
          ? "Въведете телефон и година на раждане на детето (4 цифри)."
          : "Въведете телефон и година на раждане (4 цифри)."
      );
      return;
    }
    try {
      setBusy(true);
      setError("");
      const body = { parent_phone, birth_year: year };
      if (athleteId != null) body.athlete_id = athleteId;
      const res = await axiosInstance.post(loginPath, body);
      const data = res.data || {};
      if (data.needs_selection && Array.isArray(data.candidates) && data.candidates.length) {
        setCandidates(data.candidates);
        return;
      }
      if (!data.access_token) {
        setError("Входът не успя. Проверете данните или се свържете с треньора.");
        return;
      }
      if (remember) saveRememberedLogin(kind, { phone: parent_phone, birthYear: String(year) });
      else clearRememberedLogin(kind);
      onSuccess(data.access_token);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Невалиден телефон или година на раждане.");
      setCandidates(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="landingLoginForm">
      {sessionHint ? <div className="uiAlert uiAlert--info">{sessionHint}</div> : null}
      {!candidates ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="uiLabel" htmlFor={`${kind}-phone`}>
            Телефон на родител
          </label>
          <Input
            id={`${kind}-phone`}
            type="tel"
            autoComplete="tel"
            placeholder="0888 123 456"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <label className="uiLabel" htmlFor={`${kind}-birth`} style={{ marginTop: 12 }}>
            {isParent ? "Година на раждане на детето" : "Година на раждане"}
          </label>
          <Input
            id={`${kind}-birth`}
            type="number"
            inputMode="numeric"
            min={1990}
            max={2025}
            placeholder="напр. 2012"
            value={birthYear}
            onChange={(e) => setBirthYear(e.target.value)}
          />
          {isParent ? (
            <p className="uiHint parentLoginHint">
              Използвайте телефона и годината на раждане, записани при клуба.
            </p>
          ) : null}
          <PortalLoginRememberRow
            kind={kind}
            remember={remember}
            onRememberChange={setRemember}
            phone={phone}
            birthYear={birthYear}
          />
          {error ? <p className="uiErrorText">{error}</p> : null}
          <Button type="submit" disabled={busy} block style={{ marginTop: 14 }}>
            {busy ? "Влизане..." : "Вход"}
          </Button>
        </form>
      ) : (
        <div className="parentLoginSelect">
          <p className="uiHint">
            {isParent
              ? "Намерени са няколко деца с тези данни. Изберете отбор:"
              : "Изберете профил:"}
          </p>
          <div className="parentLoginCandidateList">
            {candidates.map((c) => (
              <button
                key={c.athlete_id}
                type="button"
                className="parentLoginCandidateBtn"
                disabled={busy}
                onClick={() => submit(c.athlete_id)}
              >
                <span className="parentLoginCandidateName">{c.athlete_name}</span>
                {c.teams?.length ? (
                  <span className="parentLoginCandidateTeams">{c.teams.join(", ")}</span>
                ) : null}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            style={{ marginTop: 12 }}
            onClick={() => {
              setCandidates(null);
              setError("");
            }}
          >
            Назад
          </Button>
          {error ? <p className="uiErrorText">{error}</p> : null}
        </div>
      )}
    </div>
  );
}

export default function UnifiedLoginCard() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = useMemo(() => roleToTab(searchParams.get("role")), [searchParams]);

  const sessionHint = useMemo(() => {
    if (searchParams.get("session") === "expired") {
      return "Сесията е изтекла или достъпът е отказан. Влез отново.";
    }
    return "";
  }, [searchParams]);

  const setTab = (tabId) => {
    const next = new URLSearchParams(searchParams);
    const role = TABS.find((t) => t.id === tabId)?.role || "coach";
    if (role === "coach") next.delete("role");
    else next.set("role", role);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="landingLoginCard">
      <div className="landingLoginCardHead">
        <h2 className="landingLoginCardTitle">Вход в платформата</h2>
        <p className="landingLoginCardSub">Изберете профил и влезте с вашите данни.</p>
      </div>
      <div className="landingLoginTabs" role="tablist" aria-label="Тип вход">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`landingLoginTab${activeTab === tab.id ? " is-active" : ""}`}
            onClick={() => setTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="landingLoginTabPanel" role="tabpanel">
        {activeTab === "coach" ? <CoachForm sessionHint={sessionHint} /> : null}
        {activeTab === "athlete" ? (
          <PhoneBirthForm
            kind="room"
            loginPath={API_PATHS.ATHLETE_ROOM_AUTH_LOGIN}
            sessionHint={sessionHint}
            onSuccess={(token) => {
              setTeamRoomToken(token);
              navigate(teamRoomPortalPath(), { replace: true });
            }}
          />
        ) : null}
        {activeTab === "parent" ? (
          <PhoneBirthForm
            kind="parent"
            loginPath={API_PATHS.PARENT_AUTH_LOGIN}
            sessionHint={sessionHint}
            onSuccess={(token) => {
              setParentToken(token);
              navigate(parentPortalPath(), { replace: true });
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
