"""Публичен RIS snapshot за клубна страница (/c/:slug): класирания + мачове."""

from __future__ import annotations

import re
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from typing import Any

from app.models import Club
from app.services.ris_client import (
    RisApiError,
    current_season_year,
    get_championship,
    list_clubs,
    list_games,
)
from app.services.ris_import import (
    championship_id_of,
    hall_location,
    opponent_for_club,
    parse_beg_time,
    team_side_name,
    time_is_placeholder,
)

CLUB_SEASON_CACHE_TTL_SEC = 15 * 60

_CACHE_LOCK = threading.Lock()
_CACHE: dict[str, tuple[float, Any]] = {}

_PREFIX_RE = re.compile(
    r"^(вк|ск|скв|квк|двк|нвк|оск|скп|vc|vk)\s+",
    re.IGNORECASE,
)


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


def _norm_name(value: str | None) -> str:
    raw = unicodedata.normalize("NFKC", (value or "").strip().lower())
    raw = _PREFIX_RE.sub("", raw)
    raw = re.sub(r"[\"'`„“”\.\,\;\:\!\?\(\)\[\]\{\}]", " ", raw)
    raw = re.sub(r"\s+", " ", raw).strip()
    return raw


def _club_name_candidates(club: Club) -> list[str]:
    out: list[str] = []
    for raw in (
        getattr(club, "bvf_club_name", None),
        getattr(club, "name", None),
        getattr(club, "full_name", None),
    ):
        n = _norm_name(raw)
        if n and n not in out:
            out.append(n)
    return out


def resolve_ris_club_id(club: Club, *, season_year: int | None = None) -> int | None:
    """bvf_club_id, иначе match по име срещу RIS /clubs за сезона."""
    bid = getattr(club, "bvf_club_id", None)
    try:
        if bid is not None and int(bid) > 0:
            return int(bid)
    except (TypeError, ValueError):
        pass

    candidates = _club_name_candidates(club)
    if not candidates:
        return None

    year = int(season_year) if season_year else current_season_year()
    try:
        rows = list_clubs(year)
    except RisApiError:
        return None

    exact: list[int] = []
    soft: list[int] = []
    for row in rows:
        if not isinstance(row, dict) or row.get("id") is None:
            continue
        try:
            rid = int(row["id"])
        except (TypeError, ValueError):
            continue
        names = {_norm_name(row.get("name")), _norm_name(row.get("displayName"))}
        names.discard("")
        if not names:
            continue
        if names & set(candidates):
            exact.append(rid)
            continue
        for cand in candidates:
            if any(cand in n or n in cand for n in names if len(cand) >= 4 and len(n) >= 4):
                soft.append(rid)
                break

    if exact:
        return exact[0]
    if soft:
        return soft[0]
    return None


def _standing_row_for_club(standings: list, ris_club_id: int, name_hints: list[str]) -> dict | None:
    for row in standings:
        if not isinstance(row, dict):
            continue
        team = row.get("team") if isinstance(row.get("team"), dict) else {}
        tid = team.get("id")
        try:
            if tid is not None and int(tid) == int(ris_club_id):
                return row
        except (TypeError, ValueError):
            pass
        tname = _norm_name(team.get("displayName") or team.get("name"))
        if tname and tname in name_hints:
            return row
    return None


def _serialize_standing(row: dict) -> dict[str, Any]:
    team = row.get("team") if isinstance(row.get("team"), dict) else {}
    return {
        "rank": row.get("rank"),
        "played": row.get("played") or 0,
        "won": row.get("won") or 0,
        "lost": row.get("lost") or 0,
        "points": row.get("points") or 0,
        "sets_won": row.get("setsWon"),
        "sets_lost": row.get("setsLost"),
        "sets_ratio": row.get("setsRatio"),
        "team_name": (team.get("displayName") or team.get("name") or "").strip() or None,
    }


def _serialize_match(game: dict, ris_club_id: int) -> dict[str, Any]:
    opponent, we_home = opponent_for_club(game, ris_club_id)
    beg_raw = game.get("begTime")
    start = None if time_is_placeholder(beg_raw) else parse_beg_time(beg_raw)
    champ = game.get("championship") if isinstance(game.get("championship"), dict) else {}
    ag = champ.get("ageGroup") if isinstance(champ.get("ageGroup"), dict) else {}
    home = game.get("homeTeam") if isinstance(game.get("homeTeam"), dict) else {}
    away = game.get("awayTeam") if isinstance(game.get("awayTeam"), dict) else {}
    status = str(game.get("status") or "").strip().lower() or None
    score_a = game.get("finalScoreA")
    score_b = game.get("finalScoreB")
    finished = status in {"finished", "final", "played", "done"}
    our_sets = None
    opp_sets = None
    # RIS често връща 0:0 за още неиграени мачове; броим резултат само при finished.
    if finished and score_a is not None and score_b is not None:
        try:
            a, b = int(score_a), int(score_b)
            our_sets, opp_sets = (a, b) if we_home else (b, a)
        except (TypeError, ValueError):
            pass

    return {
        "id": int(game["id"]) if game.get("id") is not None else None,
        "date": (game.get("begDate") or "").strip() or None,
        "start_time": start,
        "status": status,
        "opponent_name": opponent,
        "we_are_home": we_home,
        "home_name": team_side_name(home),
        "away_name": team_side_name(away),
        "location": hall_location(game),
        "championship_id": championship_id_of(game),
        "championship_label": (champ.get("label") or champ.get("name") or "").strip() or None,
        "age_group_name": (ag.get("name") or "").strip() or None,
        "round_label": game.get("roundLabel"),
        "our_sets": our_sets,
        "opp_sets": opp_sets,
        "final_score_a": score_a if finished else None,
        "final_score_b": score_b if finished else None,
    }


