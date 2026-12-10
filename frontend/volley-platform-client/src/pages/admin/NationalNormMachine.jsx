// src/pages/admin/NationalNormMachine.jsx
import { useEffect, useMemo, useState } from "react";

import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { AdminHero, AdminSection, Button, Card, EmptyState } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import { normalizeError } from "../../utils/normalizeError";
import "../../components/assessment/assessment.css";

const GENDER_LABELS = { male: "Момчета", female: "Момичета" };
const COVERAGE_THRESHOLD = 25;
const U14_PLUS = new Set(["U14", "U15", "U16", "U17", "U18", "U19"]);

const AGE_TABS = [
  { id: "", label: "Всички" },
  { id: "U9", label: "U9" },
  { id: "U10", label: "U10" },
  { id: "U11", label: "U11" },
  { id: "U12", label: "U12" },
  { id: "U13", label: "U13" },
  { id: "U14+", label: "U14+" },
];

const CONFIDENCE = {
  high: { label: "Високо", cls: "uiBadge--success" },
  medium: { label: "Средно", cls: "uiBadge--info" },
  low: { label: "Ниско", cls: "uiBadge--warning" },
  indicative: { label: "Индикативно", cls: "uiBadge--danger" },
};

const fmtNum = (v, digits = 1) =>
  v == null || Number.isNaN(Number(v)) ? "—" : Number(v).toFixed(digits);

