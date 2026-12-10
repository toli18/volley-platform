"""Публични endpoints за начална страница (/login), без JWT."""

from __future__ import annotations

import threading
import time
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Article,
    ArticleStatus,
    Athlete,
    Club,
    Drill,
    Match,
    MatchSet,
    MatchStatus,
    Team,
    User,
    UserRole,
)
from app.services.match_live import count_sets_won
from app.services.ris_client import (
    RisApiError,
    current_season_year,
    get_championship,
    http_error_from_ris,
    list_age_groups,
    list_championships,
    list_regions,
    next_game_day,
)

router = APIRouter(prefix="/api/public", tags=["Public Landing"])

_CACHE_LOCK = threading.Lock()
_CACHE: dict[str, tuple[float, Any]] = {}

LANDING_CACHE_TTL_SEC = 12 * 60  # 12 минути (в рамките 10–15)
RIS_STANDINGS_CACHE_TTL_SEC = 15 * 60

_COACH_ROLES = (UserRole.coach, UserRole.club_head_coach)


def _cache_get(key: str) -> Any | None:
    now = time.monotonic()
    with _CACHE_LOCK:
        row = _CACHE.get(key)
        if not row:
            return None
        expires, value = row
        if expires < now:
            _CACHE.pop(key, None)
            return None
        return value


def _cache_set(key: str, value: Any, ttl_sec: float) -> None:
    with _CACHE_LOCK:
        _CACHE[key] = (time.monotonic() + ttl_sec, value)


def _iso(dt: Any) -> str | None:
    if dt is None:
        return None
    try:
        return dt.isoformat()
    except Exception:
        return str(dt)


