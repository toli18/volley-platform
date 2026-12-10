import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import axiosInstance from "../utils/apiClient";
import { API_PATHS } from "../utils/apiPaths";
import { useToast } from "../components/ToastProvider";
import { Button } from "../components/ui";
import LoginIntro from "../components/auth/LoginIntro";
import BrandTriLine from "../components/shared/BrandTriLine";
import PlatformBrandTitle from "../components/shared/PlatformBrandTitle";
import UnifiedLoginCard from "../components/landing/UnifiedLoginCard";
import PilotRequestModal from "../components/landing/PilotRequestModal";
import RisStandingsSection from "../components/landing/RisStandingsSection";
import "./LoginLanding.css";

const BENEFITS = [
  {
    title: "Треньори и клубове",
    text: "Тренировки, упражнения, картотека БФВ, мачове на живо и администрация на групите в една система.",
  },
  {
    title: "Състезатели (Отборна стая)",
    text: "График, новини от треньора, чат и важни сигнали директно в отборната стая на телефона.",
  },
  {
    title: "Родители и фенове",
    text: "Родителски портал, публични клубни страници, записване на проба и класирания от RIS БФВ.",
  },
];

function formatLiveScore(score) {
  if (!score || typeof score !== "object") return "";
  const sets = `${score.sets_home ?? 0}:${score.sets_away ?? 0}`;
  const cur = score.current_set;
  if (cur && (cur.home != null || cur.away != null)) {
    return `${sets} (${cur.home ?? 0}-${cur.away ?? 0})`;
  }
  return sets;
}

