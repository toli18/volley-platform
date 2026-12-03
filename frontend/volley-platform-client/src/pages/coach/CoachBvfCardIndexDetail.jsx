import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { useAuth } from "../../auth/AuthContext";
import { useToast } from "../../components/ToastProvider";
import { Button, Card, EmptyState, Input, PageHero } from "../../components/ui";
import useClubBvfLink from "../../hooks/useClubBvfLink";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { filterFeesAthletes } from "../../utils/feesAthleteSearch";
import { normalizeError } from "../../utils/normalizeError";
import {
  AGE_LADDER,
  ageGroupLabel,
  ageRuleHint,
  athleteFitsAgeGroup,
  resolveAgeCode,
  sekLicenseCategoryLabel,
} from "../../utils/sekAgeRules";
import { sekCardingWindowForYear, sekSeasonLabel } from "../../utils/sekSeason";

function normalizeRole(user) {
  const r = user?.role;
  if (r && typeof r === "object" && "value" in r) return String(r.value).toLowerCase();
  return String(r || "").toLowerCase();
}

function statusLabel(it) {
  if (!it) return "—";
  if (it.is_signed || it.status === "signed") return "Заключен в СЕК (хартия)";
  if (it.status === "pending_bvf_sign") return "В СЕК · чака заключване от БФВ";
  if (it.status === "synced") return "Свързан със СЕК · съставът се редактира";
  if (it.status === "ready_for_head") return "Заявка към главния";
  if (it.status === "building") return "Пълни се";
  if (it.local_only) return "Локална чернова";
  return "Чернова";
}

function sexLabel(sex) {
  return Number(sex) === 1 ? "Женски" : "Мъжки";
}

function memberAgeNote(m, year, detail) {
  if (m.is_universal) return null;
  if (m.fits_age === false && m.age_reason) return m.age_reason;
  const fit = athleteFitsAgeGroup(
    m.birth_year,
    year,
    detail?.age,
    detail?.age_group,
    detail?.members,
    m.athlete_id,
  );
  return fit.ok ? null : fit.reason;
}

function memberMissing(m, year, detail) {
  return (
    [
      ...(memberAgeNote(m, year, detail) ? [memberAgeNote(m, year, detail)] : []),
      ...(m.checklist || [])
        .filter((c) => !c.ok && c.key !== "any_doc")
        .map((c) => c.label),
    ].join(", ") || "—"
  );
}

function teamLabelsForMember(m, detail) {
  const seen = new Set();
  const labels = [];
  const add = (value) => {
    const s = String(value || "").trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    labels.push(s);
  };
  for (const x of m?.team_labels || []) add(x);
  add(ageGroupLabel(resolveAgeCode(detail?.age, detail?.age_group)));
  const order = AGE_LADDER.map((code) => ageGroupLabel(code));
  labels.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  if (m?.is_universal) labels.push("универсален");
  return labels;
}

function teamsCell(m, detail) {
  const labels = teamLabelsForMember(m, detail);
  if (!labels.length) return "—";
  return labels.join(", ");
}

function Form03SekCell({ m, isHead, busy, onPush }) {
  if (m.has_form_03_in_sek || (m.has_form_03 && !m.can_push_form_03)) {
    return (
      <span title="Форма 03 е в профила в СЕК">✓</span>
    );
  }
  if (m.can_push_form_03 || m.has_signed_form_03_local) {
    if (!isHead) {
      return (
        <span title="Има подписана форма — главният треньор я качва в СЕК">+</span>
      );
    }
    return (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={busy}
        title="Качи подписаната Форма 03 в профила в СЕК"
        onClick={() => onPush(m.athlete_id, m.athlete_name)}
      >
        +
      </Button>
    );
  }
  return (
    <span title="Няма подписана Форма 03 за сезона" style={{ color: "#b91c1c", fontWeight: 700 }}>
      −
    </span>
  );
}