def _json_safe(value: Any) -> Any:
    """Рекурсивно към чист JSON (без datetime / Enum артефакти)."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    if hasattr(value, "isoformat"):
        try:
            return value.isoformat()
        except Exception:
            return str(value)
    if hasattr(value, "value"):
        try:
            return value.value
        except Exception:
            pass
    return str(value)


def _build_landing_overview(db: Session) -> dict[str, Any]:
    active_clubs = (
        db.query(func.count(Club.id)).filter(Club.is_active.is_(True)).scalar() or 0
    )
    active_coaches = (
        db.query(func.count(User.id)).filter(User.role.in_(_COACH_ROLES)).scalar() or 0
    )
    approved_drills = (
        db.query(func.count(Drill.id)).filter(Drill.status == "approved").scalar() or 0
    )
    active_athletes = (
        db.query(func.count(Athlete.id)).filter(Athlete.is_active.is_(True)).scalar() or 0
    )

    public_clubs = (
        db.query(Club)
        .filter(
            Club.is_active.is_(True),
            Club.public_page_enabled.is_(True),
            Club.public_slug.isnot(None),
            Club.public_slug != "",
        )
        .order_by(Club.name.asc())
        .all()
    )
    clubs = [
        {
            "id": c.id,
            "name": c.name,
            "city": c.city,
            "bvf_region": c.bvf_region,
            "public_slug": c.public_slug,
            "logo_url": c.logo_url,
        }
        for c in public_clubs
    ]

    articles = (
        db.query(Article)
        .filter(Article.status == ArticleStatus.APPROVED)
        .order_by(Article.created_at.desc())
        .limit(3)
        .all()
    )
    featured_articles = [
        {
            "id": a.id,
            "title": a.title,
            "summary": a.excerpt,
            "created_at": _iso(a.created_at),
        }
        for a in articles
    ]

    live_rows = (
        db.query(Match)
        .filter(
            Match.status == MatchStatus.live,
            Match.live_share_token.isnot(None),
            Match.live_share_token != "",
        )
        .order_by(Match.updated_at.desc())
        .limit(20)
        .all()
    )
    live_matches = _serialize_live_matches(db, live_rows)

    return {
        "stats": {
            "active_clubs": int(active_clubs),
            "active_coaches": int(active_coaches),
            "approved_drills": int(approved_drills),
            "active_athletes": int(active_athletes),
        },
        "clubs": clubs,
        "featured_articles": featured_articles,
        "live_matches": live_matches,
    }


def _serialize_live_matches(db: Session, matches: list[Match]) -> list[dict[str, Any]]:
    if not matches:
        return []

    team_ids = {int(m.team_id) for m in matches if m.team_id}
    team_map: dict[int, Team] = {}
    if team_ids:
        for t in db.query(Team).filter(Team.id.in_(team_ids)).all():
            team_map[int(t.id)] = t

    match_ids = [int(m.id) for m in matches]
    sets_by_match: dict[int, list[MatchSet]] = {mid: [] for mid in match_ids}
    if match_ids:
        for s in db.query(MatchSet).filter(MatchSet.match_id.in_(match_ids)).all():
            sets_by_match.setdefault(int(s.match_id), []).append(s)

    out: list[dict[str, Any]] = []
    for m in matches:
        team = team_map.get(int(m.team_id)) if m.team_id else None
        home = (team.name if team else None) or "Наш отбор"
        away = (m.opponent_name or "").strip() or "Противник"
        sets = sets_by_match.get(int(m.id), [])
        us, opp = count_sets_won(sets)
        current = None
        for s in sets:
            status = s.status.value if hasattr(s.status, "value") else str(s.status)
            if status == "in_progress":
                current = {"home": int(s.our_score), "away": int(s.opp_score), "set": int(s.set_number)}
                break
        out.append(
            {
                "id": m.id,
                "home_team": home,
                "away_team": away,
                "score": {
                    "sets_home": us,
                    "sets_away": opp,
                    "current_set": current,
                },
                "share_token": m.live_share_token,
            }
        )
    return out


@router.get("/landing-overview")
def landing_overview(db: Session = Depends(get_db)):
    cached = _cache_get("landing-overview")
    if cached is not None:
        return cached

    payload = _build_landing_overview(db)
    _cache_set("landing-overview", payload, LANDING_CACHE_TTL_SEC)
    return payload


def _build_ris_standings(
    *,
    age_group_id: int | None,
    region_id: int | None,
    championship_id: int | None,
) -> dict[str, Any]:
    season = current_season_year()
    age_groups = list_age_groups()
    regions = list_regions()
    championships = list_championships(season, age_group=age_group_id)

    standings = None
    championship_detail = None
    if championship_id is not None:
        championship_detail = get_championship(int(championship_id), fresh=False)
        if isinstance(championship_detail, dict):
            standings = (
                championship_detail.get("standings")
                or championship_detail.get("table")
                or championship_detail.get("ranking")
            )

    next_day = next_game_day(season)
    if isinstance(next_day, dict) and (age_group_id is not None or region_id is not None):
        games = next_day.get("games")
        if isinstance(games, list):
            filtered = []
            for g in games:
                if not isinstance(g, dict):
                    continue
                if age_group_id is not None:
                    ag = g.get("ageGroupId") or g.get("age_group_id") or g.get("ageGroup")
                    if ag is not None and int(ag) != int(age_group_id):
                        continue
                if region_id is not None:
                    rg = g.get("regionId") or g.get("region_id") or g.get("region")
                    if rg is not None and int(rg) != int(region_id):
                        continue
                filtered.append(g)
            next_day = {**next_day, "games": filtered}

    return _json_safe(
        {
            "season": season,
            "age_groups": age_groups if isinstance(age_groups, list) else [],
            "regions": regions if isinstance(regions, list) else [],
            "championships": championships if isinstance(championships, list) else [],
            "standings": standings,
            "championship": championship_detail,
            "next_day": next_day,
            "filters": {
                "age_group_id": age_group_id,
                "region_id": region_id,
                "championship_id": championship_id,
            },
            "source": "ris.bgvolley.dev",
        }
    )


@router.get("/ris-standings")
def public_ris_standings(
    age_group_id: Optional[int] = Query(default=None),
    region_id: Optional[int] = Query(default=None),
    championship_id: Optional[int] = Query(default=None),
):
    """Публичен read-only proxy към RIS (age groups, regions, standings, next-day)."""
    cache_key = f"ris-standings:{age_group_id}:{region_id}:{championship_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    try:
        payload = _build_ris_standings(
            age_group_id=age_group_id,
            region_id=region_id,
            championship_id=championship_id,
        )
    except RisApiError as exc:
        raise http_error_from_ris(exc) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"RIS грешка: {exc}") from exc

    _cache_set(cache_key, payload, RIS_STANDINGS_CACHE_TTL_SEC)
    return payload