export default function Login() {
  const toast = useToast();
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState("");
  const [pilotOpen, setPilotOpen] = useState(false);
  const [clubQuery, setClubQuery] = useState("");
  const [clubRegion, setClubRegion] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await axiosInstance.get(API_PATHS.PUBLIC_LANDING_OVERVIEW);
        if (!cancelled) {
          setOverview(res.data || null);
          setOverviewError("");
        }
      } catch {
        if (!cancelled) {
          setOverviewError("Публичните данни временно не са достъпни.");
          setOverview(null);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const stats = overview?.stats || {};
  const liveMatches = Array.isArray(overview?.live_matches) ? overview.live_matches : [];
  const articles = Array.isArray(overview?.featured_articles) ? overview.featured_articles : [];
  const clubs = Array.isArray(overview?.clubs) ? overview.clubs : [];

  const regions = useMemo(() => {
    const set = new Set();
    for (const c of clubs) {
      const r = (c.bvf_region || "").trim();
      if (r) set.add(r);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "bg"));
  }, [clubs]);

  const filteredClubs = useMemo(() => {
    const q = clubQuery.trim().toLowerCase();
    return clubs.filter((c) => {
      if (clubRegion && (c.bvf_region || "") !== clubRegion) return false;
      if (!q) return true;
      const hay = `${c.name || ""} ${c.city || ""} ${c.bvf_region || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [clubs, clubQuery, clubRegion]);

  return (
    <div className="landingPage">
      <LoginIntro />

      <section className="landingHero">
        <div className="landingBrandBlock">
          <div className="landingBrandTop">
            <img
              src="/bfvb-logo.png"
              alt="БФВ"
              className="landingBrandLogo"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <div>
              <div className="landingBrandName">
                <PlatformBrandTitle />
              </div>
              <div className="landingBrandSub">Българска федерация по волейбол</div>
              <BrandTriLine className="brandTriLine--portal" />
            </div>
          </div>

          <h1 className="landingHeroTitle">Единната дигитална платформа на българския волейбол</h1>
          <p className="landingHeroLead">
            За клубове, треньори, състезатели, родители и фенове: тренировки, картотека, мачове,
            класирания и клубни страници на едно място.
          </p>

          <div className="landingStats" aria-label="Статистика на платформата">
            <div className="landingStat">
              <span className="landingStatValue">{stats.active_clubs ?? "-"}</span>
              <span className="landingStatLabel">Клубове</span>
            </div>
            <div className="landingStat">
              <span className="landingStatValue">{stats.active_coaches ?? "-"}</span>
              <span className="landingStatLabel">Треньори</span>
            </div>
            <div className="landingStat">
              <span className="landingStatValue">{stats.active_athletes ?? "-"}</span>
              <span className="landingStatLabel">Състезатели</span>
            </div>
            <div className="landingStat">
              <span className="landingStatValue">{stats.approved_drills ?? "-"}</span>
              <span className="landingStatLabel">Упражнения</span>
            </div>
          </div>
          {overviewError ? <p className="landingMuted">{overviewError}</p> : null}

          <Button type="button" className="landingPilotBtn" onClick={() => setPilotOpen(true)}>
            Заяви пилот за твоя клуб
          </Button>
        </div>

        <UnifiedLoginCard />
      </section>

      <div className="landingBody">
        {liveMatches.length > 0 ? (
          <div className="landingLiveBanner" role="status">
            <span className="landingLiveTitle">🔴 Мачове на живо</span>
            <ul className="landingLiveList">
              {liveMatches.map((m) => (
                <li key={m.id}>
                  <Link className="landingLiveLink" to={`/watch/${m.share_token}`}>
                    <span>
                      {m.home_team} vs {m.away_team}
                    </span>
                    <span className="landingLiveScore">{formatLiveScore(m.score)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <RisStandingsSection />

        <section className="landingSection">
          <div className="landingSectionHead">
            <h2 className="landingSectionTitle">Клубове в платформата</h2>
            <p className="landingSectionSub">
              Разгледайте публичните страници за информация и записване на пробна тренировка.
            </p>
          </div>
          <div className="landingClubsToolbar">
            <input
              className="uiInput"
              type="search"
              placeholder="Търсене по клуб или град"
              value={clubQuery}
              onChange={(e) => setClubQuery(e.target.value)}
              aria-label="Търсене на клуб"
            />
            <select
              className="uiInput"
              value={clubRegion}
              onChange={(e) => setClubRegion(e.target.value)}
              aria-label="Филтър по регион"
            >
              <option value="">Всички региони</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          {filteredClubs.length === 0 ? (
            <p className="landingMuted">Няма публични клубове за избрания филтър.</p>
          ) : (
            <div className="landingClubsGrid">
              {filteredClubs.map((c) => (
                <Link key={c.id} className="landingClubCard" to={`/c/${c.public_slug}`}>
                  {c.logo_url ? (
                    <img src={c.logo_url} alt="" className="landingClubLogo" loading="lazy" />
                  ) : (
                    <div className="landingClubLogoFallback" aria-hidden>
                      {(c.name || "?").slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="landingClubName">{c.name}</div>
                  <div className="landingClubMeta">
                    {[c.city, c.bvf_region].filter(Boolean).join(" · ") || "България"}
                  </div>
                  <div className="landingClubCta">Към клубната страница</div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="landingSection">
          <div className="landingSectionHead">
            <h2 className="landingSectionTitle">За кого е Volley Coach</h2>
            <p className="landingSectionSub">Една платформа, три ясни пътя за вход и работа.</p>
          </div>
          <div className="landingBenefits">
            {BENEFITS.map((b) => (
              <article key={b.title} className="landingBenefitCard">
                <h3>{b.title}</h3>
                <p>{b.text}</p>
              </article>
            ))}
          </div>
        </section>

        {articles.length > 0 ? (
          <section className="landingSection">
            <div className="landingSectionHead">
              <h2 className="landingSectionTitle">От методиката</h2>
              <p className="landingSectionSub">Избрани материали за треньори и клубове.</p>
            </div>
            <div className="landingArticles">
              {articles.map((a) => (
                <article key={a.id} className="landingArticleCard">
                  <h3>{a.title}</h3>
                  {a.summary ? <p>{a.summary}</p> : null}
                  <div className="landingArticleNote">
                    Пълният текст е достъпен след вход в системата.
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        <div className="landingFooterLinks">
          <Button as="a" href="/instructions/" variant="ghost" size="sm">
            Инструкция
          </Button>
          <Button as="a" href="/privacy/" variant="ghost" size="sm">
            Поверителност
          </Button>
        </div>
      </div>

      <PilotRequestModal open={pilotOpen} onClose={() => setPilotOpen(false)} toast={toast} />
    </div>
  );
}