export default function CoachBvfCardIndexDetail() {
  const { localId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const { permanent, tokenBody } = useClubBvfLink();
  const role = normalizeRole(user);
  const isHead =
    role === "club_head_coach" || role === "platform_admin" || role === "federation_admin";

  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [eligible, setEligible] = useState([]);
  const [eligibleLoading, setEligibleLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [requestNote, setRequestNote] = useState("");

  const year = detail?.year || new Date().getFullYear();

  const memberIds = useMemo(
    () => new Set((detail?.members || []).map((m) => m.athlete_id)),
    [detail],
  );

  const availableAthletes = useMemo(
    () =>
      eligible.filter((a) => {
        if (memberIds.has(a.id)) return false;
        if (a.is_universal) return true;
        const fit = athleteFitsAgeGroup(
          a.birth_year,
          year,
          detail?.age,
          detail?.age_group,
          detail?.members,
        );
        return fit.ok;
      }),
    [eligible, memberIds, year, detail],
  );

  const filteredAthletes = useMemo(
    () => filterFeesAthletes(availableAthletes, search),
    [availableAthletes, search],
  );

  const cardingWindow = useMemo(() => {
    if (detail?.sek_carding_window && typeof detail.sek_carding_window === "object") {
      const w = detail.sek_carding_window;
      if (w.open === false) {
        return {
          open: false,
          startLabel: w.start_label || null,
          message: w.message || sekCardingWindowForYear(detail.year).message,
        };
      }
      if (w.known) {
        return { open: true, startLabel: w.start_label || null, message: null };
      }
    }
    return sekCardingWindowForYear(detail?.year);
  }, [detail]);
  const sekSubmitBlocked = cardingWindow?.open === false;

  const showSearchDropdown = searchOpen && detail?.can_edit && availableAthletes.length > 0;

  const loadDetail = useCallback(async () => {
    if (!localId) return null;
    const res = await axiosInstance.get(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_DETAIL(localId));
    setDetail(res.data);
    return res.data;
  }, [localId]);

  const loadEligible = useCallback(async () => {
    if (!localId) return;
    setEligibleLoading(true);
    try {
      const elig = await axiosInstance.get(API_PATHS.BVF_ADMIN_CARD_INDEXES_ELIGIBLE, {
        params: {
          require_form_03: false,
          local_id: Number(localId),
        },
      });
      setEligible(elig.data?.athletes || []);
    } catch {
      setEligible([]);
    } finally {
      setEligibleLoading(false);
    }
  }, [localId]);

  const loadAll = useCallback(
    async ({ blockPage } = { blockPage: true }) => {
      if (!localId) return;
      if (blockPage) setLoading(true);
      const eligP = loadEligible();
      try {
        await loadDetail();
      } catch (err) {
        setDetail(null);
        setEligible([]);
        const status = err?.response?.status;
        toast.error(
          normalizeError(
            err,
            status === 403
              ? "Нямаш достъп до този картотечен отбор."
              : "Неуспешно зареждане на отбора.",
          ),
        );
        if (status === 403 || status === 404) {
          navigate("/coach/bvf-card-indexes", { replace: true });
        }
      } finally {
        if (blockPage) setLoading(false);
      }
      await eligP;
    },
    [localId, loadDetail, loadEligible, navigate, toast],
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const addAthlete = async (athleteId) => {
    if (!athleteId) return;
    const row = eligible.find((a) => a.id === athleteId);
    if (!row?.is_universal) {
      const fit = athleteFitsAgeGroup(
        row?.birth_year,
        year,
        detail?.age,
        detail?.age_group,
        detail?.members,
      );
      if (!fit.ok) {
        toast.error(fit.reason || "Не отговаря на възрастта на отбора.");
        return;
      }
    }
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_ADD(localId), {
        athlete_ids: [athleteId],
      });
      const added = Number(res.data?.added || 0);
      if (added) {
        toast.success("Добавен в локалния състав.");
        setEligible((prev) => prev.filter((a) => a.id !== athleteId));
        if (row) {
          setDetail((d) =>
            d
              ? {
                  ...d,
                  members: [
                    ...(d.members || []).filter((m) => m.athlete_id !== athleteId),
                    {
                      athlete_id: row.id,
                      athlete_name: row.athlete_name,
                      bvf_player_id: row.bvf_player_id,
                      bvf_player_number: row.bvf_player_number,
                      synced: false,
                      ready: true,
                      has_form_03: Boolean(row.has_form_03),
                      has_signed_form_03_local: Boolean(row.has_form_03),
                      has_form_03_in_sek: false,
                      can_push_form_03: Boolean(row.has_form_03),
                      fits_age: true,
                      is_universal: Boolean(row.is_universal),
                      birth_year: row.birth_year,
                      teams_count: Number(row.teams_count || 0) + 1,
                      team_labels: row.team_labels || [],
                      checklist: [],
                    },
                  ],
                }
              : d,
          );
        }
        setSearch("");
        setSearchOpen(false);
        loadDetail().catch(() => {});
      } else if (res.data?.errors?.length) {
        toast.error(res.data.errors.slice(0, 3).join("; "));
      } else {
        toast.error("Състезателят не беше добавен.");
      }
      setSearch("");
      setSearchOpen(false);
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно добавяне."));
    } finally {
      setBusy(false);
    }
  };

  const removeAthlete = async (athleteId, name) => {
    if (!window.confirm(`Премахни ${name || "състезателя"} от локалния състав?`)) return;
    const row = (detail?.members || []).find((m) => m.athlete_id === athleteId);
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_REMOVE(localId), {
        athlete_ids: [athleteId],
        ...tokenBody(token),
      });
      if (res.data?.sek_errors?.length) {
        toast.error(
          `${res.data.sek_errors[0]} Локално е премахнат; провери лиценза в db.bvf.bg.`,
        );
      } else {
        toast.success(
          res.data?.sek_removed
            ? "Премахнат от състава и от лиценза в СЕК."
            : "Премахнат от локалния състав.",
        );
      }
      setDetail((d) =>
        d ? { ...d, members: (d.members || []).filter((m) => m.athlete_id !== athleteId) } : d,
      );
      setEligible((prev) => {
        if (prev.some((a) => a.id === athleteId) || !row) return prev;
        return [
          {
            id: row.athlete_id,
            athlete_name: row.athlete_name,
            bvf_player_id: row.bvf_player_id,
            bvf_player_number: row.bvf_player_number,
            birth_year: row.birth_year,
            has_form_03: row.has_form_03,
            teams_count: Math.max(0, Number(row.teams_count || 1) - 1),
            team_labels: row.team_labels || [],
          },
          ...prev,
        ];
      });
      loadDetail().catch(() => {});
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно премахване."));
    } finally {
      setBusy(false);
    }
  };

  const requestHead = async () => {
    if (!window.confirm("Изпращаш заявка към главния треньор за запис в СЕК?")) return;
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_REQUEST(localId), {
        note: requestNote || null,
      });
      toast.success(res.data?.message || "Заявката е изпратена.");
      setRequestNote("");
      await loadAll({ blockPage: false });
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешна заявка."));
    } finally {
      setBusy(false);
    }
  };

  const reopen = async () => {
    try {
      setBusy(true);
      await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_REOPEN(localId), {
        note: "Върнат за корекции",
      });
      toast.success("Отборът е върнат на треньора.");
      await loadAll({ blockPage: false });
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно връщане."));
    } finally {
      setBusy(false);
    }
  };

  const showPlayerSyncToast = (data) => {
    const failed = Number(data?.players_failed || 0);
    const skipped = Number(data?.players_skipped || 0);
    const syncRows = Array.isArray(data?.player_sync) ? data.player_sync : [];
    const noSekId = syncRows.filter(
      (r) =>
        r?.status === "skipped" &&
        String(r?.detail || "").includes("Няма СЕК id"),
    );
    const msg =
      data?.message ||
      `В СЕК: ${data?.sek_roster_count ?? "?"}, добавени ${data?.players_added ?? 0}.`;
    const syncErrors = syncRows.filter((r) => r?.status === "error");
    if (failed > 0 || syncErrors.length) {
      const extra = syncErrors
        .map((r) => `${r?.athlete_name || "?"}: ${r?.detail || "грешка"}`)
        .slice(0, 4)
        .join("; ");
      toast.error(extra ? `${msg} ${extra}${syncErrors.length > 4 ? "…" : ""}` : msg);
    } else if (noSekId.length) {
      const names = noSekId
        .map((r) => r?.athlete_name || `#${r?.athlete_id}`)
        .filter(Boolean)
        .slice(0, 4)
        .join(", ");
      toast.error(
        `${msg} Не са изпратени към лиценза (няма БФВ id в профила): ${names}${noSekId.length > 4 ? "…" : ""}. Отвори профила → СЕК → „Свържи по ЕГН“ или „Създай в СЕК“.`,
      );
    } else if (skipped > 0 && (data?.players_added ?? 0) === 0) {
      toast.error(`${msg} Провери съобщението за пропуснати редове (player_sync).`);
    } else {
      toast.success(msg);
    }
  };

  const syncRosterToSek = async () => {
    if (!detail?.bvf_sek_license_id) {
      toast.error("Няма свързан лиценз в СЕК. Първо „Импортирай“.");
      return;
    }
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_SYNC_SEK(localId), {
        ...tokenBody(token),
      });
      showPlayerSyncToast(res.data);
      await loadAll({ blockPage: false });
    } catch (err) {
      toast.error(normalizeError(err, "Синхронизацията с СЕК не успя."));
    } finally {
      setBusy(false);
    }
  };

  const pushForm03ToSek = async (athleteId, name) => {
    if (
      !window.confirm(
        `Качване на подписана Форма 03 в СЕК за ${name || "състезателя"}?\n\nНужен е write API ключ.`,
      )
    ) {
      return;
    }
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_PUSH_FORM_03(localId), {
        athlete_id: athleteId,
        ...tokenBody(token),
      });
      const st = res.data?.status;
      if (st === "already_in_sek") {
        toast.success("Формата вече е в СЕК.");
      } else {
        toast.success("Форма 03 е качена в СЕК.");
      }
      await loadAll({ blockPage: false });
    } catch (err) {
      toast.error(normalizeError(err, "Неуспешно качване на формата в СЕК."));
    } finally {
      setBusy(false);
    }
  };

  const submitToBvf = async () => {
    const win =
      detail?.sek_carding_window?.open === false
        ? {
            open: false,
            message:
              detail.sek_carding_window.message ||
              sekCardingWindowForYear(detail.year).message,
          }
        : sekCardingWindowForYear(detail?.year);
    if (win && win.open === false) {
      toast.error(
        win.message ||
          `Картотекирането за сезон ${sekSeasonLabel(detail?.year)} още не е започнало. Съставът остава локално.`,
      );
      return;
    }
    const sekLic =
      detail?.sek_license_label ||
      sekLicenseCategoryLabel(detail?.age, detail?.sex);
    const misfits = (detail?.members || []).filter((m) => m.fits_age === false);
    if (misfits.length) {
      toast.error(
        `Има ${misfits.length} състезател(и) извън възрастта на отбора. Премахни ги преди запис в СЕК.`,
      );
      return;
    }
    if (
      !window.confirm(
        `Лиценз в СЕК: „${sekLic}“ (Age=${detail?.age}, сезон ${sekSeasonLabel(detail?.year)} / Year=${detail?.year}).\n\n` +
          "U13 / „момчета под 13“ в клуба = Мини (Age=13), не Под 14.\n\n" +
          "Ще свържем съществуващ лиценз или (ако прозорецът е отворен) създадем нов, качим Форма 03 и изпратим състава. Продължаваш?",
      )
    ) {
      return;
    }
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.BVF_ADMIN_CARD_INDEX_LOCAL_SUBMIT(localId), {
        ...tokenBody(token),
      });
      if (res.data?.synced_only || res.data?.players_added != null) {
        showPlayerSyncToast(res.data);
      } else {
        const up = Number(res.data?.forms_uploaded || 0);
        const already = Number(res.data?.forms_already_in_sek || 0);
        toast.success(
          `Статус: ${res.data?.status || "ok"}. Форми в СЕК: ${up} качени, ${already} вече имаше.`,
        );
      }
      await loadAll({ blockPage: false });
    } catch (err) {
      toast.error(normalizeError(err, "Записът в СЕК не успя. Съставът остава локално."));
      await loadAll({ blockPage: false });
    } finally {
      setBusy(false);
    }
  };

  const titleAge = detail?.age_group || detail?.age || "Отбор";
  const titleSex = detail ? sexLabel(detail.sex) : "";
  const sekLicTitle =
    detail?.sek_license_label || (detail ? sekLicenseCategoryLabel(detail.age, detail.sex) : "");

  return (
    <div className="uiPage">
      <PageHero
        title={detail ? `${titleAge} · ${titleSex}` : "Картотечен отбор"}
        subtitle={
          detail
            ? `${statusLabel(detail)} · сезон ${year} · СЕК: ${sekLicTitle}${detail.assigned_coach_name ? ` · ${detail.assigned_coach_name}` : ""}`
            : "Зареждане…"
        }
        actions={
          <Link to="/coach/bvf-card-indexes">
            <Button variant="secondary">← Към списъка</Button>
          </Link>
        }
      />

      {loading && !detail ? (
        <Card>
          <p className="uiMuted">Зареждане на състава…</p>
        </Card>
      ) : null}

      {!loading && !detail ? (
        <EmptyState title="Отборът не е намерен" description="Върни се към списъка с картотечни отбори." />
      ) : null}

      {detail ? (
        <>
          <Card title="Състезатели в отбора">
            {(detail.members || []).length ? (
              <div className="cardIndexRoster">
                <table className="uiTable">
                  <thead>
                    <tr>
                      <th>Име</th>
                      <th>Година</th>
                      <th>Отбори</th>
                      <th>БФВ №</th>
                      <th>Форма 03</th>
                      <th>В СЕК</th>
                      <th>Готов</th>
                      <th>Липси</th>
                      {detail.can_edit ? <th></th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.members.map((m) => (
                      <tr key={m.athlete_id}>
                        <td data-label="Име" style={{ fontWeight: 600 }}>
                          {m.athlete_name}
                        </td>
                        <td data-label="Година">{m.birth_year || "—"}</td>
                        <td data-label="Отбори">{teamsCell(m, detail)}</td>
                        <td data-label="БФВ №">{m.bvf_player_number || m.bvf_player_id}</td>
                        <td data-label="Форма 03">
                          <Form03SekCell
                            m={m}
                            isHead={isHead}
                            busy={busy}
                            onPush={pushForm03ToSek}
                          />
                        </td>
                        <td data-label="В СЕК" title="Качен на този лиценз в db.bvf.bg">
                          {m.synced ? "✓" : "—"}
                        </td>
                        <td data-label="Готов">{m.ready ? "✓" : "○"}</td>
                        <td data-label="Липси" style={{ fontSize: 12, color: "#92400e" }}>
                          {memberMissing(m, year, detail)}
                        </td>
                        {detail.can_edit ? (
                          <td data-label=" ">
                            {m.can_remove !== false ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => removeAthlete(m.athlete_id, m.athlete_name)}
                              >
                                Премахни
                              </Button>
                            ) : (
                              <span
                                className="uiMuted"
                                style={{ fontSize: 12 }}
                                title="На заключен лиценз в СЕК — не се премахва от тук."
                              >
                                Заключен в СЕК
                              </span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="Съставът е празен"
                description="Добави състезатели през търсачката по-долу. Записът към СЕК е следваща стъпка за главния треньор."
              />
            )}
          </Card>

          {detail.can_edit ? (
            <Card title="Нов състав">
              <p className="uiMuted" style={{ marginTop: 0, fontSize: 13 }}>
                {detail.age_rule_hint ||
                  ageRuleHint(year, detail.age, detail.age_group)}
              </p>
              <p className="uiMuted" style={{ marginTop: 0, fontSize: 13 }}>
                Можеш да добавиш състезатели без подписана форма (−). След подпис от родител: + качва
                Форма 03/03-А/03-B в СЕК (главен треньор). Преди заключване на лиценза формата трябва
                да е в профила в СЕК, плюс снимка и ЕГН.
              </p>

              <div style={{ position: "relative", maxWidth: 560 }}>
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  placeholder="Търси състезател…"
                  autoComplete="off"
                />

                {showSearchDropdown ? (
                  <div
                    role="listbox"
                    style={{
                      marginTop: 8,
                      border: "1px solid #e2e8f0",
                      borderRadius: 10,
                      background: "#fff",
                      maxHeight: 320,
                      overflow: "auto",
                      boxShadow: "0 8px 24px rgba(15, 23, 42, 0.08)",
                    }}
                  >
                    {filteredAthletes.length === 0 ? (
                      <p className="uiMuted" style={{ margin: 0, padding: 12, fontSize: 13 }}>
                        Няма съвпадение при текущото търсене.
                      </p>
                    ) : (
                      filteredAthletes.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          role="option"
                          disabled={busy}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => addAthlete(a.id)}
                          style={{
                            display: "flex",
                            width: "100%",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 12,
                            textAlign: "left",
                            border: "none",
                            borderBottom: "1px solid #f1f5f9",
                            background: "transparent",
                            padding: "10px 12px",
                            cursor: busy ? "wait" : "pointer",
                          }}
                        >
                          <span>
                            <div style={{ fontWeight: 650, fontSize: 14 }}>{a.athlete_name}</div>
                            <div className="uiMuted" style={{ fontSize: 12, marginTop: 2 }}>
                              СЕК: {a.bvf_player_number || a.bvf_player_id}
                              {a.birth_year != null ? ` · ${a.birth_year}` : ""}
                              {a.natural_age_label ? ` · ${a.natural_age_label}` : ""}
                              {a.is_universal ? " · универсален" : ""}
                              {(a.team_labels || []).length
                                ? ` · ${(a.team_labels || []).join(", ")}`
                                : Number(a.teams_count) > 0
                                  ? ` · ${a.teams_count} отб.`
                                  : ""}
                            </div>
                          </span>
                          <span style={{ fontSize: 12, fontWeight: 700, color: "#166534", flexShrink: 0 }}>
                            Добави
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>

              {eligibleLoading ? (
                <p className="uiMuted" style={{ fontSize: 13, marginBottom: 0, marginTop: 12 }}>
                  Зареждане на допустими състезатели…
                </p>
              ) : availableAthletes.length === 0 ? (
                <p className="uiMuted" style={{ fontSize: 13, marginBottom: 0, marginTop: 12 }}>
                  Няма свободни състезатели за този отбор (пол/възраст и СЕК връзка).
                </p>
              ) : !searchOpen ? (
                <p className="uiMuted" style={{ fontSize: 13, marginBottom: 0, marginTop: 12 }}>
                  {availableAthletes.length} допустими — кликни в полето, за да ги видиш.
                </p>
              ) : null}
            </Card>
          ) : detail.is_signed || detail.status === "signed" ? (
            <Card>
              <p style={{ color: "#166534", fontSize: 13, margin: 0 }}>
                Съставът е заключен от БФВ след издаване на хартия. Нов състезател — допълнителен лиценз в db.bvf.bg.
              </p>
            </Card>
          ) : detail.status === "ready_for_head" ? (
            <Card>
              <p style={{ color: "#92400e", fontSize: 13, margin: 0 }}>
                Съставът чака главния треньор — промени са заключени до връщане или запис в СЕК.
              </p>
            </Card>
          ) : null}

          {!isHead && detail.can_request_head ? (
            <Card title="Заявка към главния треньор">
              <Input
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
                placeholder="Бележка (по желание)"
                style={{ marginBottom: 8 }}
              />
              <Button type="button" disabled={busy} onClick={requestHead}>
                Изпрати заявка за картотекиране
              </Button>
            </Card>
          ) : null}

          {isHead && !detail.is_signed && detail.status !== "signed" ? (
            <Card title="Запис в СЕК (главен треньор)">
              {sekSubmitBlocked ? (
                <p
                  style={{
                    marginTop: 0,
                    marginBottom: 12,
                    fontSize: 13,
                    lineHeight: 1.45,
                    color: "#92400e",
                    background: "#fffbeb",
                    border: "1px solid #fde68a",
                    borderRadius: 8,
                    padding: "10px 12px",
                  }}
                >
                  {cardingWindow.message ||
                    `Картотекирането за сезон ${sekSeasonLabel(detail.year)} още не е започнало. Дотогава съставът остава само локално.`}
                </p>
              ) : (
                <p className="uiMuted" style={{ marginTop: 0, fontSize: 13 }}>
                  За сезон {sekSeasonLabel(detail.year)} (Year={detail.year}): ако в СЕК вече има
                  лиценз — свързваме го. Ако няма и прозорецът е отворен — подаваме сезонна заявка
                  (трябва зала) и опитваме създаване на лиценз. Локалното пълнене на състава винаги
                  е позволено.
                </p>
              )}
                <p className="uiMuted" style={{ marginTop: 0, fontSize: 13 }}>
                  {detail.sek_submit_hint ||
                    (detail.status === "ready_for_head"
                      ? "Има заявка от треньора."
                      : detail.status === "pending_bvf_sign" || detail.status === "synced"
                        ? "Лицензът още не е заключен в СЕК — съставът може да се променя; натисни отново „Импортирай“ след промени."
                        : "Можеш да запишеш директно, ако съставът е готов (или да изчакаш заявка).")}
                </p>
                {(detail.sek_license_ids?.length || detail.bvf_sek_license_id) ? (
                  <p className="uiMuted" style={{ marginTop: 0, fontSize: 12 }}>
                    {(() => {
                      const ids =
                        detail.sek_license_ids?.length > 0
                          ? detail.sek_license_ids
                          : detail.bvf_sek_license_id
                            ? [detail.bvf_sek_license_id]
                            : [];
                      const active = detail.bvf_sek_license_id;
                      if (ids.length <= 1) {
                        return `Лиценз в СЕК: #${ids[0]}`;
                      }
                      return `Лицензи в СЕК: ${ids
                        .map((id) =>
                          `#${id}${Number(id) === Number(active) ? " (активен)" : ""}`,
                        )
                        .join(", ")}`;
                    })()}
                  </p>
                ) : null}
              {!permanent ? (
                <textarea
                  className="uiInput"
                  rows={2}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="БФВ token (временно)"
                  style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, width: "100%", marginBottom: 8 }}
                />
              ) : null}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                {detail.bvf_sek_license_id && !detail.is_signed && detail.status !== "signed" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || !(detail.members || []).length || sekSubmitBlocked}
                    onClick={syncRosterToSek}
                    title="Само качване на липсващите в отворен/върнат лиценз, без подпис"
                  >
                    Обнови състава в СЕК
                  </Button>
                ) : null}
                <Button
                  type="button"
                  disabled={busy || !(detail.members || []).length || sekSubmitBlocked}
                  onClick={submitToBvf}
                  title={
                    sekSubmitBlocked
                      ? cardingWindow.message || undefined
                      : !detail.all_ready
                        ? "Записва състава в СЕК; заключване — когато всички са готови (форма в СЕК, снимка, ЕГН)"
                        : undefined
                  }
                >
                  {sekSubmitBlocked
                    ? `Импортирай (от ${cardingWindow.startLabel || "…"})`
                    : "Импортирай"}
                </Button>
                {detail.status === "ready_for_head" ? (
                  <Button type="button" variant="secondary" disabled={busy} onClick={reopen}>
                    Върни на треньора
                  </Button>
                ) : null}
              </div>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