def _championship_entries_for_club(
    champ_ids: list[int],
    *,
    ris_club_id: int,
    name_hints: list[str],
) -> list[dict[str, Any]]:
    details: dict[int, dict] = {}

    def fetch_one(cid: int) -> tuple[int, dict | None]:
        try:
            data = get_championship(int(cid), fresh=False)
            return int(cid), data if isinstance(data, dict) else None
        except RisApiError:
            return int(cid), None

    if champ_ids:
        workers = min(6, len(champ_ids))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(fetch_one, cid) for cid in champ_ids]
            for fut in as_completed(futures):
                cid, data = fut.result()
                if data:
                    details[cid] = data

    out: list[dict[str, Any]] = []
    for cid in champ_ids:
        data = details.get(cid)
        if not data:
            continue
        ag = data.get("ageGroup") if isinstance(data.get("ageGroup"), dict) else {}
        comps = data.get("competitions") if isinstance(data.get("competitions"), list) else []
        our_rows: list[dict[str, Any]] = []
        for comp in comps:
            if not isinstance(comp, dict):
                continue
            standings = comp.get("standings") if isinstance(comp.get("standings"), list) else []
            row = _standing_row_for_club(standings, ris_club_id, name_hints)
            if not row:
                continue
            our_rows.append(
                {
                    "competition_id": comp.get("id"),
                    "competition_name": (comp.get("name") or "").strip() or None,
                    "standing": _serialize_standing(row),
                }
            )
        if not our_rows and not comps:
            continue
        # Ако клубът играе в шампионата, но класирането е bracket-only / празно,
        # все пак покажи участието.
        out.append(
            {
                "championship_id": cid,
                "label": (data.get("label") or data.get("name") or "").strip() or f"Първенство {cid}",
                "age_group_name": (ag.get("name") or "").strip() or None,
                "age_group_short": (ag.get("shortName") or "").strip() or None,
                "entries": our_rows,
            }
        )
    return out


def build_club_season_overview(club: Club) -> dict[str, Any]:
    """Класирания + предстоящи/последни мачове за текущия RIS сезон (15-мин кеш)."""
    try:
        season = current_season_year()
    except RisApiError:
        return {
            "available": False,
            "season": None,
            "ris_club_id": None,
            "championships": [],
            "upcoming_matches": [],
            "recent_matches": [],
            "error": "RIS недостъпен",
        }

    cache_key = f"club-season:{int(club.id)}:{season}:{getattr(club, 'bvf_club_id', None)}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    ris_club_id = resolve_ris_club_id(club, season_year=season)
    if not ris_club_id:
        payload = {
            "available": False,
            "season": season,
            "ris_club_id": None,
            "championships": [],
            "upcoming_matches": [],
            "recent_matches": [],
            "error": None,
        }
        _cache_set(cache_key, payload, CLUB_SEASON_CACHE_TTL_SEC)
        return payload

    name_hints = _club_name_candidates(club)
    try:
        games = list_games(
            season,
            club_id=int(ris_club_id),
            page=1,
            page_size=100,
            sort="asc",
        )
    except RisApiError as exc:
        payload = {
            "available": False,
            "season": season,
            "ris_club_id": int(ris_club_id),
            "championships": [],
            "upcoming_matches": [],
            "recent_matches": [],
            "error": exc.message,
        }
        _cache_set(cache_key, payload, min(120.0, CLUB_SEASON_CACHE_TTL_SEC))
        return payload

    if not isinstance(games, list):
        games = []

    champ_order: list[int] = []
    seen_champs: set[int] = set()
    for g in games:
        if not isinstance(g, dict):
            continue
        cid = championship_id_of(g)
        if cid is None or cid in seen_champs:
            continue
        seen_champs.add(cid)
        champ_order.append(cid)

    championships = _championship_entries_for_club(
        champ_order,
        ris_club_id=int(ris_club_id),
        name_hints=name_hints,
    )

    today = date.today().isoformat()
    upcoming: list[dict[str, Any]] = []
    recent: list[dict[str, Any]] = []
    for g in games:
        if not isinstance(g, dict) or g.get("id") is None:
            continue
        row = _serialize_match(g, int(ris_club_id))
        status = (row.get("status") or "").lower()
        gdate = row.get("date") or ""
        is_finished = status in {"finished", "final", "played", "done"}
        is_upcoming_status = status in {"scheduled", "postponed", "live", "inprogress", "in_progress"}
        if is_finished:
            recent.append(row)
        elif is_upcoming_status or (gdate and gdate >= today):
            upcoming.append(row)
        elif gdate and gdate < today:
            recent.append(row)
        else:
            upcoming.append(row)

    upcoming.sort(key=lambda r: ((r.get("date") or "9999"), (r.get("start_time") or "99:99")))
    recent.sort(key=lambda r: ((r.get("date") or ""), (r.get("start_time") or "")), reverse=True)

    payload = {
        "available": True,
        "season": season,
        "ris_club_id": int(ris_club_id),
        "championships": championships,
        "upcoming_matches": upcoming[:12],
        "recent_matches": recent[:12],
        "error": None,
    }
    _cache_set(cache_key, payload, CLUB_SEASON_CACHE_TTL_SEC)
    return payload