function csvEscape(value) {
  const s = value == null ? "" : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function NationalNormMachine() {
  const toast = useToast();
  const [data, setData] = useState({ cells: [], min_display_sample: 5, min_trust_sample: 20 });
  const [battery, setBattery] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState("");

  const [gender, setGender] = useState("");
  const [ageBand, setAgeBand] = useState("");
  const [testCode, setTestCode] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await axiosInstance.get(API_PATHS.ASSESSMENT_BATTERY).catch(() => ({ data: [] }));
        if (alive) setBattery(Array.isArray(res.data) ? res.data : []);
      } catch {
        /* батерията е по избор за филтъра */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const load = async () => {
    try {
      setLoading(true);
      setError("");
      const params = {};
      if (gender) params.gender = gender;
      if (ageBand && ageBand !== "U14+") params.age_band = ageBand;
      if (testCode) params.test_code = testCode;
      const res = await axiosInstance.get(API_PATHS.ASSESSMENT_NATIONAL_NORMS, { params });
      setData(res.data || { cells: [] });
    } catch (err) {
      setError(normalizeError(err, "Неуспешно зареждане на машината за норми."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gender, ageBand, testCode]);

  const cellKey = (c) => `${c.test_code}|${c.age_band}|${c.gender}`;

  const replaceCell = (updated) => {
    setData((prev) => ({
      ...prev,
      cells: prev.cells.map((c) => (cellKey(c) === cellKey(updated) ? { ...c, ...updated } : c)),
    }));
  };

  const approve = async (c) => {
    setBusyKey(cellKey(c));
    try {
      const res = await axiosInstance.post(API_PATHS.ASSESSMENT_NATIONAL_NORMS_APPROVE, {
        test_code: c.test_code,
        age_band: c.age_band,
        gender: c.gender,
      });
      replaceCell(res.data);
      toast.success("Нормата е одобрена като официална основа.");
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно одобрение."));
    } finally {
      setBusyKey("");
    }
  };

  const revoke = async (c) => {
    setBusyKey(cellKey(c));
    try {
      const res = await axiosInstance.post(API_PATHS.ASSESSMENT_NATIONAL_NORMS_REVOKE, {
        test_code: c.test_code,
        age_band: c.age_band,
        gender: c.gender,
      });
      replaceCell(res.data);
      toast.success("Одобрението е оттеглено.");
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно оттегляне."));
    } finally {
      setBusyKey("");
    }
  };

  const recompute = async () => {
    setBusyKey("__recompute__");
    try {
      const params = {};
      if (gender) params.gender = gender;
      if (ageBand && ageBand !== "U14+") params.age_band = ageBand;
      if (testCode) params.test_code = testCode;
      const res = await axiosInstance.post(API_PATHS.ASSESSMENT_NATIONAL_NORMS_RECOMPUTE, null, { params });
      setData(res.data || { cells: [] });
      toast.success("Нормите са преизчислени.");
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно преизчисляване."));
    } finally {
      setBusyKey("");
    }
  };

  const minTrust = data.min_trust_sample ?? 20;

  const cells = useMemo(() => {
    const list = Array.isArray(data.cells) ? data.cells : [];
    if (ageBand === "U14+") return list.filter((c) => U14_PLUS.has(c.age_band));
    return list;
  }, [data.cells, ageBand]);

  const scoreableTests = useMemo(
    () => battery.filter((t) => t.category !== "anthropometry" && t.direction !== "context"),
    [battery]
  );

  const exportCsv = () => {
    if (!cells.length) {
      toast.error("Няма данни за експорт с текущите филтри.");
      return;
    }
    const headers = [
      "test_code",
      "test_name",
      "unit",
      "age_band",
      "gender",
      "n",
      "mean",
      "std",
      "p20",
      "p40",
      "p60",
      "p80",
      "regions_count",
      "clubs_count",
      "confidence",
      "is_approved",
      "trust_ready",
      "mean_score_2022",
      "mean_label_2022",
    ];
    const lines = [headers.join(",")];
    for (const c of cells) {
      lines.push(
        [
          c.test_code,
          c.test_name,
          c.unit,
          c.age_band,
          c.gender,
          c.n,
          c.mean,
          c.std,
          c.p20,
          c.p40,
          c.p60,
          c.p80,
          c.regions_count,
          c.clubs_count,
          c.confidence,
          c.is_approved,
          c.trust_ready,
          c.mean_score_2022,
          c.mean_label_2022,
        ]
          .map(csvEscape)
          .join(",")
      );
    }
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `national-norms-${ageBand || "all"}-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Експортирани ${cells.length} реда.`);
  };

  return (
    <div className="uiPage adminTheme">
      <AdminHero
        title="Машина за национални норми"
        subtitle="Живата българска летва по възраст и пол — до стандарт 2022. Одобрената норма става официална основа за оценката."
        actions={
          <>
            <Button variant="secondary" onClick={exportCsv} disabled={!cells.length || loading}>
              Експорт CSV
            </Button>
            <Button variant="secondary" onClick={recompute} disabled={busyKey === "__recompute__"}>
              {busyKey === "__recompute__" ? "Преизчислява…" : "Преизчисли"}
            </Button>
          </>
        }
      />

      <div className="adminFilterTabs" role="tablist" aria-label="Възрастова група">
        {AGE_TABS.map((tab) => {
          const active = ageBand === tab.id;
          return (
            <button
              key={tab.id || "all"}
              type="button"
              role="tab"
              aria-selected={active}
              className={`adminFilterTab${active ? " is-active" : ""}`}
              onClick={() => setAgeBand(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <AdminSection title="Филтри">
        <div className="assessToolbar">
          <label className="assessField">
            <span>Пол</span>
            <select value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="">Всички</option>
              <option value="female">Момичета</option>
              <option value="male">Момчета</option>
            </select>
          </label>
          <label className="assessField">
            <span>Тест</span>
            <select value={testCode} onChange={(e) => setTestCode(e.target.value)}>
              <option value="">Всички</option>
              {scoreableTests.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </AdminSection>

      {loading ? (
        <p className="assessMuted">Зареждане…</p>
      ) : error ? (
        <EmptyState title="Грешка" description={error} />
      ) : !cells.length ? (
        <EmptyState
          title="Още няма достатъчно данни"
          description={`Клетка светва от ${data.min_display_sample} деца (индикативно). Натрупайте резултати по възраст и пол.`}
        />
      ) : (
        <Card className="uiCard--padded">
          <div className="assessGridWrap">
            <table className="assessGrid normMachineTable">
              <thead>
                <tr>
                  <th className="assessStickyCol">Тест</th>
                  <th>Възр./Пол</th>
                  <th>Деца</th>
                  <th>Жива норма (средно ± откл.)</th>
                  <th>Разпределение (p20–p80)</th>
                  <th>Покритие</th>
                  <th>Увереност</th>
                  <th>Спрямо 2022</th>
                  <th>Статус</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {cells.map((c) => {
                  const key = cellKey(c);
                  const conf = CONFIDENCE[c.confidence] || null;
                  const participation =
                    c.eligible_athletes > 0 ? Math.round((c.n / c.eligible_athletes) * 100) : null;
                  const coveragePct = Math.max(
                    0,
                    Math.min(100, Math.round((Number(c.n || 0) / COVERAGE_THRESHOLD) * 100))
                  );
                  return (
                    <tr key={key}>
                      <th className="assessStickyCol assessAthleteName" title={c.test_name}>
                        {c.test_name || c.test_code}
                        {c.unit ? <span className="rawUnit"> ({c.unit})</span> : null}
                      </th>
                      <td>
                        {c.age_band} · {GENDER_LABELS[c.gender] || c.gender}
                      </td>
                      <td>
                        <strong>{c.n}</strong>
                        {participation != null ? (
                          <span className="rawUnit"> ({participation}%)</span>
                        ) : null}
                      </td>
                      <td>
                        <strong>{fmtNum(c.mean)}</strong>
                        <span className="rawUnit"> ± {fmtNum(c.std)}</span>
                      </td>
                      <td className="rawUnit">
                        {fmtNum(c.p20)} · {fmtNum(c.p40)} · {fmtNum(c.p60)} · {fmtNum(c.p80)}
                      </td>
                      <td>
                        <div className="adminCoverageBar" title={`${c.n || 0} / ${COVERAGE_THRESHOLD} деца`}>
                          <div className="adminCoverageBarTrack">
                            <div
                              className={`adminCoverageBarFill${coveragePct >= 100 ? " is-full" : ""}`}
                              style={{ width: `${coveragePct}%` }}
                            />
                          </div>
                          <div className="adminCoverageBarMeta">
                            <span>
                              {c.n || 0}/{COVERAGE_THRESHOLD}
                            </span>
                            <span className="rawUnit">
                              {c.regions_count} рег. · {c.clubs_count} кл.
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{conf ? <span className={`uiBadge ${conf.cls}`}>{conf.label}</span> : "—"}</td>
                      <td>
                        {c.has_2022 && c.mean_score_2022 != null ? (
                          <span title="Къде ляга нашето средно по скалата на 2022">
                            {fmtNum(c.mean_score_2022)} · {c.mean_label_2022}
                          </span>
                        ) : (
                          <span className="rawUnit">няма 2022</span>
                        )}
                      </td>
                      <td>
                        {c.is_approved ? (
                          <span className="uiBadge uiBadge--success">Официална</span>
                        ) : c.trust_ready ? (
                          <span className="uiBadge uiBadge--info">Готова за одобрение</span>
                        ) : (
                          <span className="uiBadge uiBadge--warning">Индикативна</span>
                        )}
                      </td>
                      <td>
                        {c.is_approved ? (
                          <Button variant="secondary" disabled={busyKey === key} onClick={() => revoke(c)}>
                            Оттегли
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            disabled={busyKey === key || !c.trust_ready}
                            title={
                              c.trust_ready
                                ? "Одобри като официална основа"
                                : `Нужни са поне ${minTrust} деца`
                            }
                            onClick={() => approve(c)}
                          >
                            Одобри
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="assessMuted rawLegend">
            „Жива норма" е българската летва от реалните резултати (последна стойност на дете). Светва от{" "}
            {data.min_display_sample} деца (индикативно); става официална основа от {minTrust} деца, и то само
            след одобрение тук. Покритието показва напредък към прага от {COVERAGE_THRESHOLD} деца.
          </p>
        </Card>
      )}
    </div>
  );
}
