import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import axiosInstance from "../utils/apiClient";
import { API_PATHS } from "../utils/apiPaths";
import { resolveStaticUrl } from "../utils/staticUrl";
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
    text: "Родителски портал, публични клубни страници, записване на проба и актуални класирания.",
  },
];

export default function Login() {
  const toast = useToast();
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState("");
  const [pilotOpen, setPilotOpen] = useState(false);
  const [clubQuery, setClubQuery] = useState("");
  const [clubRegion, setClubRegion] = useState("");
  const [clubsExpanded, setClubsExpanded] = useState(false);
  const CLUBS_PAGE_SIZE = 12;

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
      const hay = `${c.name || ""} ${c.city || ""} ${c.address || ""} ${c.bvf_region || ""} ${c.contact_phone || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [clubs, clubQuery, clubRegion]);

  const visibleClubs = useMemo(() => {
    if (clubsExpanded || filteredClubs.length <= CLUBS_PAGE_SIZE) return filteredClubs;
    return filteredClubs.slice(0, CLUBS_PAGE_SIZE);
  }, [filteredClubs, clubsExpanded]);

  const hiddenClubsCount = Math.max(0, filteredClubs.length - visibleClubs.length);

  return (
    <div className="landingPage">
      <LoginIntro />

      <header className="landingTopBar">
        <div className="landingTopBarInner">
          <a className="landingTopBrand" href="#top" aria-label="Volley Coach - BUL">
            <img
              src="/bfvb-logo.png"
              alt=""
              className="landingTopLogo"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <span className="landingTopBrandTitle">
              <PlatformBrandTitle />
            </span>
          </a>
          <nav className="landingTopNav" aria-label="Секции на страницата">
            <a href="#standings">Класирания</a>
            <a href="#clubs">Клубове</a>
            <a href="#about">За платформата</a>
          </nav>
        </div>
      </header>

      <section className="landingHero" id="top">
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
        <RisStandingsSection />

        <section className="landingSection" id="clubs">
          <div className="landingSectionHead">
            <h2 className="landingSectionTitle">Клубове в страната</h2>
            <p className="landingSectionSub">
              Открийте волейболен клуб по град или регион, разгледайте класиранията му за сезона и
              запишете дете на тренировка.
            </p>
          </div>
          <div className="landingClubsToolbar">
            <input
              className="uiInput"
              type="search"
              placeholder="Търсене по клуб, град, адрес или телефон"
              value={clubQuery}
              onChange={(e) => {
                setClubQuery(e.target.value);
                setClubsExpanded(false);
              }}
              aria-label="Търсене на клуб"
            />
            <select
              className="uiInput"
              value={clubRegion}
              onChange={(e) => {
                setClubRegion(e.target.value);
                setClubsExpanded(false);
              }}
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
            <p className="landingMuted">Няма клубове за избрания филтър.</p>
          ) : (
            <>
              <div className="landingClubsGrid">
                {visibleClubs.map((c) => {
                  const phone = (c.contact_phone || "").trim();
                  const address = (c.address || "").trim();
                  const place = [c.city, c.bvf_region].filter(Boolean).join(" · ");
                  const logoSrc = resolveStaticUrl(c.logo_url);
                  const slug = (c.public_slug || "").trim();
                  const canEnroll = Boolean(c.enrollment_open && slug);
                  const to = slug ? (canEnroll ? `/c/${slug}#enroll` : `/c/${slug}`) : "#clubs";
                  return (
                    <Link
                      key={c.id}
                      className={`landingClubCard${canEnroll ? " landingClubCard--enroll" : ""}`}
                      to={to}
                    >
                      {canEnroll ? (
                        <span className="landingClubBadge">Отворено записване</span>
                      ) : null}
                      {logoSrc ? (
                        <img
                          src={logoSrc}
                          alt=""
                          className="landingClubLogo"
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      ) : (
                        <div className="landingClubLogoFallback" aria-hidden>
                          {(c.name || "?").slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="landingClubName">{c.name}</div>
                      {place ? <div className="landingClubMeta">{place}</div> : null}
                      {address ? <div className="landingClubAddress">{address}</div> : null}
                      {!place && !address ? <div className="landingClubMeta">България</div> : null}
                      {phone ? (
                        <span className="landingClubPhone">{phone}</span>
                      ) : (
                        <span className="landingClubPhone landingClubPhone--empty">Няма телефон</span>
                      )}
                      <div className={`landingClubCta${canEnroll ? "" : " landingClubCta--link"}`}>
                        {canEnroll ? "Запиши пробна тренировка" : "Класирания и профил →"}
                      </div>
                    </Link>
                  );
                })}
              </div>
              {hiddenClubsCount > 0 ? (
                <div className="landingClubsMore">
                  <Button type="button" variant="secondary" onClick={() => setClubsExpanded(true)}>
                    Покажи още клубове ({hiddenClubsCount})
                  </Button>
                </div>
              ) : null}
              {clubsExpanded && filteredClubs.length > CLUBS_PAGE_SIZE ? (
                <div className="landingClubsMore">
                  <Button type="button" variant="ghost" onClick={() => setClubsExpanded(false)}>
                    Покажи по-малко
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </section>

        <section className="landingSection" id="about">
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
