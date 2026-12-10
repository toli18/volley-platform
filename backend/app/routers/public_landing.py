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
    Team,
    User,
    UserRole,
)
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
    try:
        from app.seed.seed_clubs import ensure_club_public_slugs

        ensure_club_public_slugs(db)
    except Exception:
        db.rollback()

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

    all_clubs = (
        db.query(Club)
        .filter(Club.is_active.is_(True))
        .order_by(Club.name.asc())
        .all()
    )
    enroll_club_ids = {
        int(cid)
        for (cid,) in (
            db.query(Team.club_id)
            .filter(
                Team.club_id.isnot(None),
                Team.is_active.is_(True),
                Team.public_enrollment_open.is_(True),
            )
            .distinct()
            .all()
        )
        if cid is not None
    }
    clubs_raw = []
    for c in all_clubs:
        slug = (c.public_slug or "").strip() or None
        logo = (c.logo_url or "").strip() or None
        has_logo = bool(logo)
        enrollment_open = bool(slug) and int(c.id) in enroll_club_ids
        clubs_raw.append(
            {
                "id": c.id,
                "name": c.name,
                "city": c.city,
                "address": c.address,
                "bvf_region": c.bvf_region,
                "contact_phone": c.contact_phone,
                "public_slug": slug,
                "logo_url": logo,
                "has_logo": has_logo,
                "public_page_enabled": bool(c.public_page_enabled) and bool(slug),
                "enrollment_open": enrollment_open,
            }
        )
    # 1) отворено записване, 2) с лого, 3) име
    clubs = sorted(
        clubs_raw,
        key=lambda row: (
            0 if row["enrollment_open"] else 1,
            0 if row["has_logo"] else 1,
            (row["name"] or "").lower(),
        ),
    )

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

    return {
        "stats": {
            "active_clubs": int(active_clubs),
            "active_coaches": int(active_coaches),
            "approved_drills": int(approved_drills),
            "active_athletes": int(active_athletes),
        },
        "clubs": clubs,
        "featured_articles": featured_articles,
    }


@router.get("/landing-overview")
def landing_overview(db: Session = Depends(get_db)):
    cached = _cache_get("landing-overview")
    if cached is not None:
        return cached

    payload = _build_landing_overview(db)
    _cache_set("landing-overview", payload, LANDING_CACHE_TTL_SEC)
    return payload


def _championship_in_region(champ: dict, region_id: int) -> bool:
    regions = champ.get("regions") if isinstance(champ, dict) else None
    if not isinstance(regions, list) or not regions:
        return True
    for row in regions:
        if not isinstance(row, dict):
            continue
        rid = row.get("id")
        if rid is not None and int(rid) == int(region_id):
            return True
    return False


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
    if not isinstance(championships, list):
        championships = []
    if region_id is not None:
        championships = [
            c for c in championships if isinstance(c, dict) and _championship_in_region(c, region_id)
        ]

    championship_detail = None
    if championship_id is not None:
        # fresh=False: разчитаме на кеша на ris_client + нашия endpoint cache
        championship_detail = get_championship(int(championship_id), fresh=False)

    next_day = next_game_day(season)
    if isinstance(next_day, dict) and age_group_id is not None:
        games = next_day.get("games")
        if isinstance(games, list):
            filtered = []
            for g in games:
                if not isinstance(g, dict):
                    continue
                champ = g.get("championship") if isinstance(g.get("championship"), dict) else {}
                ag = champ.get("ageGroup") if isinstance(champ.get("ageGroup"), dict) else None
                ag_id = None
                if isinstance(ag, dict):
                    ag_id = ag.get("id")
                elif ag is not None:
                    ag_id = ag
                if ag_id is None:
                    ag_id = g.get("ageGroupId") or g.get("age_group_id")
                if ag_id is not None and int(ag_id) != int(age_group_id):
                    continue
                filtered.append(g)
            next_day = {**next_day, "games": filtered}

    return _json_safe(
        {
            "season": season,
            "age_groups": age_groups if isinstance(age_groups, list) else [],
            "regions": regions if isinstance(regions, list) else [],
            "championships": championships,
            # standings живеят в championship.competitions[].standings (и finalStandings)
            "championship": championship_detail,
            "next_day": next_day,
            "filters": {
                "age_group_id": age_group_id,
                "region_id": region_id,
                "championship_id": championship_id,
            },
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
