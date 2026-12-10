import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import MobileDrawer from "../shell/MobileDrawer";
import "./AdminLayout.css";

const NAV_GROUPS = [
  {
    id: "overview",
    title: "Обзор",
    items: [
      { to: "/admin", label: "Админ табло", end: true },
      { to: "/admin/federation", label: "Федеративно табло" },
    ],
  },
  {
    id: "moderation",
    title: "Модерация",
    items: [
      { to: "/admin/pilot-requests", label: "Пилотни заявки", badgeKey: "pilots" },
      { to: "/admin/pending", label: "Чакащи упражнения", badgeKey: "drills" },
      { to: "/admin/articles/pending", label: "Чакащи статии", badgeKey: "articles" },
    ],
  },
  {
    id: "federation",
    title: "Федерация (БФВ)",
    items: [
      { to: "/admin/national-norms", label: "Национални норми" },
      { to: "/admin/assessment-battery", label: "Тестова батерия" },
      { to: "/admin/national-library", label: "Нац. библиотека" },
    ],
  },
  {
    id: "structure",
    title: "Структура",
    items: [
      { to: "/admin/clubs", label: "Клубове" },
      { to: "/admin/coaches", label: "Треньори" },
      { to: "/admin/drills", label: "Всички упражнения" },
      { to: "/admin/articles", label: "Всички статии", endArticles: true },
    ],
  },
];

function linkIsActive(to, pathname, { end, endArticles } = {}) {
  if (end) return pathname === to || pathname === `${to}/`;
  if (endArticles) {
    if (pathname.startsWith("/admin/articles/pending")) return false;
    return pathname === "/admin/articles" || /^\/admin\/articles\/\d+/.test(pathname);
  }
  if (to === "/admin/pending") return pathname.startsWith("/admin/pending");
  if (to === "/admin/articles/pending") return pathname.startsWith("/admin/articles/pending");
  return pathname === to || pathname.startsWith(`${to}/`);
}

function AdminNav({ badges, onNavigate }) {
  const { pathname } = useLocation();

  return (
    <nav className="adminLayoutNav" aria-label="Админ навигация">
      {NAV_GROUPS.map((group) => (
        <div key={group.id} className="adminLayoutNavGroup">
          <div className="adminLayoutNavGroupTitle">{group.title}</div>
          <ul className="adminLayoutNavList">
            {group.items.map((item) => {
              const active = linkIsActive(item.to, pathname, item);
              const count = item.badgeKey ? Number(badges[item.badgeKey] || 0) : 0;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={Boolean(item.end)}
                    className={`adminLayoutNavLink${active ? " is-active" : ""}`}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="adminLayoutNavLabel">{item.label}</span>
                    {count > 0 ? (
                      <span className="adminLayoutNavBadge" aria-label={`${count} чакащи`}>
                        {count > 99 ? "99+" : count}
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default function AdminLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [badges, setBadges] = useState({ pilots: 0, drills: 0, articles: 0 });
  const location = useLocation();

  const loadBadges = useCallback(async () => {
    try {
      const [overviewRes, pilotsRes] = await Promise.all([
        axiosInstance.get(API_PATHS.ADMIN_ANALYTICS_OVERVIEW),
        axiosInstance.get(API_PATHS.PILOT_REQUESTS, { params: { limit: 1 } }),
      ]);
      const pending = overviewRes.data?.pending || {};
      setBadges({
        drills: Number(pending.drills || 0),
        articles: Number(pending.articles || 0),
        pilots: Number(pilotsRes.data?.unread_count || 0),
      });
    } catch {
      /* sidebar badges are best-effort */
    }
  }, []);

  useEffect(() => {
    loadBadges();
  }, [loadBadges, location.pathname]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const pendingTotal = (badges.pilots || 0) + (badges.drills || 0) + (badges.articles || 0);

  return (
    <div className="adminLayout">
      <aside className="adminLayoutSidebar" aria-label="Админ меню">
        <div className="adminLayoutSidebarHead">
          <strong>Админ</strong>
          <span>Volley Coach</span>
        </div>
        <AdminNav badges={badges} />
      </aside>

      <div className="adminLayoutMain">
        <div className="adminLayoutMobileBar">
          <button
            type="button"
            className="adminLayoutMenuBtn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Отвори админ меню"
          >
            Меню
            {pendingTotal > 0 ? (
              <span className="adminLayoutNavBadge">{pendingTotal > 99 ? "99+" : pendingTotal}</span>
            ) : null}
          </button>
          <span className="adminLayoutMobileTitle">Админ панел</span>
        </div>

        <div className="adminLayoutContent">
          <Outlet />
        </div>
      </div>

      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Админ меню">
        <AdminNav badges={badges} onNavigate={() => setDrawerOpen(false)} />
      </MobileDrawer>
    </div>
  );
}
