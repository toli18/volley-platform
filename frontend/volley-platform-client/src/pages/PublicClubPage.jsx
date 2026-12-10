import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import axiosInstance from "../utils/apiClient";
import { API_PATHS } from "../utils/apiPaths";
import { normalizeError } from "../utils/normalizeError";
import { resolveStaticUrl } from "../utils/staticUrl";
import { Button, Input } from "../components/ui";
import "./PublicClubPage.css";

const YEARS = Array.from({ length: 20 }, (_, i) => new Date().getFullYear() - 5 - i);

function formatBgDate(iso) {
  if (!iso) return "";
  try {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("bg-BG", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  } catch {
    return iso;
  }
}

function formatShortDate(iso) {
  if (!iso) return "";
  try {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("bg-BG", {
      day: "numeric",
      month: "short",
    });
  } catch {
    return iso;
  }
}

function clubInitials(name) {
  const parts = String(name || "")
    .replace(/^(ВК|СК|СКВ|ОСК)\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

function externalHref(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

function MatchList({ title, items, emptyText }) {
  if (!items?.length) {
    return (
      <div className="publicClub__matchBlock">
        <h3>{title}</h3>
        <p className="publicClub__muted">{emptyText}</p>
      </div>
    );
  }
  return (
    <div className="publicClub__matchBlock">
      <h3>{title}</h3>
      <ul className="publicClub__matchList">
        {items.map((m) => {
          const score =
            m.our_sets != null && m.opp_sets != null ? `${m.our_sets}:${m.opp_sets}` : null;
          const vs = m.we_are_home
            ? `срещу ${m.opponent_name || m.away_name || "—"}`
            : `@ ${m.opponent_name || m.home_name || "—"}`;
          return (
            <li key={String(m.id || `${m.date}-${m.opponent_name}`)}>
              <div className="publicClub__matchMain">
                <strong>
                  {formatShortDate(m.date)}
                  {m.start_time ? ` · ${m.start_time}` : ""}
                </strong>
                <span>{vs}</span>
                {m.age_group_name || m.championship_label ? (
                  <span className="publicClub__muted">
                    {[m.age_group_name, m.championship_label].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </div>
              {score ? <span className="publicClub__matchScore">{score}</span> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function PublicClubPage() {
  const { slug } = useParams();
  const [page, setPage] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [sending, setSending] = useState(false);
  const [doneMsg, setDoneMsg] = useState("");
  const [teamId, setTeamId] = useState("");
  const [slots, setSlots] = useState([]);
  const [slotsBusy, setSlotsBusy] = useState(false);
  const [slotKey, setSlotKey] = useState("");
  const [logoFailed, setLogoFailed] = useState(false);
  const [form, setForm] = useState({
    child_first_name: "",
    child_last_name: "",
    child_birth_year: String(YEARS[6] || 2015),
    child_gender: "",
    parent_name: "",
    parent_phone: "",
    parent_email: "",
    note: "",
    website: "",
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      setBusy(true);
      setError("");
      setLogoFailed(false);
      try {
        const res = await axiosInstance.get(API_PATHS.PUBLIC_CLUB_PAGE(slug));
        if (!alive) return;
        setPage(res.data);
      } catch (err) {
        if (!alive) return;
        setError(normalizeError(err, "Страницата не е намерена или не е публична."));
        setPage(null);
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!teamId || !slug) {
      setSlots([]);
      setSlotKey("");
      return;
    }
    let alive = true;
    (async () => {
      setSlotsBusy(true);
      try {
        const res = await axiosInstance.get(API_PATHS.PUBLIC_CLUB_UPCOMING_TRAININGS(slug, teamId), {
          params: { limit: 5 },
        });
        if (!alive) return;
        const items = Array.isArray(res.data?.items) ? res.data.items : [];
        setSlots(items);
        setSlotKey(items[0]?.slot_key || "");
      } catch {
        if (!alive) return;
        setSlots([]);
        setSlotKey("");
      } finally {
        if (alive) setSlotsBusy(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [slug, teamId]);

  const selectedSlot = slots.find((s) => s.slot_key === slotKey) || null;
  const step = !teamId ? 1 : !selectedSlot ? 2 : 3;

  const submit = async (e) => {
    e.preventDefault();
    if (!teamId || !selectedSlot) {
      setDoneMsg("Избери група и тренировка за пробна.");
      return;
    }
    setSending(true);
    setDoneMsg("");
    try {
      const res = await axiosInstance.post(API_PATHS.PUBLIC_CLUB_ENROLL(slug), {
        ...form,
        child_birth_year: Number(form.child_birth_year),
        preferred_team_id: Number(teamId),
        trial_date: selectedSlot.date,
        trial_time: selectedSlot.start_time,
        trial_rule_id: selectedSlot.rule_id || null,
        child_gender: form.child_gender || null,
      });
      setDoneMsg(res.data?.message || "Заявката е изпратена.");
      setForm((p) => ({
        ...p,
        child_first_name: "",
        child_last_name: "",
        note: "",
        parent_phone: "",
        parent_email: "",
      }));
    } catch (err) {
      setDoneMsg(normalizeError(err, "Неуспешно изпращане."));
    } finally {
      setSending(false);
    }
  };

  if (busy) {
    return (
      <div className="publicClub">
        <p className="publicClub__muted">Зареждане…</p>
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="publicClub">
        <h1>Клубна страница</h1>
        <p>{error || "Няма данни."}</p>
        <p>
          <Link to="/login">Към началната страница</Link>
        </p>
      </div>
    );
  }

  const coaches = page.coaches || [];
  const halls = page.halls || [];
  const enrollmentOpen = Boolean(page.enrollment_open);
  const season = page.season || {};
  const championships = Array.isArray(season.championships) ? season.championships : [];
  const upcoming = Array.isArray(season.upcoming_matches) ? season.upcoming_matches : [];
  const recent = Array.isArray(season.recent_matches) ? season.recent_matches : [];
  const hasSeason =
    Boolean(season.available) ||
    championships.length > 0 ||
    upcoming.length > 0 ||
    recent.length > 0;
  const hasAbout =
    Boolean(page.about) ||
    Boolean(page.contact_phone) ||
    Boolean(page.contact_email) ||
    Boolean(page.contact_name) ||
    Boolean(page.website_url) ||
    Boolean(page.facebook_page_url) ||
    Boolean(page.city) ||
    Boolean(page.address) ||
    Boolean(page.hall_address) ||
    coaches.length > 0 ||
    halls.length > 0;
  const logoSrc = resolveStaticUrl(page.logo_url);
  const phone = (page.contact_phone || "").trim();
  const email = (page.contact_email || "").trim();
  const website = externalHref(page.website_url);
  const facebook = externalHref(page.facebook_page_url);
  const placeLine = [page.city, page.region || page.bvf_region].filter(Boolean).join(" · ");
  const hallLine = [page.hall_name, page.hall_address || page.address].filter(Boolean).join(" · ");

  return (
    <div className="publicClub">
      <div className="publicClub__top">
        <nav className="publicClub__nav" aria-label="Клубна страница">
          {hasSeason ? <a href="#klasirania">Класирания</a> : null}
          {enrollmentOpen ? (
            <a href="#zapisvane" className="is-cta">
              Записване
            </a>
          ) : null}
          {hasAbout ? <a href="#za-kluba">За клуба</a> : null}
          <Link to="/login" className="publicClub__navHome">
            Начало
          </Link>
        </nav>
      </div>

      <header className="publicClub__hero">
        {logoSrc && !logoFailed ? (
          <img
            className="publicClub__logo"
            src={logoSrc}
            alt=""
            onError={() => setLogoFailed(true)}
          />
        ) : (
          <div className="publicClub__logoFallback" aria-hidden>
            {clubInitials(page.name)}
          </div>
        )}
        <div className="publicClub__heroText">
          <h1>{page.name}</h1>
          {page.full_name && page.full_name !== page.name ? (
            <p className="publicClub__fullName">{page.full_name}</p>
          ) : null}
          {page.tagline ? <p className="publicClub__tagline">{page.tagline}</p> : null}
          {placeLine ? <p className="publicClub__metaLine">{placeLine}</p> : null}
        </div>
      </header>

      <div className="publicClub__contactBar">
        {hallLine ? (
          <div className="publicClub__contactItem">
            <span className="publicClub__contactLabel">Зала</span>
            <span>{hallLine}</span>
          </div>
        ) : null}
        {phone ? (
          <div className="publicClub__contactItem">
            <span className="publicClub__contactLabel">Телефон</span>
            <a href={`tel:${phone.replace(/\s+/g, "")}`}>{phone}</a>
          </div>
        ) : null}
        {email ? (
          <div className="publicClub__contactItem">
            <span className="publicClub__contactLabel">Имейл</span>
            <a href={`mailto:${email}`}>{email}</a>
          </div>
        ) : null}
        {(website || facebook) && (
          <div className="publicClub__contactActions">
            {website ? (
              <a href={website} target="_blank" rel="noreferrer" className="publicClub__extBtn">
                Уебсайт
              </a>
            ) : null}
            {facebook ? (
              <a href={facebook} target="_blank" rel="noreferrer" className="publicClub__extBtn">
                Facebook
              </a>
            ) : null}
          </div>
        )}
      </div>

      {hasSeason ? (
        <section id="klasirania" className="publicClub__section publicClub__season">
          <h2>Класирания и мачове за сезона</h2>
          <p className="publicClub__sectionLead">
            {season.season
              ? `Сезон ${season.season}: първенства, позиция в класирането и мачове на клуба.`
              : "Данни от календар и класирания на БФВ."}
          </p>

          {season.error ? (
            <p className="publicClub__muted">{season.error}</p>
          ) : null}

          {championships.length ? (
            <div className="publicClub__champGrid">
              {championships.map((ch) => {
                const entries = Array.isArray(ch.entries) ? ch.entries : [];
                return (
                  <article key={String(ch.championship_id)} className="publicClub__champCard">
                    <strong>{ch.label}</strong>
                    {ch.age_group_name ? (
                      <span className="publicClub__muted">{ch.age_group_name}</span>
                    ) : null}
                    {entries.length ? (
                      <ul className="publicClub__champEntries">
                        {entries.map((entry) => {
                          const st = entry.standing || {};
                          return (
                            <li key={`${ch.championship_id}-${entry.competition_id || st.rank}`}>
                              <span>
                                {entry.competition_name ? `${entry.competition_name}: ` : ""}
                                {st.rank != null ? (
                                  <>
                                    <strong>#{st.rank}</strong>
                                    {` · ${st.won ?? 0}П / ${st.lost ?? 0}З · ${st.points ?? 0} т.`}
                                  </>
                                ) : (
                                  "Участие"
                                )}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="publicClub__muted" style={{ margin: "8px 0 0" }}>
                        Участие в първенството (няма таблично класиране).
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          ) : !season.error ? (
            <p className="publicClub__muted">Няма намерени първенства за този клуб в текущия сезон.</p>
          ) : null}

          <div className="publicClub__matchGrid">
            <MatchList
              title="Предстоящи мачове"
              items={upcoming}
              emptyText="Няма насрочени предстоящи мачове."
            />
            <MatchList
              title="Последни мачове"
              items={recent}
              emptyText="Няма записани скорошни резултати."
            />
          </div>
        </section>
      ) : null}

      {enrollmentOpen ? (
        <section id="zapisvane" className="publicClub__first">
          <div className="publicClub__enroll" id="enroll">
            <h2>Записване за пробна тренировка</h2>
            <p className="publicClub__sectionLead">
              Избери група по пол и години → виж следващите 5 тренировки → попълни данните.
              Треньорът получава известие.
            </p>

            <div className="publicClub__steps">
              <span className={`publicClub__step${step >= 1 ? " is-on" : ""}`}>1. Група</span>
              <span className={`publicClub__step${step >= 2 ? " is-on" : ""}`}>2. Тренировка</span>
              <span className={`publicClub__step${step >= 3 ? " is-on" : ""}`}>3. Данни</span>
            </div>

            <div className="publicClub__chips" style={{ marginBottom: 12 }}>
              {(page.teams || []).map((t) => {
                const label = t.hint || t.gender_label || t.name;
                const gender =
                  String(t.gender || "").toLowerCase() === "female"
                    ? "female"
                    : String(t.gender || "").toLowerCase() === "male"
                      ? "male"
                      : "";
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`publicClub__chip${gender ? ` publicClub__chip--${gender}` : ""}${
                      String(teamId) === String(t.id) ? " is-active" : ""
                    }`}
                    onClick={() => setTeamId(String(t.id))}
                  >
                    <span className="publicClub__chipHint">{label}</span>
                  </button>
                );
              })}
            </div>

            {!(page.teams || []).length ? (
              <p className="publicClub__muted">В момента няма отворени групи за записване.</p>
            ) : !teamId ? (
              <p className="publicClub__muted">Първо избери група (пол и години).</p>
            ) : slotsBusy ? (
              <p className="publicClub__muted">Зареждане на тренировки…</p>
            ) : slots.length === 0 ? (
              <p className="publicClub__muted">Няма насрочени тренировки за тази група в близките дни.</p>
            ) : (
              <div className="publicClub__slots">
                {slots.map((s) => {
                  const gender =
                    String(s.team_gender || "").toLowerCase() === "female"
                      ? "female"
                      : String(s.team_gender || "").toLowerCase() === "male"
                        ? "male"
                        : "";
                  return (
                    <button
                      key={s.slot_key}
                      type="button"
                      className={`publicClub__slot${gender ? ` publicClub__slot--${gender}` : ""}${
                        slotKey === s.slot_key ? " is-active" : ""
                      }`}
                      onClick={() => setSlotKey(s.slot_key)}
                    >
                      <span className="publicClub__slotRadio" aria-hidden>
                        {slotKey === s.slot_key ? "●" : "○"}
                      </span>
                      <span className="publicClub__slotBody">
                        <strong className="publicClub__slotTitle">
                          {formatBgDate(s.date)} · {s.start_time}
                          {s.end_time ? `–${s.end_time}` : ""}
                          {s.location ? (
                            <>
                              {" · "}
                              <span className="publicClub__slotHallInline">{s.location}</span>
                            </>
                          ) : null}
                        </strong>
                        {s.location_address ? (
                          <div className="publicClub__slotAddress">{s.location_address}</div>
                        ) : null}
                        {s.team_label || s.team_name ? (
                          <div className="publicClub__slotTeam">{s.team_label || s.team_name}</div>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <form onSubmit={submit} className="publicClub__form">
              <input
                tabIndex={-1}
                autoComplete="off"
                value={form.website}
                onChange={(e) => setForm((p) => ({ ...p, website: e.target.value }))}
                style={{ position: "absolute", left: -9999, opacity: 0, height: 0 }}
                aria-hidden
              />
              <div className="publicClub__formRow">
                <Input
                  required
                  placeholder="Име на детето"
                  value={form.child_first_name}
                  onChange={(e) => setForm((p) => ({ ...p, child_first_name: e.target.value }))}
                />
                <Input
                  placeholder="Фамилия"
                  value={form.child_last_name}
                  onChange={(e) => setForm((p) => ({ ...p, child_last_name: e.target.value }))}
                />
              </div>
              <div className="publicClub__formRow">
                <label className="publicClub__label">
                  Година на раждане
                  <select
                    value={form.child_birth_year}
                    onChange={(e) => setForm((p) => ({ ...p, child_birth_year: e.target.value }))}
                  >
                    {YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="publicClub__label">
                  Пол
                  <select
                    value={form.child_gender}
                    onChange={(e) => setForm((p) => ({ ...p, child_gender: e.target.value }))}
                  >
                    <option value="">—</option>
                    <option value="female">Момиче</option>
                    <option value="male">Момче</option>
                  </select>
                </label>
              </div>
              <Input
                required
                placeholder="Име на родител"
                value={form.parent_name}
                onChange={(e) => setForm((p) => ({ ...p, parent_name: e.target.value }))}
              />
              <Input
                required
                placeholder="Телефон на родител"
                value={form.parent_phone}
                onChange={(e) => setForm((p) => ({ ...p, parent_phone: e.target.value }))}
              />
              <Input
                placeholder="Имейл (по желание)"
                value={form.parent_email}
                onChange={(e) => setForm((p) => ({ ...p, parent_email: e.target.value }))}
              />
              <textarea
                placeholder="Бележка (по желание)"
                value={form.note}
                onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
                rows={3}
              />
              {selectedSlot ? (
                <p className="publicClub__muted" style={{ margin: 0 }}>
                  Пробна: {formatBgDate(selectedSlot.date)} · {selectedSlot.start_time}
                  {selectedSlot.end_time ? `–${selectedSlot.end_time}` : ""}
                  {selectedSlot.location ? ` · ${selectedSlot.location}` : ""}
                  {selectedSlot.location_address ? ` · ${selectedSlot.location_address}` : ""}
                </p>
              ) : null}
              <Button disabled={sending || !teamId || !selectedSlot} type="submit">
                {sending ? "Изпращане…" : "Запиши пробна тренировка"}
              </Button>
              {doneMsg ? <p className="publicClub__done">{doneMsg}</p> : null}
            </form>
          </div>
        </section>
      ) : null}

      {hasAbout ? (
        <section id="za-kluba" className="publicClub__section publicClub__about">
          <h2>За клуба</h2>
          {page.about ? <p className="publicClub__aboutText">{page.about}</p> : null}

          <div className="publicClub__aboutGrid">
            <div className="publicClub__card">
              <strong>Контакти</strong>
              {placeLine || hallLine ? (
                <div className="publicClub__muted" style={{ marginTop: 8 }}>
                  {[placeLine, hallLine].filter(Boolean).join(" · ")}
                </div>
              ) : null}
              {page.contact_name || phone ? (
                <ul className="publicClub__coachList">
                  <li>
                    {page.contact_name ? (
                      <span className="publicClub__coachName">{page.contact_name}</span>
                    ) : null}
                    <span className="publicClub__muted">
                      Председател
                      {phone ? ` · ${phone}` : ""}
                    </span>
                  </li>
                </ul>
              ) : (
                <div className="publicClub__muted" style={{ marginTop: 8 }}>
                  —
                </div>
              )}
              {email ? (
                <div className="publicClub__muted" style={{ marginTop: 8 }}>
                  Имейл: {email}
                </div>
              ) : null}
              {(website || facebook) && (
                <div className="publicClub__actions">
                  {website ? (
                    <a href={website} target="_blank" rel="noreferrer">
                      <Button type="button" size="sm" variant="secondary">
                        Уебсайт
                      </Button>
                    </a>
                  ) : null}
                  {facebook ? (
                    <a href={facebook} target="_blank" rel="noreferrer">
                      <Button type="button" size="sm" variant="secondary">
                        Facebook
                      </Button>
                    </a>
                  ) : null}
                </div>
              )}
            </div>

            {coaches.length ? (
              <div className="publicClub__card">
                <strong>Треньори</strong>
                <ul className="publicClub__coachList">
                  {coaches.map((c) => (
                    <li key={c.id}>
                      <span className="publicClub__coachName">{c.name}</span>
                      <span className="publicClub__muted">
                        {c.role_label || "Треньор"}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {halls.length ? (
              <div className="publicClub__card">
                <strong>Зали</strong>
                <ul className="publicClub__coachList">
                  {halls.map((h) => (
                    <li key={h.id}>
                      <span className="publicClub__coachName">{h.name}</span>
                      {h.address ? <span className="publicClub__muted">{h.address}</span> : null}
                      {h.google_maps_url ? (
                        <a
                          href={h.google_maps_url}
                          target="_blank"
                          rel="noreferrer"
                          className="publicClub__mapsLink"
                        >
                          Карта
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
