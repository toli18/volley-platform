"""BVF photo sync, documents bridge, link-by-EGN, card indexes."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload, selectinload

from app.database import get_db
from app.dependencies.roles import require_role
from app.models import (
    Athlete,
    AthleteBvfDocument,
    AthletePhysicalMeasurement,
    BvfCardIndex,
    BvfCardIndexMember,
    BvfSeasonApplication,
    BvfUniversalPlayer,
    Club,
    ClubHall,
    User,
    UserRole,
)
from app.routers.bvf_admin import (
    BVF_API_BASE,
    BVF_TIMEOUT,
    CoachesListIn,
    _athlete_for_bvf_action,
    _assert_cred_matches_club,
    _bvf_delete,
    _bvf_get,
    _bvf_headers,
    _bvf_post_multipart,
    _bvf_put_multipart,
    _club_for_user,
    _ensure_head_with_club,
    _normalize_bearer,
)
from app.services.athlete_identity import apply_birth_date_from_egn, compose_athlete_name
from app.services.athlete_photo import cached_photo_athlete_ids, has_cached_photo, save_athlete_photo
from app.services.bvf_season_carding import (
    AGE_LADDER,
    age_group_label,
    sek_license_category_label,
    athlete_birth_year,
    athlete_docs_as_dicts,
    athlete_can_join_card_index,
    athlete_fits_card_index_rules,
    universal_athlete_ids_for_season,
    athlete_has_form_03,
    athlete_sex_code,
    card_index_age_rule_hint,
    default_sek_season_year,
    eligible_athlete_payload,
    form_03_athlete_ids,
    list_ready_for_head,
    local_age_sex_to_sek_age_group,
    platform_age_sex_from_sek_card_index,
    sek_card_index_multipart_age,
    looks_like_form_03,
    map_sek_season_age_group,
    sek_carding_start_label,
    sek_carding_window_open,
    sek_entry_age_group_label,
    sek_season_label,
    serialize_card_index_row,
)

router = APIRouter(prefix="/api/bvf-admin", tags=["BVF Carding"])

DOC_TYPE_LABELS = {
    0: "Договор / документ",
    1: "Медицински",
    2: "Форма 03 / 03-А (картотекиране)",
    3: "Друг",
}


def _club_for_any_coach(db: Session, user: User, club_id: int | None = None) -> Club:
    if user.role == UserRole.coach:
        if not user.club_id:
            raise HTTPException(status_code=422, detail="Няма клуб")
        club = db.query(Club).filter(Club.id == int(user.club_id)).first()
        if not club:
            raise HTTPException(status_code=404, detail="Клубът не е намерен")
        return club
    return _club_for_user(db, user, club_id)


def _token_matches_club(token: str | None, club: Club) -> str:
    from app.services.bvf_auth import resolve_club_bvf_token

    token_n = resolve_club_bvf_token(club, token)
    _assert_cred_matches_club(token_n, club)
    return token_n


def _can_submit_card_index(user: User) -> bool:
    """Само главен треньор / админ изпраща към федерацията. (бъдещ club_admin тук)"""
    return user.role in (
        UserRole.club_head_coach,
        UserRole.platform_admin,
        UserRole.federation_admin,
    )


def _require_submit_role(user: User) -> None:
    if not _can_submit_card_index(user):
        raise HTTPException(
            status_code=403,
            detail="Само главният треньор / администратор на клуба може да изпраща картотечни отбори към БФВ.",
        )


def _coach_assigned_to_card_index(user: User, local: BvfCardIndex) -> bool:
    uid = int(user.id)
    if local.assigned_coach_user_id and int(local.assigned_coach_user_id) == uid:
        return True
    if getattr(local, "second_coach_user_id", None) and int(local.second_coach_user_id) == uid:
        return True
    if local.created_by_user_id and int(local.created_by_user_id) == uid:
        return True
    return False


def _card_index_locked_by_sek(local: BvfCardIndex) -> bool:
    """Заключен в СЕК след издаване на хартия (isSigned). Дотогава съставът се редактира локално."""
    if bool(local.is_signed):
        return True
    return (local.status or "").strip().lower() == "signed"


def _member_sek_license_id(mem: BvfCardIndexMember, local: BvfCardIndex) -> int | None:
    if mem.sek_bvf_card_index_id:
        return int(mem.sek_bvf_card_index_id)
    return None


def _backfill_locked_member_sek_ids(local: BvfCardIndex) -> None:
    """Legacy редове: synced без sek_bvf_card_index_id при заключен активен лиценз."""
    if not local.bvf_card_index_id or not _card_index_locked_by_sek(local):
        return
    cid = int(local.bvf_card_index_id)
    for mem in local.members or []:
        if mem.synced and not mem.sek_bvf_card_index_id:
            mem.sek_bvf_card_index_id = cid


def _member_on_signed_sek_license(mem: BvfCardIndexMember, local: BvfCardIndex) -> bool:
    """True → играчът е на заключен/стар подписан лиценз и не се маха от състава."""
    if not mem.synced:
        return False
    lic = _member_sek_license_id(mem, local)
    active = int(local.bvf_card_index_id) if local.bvf_card_index_id else None
    locked_roster = _card_index_locked_by_sek(local)

    if not locked_roster:
        if not lic or (active and int(lic) == active):
            return False
        return True

    if not lic or (active and int(lic) == active):
        return True
    return True


def _sek_license_ids_for_local(local: BvfCardIndex) -> list[int]:
    ids: set[int] = set()
    if local.bvf_card_index_id:
        ids.add(int(local.bvf_card_index_id))
    for mem in local.members or []:
        sid = _member_sek_license_id(mem, local)
        if sid:
            ids.add(int(sid))
    return sorted(ids)


def _member_can_remove_from_roster(mem: BvfCardIndexMember, local: BvfCardIndex) -> bool:
    return not _member_on_signed_sek_license(mem, local)


def _ensure_member_bvf_player_id(mem: BvfCardIndexMember, athlete: Athlete | None) -> int | None:
    """Профилът е източник на истина; членството понякога пази остарял БФВ id."""
    apid: int | None = None
    if athlete and getattr(athlete, "bvf_player_id", None):
        try:
            apid = int(athlete.bvf_player_id)
        except (TypeError, ValueError):
            apid = None
    mpid: int | None = None
    if mem.bvf_player_id:
        try:
            mpid = int(mem.bvf_player_id)
        except (TypeError, ValueError):
            mpid = None
    if apid is not None:
        if mpid != apid:
            mem.bvf_player_id = apid
        return apid
    return mpid


def _member_needs_sek_sync(mem: BvfCardIndexMember, local: BvfCardIndex, active_sek_id: int | None) -> bool:
    if not _ensure_member_bvf_player_id(mem, mem.athlete):
        return False
    if not mem.synced:
        return True
    if not active_sek_id:
        return True
    on = _member_sek_license_id(mem, local)
    return int(on or 0) != int(active_sek_id)


def _backfill_member_sek_license_ids(local: BvfCardIndex, sek_id: int) -> None:
    for mem in local.members or []:
        if mem.synced and not mem.sek_bvf_card_index_id:
            mem.sek_bvf_card_index_id = int(sek_id)


def _physiotherapist_name(local: BvfCardIndex) -> str | None:
    return (getattr(local, "doctor_name", None) or "").strip() or None


def _sek_staff_form_for_card_index(db: Session, local: BvfCardIndex) -> dict[str, str]:
    """Полета за create/update на лиценз в СЕК (Masseur = физиотерапевт)."""
    data: dict[str, str] = {}
    primary = (
        db.query(User).filter(User.id == local.assigned_coach_user_id).first()
        if local.assigned_coach_user_id
        else None
    )
    if primary and getattr(primary, "bvf_coach_id", None):
        data["SeniorCoachId"] = str(int(primary.bvf_coach_id))
    second = (
        db.query(User).filter(User.id == local.second_coach_user_id).first()
        if getattr(local, "second_coach_user_id", None)
        else None
    )
    if second and getattr(second, "bvf_coach_id", None):
        data["CoachId"] = str(int(second.bvf_coach_id))
    physio = _physiotherapist_name(local)
    if physio:
        data["Masseur"] = physio
    return data


def _push_card_index_staff_to_sek(db: Session, local: BvfCardIndex, club: Club, token: str) -> None:
    if not local.bvf_card_index_id or _card_index_locked_by_sek(local):
        return
    data = _sek_staff_form_for_card_index(db, local)
    # Платформата записва само физиотерапевт (Masseur), не Medic.
    data["Medic"] = ""
    _bvf_put_multipart(f"/api/card-indexes/{int(local.bvf_card_index_id)}", token, data)


def _can_edit_card_index(user: User, local: BvfCardIndex) -> bool:
    """Добавяне в локалния състав — дори след подписан SEK лиценз (новите отиват в следващ лиценз при submit)."""
    if local.status == "ready_for_head" and not _can_submit_card_index(user):
        return False
    if _can_submit_card_index(user):
        return True
    if user.role == UserRole.coach:
        return _coach_assigned_to_card_index(user, local)
    return False


def _require_card_index_access(db: Session, user: User, local: BvfCardIndex) -> None:
    if _can_submit_card_index(user):
        return
    if user.role == UserRole.coach and _coach_assigned_to_card_index(user, local):
        return
    if user.role == UserRole.coach:
        raise HTTPException(status_code=403, detail="Този картотечен отбор не е назначен на теб.")
    raise HTTPException(status_code=403, detail="Нямаш достъп до картотечния отбор.")


def _coach_card_index_filter(query, user: User):
    """Ограничава query до отбори, назначени на треньора (главен / втори)."""
    from sqlalchemy import or_

    return query.filter(
        or_(
            BvfCardIndex.assigned_coach_user_id == user.id,
            BvfCardIndex.second_coach_user_id == user.id,
        )
    )


def _card_index_roster_options():
    return (
        selectinload(BvfCardIndex.members)
        .joinedload(BvfCardIndexMember.athlete)
        .selectinload(Athlete.bvf_documents)
    )


def _local_card_index(db: Session, club: Club, local_id: int, *, with_roster: bool = False) -> BvfCardIndex:
    q = db.query(BvfCardIndex)
    if with_roster:
        q = q.options(_card_index_roster_options())
    local = q.filter(BvfCardIndex.id == int(local_id), BvfCardIndex.club_id == club.id).first()
    if not local:
        raise HTTPException(status_code=404, detail="Картотечният отбор не е намерен")
    return local


def _club_coaches(db: Session, club: Club) -> list[User]:
    return (
        db.query(User)
        .filter(
            User.club_id == club.id,
            User.role.in_([UserRole.coach, UserRole.club_head_coach]),
        )
        .order_by(User.name.asc())
        .all()
    )


def _season_carded_teams(
    db: Session,
    athlete_ids: list[int],
    season_year: int,
    *,
    club_id: int,
) -> dict[int, list[dict]]:
    """Кратки етикети по възраст (Под 14, Под 16) за всички картотеки на клуба през сезона."""
    ids = [int(x) for x in athlete_ids if x]
    if not ids:
        return {}
    rows = (
        db.query(BvfCardIndexMember.athlete_id, BvfCardIndex.age)
        .select_from(BvfCardIndexMember)
        .join(BvfCardIndex, BvfCardIndex.id == BvfCardIndexMember.card_index_id)
        .filter(
            BvfCardIndexMember.athlete_id.in_(ids),
            BvfCardIndex.club_id == int(club_id),
            BvfCardIndex.year == int(season_year),
        )
        .all()
    )
    out: dict[int, list[dict]] = {}
    seen: dict[int, set[int]] = {}
    for aid, age in rows:
        try:
            code = int(age)
        except (TypeError, ValueError):
            continue
        athlete_id = int(aid)
        if code in seen.get(athlete_id, set()):
            continue
        seen.setdefault(athlete_id, set()).add(code)
        out.setdefault(athlete_id, []).append({"age": code, "label": age_group_label(code)})
    for items in out.values():
        items.sort(key=lambda t: AGE_LADDER.index(t["age"]) if t["age"] in AGE_LADDER else 99)
    return out


def _team_labels_for_member(teams: list[dict], local: BvfCardIndex) -> list[str]:
    current_code = int(local.age)
    merged = list(teams or [])
    if not any(int(t.get("age") or -1) == current_code for t in merged):
        merged.append({"age": current_code, "label": age_group_label(current_code)})
        merged.sort(key=lambda t: AGE_LADDER.index(t["age"]) if t["age"] in AGE_LADDER else 99)
    return [t["label"] for t in merged if t.get("label")]


def _detail_payload(db: Session, local: BvfCardIndex, current_user: User) -> dict:
    _backfill_locked_member_sek_ids(local)
    year = local.year or datetime.utcnow().year
    members_out = []
    all_ready = True
    form_ok = True
    member_athletes = [mem.athlete for mem in (local.members or []) if mem.athlete]
    member_ids = [a.id for a in member_athletes]
    photo_ids = cached_photo_athlete_ids(member_ids) if member_ids else set()
    form_ids = (
        form_03_athlete_ids(db, club_id=int(local.club_id), season_year=int(year), athlete_ids=member_ids)
        if member_ids
        else set()
    )
    from app.services.carding_form import signed_carding_form_athlete_ids

    signed_local_ids = (
        signed_carding_form_athlete_ids(db, int(local.club_id), int(year), member_ids)
        if member_ids
        else set()
    )
    teams_map = (
        _season_carded_teams(db, member_ids, int(year), club_id=int(local.club_id)) if member_ids else {}
    )
    universal_ids = {
        int(r[0])
        for r in db.query(BvfUniversalPlayer.athlete_id)
        .filter(
            BvfUniversalPlayer.club_id == int(local.club_id),
            BvfUniversalPlayer.season_year == int(year),
        )
        .all()
    }
    for mem in local.members or []:
        athlete = mem.athlete
        if not athlete:
            continue
        docs = athlete_docs_as_dicts(athlete)
        has_photo = athlete.id in photo_ids or bool(athlete.bvf_photo_id)
        has_form = athlete.id in form_ids
        has_signed_local = int(athlete.id) in signed_local_ids
        has_form_in_sek = _sek_docs_have_form_03(docs, int(year))
        checklist = _doc_checklist(
            athlete, docs, year, db=db, has_photo=has_photo, has_form=has_form
        )
        ready = all(c["ok"] for c in checklist if c["key"] in ("photo", "egn", "carding_form"))
        is_univ = int(athlete.id) in universal_ids
        if is_univ and athlete_sex_code(athlete) == int(local.sex):
            fits_age, age_reason = True, None
        else:
            peers = [a for a in member_athletes if a and int(a.id) != int(athlete.id)]
            fits_age, age_reason = athlete_fits_card_index_rules(
                athlete,
                season_year=int(year),
                age=int(local.age),
                sex=int(local.sex),
                age_group=local.age_group,
                roster_peers=peers,
            )
        if not ready:
            all_ready = False
        if not has_form:
            form_ok = False
        if not fits_age:
            all_ready = False
        by = athlete_birth_year(athlete)
        labels = _team_labels_for_member(teams_map.get(int(athlete.id), []), local)
        members_out.append(
            {
                "athlete_id": athlete.id,
                "athlete_name": athlete.athlete_name,
                "bvf_player_id": athlete.bvf_player_id,
                "bvf_player_number": athlete.bvf_player_number,
                "synced": bool(mem.synced),
                "can_remove": _member_can_remove_from_roster(mem, local),
                "sek_locked_player": _member_on_signed_sek_license(mem, local),
                "ready": ready and fits_age,
                "has_form_03": has_form,
                "has_signed_form_03_local": has_signed_local,
                "has_form_03_in_sek": has_form_in_sek,
                "can_push_form_03": bool(has_signed_local and not has_form_in_sek),
                "fits_age": fits_age,
                "age_reason": age_reason,
                "birth_year": by if by is not None else athlete.birth_year,
                "teams_count": len(labels),
                "team_labels": labels,
                "is_universal": int(athlete.id) in universal_ids,
                "checklist": checklist,
            }
        )

    carding_open = sek_carding_window_open(year)
    start_lbl = sek_carding_start_label(year)
    return {
        **serialize_card_index_row(db, local),
        "members": members_out,
        "members_count": len(members_out),
        "all_ready": all_ready and len(members_out) > 0 and form_ok,
        "age_rule_hint": card_index_age_rule_hint(year, int(local.age), local.age_group),
        "sek_license_label": sek_license_category_label(int(local.age), int(local.sex or 0)),
        "sek_locked": _card_index_locked_by_sek(local),
        "bvf_sek_license_id": local.bvf_card_index_id,
        "sek_license_ids": _sek_license_ids_for_local(local),
        "sek_submit_hint": (
            "Лицензът в СЕК е заключен. Новите състезатели остават в този списък; "
            "„Импортирай“ ще отвори допълнителен лиценз само за тях."
            if _card_index_locked_by_sek(local)
            else (
                "Лицензът в СЕК е отворен (вкл. „върнат за редакция“). "
                "Добавяй състезатели локално, после „Обнови състава в СЕК“ или „Импортирай“."
                if local.bvf_card_index_id
                else None
            )
        ),
        "can_submit": _can_submit_card_index(current_user),
        "can_edit": _can_edit_card_index(current_user, local),
        "can_request_head": (
            current_user.role == UserRole.coach
            and _can_edit_card_index(current_user, local)
            and local.status not in ("ready_for_head", "signed", "pending_bvf_sign")
            and len(members_out) > 0
        ),
        "sek_carding_window": {
            "known": carding_open is not None,
            "open": True if carding_open is None else bool(carding_open),
            "start_label": start_lbl,
            "season_label": sek_season_label(year),
            "message": (
                None
                if carding_open is not False
                else (
                    f"Картотекирането за сезон {sek_season_label(year)} започва на {start_lbl} г. "
                    "Дотогава записът остава само локално."
                )
            ),
        },
    }


def _bvf_get_bytes(path: str, token: str) -> tuple[bytes, str]:
    url = f"{BVF_API_BASE}{path}"
    try:
        with httpx.Client(timeout=BVF_TIMEOUT, follow_redirects=True) as client:
            res = client.get(url, headers=_bvf_headers(token, accept="*/*"))
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"БФВ API недостъпно: {exc}") from exc
    if res.status_code == 401:
        raise HTTPException(status_code=401, detail="БФВ token е невалиден или изтекъл.")
    if res.status_code >= 400:
        raise HTTPException(status_code=502, detail=(res.text or "")[:300] or f"БФВ грешка {res.status_code}")
    ctype = res.headers.get("content-type") or "application/octet-stream"
    return res.content, ctype


def _extract_sek_license_player_id(row: dict) -> int | None:
    """BVF player id в състава на лиценз (не id на реда player-license)."""
    if not isinstance(row, dict):
        return None
    nested = row.get("player")
    if isinstance(nested, dict):
        for key in ("id", "playerId", "PlayerId"):
            val = nested.get(key)
            if val is None:
                continue
            try:
                return int(val)
            except (TypeError, ValueError):
                continue
    for key in ("playerId", "PlayerId", "player_id"):
        val = row.get(key)
        if val is None:
            continue
        try:
            return int(val)
        except (TypeError, ValueError):
            continue
    return None


def _bvf_get_soft(path: str, token: str) -> Any | None:
    """GET към БФВ; 403/404 → None (заобикаля забранения search)."""
    url = f"{BVF_API_BASE}{path}"
    try:
        with httpx.Client(timeout=BVF_TIMEOUT) as client:
            res = client.get(url, headers=_bvf_headers(token))
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"БФВ API недостъпно: {exc}") from exc
    if res.status_code in (403, 404):
        return None
    if res.status_code == 401:
        raise HTTPException(status_code=401, detail="БФВ token е невалиден или изтекъл.")
    if res.status_code >= 400:
        detail = (res.text or "").strip()[:300] or f"БФВ грешка {res.status_code}"
        raise HTTPException(status_code=502, detail=detail)
    try:
        return res.json()
    except Exception:
        return None


def _club_players(token: str, bvf_club_id: int) -> list[dict]:
    remote = _bvf_get(f"/api/clubs/{bvf_club_id}/players", token)
    if not isinstance(remote, list):
        raise HTTPException(status_code=502, detail="БФВ players не е списък")
    return [row for row in remote if isinstance(row, dict)]


def _player_detail_soft(token: str, player_id: int) -> dict | None:
    remote = _bvf_get_soft(f"/api/players/{int(player_id)}", token)
    return remote if isinstance(remote, dict) else None


def _norm_name(value: str | None) -> str:
    return " ".join(str(value or "").strip().lower().split())


def _find_bvf_player_by_egn(
    token: str,
    club: Club,
    egn_val: str,
    *,
    first_name: str | None = None,
    last_name: str | None = None,
    birth_year: int | None = None,
) -> dict:
    """
    Обхождаме клубния списък — search е забранен от /api/players/search (403).
    Ползваме /clubs/{id}/players и после EGN от детайл GET /api/players/{id}
    (PlayerDetailDto.egn) за да намерим играча по ЕГН.
    """
    roster = _club_players(token, int(club.bvf_club_id))
    if not roster:
        raise HTTPException(
            status_code=404,
            detail="Клубът няма картотекирани в БФВ. Или ЕГН не е намерен в публичните данни в СЕК.",
        )

    for row in roster:
        if str(row.get("egn") or "").strip() == egn_val:
            try:
                pid = int(row["id"])
            except Exception as exc:
                raise HTTPException(status_code=502, detail="Невалиден БФВ player id") from exc
            return _player_detail_soft(token, pid) or row

    fn = _norm_name(first_name)
    ln = _norm_name(last_name)

    def score(row: dict) -> int:
        s = 0
        if ln and _norm_name(row.get("lastName")) == ln:
            s += 3
        if fn and _norm_name(row.get("firstName")) == fn:
            s += 2
        try:
            by = int(row.get("birthYear")) if row.get("birthYear") is not None else None
        except Exception:
            by = None
        if birth_year and by and by == int(birth_year):
            s += 2
        return s

    ordered = sorted(roster, key=score, reverse=True)
    prioritized = [r for r in ordered if score(r) > 0] + [r for r in ordered if score(r) == 0]

    checked = 0
    for row in prioritized:
        try:
            pid = int(row.get("id"))
        except Exception:
            continue
        detail = _player_detail_soft(token, pid)
        checked += 1
        if detail and str(detail.get("egn") or "").strip() == egn_val:
            return detail
        if checked >= 120:
            break

    raise HTTPException(
        status_code=404,
        detail="Няма състезател с това ЕГН в клуба на БФВ. Или ЕГН не е намерен в публичните данни в СЕК.",
    )


class TokenAthleteIn(BaseModel):
    bvf_token: Optional[str] = None
    athlete_id: int
    club_id: Optional[int] = None


class LinkByEgnIn(BaseModel):
    bvf_token: Optional[str] = None
    athlete_id: int
    egn: Optional[str] = None
    club_id: Optional[int] = None


class CardIndexCreateIn(BaseModel):
    bvf_token: Optional[str] = None
    year: int
    age: int
    sex: int = 0
    senior_coach_id: Optional[int] = None
    coach_id: Optional[int] = None
    club_id: Optional[int] = None


class CardIndexAddPlayersIn(BaseModel):
    bvf_token: Optional[str] = None
    athlete_ids: list[int] = Field(default_factory=list)
    club_id: Optional[int] = None


@router.post("/players/sync-photo")
def sync_athlete_photo(
    payload: TokenAthleteIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    athlete = _athlete_for_bvf_action(db, current_user, payload.athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Състезателят няма БФВ id")
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    remote = _bvf_get(f"/api/players/{athlete.bvf_player_id}", token)
    if not isinstance(remote, dict):
        raise HTTPException(status_code=502, detail="Невалиден БФВ player")
    photo_id = str(remote.get("photoId") or "").strip() or None
    if not photo_id:
        raise HTTPException(status_code=404, detail="Няма снимка в БФВ")
    from app.services.athlete_photo import fetch_bvf_photo_bytes_detailed, save_athlete_photo

    content, reason = fetch_bvf_photo_bytes_detailed(token, photo_id)
    if not content:
        raise HTTPException(status_code=502, detail=reason or "Неуспешно зареждане на снимката от БФВ")
    save_athlete_photo(athlete.id, content)
    athlete.bvf_photo_id = photo_id
    athlete.bvf_synced_at = datetime.utcnow()
    db.commit()
    return {"athlete_id": athlete.id, "bvf_photo_id": photo_id, "has_photo": True}


@router.post("/players/sync-identity")
def sync_athlete_identity_from_sek(
    payload: TokenAthleteIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Дърпа име / № / националност от СЕК за вече свързан състезател (заключена идентичност)."""
    _require_submit_role(current_user)
    athlete = _athlete_for_bvf_action(db, current_user, payload.athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Състезателят няма БФВ id")
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    remote = _bvf_get(f"/api/players/{int(athlete.bvf_player_id)}", token)
    if not isinstance(remote, dict):
        raise HTTPException(status_code=502, detail="Невалиден отговор от СЕК за състезателя")

    first_n = str(remote.get("firstName") or "").strip() or None
    middle_n = str(remote.get("middleName") or "").strip() or None
    last_n = str(remote.get("lastName") or "").strip() or None
    if not (first_n or middle_n or last_n):
        raise HTTPException(status_code=502, detail="СЕК не върна имена за този състезател")

    changed: list[str] = []
    if first_n and first_n != (athlete.first_name or "").strip():
        athlete.first_name = first_n
        changed.append("собствено")
    if middle_n is not None and middle_n != (athlete.middle_name or "").strip():
        athlete.middle_name = middle_n or None
        changed.append("бащино")
    if last_n and last_n != (athlete.last_name or "").strip():
        athlete.last_name = last_n
        changed.append("фамилия")

    new_full = compose_athlete_name(
        athlete.first_name, athlete.middle_name, athlete.last_name, athlete.athlete_name
    )
    if new_full and new_full != (athlete.athlete_name or "").strip():
        athlete.athlete_name = new_full
        if "име" not in changed:
            changed.append("име")

    number = remote.get("number")
    try:
        number_i = int(number) if number is not None and str(number).strip() != "" else None
    except Exception:
        number_i = None
    if number_i is not None and number_i != athlete.bvf_player_number:
        athlete.bvf_player_number = number_i
        changed.append("№ СЕК")

    nat = str(remote.get("nationality") or "").strip()
    if nat and nat != (athlete.nationality or "").strip():
        athlete.nationality = nat
        changed.append("националност")

    photo_id = str(remote.get("photoId") or "").strip() or None
    if photo_id and photo_id != (athlete.bvf_photo_id or "").strip():
        athlete.bvf_photo_id = photo_id

    athlete.bvf_synced_at = datetime.utcnow()
    from app.services.sek_athlete_readiness import clear_sek_task

    clear_sek_task(athlete)
    db.commit()
    db.refresh(athlete)

    return {
        "athlete_id": athlete.id,
        "athlete_name": athlete.athlete_name,
        "first_name": athlete.first_name,
        "middle_name": athlete.middle_name,
        "last_name": athlete.last_name,
        "bvf_player_number": athlete.bvf_player_number,
        "changed": changed,
        "message": (
            f"Обновено от СЕК: {', '.join(changed)}."
            if changed
            else "Данните вече съвпадат със СЕК — няма промяна."
        ),
    }


@router.post("/players/link-by-egn")
def link_player_by_egn(
    payload: LinkByEgnIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    athlete = _athlete_for_bvf_action(db, current_user, payload.athlete_id)
    if athlete.bvf_player_id:
        raise HTTPException(status_code=409, detail="Вече е свързан с БФВ")
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    egn_val = (payload.egn or athlete.egn or "").strip()
    if len(egn_val) != 10:
        raise HTTPException(status_code=422, detail="ЕГН е задължително (10 цифри)")

    birth_year = None
    if athlete.birth_year:
        try:
            birth_year = int(athlete.birth_year)
        except Exception:
            birth_year = None
    if birth_year is None and athlete.birth_date:
        birth_year = athlete.birth_date.year

    match = _find_bvf_player_by_egn(
        token,
        club,
        egn_val,
        first_name=athlete.first_name,
        last_name=athlete.last_name,
        birth_year=birth_year,
    )

    pid = int(match["id"])
    other = db.query(Athlete).filter(Athlete.bvf_player_id == pid, Athlete.id != athlete.id).first()
    if other:
        raise HTTPException(status_code=409, detail=f"БФВ id {pid} вече е свързан с друг състезател")

    first_n = str(match.get("firstName") or "").strip() or athlete.first_name
    middle_n = str(match.get("middleName") or "").strip() or athlete.middle_name
    last_n = str(match.get("lastName") or "").strip() or athlete.last_name
    photo_id = str(match.get("photoId") or "").strip() or None
    number = match.get("number")
    try:
        number_i = int(number) if number is not None else None
    except Exception:
        number_i = None

    athlete.egn = egn_val
    if first_n:
        athlete.first_name = first_n
    if middle_n:
        athlete.middle_name = middle_n
    if last_n:
        athlete.last_name = last_n
    athlete.athlete_name = compose_athlete_name(
        athlete.first_name, athlete.middle_name, athlete.last_name, athlete.athlete_name
    )
    if match.get("nationality"):
        athlete.nationality = str(match.get("nationality")).strip()

    apply_birth_date_from_egn(athlete)

    athlete.bvf_player_id = pid
    athlete.bvf_player_number = number_i
    athlete.bvf_photo_id = photo_id
    athlete.bvf_synced_at = datetime.utcnow()
    from app.services.sek_athlete_readiness import clear_sek_task

    clear_sek_task(athlete)
    db.commit()
    db.refresh(athlete)

    if photo_id:
        try:
            from app.services.athlete_photo import fetch_bvf_photo_bytes, save_athlete_photo

            content = fetch_bvf_photo_bytes(token, photo_id)
            if content:
                save_athlete_photo(athlete.id, content)
        except Exception:
            pass

    return {
        "athlete_id": athlete.id,
        "bvf_player_id": athlete.bvf_player_id,
        "bvf_player_number": athlete.bvf_player_number,
        "bvf_photo_id": athlete.bvf_photo_id,
        "athlete_name": athlete.athlete_name,
        "birth_date": athlete.birth_date.isoformat() if athlete.birth_date else None,
        "birth_year": athlete.birth_year,
        "egn": athlete.egn,
    }


def _upsert_doc_mirrors(db: Session, athlete: Athlete, docs: list) -> list[dict]:
    now = datetime.utcnow()
    seen: set[str] = set()
    out: list[dict] = []
    for raw in docs or []:
        if not isinstance(raw, dict):
            continue
        doc_id = str(raw.get("id") or "").strip()
        if not doc_id:
            continue
        seen.add(doc_id)
        start_dt = end_dt = None
        try:
            if raw.get("startDate"):
                start_dt = datetime.fromisoformat(str(raw.get("startDate")).replace("Z", "+00:00"))
        except Exception:
            start_dt = None
        try:
            if raw.get("endDate"):
                end_dt = datetime.fromisoformat(str(raw.get("endDate")).replace("Z", "+00:00"))
        except Exception:
            end_dt = None
        season_year = start_dt.year if start_dt else (end_dt.year if end_dt else None)
        row = (
            db.query(AthleteBvfDocument)
            .filter(AthleteBvfDocument.athlete_id == athlete.id, AthleteBvfDocument.bvf_document_id == doc_id)
            .first()
        )
        if not row:
            row = AthleteBvfDocument(athlete_id=athlete.id, bvf_document_id=doc_id)
            db.add(row)
        row.bvf_file_id = str(raw.get("fileId") or "").strip() or None
        try:
            row.doc_type = int(raw.get("type")) if raw.get("type") is not None else None
        except Exception:
            row.doc_type = None
        row.description = str(raw.get("description") or "").strip() or None
        row.start_date = start_dt
        row.end_date = end_dt
        row.season_year = season_year
        row.synced_at = now
        out.append(
            {
                "bvf_document_id": doc_id,
                "bvf_file_id": row.bvf_file_id,
                "doc_type": row.doc_type,
                "type_label": DOC_TYPE_LABELS.get(row.doc_type if row.doc_type is not None else -1, "Документ"),
                "description": row.description,
                "start_date": start_dt.isoformat() if start_dt else None,
                "end_date": end_dt.isoformat() if end_dt else None,
                "season_year": season_year,
            }
        )
    existing = db.query(AthleteBvfDocument).filter(AthleteBvfDocument.athlete_id == athlete.id).all()
    for row in existing:
        # Не трий локални документи (local-...) при sync от БФВ
        if str(row.bvf_document_id or "").startswith("local-"):
            continue
        if row.bvf_document_id not in seen:
            db.delete(row)
    db.commit()
    return out


def _doc_checklist(
    athlete: Athlete,
    docs: list[dict],
    season_year: int,
    db: Session | None = None,
    *,
    has_photo: bool | None = None,
    has_form: bool | None = None,
) -> list[dict]:
    if has_photo is None:
        has_photo = has_cached_photo(athlete.id) or bool(athlete.bvf_photo_id)
    season_docs = [
        d
        for d in docs
        if d.get("season_year") == season_year or str(season_year) in (d.get("description") or "")
    ]
    has_form_docs = any(
        looks_like_form_03(d.get("doc_type"), d.get("description")) for d in (season_docs or docs)
    )
    if has_form is None:
        has_form = (
            athlete_has_form_03(athlete, int(season_year), db=db) if db is not None else has_form_docs
        )
    return [
        {"key": "photo", "label": "Снимка", "ok": has_photo},
        {"key": "egn", "label": "ЕГН", "ok": bool((athlete.egn or "").strip())},
        {"key": "carding_form", "label": f"Форма 03 / 03-А / 03-B ({season_year})", "ok": has_form},
        {"key": "any_doc", "label": "Има поне документ в СЕК", "ok": len(docs) > 0},
    ]


def _sek_docs_have_form_03(docs: list[dict], season_year: int) -> bool:
    from app.services.bvf_season_carding import _docs_count_as_form_03

    return _docs_count_as_form_03(docs, int(season_year))


def _carding_form_upload_title(form) -> str:
    from app.services.carding_form import FORM_KIND_03A, FORM_KIND_03B, season_label

    if form.form_kind == FORM_KIND_03B:
        kind = "Форма 0-3 B"
    elif form.form_kind == FORM_KIND_03A:
        kind = "Форма 0-3 А"
    else:
        kind = "Форма 0-3"
    return f"{kind} — сезон {form.season_label_snapshot or season_label(form.season_year)}"


def _push_one_athlete_carding_form_to_sek(
    db: Session,
    *,
    athlete: Athlete,
    club: Club,
    token: str,
    season_year: int,
) -> dict[str, Any]:
    """Качва локална подписана Форма 03/А/B в профила на играча в СЕК."""
    from app.services.carding_form import (
        ensure_carding_form_signatures_persisted,
        get_signed_carding_form,
        read_carding_form_pdf,
    )

    year = int(season_year)
    base: dict[str, Any] = {
        "athlete_id": athlete.id,
        "athlete_name": athlete.athlete_name,
        "bvf_player_id": athlete.bvf_player_id,
    }
    if not athlete.bvf_player_id:
        return {**base, "status": "error", "detail": "Няма връзка със СЕК"}
    try:
        remote = _bvf_get(f"/api/players/{int(athlete.bvf_player_id)}/documents", token)
        if not isinstance(remote, list):
            remote = []
        docs = _upsert_doc_mirrors(db, athlete, remote)
    except HTTPException as exc:
        return {**base, "status": "error", "detail": str(exc.detail)}
    except Exception as exc:  # noqa: BLE001
        return {**base, "status": "error", "detail": str(exc)[:200]}

    if _sek_docs_have_form_03(docs, year):
        return {**base, "status": "already_in_sek"}

    form = get_signed_carding_form(db, athlete.id, year, club.id)
    if not form:
        return {
            **base,
            "status": "missing_local_form",
            "detail": "Няма локална подписана Форма 03",
        }

    form = ensure_carding_form_signatures_persisted(db, form)
    pdf = read_carding_form_pdf(form, club=club)
    if not pdf:
        return {**base, "status": "error", "detail": "Неуспешно генериране на PDF"}

    title = _carding_form_upload_title(form)
    data = {
        "Type": "2",
        "Description": title,
        "StartDate": f"{year}-01-01",
        "EndDate": f"{year + 1}-06-30",
    }
    files = {"files": (f"forma03_{athlete.id}_{year}.pdf", pdf, "application/pdf")}
    try:
        _bvf_post_multipart(
            f"/api/players/{int(athlete.bvf_player_id)}/documents",
            token,
            data,
            files,
        )
        remote2 = _bvf_get(f"/api/players/{int(athlete.bvf_player_id)}/documents", token)
        if isinstance(remote2, list):
            _upsert_doc_mirrors(db, athlete, remote2)
        db.expire(athlete, ["bvf_documents"])
        return {**base, "status": "uploaded", "detail": title}
    except HTTPException as exc:
        return {**base, "status": "error", "detail": str(exc.detail)}
    except Exception as exc:  # noqa: BLE001
        return {**base, "status": "error", "detail": str(exc)[:200]}


def _push_roster_carding_forms_to_sek(
    db: Session, *, local: BvfCardIndex, club: Club, token: str
) -> list[dict[str, Any]]:
    """Качва локални PDF Форма 03/А/B в профилите в СЕК (пропуска вече качени)."""
    year = int(local.year or datetime.utcnow().year)
    results: list[dict[str, Any]] = []
    for mem in local.members or []:
        athlete = mem.athlete
        if not athlete:
            continue
        results.append(
            _push_one_athlete_carding_form_to_sek(
                db, athlete=athlete, club=club, token=token, season_year=year
            )
        )
    return results


def _form_upload_summary(form_uploads: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "form_uploads": form_uploads,
        "forms_uploaded": len([r for r in form_uploads if r.get("status") == "uploaded"]),
        "forms_already_in_sek": len([r for r in form_uploads if r.get("status") == "already_in_sek"]),
        "forms_failed": len(
            [r for r in form_uploads if r.get("status") in ("error", "missing_local_form")]
        ),
    }


@router.post("/players/documents/sync")
def sync_player_documents(
    payload: TokenAthleteIn,
    season_year: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    athlete = _athlete_for_bvf_action(db, current_user, payload.athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Липсва играч / връзка с БФВ")
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    remote = _bvf_get(f"/api/players/{athlete.bvf_player_id}/documents", token)
    if not isinstance(remote, list):
        raise HTTPException(status_code=502, detail="БФВ documents не е списък")
    docs = _upsert_doc_mirrors(db, athlete, remote)
    year = season_year or datetime.utcnow().year
    return {
        "athlete_id": athlete.id,
        "documents": docs,
        "checklist": _doc_checklist(athlete, docs, year),
        "season_year": year,
        "type_labels": DOC_TYPE_LABELS,
    }


@router.post("/players/documents/upload")
async def upload_player_document(
    athlete_id: int = Form(...),
    doc_type: int = Form(2),
    description: str = Form(""),
    bvf_token: Optional[str] = Form(None),
    start_date: Optional[str] = Form(None),
    end_date: Optional[str] = Form(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    athlete = _athlete_for_bvf_action(db, current_user, athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Липсва връзка / играч в БФВ")
    club = _club_for_any_coach(db, current_user, None)
    token = _token_matches_club(bvf_token, club)
    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="Празен файл")
    data = {
        "Type": str(int(doc_type)),
        "Description": (description or "").strip() or DOC_TYPE_LABELS.get(int(doc_type), "Документ"),
    }
    if start_date:
        data["StartDate"] = start_date
    if end_date:
        data["EndDate"] = end_date
    files = {"files": (file.filename or "doc.pdf", content, file.content_type or "application/octet-stream")}
    _bvf_post_multipart(f"/api/players/{athlete.bvf_player_id}/documents", token, data, files)
    remote = _bvf_get(f"/api/players/{athlete.bvf_player_id}/documents", token)
    docs = _upsert_doc_mirrors(db, athlete, remote if isinstance(remote, list) else [])
    year = datetime.utcnow().year
    return {"ok": True, "documents": docs, "checklist": _doc_checklist(athlete, docs, year), "season_year": year}


@router.post("/card-indexes/fetch")
def fetch_card_indexes(
    payload: CoachesListIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    remote = _bvf_get(f"/api/clubs/{club.bvf_club_id}/card-indexes", token)
    if not isinstance(remote, list):
        raise HTTPException(status_code=502, detail="БФВ card-indexes не е списък")
    items = []
    for row in remote:
        if not isinstance(row, dict):
            continue
        try:
            cid = int(row.get("id"))
        except Exception:
            continue
        year = int(row.get("year") or 0)
        age, sex = platform_age_sex_from_sek_card_index(row)
        local = db.query(BvfCardIndex).filter(BvfCardIndex.bvf_card_index_id == cid).first()
        if not local:
            local = BvfCardIndex(club_id=club.id, bvf_card_index_id=cid, year=year, age=age, sex=sex)
            db.add(local)
        local.year = year
        local.age = age
        local.sex = sex
        local.age_group = (
            (row.get("ageGroup") or "").strip()
            or sek_license_category_label(age, sex)
            or age_group_label(age)
        )
        local.is_signed = bool(row.get("isSigned")) if row.get("isSigned") is not None else None
        if local.is_signed:
            local.status = "signed"
        elif local.status not in ("pending_bvf_sign", "ready"):
            local.status = "synced"
        items.append(
            {
                "bvf_card_index_id": cid,
                "year": year,
                "age": age,
                "age_group": local.age_group,
                "sex": sex,
                "is_signed": local.is_signed,
                "status": local.status,
            }
        )
    db.commit()
    for it in items:
        loc = db.query(BvfCardIndex).filter(BvfCardIndex.bvf_card_index_id == it["bvf_card_index_id"]).first()
        it["id"] = loc.id if loc else None
        it["members_count"] = len(loc.members) if loc and loc.members else 0
    items.sort(key=lambda x: (-(x["year"] or 0), x.get("age_group") or ""))
    return {
        "items": items,
        "bvf_club_id": club.bvf_club_id,
        "can_submit": _can_submit_card_index(current_user),
    }


@router.post("/card-indexes/create")
def create_card_index(
    payload: CardIndexCreateIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Създава локален картотечен отбор (огледало в БФВ). Попълването е отделна стъпка."""
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    plat_age = int(payload.age)
    plat_sex = int(payload.sex)
    data = {
        "ClubId": str(int(club.bvf_club_id)),
        "Year": str(int(payload.year)),
        "Age": sek_card_index_multipart_age(plat_age, plat_sex),
        "Sex": str(plat_sex),
    }
    if payload.senior_coach_id:
        data["SeniorCoachId"] = str(int(payload.senior_coach_id))
    if payload.coach_id:
        data["CoachId"] = str(int(payload.coach_id))
    remote = _bvf_post_multipart("/api/card-indexes", token, data, files={})
    if not isinstance(remote, dict) or not remote.get("id"):
        raise HTTPException(status_code=502, detail="БФВ не върна card index")
    cid = int(remote["id"])
    local = BvfCardIndex(
        club_id=club.id,
        bvf_card_index_id=cid,
        year=int(payload.year),
        age=plat_age,
        sex=plat_sex,
        age_group=str(remote.get("ageGroup") or "").strip() or sek_license_category_label(plat_age, plat_sex),
        is_signed=bool(remote.get("isSigned")) if remote.get("isSigned") is not None else False,
        senior_coach_bvf_id=payload.senior_coach_id,
        status="synced",
        created_by_user_id=current_user.id,
    )
    db.add(local)
    db.commit()
    db.refresh(local)
    return {
        "id": local.id,
        "bvf_card_index_id": local.bvf_card_index_id,
        "year": local.year,
        "age": local.age,
        "age_group": local.age_group,
        "sex": local.sex,
        "status": local.status,
        "created_by_user_id": local.created_by_user_id,
        "can_submit": _can_submit_card_index(current_user),
    }


@router.post("/card-indexes/{bvf_card_index_id}/add-players")
def add_players_to_card_index(
    bvf_card_index_id: int,
    payload: CardIndexAddPlayersIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    local = (
        db.query(BvfCardIndex)
        .filter(BvfCardIndex.bvf_card_index_id == int(bvf_card_index_id), BvfCardIndex.club_id == club.id)
        .first()
    )
    if local and (local.is_signed or local.status == "signed"):
        raise HTTPException(status_code=409, detail="Картотечният отбор е подписан и не може да се променя съставът")
    if local:
        _require_card_index_access(db, current_user, local)
    season_year = (local.year if local else None) or datetime.utcnow().year
    added = 0
    errors: list[str] = []
    for aid in payload.athlete_ids or []:
        athlete = _athlete_for_bvf_action(db, current_user, int(aid))
        if not athlete.bvf_player_id:
            errors.append(f"#{aid} няма БФВ id")
            continue
        url = f"{BVF_API_BASE}/api/card-indexes/{int(bvf_card_index_id)}/players"
        ok = False
        try:
            with httpx.Client(timeout=BVF_TIMEOUT) as client:
                res = client.post(
                    url,
                    headers={**_bvf_headers(token), "Content-Type": "application/json"},
                    json={"playerId": int(athlete.bvf_player_id)},
                )
            if res.status_code < 400:
                ok = True
            else:
                # form fallback
                res2 = client.post(
                    url,
                    headers=_bvf_headers(token),
                    data={"playerId": str(int(athlete.bvf_player_id))},
                )
                if res2.status_code < 400:
                    ok = True
                else:
                    errors.append(f"#{aid}: {(res2.text or res.text or '')[:120]}")
        except Exception as ex:
            errors.append(f"#{aid}: {ex}")
            continue
        if not ok:
            continue
        if local:
            mem = (
                db.query(BvfCardIndexMember)
                .filter(BvfCardIndexMember.card_index_id == local.id, BvfCardIndexMember.athlete_id == athlete.id)
                .first()
            )
            if not mem:
                mem = BvfCardIndexMember(card_index_id=local.id, athlete_id=athlete.id)
                db.add(mem)
            mem.bvf_player_id = athlete.bvf_player_id
            mem.synced = True
            if local.status in ("draft", "synced"):
                local.status = "building"
        added += 1
    db.commit()
    return {"added": added, "errors": errors, "bvf_card_index_id": bvf_card_index_id}


class SignCardIndexIn(BaseModel):
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None


@router.get("/card-indexes/eligible-athletes")
def list_eligible_card_index_athletes(
    club_id: int | None = None,
    season_year: int | None = None,
    require_form_03: bool = False,
    local_id: int | None = None,
    age: int | None = None,
    sex: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Клубни състезатели със СЕК връзка; пол/възраст на отбора; форма 03 по избор (require_form_03)."""
    club = _club_for_any_coach(db, current_user, club_id)
    year = int(season_year or datetime.utcnow().year)
    filter_age = age
    filter_sex = sex
    filter_age_group = None
    # Треньорът вижда допустими само в контекста на назначен отбор.
    if local_id is None and current_user.role == UserRole.coach and not _can_submit_card_index(current_user):
        raise HTTPException(
            status_code=422,
            detail="Избери картотечен отбор (local_id), за да видиш допустимите състезатели.",
        )
    if local_id is not None:
        local = _local_card_index(db, club, int(local_id))
        _require_card_index_access(db, current_user, local)
        year = int(local.year or year)
        filter_age = int(local.age)
        filter_sex = int(local.sex)
        filter_age_group = local.age_group

    q = db.query(Athlete).filter(Athlete.club_id == club.id, Athlete.bvf_player_id.isnot(None), Athlete.is_active.is_(True))
    rows = q.order_by(Athlete.athlete_name.asc()).all()
    if filter_sex is not None:
        rows = [a for a in rows if athlete_sex_code(a) == int(filter_sex)]
    universal_ids = universal_athlete_ids_for_season(db, club_id=int(club.id), season_year=year)
    if filter_age is not None and filter_sex is not None:
        rows = [
            a
            for a in rows
            if athlete_can_join_card_index(
                db,
                a,
                club_id=int(club.id),
                season_year=year,
                age=int(filter_age),
                sex=int(filter_sex),
                age_group=filter_age_group,
                universal_ids=universal_ids,
            )[0]
        ]

    form_ids = form_03_athlete_ids(
        db,
        club_id=int(club.id),
        season_year=year,
        athlete_ids=[a.id for a in rows],
    )
    if require_form_03:
        rows = [a for a in rows if a.id in form_ids]

    athletes = [
        eligible_athlete_payload(
            a,
            year,
            has_form=a.id in form_ids,
            has_photo=False,
            is_universal=int(a.id) in universal_ids,
        )
        for a in rows
    ]
    teams_map = (
        _season_carded_teams(db, [a.id for a in rows], year, club_id=int(club.id)) if rows else {}
    )
    for row in athletes:
        teams = teams_map.get(int(row["id"]), [])
        labels = [t.get("label") for t in teams if t.get("label")]
        row["teams_count"] = len(labels)
        row["team_labels"] = labels

    return {
        "athletes": athletes,
        "season_year": year,
        "require_form_03": require_form_03,
        "filter_age": filter_age,
        "filter_sex": filter_sex,
        "can_submit": _can_submit_card_index(current_user),
    }


@router.get("/card-indexes/local")
def list_local_card_indexes(
    year: int | None = None,
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    club = _club_for_any_coach(db, current_user, club_id)
    q = db.query(BvfCardIndex).filter(BvfCardIndex.club_id == club.id)
    if year:
        q = q.filter(BvfCardIndex.year == int(year))
    if current_user.role == UserRole.coach and not _can_submit_card_index(current_user):
        q = _coach_card_index_filter(q, current_user)
    rows = q.order_by(BvfCardIndex.year.desc(), BvfCardIndex.age.asc(), BvfCardIndex.sex.asc()).all()
    return {
        "items": [serialize_card_index_row(db, r) for r in rows],
        "can_submit": _can_submit_card_index(current_user),
        "ready_for_head_count": len([r for r in rows if r.status == "ready_for_head"]),
    }


@router.get("/card-indexes/{bvf_card_index_id}")
def get_card_index_detail(
    bvf_card_index_id: int,
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    club = _club_for_any_coach(db, current_user, club_id)
    local = (
        db.query(BvfCardIndex)
        .options(_card_index_roster_options())
        .filter(BvfCardIndex.bvf_card_index_id == int(bvf_card_index_id), BvfCardIndex.club_id == club.id)
        .first()
    )
    if not local:
        raise HTTPException(status_code=404, detail="Картотечният отбор не е намерен локално и няма огледало от БФВ")
    _require_card_index_access(db, current_user, local)
    return _detail_payload(db, local, current_user)


@router.post("/card-indexes/{bvf_card_index_id}/submit")
def submit_card_index_to_federation(
    bvf_card_index_id: int,
    payload: SignCardIndexIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """
    Изпращане към БФВ (sign). Само главен треньор / админ.
    Проверява готовността на състава; при липса права остава pending.
    """
    _require_submit_role(current_user)
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    local = (
        db.query(BvfCardIndex)
        .filter(BvfCardIndex.bvf_card_index_id == int(bvf_card_index_id), BvfCardIndex.club_id == club.id)
        .first()
    )
    if not local:
        raise HTTPException(status_code=404, detail="Картотечният отбор не е намерен")
    if local.is_signed or local.status == "signed":
        raise HTTPException(status_code=409, detail="Вече е подписан / изпратен към БФВ")

    members = local.members or []
    if not members:
        raise HTTPException(status_code=422, detail="Няма състезатели в картотечния отбор")

    # 1) Качи локалните Форма 03/А/B в профилите в СЕК (преди sign)
    form_uploads = _push_roster_carding_forms_to_sek(db, local=local, club=club, token=token)
    upload_errors = [r for r in form_uploads if r.get("status") in ("error", "missing_local_form")]
    if upload_errors:
        names = [
            f"{r.get('athlete_name')}: {r.get('detail') or r.get('status')}" for r in upload_errors[:5]
        ]
        raise HTTPException(
            status_code=422,
            detail="Неуспешно качване на Форма 03 в СЕК: " + "; ".join(names),
        )

    year = local.year or datetime.utcnow().year
    not_ready = []
    age_mismatch = []
    for mem in members:
        athlete = mem.athlete
        if not athlete:
            continue
        docs = athlete_docs_as_dicts(athlete)
        checklist = _doc_checklist(athlete, docs, year, db=db)
        if not all(c["ok"] for c in checklist if c["key"] in ("photo", "egn", "carding_form")):
            missing = [c["label"] for c in checklist if not c["ok"] and c["key"] != "any_doc"]
            not_ready.append(f"{athlete.athlete_name}: {', '.join(missing)}")
        roster_peers = [m.athlete for m in members if m.athlete]
        ok_fit, age_reason = athlete_can_join_card_index(
            db,
            athlete,
            club_id=int(local.club_id),
            season_year=int(year),
            age=int(local.age),
            sex=int(local.sex),
            age_group=local.age_group,
            roster_peers=roster_peers,
        )
        if not ok_fit:
            age_mismatch.append(f"{athlete.athlete_name}: {age_reason or 'не отговаря на възрастта'}")
    if age_mismatch:
        lic = sek_license_category_label(int(local.age), int(local.sex or 0))
        raise HTTPException(
            status_code=422,
            detail=(
                f"Съставът не отговаря на лиценза „{lic}“ (Age={local.age}): "
                + "; ".join(age_mismatch[:5])
            ),
        )
    if not_ready:
        raise HTTPException(
            status_code=422,
            detail="Не са готови състезатели: " + "; ".join(not_ready[:5]),
        )

    url = f"{BVF_API_BASE}/api/card-indexes/{int(bvf_card_index_id)}/sign"
    try:
        with httpx.Client(timeout=BVF_TIMEOUT, follow_redirects=True) as client:
            res = client.put(url, headers=_bvf_headers(token))
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"БФВ sign недостъпно: {exc}") from exc

    if res.status_code == 403:
        body = (res.text or "").strip()
        if _sek_carding_closed_message(body):
            local.status = "pending_bvf_sign"
            db.commit()
            raise _http_sek_carding_closed(
                body,
                year=local.year,
                age=local.age,
                sex=local.sex,
            )
        local.status = "pending_bvf_sign"
        local.signed_by_user_id = current_user.id
        local.signed_at = datetime.utcnow()
        db.commit()
        raise HTTPException(
            status_code=403,
            detail=(
                "Недостатъчни права: няма право да подпише в БФВ API (трябва Administrator / API write). "
                "Съставът е запазен локално; статус към БФВ е pending_bvf_sign. "
                f"Форми: качени {_form_upload_summary(form_uploads)['forms_uploaded']}."
            ),
        )
    if res.status_code >= 400:
        body = (res.text or "").strip()
        if _sek_carding_closed_message(body):
            local.status = "pending_bvf_sign"
            db.commit()
            raise _http_sek_carding_closed(
                body,
                year=local.year,
                age=local.age,
                sex=local.sex,
            )
        raise HTTPException(
            status_code=409 if res.status_code == 400 else 502,
            detail=(body or f"БФВ sign грешка {res.status_code}")[:500],
        )

    remote_is_signed = False
    try:
        signed_payload = res.json()
        if isinstance(signed_payload, dict):
            remote_is_signed = signed_payload.get("isSigned") is True
    except Exception:
        pass
    if not remote_is_signed:
        try:
            row = _bvf_get(f"/api/card-indexes/{int(bvf_card_index_id)}", token)
            if isinstance(row, dict):
                remote_is_signed = row.get("isSigned") is True
        except Exception:
            pass

    local.signed_by_user_id = current_user.id
    local.signed_at = datetime.utcnow()
    if remote_is_signed:
        local.is_signed = True
        local.status = "signed"
    else:
        local.is_signed = False
        local.status = "pending_bvf_sign"
    db.commit()
    return {
        "ok": True,
        "bvf_card_index_id": local.bvf_card_index_id,
        "status": local.status,
        "is_signed": bool(local.is_signed),
        "sek_locked": bool(local.is_signed),
        "signed_at": local.signed_at.isoformat() if local.signed_at else None,
        **_form_upload_summary(form_uploads),
    }


# ---------------------------------------------------------------------------
# Физически показатели към БФВ /players/{id}/developments
# ---------------------------------------------------------------------------


class PhysicalCreateIn(BaseModel):
    athlete_id: int | None = None
    measured_at: Optional[str] = None
    position: Optional[int] = None
    height_cm: Optional[int] = None
    weight_kg: Optional[int] = None
    full_extent_cm: Optional[int] = None
    attack_cm: Optional[int] = None
    block_cm: Optional[int] = None
    notes: Optional[str] = None
    club_id: Optional[int] = None


class PhysicalSendIn(BaseModel):
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None


def _parse_measured_at(raw: Optional[str]) -> datetime:
    if not raw or not str(raw).strip():
        return datetime.utcnow()
    s = str(raw).strip()
    try:
        if len(s) == 10:
            return datetime.strptime(s, "%Y-%m-%d")
        return datetime.fromisoformat(s.replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Невалидна дата на измерване") from exc


def _serialize_physical(row: AthletePhysicalMeasurement) -> dict:
    return {
        "id": row.id,
        "athlete_id": row.athlete_id,
        "measured_at": row.measured_at.isoformat() if row.measured_at else None,
        "position": row.position,
        "height_cm": row.height_cm,
        "weight_kg": row.weight_kg,
        "full_extent_cm": row.full_extent_cm,
        "attack_cm": row.attack_cm,
        "block_cm": row.block_cm,
        "notes": row.notes,
        "bvf_development_id": row.bvf_development_id,
        "bvf_synced_at": row.bvf_synced_at.isoformat() if row.bvf_synced_at else None,
        "synced": bool(row.bvf_development_id),
    }


def _push_physical_row_to_bvf(row: AthletePhysicalMeasurement, athlete: Athlete, token: str) -> AthletePhysicalMeasurement:
    """Локални редове към БФВ като developments + локален sync."""
    data = {"Date": row.measured_at.strftime("%Y-%m-%dT%H:%M:%S")}
    if row.position is not None:
        data["Position"] = str(int(row.position))
    if row.height_cm is not None:
        data["Height"] = str(int(row.height_cm))
    if row.weight_kg is not None:
        data["Weight"] = str(int(row.weight_kg))
    if row.full_extent_cm is not None:
        data["FullExtent"] = str(int(row.full_extent_cm))
    if row.attack_cm is not None:
        data["Attack"] = str(int(row.attack_cm))
    if row.block_cm is not None:
        data["Block"] = str(int(row.block_cm))

    remote = _bvf_post_multipart(f"/api/players/{int(athlete.bvf_player_id)}/developments", token, data, files={})
    if isinstance(remote, dict) and remote.get("id") is not None:
        try:
            row.bvf_development_id = int(remote.get("id"))
        except Exception:
            row.bvf_development_id = None
    else:
        remote_list = _bvf_get(f"/api/players/{int(athlete.bvf_player_id)}/developments", token)
        if isinstance(remote_list, list) and remote_list:
            last = remote_list[-1] if isinstance(remote_list[-1], dict) else None
            if last and last.get("id") is not None:
                try:
                    row.bvf_development_id = int(last["id"])
                except Exception:
                    pass

    row.bvf_synced_at = datetime.utcnow()
    return row


@router.get("/players/{athlete_id}/physical")
def list_physical_measurements(
    athlete_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    athlete = _athlete_for_bvf_action(db, current_user, athlete_id)
    rows = (
        db.query(AthletePhysicalMeasurement)
        .filter(AthletePhysicalMeasurement.athlete_id == athlete.id)
        .order_by(AthletePhysicalMeasurement.measured_at.desc())
        .all()
    )
    from app.services.physical_from_tests import latest_bvf_fields_from_tests

    from_tests = latest_bvf_fields_from_tests(db, athlete.id)
    return {
        "athlete_id": athlete.id,
        "bvf_player_id": athlete.bvf_player_id,
        "can_send_to_bvf": bool(athlete.bvf_player_id),
        "from_tests": from_tests,
        "items": [_serialize_physical(r) for r in rows],
    }


@router.get("/players/{athlete_id}/physical/from-tests")
def physical_from_tests_preview(
    athlete_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    athlete = _athlete_for_bvf_action(db, current_user, athlete_id)
    from app.services.physical_from_tests import latest_bvf_fields_from_tests

    return latest_bvf_fields_from_tests(db, athlete.id)


@router.post("/players/{athlete_id}/physical")
def create_physical_measurement(
    athlete_id: int,
    payload: PhysicalCreateIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    athlete = _athlete_for_bvf_action(db, current_user, athlete_id)
    if not any(
        [
            payload.height_cm,
            payload.weight_kg,
            payload.full_extent_cm,
            payload.attack_cm,
            payload.block_cm,
        ]
    ):
        raise HTTPException(status_code=422, detail="Липсва поне едно измерване (височина, тегло, …)")
    row = AthletePhysicalMeasurement(
        athlete_id=athlete.id,
        measured_at=_parse_measured_at(payload.measured_at),
        position=payload.position,
        height_cm=payload.height_cm,
        weight_kg=payload.weight_kg,
        full_extent_cm=payload.full_extent_cm,
        attack_cm=payload.attack_cm,
        block_cm=payload.block_cm,
        notes=(payload.notes or "").strip() or None,
        created_by_user_id=current_user.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_physical(row)


@router.post("/players/{athlete_id}/physical/send-from-tests")
def send_physical_from_tests(
    athlete_id: int,
    payload: PhysicalSendIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Взима измерванията от тестирания и ги праща към БФВ developments."""
    from app.services.physical_from_tests import (
        find_matching_synced,
        latest_bvf_fields_from_tests,
        upsert_pending_from_tests,
    )

    athlete = _athlete_for_bvf_action(db, current_user, athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Липсва връзка на състезателя с БФВ")

    preview = latest_bvf_fields_from_tests(db, athlete.id)
    if not preview["has_data"]:
        raise HTTPException(status_code=422, detail="Няма подходящи тестове за измерване (височина/тегло/…)")

    matched = find_matching_synced(db, athlete.id, preview["fields"])
    if matched is not None:
        return {
            **_serialize_physical(matched),
            "already_synced": True,
            "from_tests": preview,
        }

    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)

    row = upsert_pending_from_tests(db, athlete.id, user_id=current_user.id)
    if row is None:
        raise HTTPException(status_code=422, detail="Няма подходящи тестове за измерване")

    _push_physical_row_to_bvf(row, athlete, token)
    db.commit()
    db.refresh(row)
    return {
        **_serialize_physical(row),
        "already_synced": False,
        "from_tests": preview,
    }


@router.post("/players/physical/{measurement_id}/send-bvf")
def send_physical_to_bvf(
    measurement_id: int,
    payload: PhysicalSendIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    row = db.query(AthletePhysicalMeasurement).filter(AthletePhysicalMeasurement.id == int(measurement_id)).first()
    if not row:
        raise HTTPException(status_code=404, detail="Измерването не е намерено")
    athlete = _athlete_for_bvf_action(db, current_user, row.athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Липсва връзка на състезателя с БФВ")
    if row.bvf_development_id:
        return {**_serialize_physical(row), "already_synced": True}

    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    _push_physical_row_to_bvf(row, athlete, token)
    db.commit()
    db.refresh(row)
    return {**_serialize_physical(row), "already_synced": False}


@router.post("/players/{athlete_id}/physical/fetch-bvf")
def fetch_physical_from_bvf(
    athlete_id: int,
    payload: PhysicalSendIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    athlete = _athlete_for_bvf_action(db, current_user, athlete_id)
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Липсва връзка на състезателя с БФВ")
    club = _club_for_any_coach(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    remote = _bvf_get(f"/api/players/{int(athlete.bvf_player_id)}/developments", token)
    if not isinstance(remote, list):
        raise HTTPException(status_code=502, detail="БФВ developments не е списък")

    imported = 0
    for raw in remote:
        if not isinstance(raw, dict):
            continue
        try:
            did = int(raw.get("id"))
        except Exception:
            continue
        existing = (
            db.query(AthletePhysicalMeasurement)
            .filter(AthletePhysicalMeasurement.bvf_development_id == did)
            .first()
        )
        if existing:
            continue
        measured = _parse_measured_at(str(raw.get("date") or "")) if raw.get("date") else datetime.utcnow()
        try:
            position = int(raw["position"]) if raw.get("position") is not None else None
        except Exception:
            position = None
        def _i(key_a, key_b=None):
            val = raw.get(key_a) if key_b is None else raw.get(key_a, raw.get(key_b))
            try:
                return int(val) if val is not None else None
            except Exception:
                return None

        row = AthletePhysicalMeasurement(
            athlete_id=athlete.id,
            measured_at=measured,
            position=position,
            height_cm=_i("height"),
            weight_kg=_i("weight"),
            full_extent_cm=_i("fullExtent"),
            attack_cm=_i("attack"),
            block_cm=_i("block"),
            bvf_development_id=did,
            bvf_synced_at=datetime.utcnow(),
            created_by_user_id=current_user.id,
        )
        db.add(row)
        imported += 1
    db.commit()
    rows = (
        db.query(AthletePhysicalMeasurement)
        .filter(AthletePhysicalMeasurement.athlete_id == athlete.id)
        .order_by(AthletePhysicalMeasurement.measured_at.desc())
        .all()
    )
    return {"imported": imported, "items": [_serialize_physical(r) for r in rows], "remote_count": len(remote)}


# ---------------------------------------------------------------------------
# Сезонна заявка + локални картотеки (без write token към БФВ)
# ---------------------------------------------------------------------------


class SeasonApplicationUpsertIn(BaseModel):
    year: int
    note: Optional[str] = None
    club_id: Optional[int] = None


class SeasonApplicationCloseIn(BaseModel):
    year: int
    club_id: Optional[int] = None
    note: Optional[str] = None


class SeasonImportFromSekIn(BaseModel):
    year: Optional[int] = None
    club_id: Optional[int] = None
    bvf_token: Optional[str] = None
    # Форма 03 остава ръчна (Eurotrust) — по подразбиране не отваряме сезона.
    open_if_needed: bool = False


class SeasonAssignCoachIn(BaseModel):
    year: Optional[int] = None
    age: int
    sex: int = 0
    coach_user_id: int
    second_coach_user_id: Optional[int] = None
    physiotherapist_name: Optional[str] = None
    doctor_name: Optional[str] = None  # deprecated alias → physiotherapist_name
    club_id: Optional[int] = None
    bvf_token: Optional[str] = None


class LocalAddPlayersIn(BaseModel):
    athlete_ids: list[int] = Field(default_factory=list)
    club_id: Optional[int] = None
    bvf_token: Optional[str] = None


class RequestHeadIn(BaseModel):
    note: Optional[str] = None
    club_id: Optional[int] = None


class MarkForm03In(BaseModel):
    athlete_id: int
    season_year: Optional[int] = None
    club_id: Optional[int] = None
    note: Optional[str] = None


@router.post("/players/documents/mark-form-03")
def mark_form_03_local(
    payload: MarkForm03In,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Затваря сезонна заявка и спира да иска се форми."""
    raise HTTPException(
        status_code=410,
        detail=(
            "Сезонната заявка още не може да се активира. "
            "Активирай отделно Форма 03 / 03-А когато е готово с Eurotrust, "
            "или качи PDF към БФВ."
        ),
    )


def _fetch_sek_club_coaches_safe(club: Club, optional_token: str | None = None) -> list[dict]:
    if not club.bvf_club_id:
        return []
    try:
        from app.services.bvf_auth import club_has_bvf_auth, resolve_club_bvf_token
        from app.services.bvf_club_coaches_merge import parse_sek_club_coaches

        if not club_has_bvf_auth(club) and not (optional_token or "").strip():
            return []
        token = resolve_club_bvf_token(club, optional_token)
        remote = _bvf_get(f"/api/clubs/{int(club.bvf_club_id)}/coaches", token)
        if not isinstance(remote, list):
            return []
        return parse_sek_club_coaches(remote)
    except HTTPException:
        return []
    except Exception:
        return []


def _auto_link_coach_sek_id(db: Session, coach: User, sek_coaches: list[dict]) -> None:
    if not coach or getattr(coach, "bvf_coach_id", None):
        return
    from app.services.bvf_club_coaches_merge import find_sek_coach_for_user
    from app.services.bvf_coach_link import apply_sek_link

    match = find_sek_coach_for_user(coach, sek_coaches)
    if not match:
        return
    try:
        apply_sek_link(
            coach,
            mode="self",
            bvf_coach_id=int(match["id"]),
            bvf_coach_name=str(match.get("name") or ""),
        )
        db.commit()
        db.refresh(coach)
    except ValueError:
        pass


@router.get("/club-coaches")
def list_club_coaches_for_carding(
    club_id: int | None = None,
    bvf_token: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    from app.services.bvf_club_coaches_merge import merge_club_coaches_for_carding

    club = _club_for_any_coach(db, current_user, club_id)
    if current_user.role == UserRole.coach and not _can_submit_card_index(current_user):
        return [
            {
                "id": current_user.id,
                "name": current_user.name,
                "display_name": current_user.name,
                "role": "coach",
                "selectable": True,
                "sek_only": False,
            }
        ]
    platform = _club_coaches(db, club)
    sek = _fetch_sek_club_coaches_safe(club, bvf_token)
    return merge_club_coaches_for_carding(platform, sek)


@router.get("/season-applications")
def get_or_list_season_application(
    year: int | None = None,
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    club = _club_for_any_coach(db, current_user, club_id)
    y = int(year if year is not None else default_sek_season_year())
    app = (
        db.query(BvfSeasonApplication)
        .filter(BvfSeasonApplication.club_id == club.id, BvfSeasonApplication.year == y)
        .first()
    )
    indexes_q = db.query(BvfCardIndex).filter(BvfCardIndex.club_id == club.id, BvfCardIndex.year == y)
    if current_user.role == UserRole.coach and not _can_submit_card_index(current_user):
        indexes_q = _coach_card_index_filter(indexes_q, current_user)
    indexes = indexes_q.order_by(BvfCardIndex.age.asc(), BvfCardIndex.sex.asc()).all()

    # Подсказка: често Year=календарната година сочи към празен СЕК сезон YYYY/YYYY+1,
    # докато лицензите са в Year−1 (YYYY−1/YYYY).
    neighbor = int(y) - 1
    neighbor_count = (
        db.query(BvfCardIndex)
        .filter(BvfCardIndex.club_id == club.id, BvfCardIndex.year == neighbor)
        .count()
    )
    season_hint = None
    if sek_carding_window_open(y) is False:
        start_lbl = sek_carding_start_label(y)
        season_hint = (
            f"Картотекирането за сезон {sek_season_label(y)} (Year={y}) започва на {start_lbl} г. "
            "Дотогава записът в СЕК остава само локално — можеш да пълниш съставите сега."
        )
    elif len(indexes) == 0 and neighbor_count > 0:
        season_hint = (
            f"Няма локални отбори за СЕК сезон {sek_season_label(y)} (Year={y}). "
            f"Има {neighbor_count} за {sek_season_label(neighbor)} (Year={neighbor}) — "
            f"смени годината на {neighbor}, ако работиш по текущите лицензи в db.bvf.bg."
        )

    carding_open = sek_carding_window_open(y)
    return {
        "application": None
        if not app
        else {
            "id": app.id,
            "year": app.year,
            "status": app.status,
            "forms_active": bool(getattr(app, "forms_active", False)),
            "note": app.note,
            "created_by_user_id": app.created_by_user_id,
        },
        "year": y,
        "season_label": sek_season_label(y),
        "season_hint": season_hint,
        "default_year": default_sek_season_year(),
        "sek_carding_window": {
            "known": carding_open is not None,
            "open": True if carding_open is None else bool(carding_open),
            "start_label": sek_carding_start_label(y),
            "season_label": sek_season_label(y),
            "message": season_hint if carding_open is False else None,
        },
        "slots": [serialize_card_index_row(db, r) for r in indexes],
        "age_options": [{"age": a, "label": age_group_label(a)} for a in (12, 13, 14, 16, 18, 20, 99)],
        "can_manage": _can_submit_card_index(current_user),
        "ready_for_head": list_ready_for_head(db, club.id) if _can_submit_card_index(current_user) else [],
    }


@router.post("/season-applications")
def upsert_season_application(
    payload: SeasonApplicationUpsertIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Отваря сезон за картотекиране (назначение/състав). Не активира Форма 03."""
    club = _club_for_user(db, current_user, payload.club_id)
    y = int(payload.year)
    app = (
        db.query(BvfSeasonApplication)
        .filter(BvfSeasonApplication.club_id == club.id, BvfSeasonApplication.year == y)
        .first()
    )
    if not app:
        app = BvfSeasonApplication(
            club_id=club.id,
            year=y,
            status="open",
            forms_active=False,
            created_by_user_id=current_user.id,
        )
        db.add(app)
    app.status = "open"
    # Не пипаме forms_active — активира се с отделен бутон.
    if payload.note is not None:
        app.note = (payload.note or "").strip() or None
    db.commit()
    db.refresh(app)
    return {
        "id": app.id,
        "year": app.year,
        "status": app.status,
        "note": app.note,
        "forms_active": bool(app.forms_active),
        "message": (
            f"Сезон {app.year} е отворен за картотекиране. "
            + (
                "Форма 03 вече е активна."
                if app.forms_active
                else "Форма 03 още не е активна — ползвай „Активирай Форма 03“."
            )
        ),
    }


@router.post("/season-applications/activate-forms")
def activate_season_forms(
    payload: SeasonApplicationUpsertIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Активира Форма 03/03-А за родителите. Изисква отворен сезон."""
    club = _club_for_user(db, current_user, payload.club_id)
    y = int(payload.year)
    app = (
        db.query(BvfSeasonApplication)
        .filter(BvfSeasonApplication.club_id == club.id, BvfSeasonApplication.year == y)
        .first()
    )
    if not app or app.status != "open":
        raise HTTPException(
            status_code=409,
            detail="Първо отворете сезона с „Отвори сезон“, после активирайте Форма 03.",
        )
    app.forms_active = True
    if payload.note is not None:
        app.note = (payload.note or "").strip() or None
    db.commit()
    db.refresh(app)
    return {
        "id": app.id,
        "year": app.year,
        "status": app.status,
        "note": app.note,
        "forms_active": True,
        "message": f"Форма 03 / 03-А е активна за сезон {app.year} (родители без подпис).",
    }


@router.post("/season-applications/close")
def close_season_application(
    payload: SeasonApplicationCloseIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Затваря сезон — спира картотекиране и Форма 03."""
    club = _club_for_user(db, current_user, payload.club_id)
    y = int(payload.year)
    app = (
        db.query(BvfSeasonApplication)
        .filter(BvfSeasonApplication.club_id == club.id, BvfSeasonApplication.year == y)
        .first()
    )
    if not app:
        raise HTTPException(status_code=404, detail="Няма сезонна заявка за тази година")
    app.status = "closed"
    app.forms_active = False
    if payload.note is not None:
        app.note = (payload.note or "").strip() or None
    db.commit()
    db.refresh(app)
    return {
        "id": app.id,
        "year": app.year,
        "status": app.status,
        "note": app.note,
        "forms_active": False,
        "message": "Сезонът е затворен. Форма 03 / 03-А вече не се изисква от родителите.",
    }


@router.post("/season-applications/import-from-sek")
def import_season_teams_from_sek(
    payload: SeasonImportFromSekIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Дърпа заявените отбори от СЕК (GET /clubs/{id}/season-applications) → локални картотеки.

    Не назначава треньори автоматично (няма ги в SEK заявката) — главният ги слага след импорта.
    По подразбиране НЕ отваря локалния сезон / Форма 03 (остава ръчно заради Eurotrust).
    """
    club = _club_for_user(db, current_user, payload.club_id)
    if not club.bvf_club_id:
        raise HTTPException(status_code=422, detail="Клубът не е свързан със СЕК")
    token = _token_matches_club(payload.bvf_token, club)

    y = int(payload.year or datetime.utcnow().year)
    path = f"/api/clubs/{int(club.bvf_club_id)}/season-applications?season={y}"
    remote = _bvf_get(path, token)
    if not isinstance(remote, dict):
        raise HTTPException(status_code=502, detail="СЕК върна неочакван отговор за сезонната заявка")

    remote_year = int(remote.get("year") or y)
    entries = remote.get("entries") if isinstance(remote.get("entries"), list) else []
    window = remote.get("window") if isinstance(remote.get("window"), dict) else {}

    app = (
        db.query(BvfSeasonApplication)
        .filter(BvfSeasonApplication.club_id == club.id, BvfSeasonApplication.year == remote_year)
        .first()
    )
    opened_now = False
    if not app:
        app = BvfSeasonApplication(
            club_id=club.id,
            year=remote_year,
            status="open" if payload.open_if_needed else "draft",
            created_by_user_id=current_user.id,
            note="Импорт от СЕК заявка за участие",
        )
        db.add(app)
        db.flush()
        opened_now = payload.open_if_needed
    elif payload.open_if_needed and app.status != "open":
        app.status = "open"
        opened_now = True
    # Без open_if_needed: ако няма app → draft; ако има closed/open — не пипаме статуса.
    created = 0
    updated = 0
    skipped = 0
    unknown = 0
    slots_out: list[dict] = []

    for entry in entries:
        if not isinstance(entry, dict):
            skipped += 1
            continue
        # SeasonApplicationStatus: 0 active, 1 withdrawn
        try:
            status_code = int(entry.get("status") if entry.get("status") is not None else 0)
        except (TypeError, ValueError):
            status_code = 0
        if status_code == 1:
            skipped += 1
            continue

        mapped = map_sek_season_age_group(entry.get("ageGroup"))
        if not mapped:
            unknown += 1
            continue
        age, sex, _base_lbl = mapped
        label = sek_entry_age_group_label(entry.get("ageGroup"), entry.get("league"))

        existing = (
            db.query(BvfCardIndex)
            .filter(
                BvfCardIndex.club_id == club.id,
                BvfCardIndex.year == remote_year,
                BvfCardIndex.age == age,
                BvfCardIndex.sex == sex,
                BvfCardIndex.season_application_id == app.id,
            )
            .first()
        )
        if not existing:
            # Fallback: same year/age/sex without season link (mirror / old drafts)
            existing = (
                db.query(BvfCardIndex)
                .filter(
                    BvfCardIndex.club_id == club.id,
                    BvfCardIndex.year == remote_year,
                    BvfCardIndex.age == age,
                    BvfCardIndex.sex == sex,
                )
                .order_by(BvfCardIndex.id.asc())
                .first()
            )

        if existing:
            if existing.is_signed or existing.status in ("signed", "pending_bvf_sign"):
                skipped += 1
                slots_out.append(serialize_card_index_row(db, existing))
                continue
            existing.season_application_id = app.id
            existing.age_group = label or existing.age_group
            if not existing.status:
                existing.status = "draft"
            updated += 1
            slots_out.append(serialize_card_index_row(db, existing))
        else:
            local = BvfCardIndex(
                club_id=club.id,
                bvf_card_index_id=None,
                year=remote_year,
                age=age,
                sex=sex,
                age_group=label,
                status="draft",
                created_by_user_id=current_user.id,
                season_application_id=app.id,
            )
            db.add(local)
            db.flush()
            created += 1
            slots_out.append(serialize_card_index_row(db, local))

    db.commit()
    slots_out.sort(key=lambda r: (r.get("age") or 0, r.get("sex") or 0))

    return {
        "year": remote_year,
        "season_id": remote.get("seasonId"),
        "window_open": bool(window.get("isOpen")) if window else None,
        "remote_entry_count": len(entries),
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "unknown_age_groups": unknown,
        "opened_local_season": opened_now,
        "application": {
            "id": app.id,
            "year": app.year,
            "status": app.status,
        },
        "slots": slots_out,
        "message": (
            f"Импорт от СЕК: нови {created}, обновени {updated}, пропуснати {skipped}"
            + (f", неизвестни възрасти {unknown}" if unknown else "")
            + (
                ". Локалният сезон е отворен (Форма 03 активна)."
                if opened_now
                else ". Форма 03 не е пипана — отвори сезона ръчно, когато е готово."
            )
        ),
    }


@router.post("/season-applications/assign-coach")
def assign_coach_to_age_slot(
    payload: SeasonAssignCoachIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Назначава треньор(и) и физиотерапевт по възраст/пол. Не отваря сезона — само бутонът „Отвори сезон“."""
    club = _club_for_user(db, current_user, payload.club_id)
    year = int(payload.year or datetime.utcnow().year)
    app = (
        db.query(BvfSeasonApplication)
        .filter(BvfSeasonApplication.club_id == club.id, BvfSeasonApplication.year == year)
        .first()
    )
    if not app or app.status != "open":
        raise HTTPException(
            status_code=409,
            detail="Първо отворете сезона с „Отвори сезон“. Назначаването не активира Форма 03.",
        )

    coach = (
        db.query(User)
        .filter(
            User.id == int(payload.coach_user_id),
            User.club_id == club.id,
            User.role.in_([UserRole.coach, UserRole.club_head_coach]),
        )
        .first()
    )
    if not coach:
        raise HTTPException(status_code=404, detail="Треньорът не е от този клуб")

    sek_coaches = _fetch_sek_club_coaches_safe(club, payload.bvf_token)
    _auto_link_coach_sek_id(db, coach, sek_coaches)

    second_coach = None
    if payload.second_coach_user_id:
        if int(payload.second_coach_user_id) == int(coach.id):
            raise HTTPException(status_code=422, detail="Вторият треньор трябва да е различен от основния")
        second_coach = (
            db.query(User)
            .filter(
                User.id == int(payload.second_coach_user_id),
                User.club_id == club.id,
                User.role.in_([UserRole.coach, UserRole.club_head_coach]),
            )
            .first()
        )
        if not second_coach:
            raise HTTPException(status_code=404, detail="Вторият треньор не е от този клуб")
        _auto_link_coach_sek_id(db, second_coach, sek_coaches)

    physio_name = (payload.physiotherapist_name or payload.doctor_name or "").strip() or None

    age = int(payload.age)
    sex = int(payload.sex)
    existing = (
        db.query(BvfCardIndex)
        .filter(
            BvfCardIndex.club_id == club.id,
            BvfCardIndex.year == app.year,
            BvfCardIndex.age == age,
            BvfCardIndex.sex == sex,
            BvfCardIndex.season_application_id == app.id,
        )
        .first()
    )
    if existing:
        if existing.is_signed or (existing.status or "").strip() == "signed":
            raise HTTPException(status_code=409, detail="Отборът е заключен в СЕК и не може да се преназначава")
        existing.assigned_coach_user_id = coach.id
        existing.second_coach_user_id = second_coach.id if second_coach else None
        existing.doctor_name = physio_name
        local = existing
    else:
        local = BvfCardIndex(
            club_id=club.id,
            bvf_card_index_id=None,
            year=app.year,
            age=age,
            sex=sex,
            age_group=age_group_label(age),
            status="draft",
            created_by_user_id=current_user.id,
            assigned_coach_user_id=coach.id,
            second_coach_user_id=second_coach.id if second_coach else None,
            doctor_name=physio_name,
            season_application_id=app.id,
        )
        db.add(local)
    db.commit()
    db.refresh(local)
    if local.bvf_card_index_id and not _card_index_locked_by_sek(local):
        try:
            token = _token_matches_club(None, club)
            _push_card_index_staff_to_sek(db, local, club, token)
        except HTTPException:
            pass
    return serialize_card_index_row(db, local)


def _sek_remove_player_from_card_index(
    token: str, *, card_index_id: int, bvf_player_id: int
) -> None:
    _bvf_delete(
        f"/api/card-indexes/{int(card_index_id)}/players/{int(bvf_player_id)}",
        token,
        ok_on_404=True,
    )


def _purge_sek_card_index_before_local_delete(token: str, bvf_card_index_id: int) -> list[str]:
    """Маха играчи и лиценза в СЕК (best-effort). Връща предупреждения."""
    warnings: list[str] = []
    cid = int(bvf_card_index_id)
    remote = _bvf_get_soft(f"/api/card-indexes/{cid}", token)
    if isinstance(remote, dict) and bool(remote.get("isSigned")):
        raise HTTPException(
            status_code=409,
            detail="Лицензът е заключен от БФВ — изтриване в СЕК е невъзможно.",
        )

    players = _bvf_get_soft(f"/api/card-indexes/{cid}/players", token) or []
    if isinstance(players, list):
        for row in players:
            pid = _extract_sek_license_player_id(row) if isinstance(row, dict) else None
            if pid is None:
                continue
            try:
                _sek_remove_player_from_card_index(token, card_index_id=cid, bvf_player_id=int(pid))
            except HTTPException as exc:
                warnings.append(str(exc.detail or exc)[:200])

    for path in (f"/api/card-indexes/{cid}/sign", f"/api/card-indexes/{cid}"):
        try:
            _bvf_delete(path, token, ok_on_404=True)
        except HTTPException as exc:
            warnings.append(str(exc.detail or exc)[:200])
    return warnings


@router.delete("/card-indexes/local/{local_id}")
def delete_local_card_index(
    local_id: int,
    club_id: int | None = None,
    bvf_token: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Главен треньор изтрива локалния отбор; в СЕК — само ако лицензът още не е заключен."""
    club = _club_for_user(db, current_user, club_id)
    local = _local_card_index(db, club, local_id)
    locked = _card_index_locked_by_sek(local)
    sek_id = local.bvf_card_index_id
    sek_deleted = False
    sek_warnings: list[str] = []

    if sek_id is not None and not locked:
        try:
            token = _token_matches_club(bvf_token, club)
            sek_warnings = _purge_sek_card_index_before_local_delete(token, int(sek_id))
            sek_deleted = not sek_warnings
        except HTTPException as exc:
            sek_warnings.append(str(exc.detail or exc))

    db.delete(local)
    db.commit()
    return {
        "ok": True,
        "deleted_id": int(local_id),
        "sek_deleted": sek_deleted,
        "sek_local_only": bool(sek_id is not None and (locked or sek_warnings)),
        "sek_warnings": sek_warnings,
    }


@router.get("/card-indexes/local/{local_id}")
def get_local_card_index_detail(
    local_id: int,
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    club = _club_for_any_coach(db, current_user, club_id)
    local = _local_card_index(db, club, local_id, with_roster=True)
    _require_card_index_access(db, current_user, local)
    return _detail_payload(db, local, current_user)


@router.post("/card-indexes/local/{local_id}/add-players")
def add_players_to_local_card_index(
    local_id: int,
    payload: LocalAddPlayersIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Добавя допустими играчи. Без БФВ id / несъвместими ги пропуска (грешки без write token)."""
    club = _club_for_any_coach(db, current_user, payload.club_id)
    local = _local_card_index(db, club, local_id)
    _require_card_index_access(db, current_user, local)
    if not _can_edit_card_index(current_user, local):
        raise HTTPException(status_code=409, detail="Съставът е заключен")
    if local.status == "ready_for_head" and not _can_submit_card_index(current_user):
        raise HTTPException(status_code=409, detail="Съставът чака главния треньор и е заключен за промени")

    season_year = local.year or datetime.utcnow().year
    added = 0
    errors: list[str] = []
    for aid in payload.athlete_ids or []:
        athlete = _athlete_for_bvf_action(db, current_user, int(aid))
        if not athlete.bvf_player_id:
            errors.append(f"#{aid} няма БФВ id (не е в СЕК)")
            continue
        roster_peers = [m.athlete for m in (local.members or []) if m.athlete]
        ok_fit, reason = athlete_can_join_card_index(
            db,
            athlete,
            club_id=int(club.id),
            season_year=int(season_year),
            age=int(local.age),
            sex=int(local.sex),
            age_group=local.age_group,
            roster_peers=roster_peers,
        )
        if not ok_fit:
            errors.append(f"{athlete.athlete_name}: {reason or 'не съвпада с отбора'}")
            continue
        mem = (
            db.query(BvfCardIndexMember)
            .filter(BvfCardIndexMember.card_index_id == local.id, BvfCardIndexMember.athlete_id == athlete.id)
            .first()
        )
        if not mem:
            mem = BvfCardIndexMember(card_index_id=local.id, athlete_id=athlete.id)
            db.add(mem)
        mem.bvf_player_id = athlete.bvf_player_id
        mem.synced = False
        added += 1

    if added and local.status in ("draft", "synced"):
        local.status = "building"
    db.commit()
    return {"added": added, "errors": errors, "id": local.id, "status": local.status}


class PushMemberForm03In(BaseModel):
    athlete_id: int
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None


@router.post("/card-indexes/local/{local_id}/push-form-03")
def push_member_form_03_to_sek(
    local_id: int,
    payload: PushMemberForm03In,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Качва подписана локална Форма 03 в профила на състезателя в СЕК (+ в таблицата)."""
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    local = _local_card_index(db, club, local_id, with_roster=True)
    aid = int(payload.athlete_id)
    mem = next((m for m in (local.members or []) if m.athlete_id == aid), None)
    if not mem or not mem.athlete:
        raise HTTPException(status_code=404, detail="Състезателят не е в този картотечен отбор")
    athlete = mem.athlete
    year = int(local.year or datetime.utcnow().year)
    result = _push_one_athlete_carding_form_to_sek(
        db, athlete=athlete, club=club, token=token, season_year=year
    )
    db.commit()
    status = result.get("status")
    if status == "uploaded":
        return {"ok": True, **result}
    if status == "already_in_sek":
        return {"ok": True, **result}
    if status == "missing_local_form":
        raise HTTPException(status_code=422, detail=result.get("detail") or "Няма подписана форма")
    raise HTTPException(status_code=502, detail=result.get("detail") or "Неуспешно качване в СЕК")


@router.post("/card-indexes/local/{local_id}/remove-players")
def remove_players_from_local_card_index(
    local_id: int,
    payload: LocalAddPlayersIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Маха състезатели от локалния състав; при лиценз в СЕК — и от там (best-effort)."""
    club = _club_for_any_coach(db, current_user, payload.club_id)
    local = _local_card_index(db, club, local_id, with_roster=True)
    _require_card_index_access(db, current_user, local)
    if not _can_edit_card_index(current_user, local):
        raise HTTPException(status_code=409, detail="Съставът е заключен")
    if local.status == "ready_for_head" and not _can_submit_card_index(current_user):
        raise HTTPException(status_code=409, detail="Съставът чака главния треньор и е заключен за промени")

    ids = [int(x) for x in (payload.athlete_ids or [])]
    removed = 0
    sek_errors: list[str] = []
    sek_removed = 0
    rows: list[BvfCardIndexMember] = []
    if ids:
        rows = (
            db.query(BvfCardIndexMember)
            .filter(BvfCardIndexMember.card_index_id == local.id, BvfCardIndexMember.athlete_id.in_(ids))
            .all()
        )

    blocked: list[str] = []
    for row in rows:
        if not _member_can_remove_from_roster(row, local):
            name = row.athlete.athlete_name if row.athlete else f"#{row.athlete_id}"
            blocked.append(name)
    if blocked:
        raise HTTPException(
            status_code=409,
            detail=(
                "Не може да се премахне от локалния състав — вече е на заключен лиценз в СЕК: "
                + ", ".join(blocked[:5])
                + (f" (+{len(blocked) - 5})" if len(blocked) > 5 else "")
            ),
        )

    if rows and local.bvf_card_index_id and not _card_index_locked_by_sek(local):
        try:
            token = _token_matches_club(payload.bvf_token, club)
            cid = int(local.bvf_card_index_id)
            for row in rows:
                if not row.synced or int(_member_sek_license_id(row, local) or 0) != cid:
                    continue
                pid = row.bvf_player_id
                if not pid and row.athlete:
                    pid = row.athlete.bvf_player_id
                if not pid:
                    continue
                try:
                    _sek_remove_player_from_card_index(token, card_index_id=cid, bvf_player_id=int(pid))
                    sek_removed += 1
                    row.synced = False
                    row.sek_bvf_card_index_id = None
                except HTTPException as exc:
                    sek_errors.append(str(exc.detail or exc)[:200])
        except HTTPException:
            pass

    for row in rows:
        db.delete(row)
        removed += 1
    if removed and local.status in ("synced", "pending_bvf_sign"):
        local.status = "building"
    db.commit()
    return {
        "removed": removed,
        "sek_removed": sek_removed,
        "sek_errors": sek_errors,
        "id": local.id,
        "status": local.status,
    }


@router.post("/card-indexes/local/{local_id}/request-head")
def request_card_index_to_head(
    local_id: int,
    payload: RequestHeadIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.coach, UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Изпраща заявка към главния за запис на отбора в БФВ."""
    club = _club_for_any_coach(db, current_user, payload.club_id)
    local = _local_card_index(db, club, local_id)
    _require_card_index_access(db, current_user, local)
    if local.is_signed or local.status in ("signed", "pending_bvf_sign"):
        raise HTTPException(status_code=409, detail="Съставът вече е изпратен към БФВ")
    detail = _detail_payload(db, local, current_user)
    if not detail["members_count"]:
        raise HTTPException(status_code=422, detail="Няма състезатели в състава")
    if not detail["all_ready"]:
        raise HTTPException(
            status_code=422,
            detail="Не всички в състава са готови (снимка, ЕГН, Форма 03 / 03-А / 03-B).",
        )
    local.status = "ready_for_head"
    local.requested_at = datetime.utcnow()
    local.requested_by_user_id = current_user.id
    local.request_note = (payload.note or "").strip() or None
    db.commit()
    db.refresh(local)
    return {
        "ok": True,
        "id": local.id,
        "status": local.status,
        "requested_at": local.requested_at.isoformat() if local.requested_at else None,
        "message": "Заявката е към главния треньор. Записът в БФВ е следваща стъпка.",
    }


@router.post("/card-indexes/local/{local_id}/reopen")
def reopen_card_index_for_coach(
    local_id: int,
    payload: RequestHeadIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Връща отбора обратно на треньора за корекции."""
    club = _club_for_user(db, current_user, payload.club_id)
    local = _local_card_index(db, club, local_id)
    if local.status not in ("ready_for_head", "building"):
        raise HTTPException(status_code=409, detail="Съставът не може да се върне в този статус")
    local.status = "building"
    local.requested_at = None
    local.requested_by_user_id = None
    local.request_note = (payload.note or "").strip() or None
    db.commit()
    return {"ok": True, "id": local.id, "status": local.status}


def _strip_sek_quotes(text: str) -> str:
    s = (text or "").strip()
    if len(s) >= 2 and ((s[0] == s[-1] == "'") or (s[0] == s[-1] == '"')):
        return s[1:-1].strip()
    return s


def _sek_carding_closed_message(detail: str | None) -> bool:
    """СЕК: прозорецът за картотекиране на отбора е затворен."""
    t = _strip_sek_quotes(str(detail or "")).lower()
    if not t:
        return False
    needles = (
        "картотекирането е приключило",
        "картотекирането приключи",
        "картотекирането е затворено",
        "картотекирането за този отбор е приключило",
        "carding has ended",
        "carding is closed",
        "registration has ended",
    )
    return any(n in t for n in needles)


_SEK_STARTS_ON_RE = re.compile(
    r"започва\s+на\s+(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})",
    re.IGNORECASE,
)


def _parse_sek_carding_start_from_text(detail: str | None) -> str | None:
    """Извлича „започва на DD.MM.YYYY“ от текст на СЕК → етикет DD.MM.YYYY."""
    m = _SEK_STARTS_ON_RE.search(_strip_sek_quotes(str(detail or "")))
    if not m:
        return None
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"{d:02d}.{mo:02d}.{y}"


def _sek_carding_not_started_message(detail: str | None) -> bool:
    """СЕК: картотекирането още не е започнало (tooltip / отказ „започва на …“)."""
    t = _strip_sek_quotes(str(detail or "")).lower()
    if not t:
        return False
    if _parse_sek_carding_start_from_text(t):
        return True
    needles = (
        "картотекирането започва",
        "картотекиране започва",
        "registration has not started",
        "carding has not started",
        "not started yet",
    )
    return any(n in t for n in needles)


def _sek_card_index_exists_message(detail: str | None) -> bool:
    t = _strip_sek_quotes(str(detail or "")).lower()
    if not t:
        return False
    needles = (
        "вече съществува",
        "вече има",
        "already exists",
        "duplicate",
        "картотека вече",
        "лиценз вече",
    )
    return any(n in t for n in needles)


def _http_sek_carding_not_started(
    detail: str | None = None,
    *,
    year: int | None = None,
) -> HTTPException:
    """Ясно съобщение: прозорецът още не е отворен; локалният състав остава."""
    start_lbl = _parse_sek_carding_start_from_text(detail) or (
        sek_carding_start_label(year) if year is not None else None
    )
    season = sek_season_label(year) if year is not None else "—"
    year_bit = f" (Year={int(year)})" if year is not None else ""
    if start_lbl:
        msg = (
            f"Съставът е запазен локално. Картотекирането за сезон {season}{year_bit} "
            f"започва на {start_lbl} г. Дотогава записът остава само локално — "
            "можеш да пълниш състава; „Запиши в СЕК“ ще е възможен след тази дата."
        )
    else:
        msg = (
            f"Съставът е запазен локално. Картотекирането за сезон {season}{year_bit} "
            "още не е започнало според календара на СЕК. Дотогава записът остава само локално."
        )
    quote = _strip_sek_quotes(str(detail or ""))
    if quote and "започва" not in quote.lower():
        msg = f"{msg} Отговор от СЕК: {quote}"
    return HTTPException(status_code=409, detail=msg)


def _raise_if_sek_carding_not_open_yet(year: int, detail: str | None = None) -> None:
    """
    Хардкод/календар: ако знаем, че прозорецът още не е отворен — спираме
    преди auto-create на лиценз/сезонна заявка.
    """
    if sek_carding_window_open(year) is False:
        raise _http_sek_carding_not_started(detail, year=year)
    if _sek_carding_not_started_message(detail):
        raise _http_sek_carding_not_started(detail, year=year)


def _http_sek_carding_closed(
    detail: str | None = None,
    *,
    year: int | None = None,
    age: int | None = None,
    sex: int | None = None,
    alt_years: list[int] | None = None,
) -> HTTPException:
    # Преди стартовата дата СЕК понякога връща „приключило“ / затворен прозорец —
    # предпочитаме ясното „започва на …“.
    if year is not None and (
        sek_carding_window_open(year) is False or _sek_carding_not_started_message(detail)
    ):
        return _http_sek_carding_not_started(detail, year=year)

    quote = _strip_sek_quotes(str(detail or ""))
    season_bit = ""
    if year is not None:
        season_bit = f" Локалният запис е за СЕК сезон {sek_season_label(year)} (Year={int(year)})."
        start_lbl = sek_carding_start_label(year)
        if start_lbl and sek_carding_window_open(year) is False:
            season_bit += f" Картотекирането започва на {start_lbl} г."
        if alt_years:
            alts = ", ".join(f"{sek_season_label(y)} (Year={y})" for y in alt_years)
            season_bit += (
                f" В СЕК има лиценз(и) за същата възраст/пол в друг сезон: {alts}. "
                f"Смени годината в платформата на {alt_years[0]} или добави лиценз за "
                f"{sek_season_label(year)} в db.bvf.bg → „Добави лиценз“."
            )
        else:
            season_bit += (
                f" Ако колоната за {sek_season_label(year)} в db.bvf.bg е празна, а "
                f"{sek_season_label(int(year) - 1)} е пълна — пробвай година {int(year) - 1}, "
                f"или създай лиценз за {sek_season_label(year)} с „Добави лиценз“ след "
                f"отваряне на прозореца."
            )
    age_bit = ""
    if age is not None and sex is not None:
        sex_lbl = "момичета/жени" if int(sex) == 1 else "момчета/мъже"
        age_bit = f" Отбор: {age_group_label(int(age))} · {sex_lbl}."
    msg = (
        "Съставът е запазен локално. СЕК е затворил картотекирането за този отбор "
        "(„Картотекирането е приключило за този отбор.“)."
        f"{season_bit}{age_bit} "
        "Локалният състав остава при нас; нов запис/подпис в СЕК не е възможен, докато прозорецът е затворен."
    )
    if quote and "приключило" not in quote.lower():
        msg = f"{msg} Отговор от СЕК: {quote}"
    return HTTPException(status_code=409, detail=msg)


def _list_sek_card_indexes(club: Club, token: str) -> list[dict]:
    remote = _bvf_get(f"/api/clubs/{int(club.bvf_club_id)}/card-indexes", token)
    if not isinstance(remote, list):
        return []
    return [row for row in remote if isinstance(row, dict)]


def _find_matching_sek_card_index(
    club: Club,
    token: str,
    *,
    year: int,
    age: int,
    sex: int,
    remote_rows: list[dict] | None = None,
    prefer_unsigned: bool = False,
) -> dict | None:
    """Намира вече създаден remote card index за същата тройка сезон/възраст/пол."""
    rows = remote_rows if remote_rows is not None else _list_sek_card_indexes(club, token)
    matches: list[dict] = []
    for row in rows:
        try:
            if int(row.get("year") or 0) != int(year):
                continue
            ra, rs = platform_age_sex_from_sek_card_index(row)
            if ra != int(age):
                continue
            if rs != int(sex):
                continue
            if row.get("id") is None:
                continue
            matches.append(row)
        except (TypeError, ValueError):
            continue
    if not matches:
        return None
    if prefer_unsigned:
        for row in matches:
            if not row.get("isSigned"):
                return row
        return None
    return matches[0]


def _sek_card_index_age_sex(remote: dict) -> tuple[int, int]:
    return platform_age_sex_from_sek_card_index(remote)


def _ensure_sek_license_matches_local(local: BvfCardIndex, remote: dict, *, bvf_id: int | None = None) -> None:
    """Локалният Age (13=Мини, 14=Под 14) трябва да съвпада с лиценза в СЕК."""
    ra, rs = _sek_card_index_age_sex(remote)
    la = int(local.age)
    ls = int(local.sex or 0)
    cid = int(bvf_id or remote.get("id") or local.bvf_card_index_id or 0)
    if ra and ra != la:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Лиценз БФВ #{cid} в СЕК е „{sek_license_category_label(ra, rs)}“ (Age={ra}), "
                f"а отборът в платформата е „{sek_license_category_label(la, ls)}“ (Age={la}). "
                "Не се свързват автоматично — изтрий локално/SEK връзката или създай отделен лиценз Мини (13)."
            ),
        )
    if rs != ls:
        raise HTTPException(
            status_code=409,
            detail=f"Лиценз #{cid}: полът в СЕК не съвпада с локалния отбор.",
        )


def _bind_local_to_sek_card_index(local: BvfCardIndex, remote: dict) -> int:
    _ensure_sek_license_matches_local(local, remote)
    cid = int(remote["id"])
    ra, rs = _sek_card_index_age_sex(remote)
    local.bvf_card_index_id = cid
    local.age_group = (
        (remote.get("ageGroup") or "").strip()
        or sek_license_category_label(ra, rs)
        or age_group_label(int(local.age))
    )
    return cid


def _alt_sek_years_for_age_sex(
    remote_rows: list[dict],
    *,
    age: int,
    sex: int,
    exclude_year: int,
) -> list[int]:
    found: set[int] = set()
    for row in remote_rows:
        try:
            ra, rs = platform_age_sex_from_sek_card_index(row)
            if ra != int(age):
                continue
            if rs != int(sex):
                continue
            y = int(row.get("year") or 0)
            if y and y != int(exclude_year):
                found.add(y)
        except (TypeError, ValueError):
            continue
    return sorted(found, reverse=True)


def _sek_licenses_in_year_summary(remote_rows: list[dict] | None, year: int) -> str:
    if not remote_rows:
        return ""
    parts: list[str] = []
    for row in remote_rows:
        if not isinstance(row, dict):
            continue
        try:
            if int(row.get("year") or 0) != int(year):
                continue
            cid = int(row.get("id") or 0)
        except (TypeError, ValueError):
            continue
        if not cid:
            continue
        ra, rs = platform_age_sex_from_sek_card_index(row)
        lbl = (row.get("ageGroup") or "").strip() or sek_license_category_label(ra, rs)
        parts.append(f"#{cid} {lbl}")
    return "; ".join(parts)


def _http_sek_no_license_for_season(
    *,
    year: int,
    age: int,
    sex: int,
    alt_years: list[int] | None = None,
    bvf_detail: str | None = None,
    remote_rows: list[dict] | None = None,
) -> HTTPException:
    if sek_carding_window_open(year) is False or _sek_carding_not_started_message(bvf_detail):
        return _http_sek_carding_not_started(bvf_detail, year=year)
    sex_lbl = "момичета/жени" if int(sex) == 1 else "момчета/мъже"
    msg = (
        f"Съставът е запазен локално. В СЕК няма лиценз за сезон {sek_season_label(year)} "
        f"(Year={int(year)}) за {age_group_label(int(age))} · {sex_lbl}."
    )
    start_lbl = sek_carding_start_label(year)
    if start_lbl:
        msg += f" Ако прозорецът още не е отворен — картотекирането започва на {start_lbl} г."
    if alt_years:
        alts = ", ".join(f"{sek_season_label(y)} (Year={y})" for y in alt_years)
        msg += (
            f" Има лиценз(и) в друг сезон: {alts}. "
            f"Смени годината в платформата на {alt_years[0]} "
            f"или в db.bvf.bg натисни „Добави лиценз“ за {sek_season_label(year)}."
        )
    else:
        msg += (
            f" Провери db.bvf.bg → Лицензи: колоната {sek_season_label(year)} често е празна, "
            f"докато {sek_season_label(int(year) - 1)} е пълна. "
            f"Смени годината на {int(year) - 1} или добави лиценз за {sek_season_label(year)}."
        )
    in_year = _sek_licenses_in_year_summary(remote_rows, year)
    if in_year:
        msg += f" Лицензи в СЕК за {sek_season_label(year)}: {in_year}."
    if bvf_detail:
        msg += f" Отговор от СЕК: {_strip_sek_quotes(bvf_detail)}"
    return HTTPException(status_code=409, detail=msg)


def _bvf_post_json(path: str, token: str, body: dict) -> Any:
    url = f"{BVF_API_BASE}{path}"
    try:
        with httpx.Client(timeout=BVF_TIMEOUT) as client:
            res = client.post(
                url,
                headers={**_bvf_headers(token), "Content-Type": "application/json"},
                json=body,
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"БФВ API недостъпно: {exc}") from exc
    if res.status_code == 401:
        raise HTTPException(status_code=401, detail="БФВ token е невалиден или изтекъл.")
    if res.status_code == 403:
        body_txt = (res.text or "").strip()[:400]
        raise HTTPException(status_code=403, detail=body_txt or "Нямаш право за този ресурс в БФВ (403).")
    if res.status_code >= 400:
        detail = (res.text or "").strip()[:500] or f"БФВ грешка {res.status_code}"
        raise HTTPException(status_code=400 if res.status_code == 400 else 502, detail=detail)
    try:
        return res.json()
    except Exception:
        return {"ok": True, "raw": (res.text or "")[:200]}


def _default_bvf_hall_id(db: Session, club: Club) -> int | None:
    hall = (
        db.query(ClubHall)
        .filter(
            ClubHall.club_id == club.id,
            ClubHall.is_active.is_(True),
            ClubHall.bvf_hall_id.isnot(None),
        )
        .order_by(ClubHall.id.asc())
        .first()
    )
    if hall and hall.bvf_hall_id:
        return int(hall.bvf_hall_id)
    return None


def _sek_season_overview(club: Club, token: str, year: int) -> dict:
    path = f"/api/clubs/{int(club.bvf_club_id)}/season-applications?season={int(year)}"
    remote = _bvf_get(path, token)
    return remote if isinstance(remote, dict) else {}


def _sek_entry_matches_age_sex(entry: dict, *, age: int, sex: int) -> bool:
    mapped = map_sek_season_age_group(entry.get("ageGroup"))
    if not mapped:
        return False
    return int(mapped[0]) == int(age) and int(mapped[1]) == int(sex)


def _ensure_sek_season_application_entry(
    db: Session,
    club: Club,
    token: str,
    *,
    year: int,
    age: int,
    sex: int,
) -> dict[str, Any]:
    """
    Гарантира сезонна заявка (participation) в СЕК за age/sex/year.
    Нужни: отворен прозорец + зала (hallId). League=0 за младежки групи.
    """
    age_group = local_age_sex_to_sek_age_group(age, sex)
    if age_group is None:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Непозната възрастова група за СЕК: age={age}, sex={sex}. "
                "Не можем да подадем сезонна заявка."
            ),
        )

    overview = _sek_season_overview(club, token, year)
    window = overview.get("window") if isinstance(overview.get("window"), dict) else {}
    entries = overview.get("entries") if isinstance(overview.get("entries"), list) else []
    is_open = bool(window.get("isOpen") or window.get("hasActiveOverride"))

    for entry in entries:
        if not isinstance(entry, dict):
            continue
        try:
            status_code = int(entry.get("status") if entry.get("status") is not None else 0)
        except (TypeError, ValueError):
            status_code = 0
        if status_code == 1:
            continue
        if _sek_entry_matches_age_sex(entry, age=age, sex=sex):
            return {
                "created": False,
                "entry": entry,
                "window_open": is_open,
                "age_group": age_group,
            }

    if not is_open:
        _raise_if_sek_carding_not_open_yet(year)
        start_lbl = sek_carding_start_label(year)
        start_bit = f" Картотекирането започва на {start_lbl} г." if start_lbl else ""
        raise HTTPException(
            status_code=409,
            detail=(
                f"Съставът е запазен локално. Прозорецът за сезонни заявки в СЕК за "
                f"{sek_season_label(year)} (Year={year}) е затворен — няма как да добавим "
                f"заявка/лиценз за {age_group_label(age)}.{start_bit} "
                "Отвори сезона в db.bvf.bg или смени годината към сезона с активни лицензи "
                f"(често {sek_season_label(year - 1)} / Year={year - 1})."
            ),
        )

    hall_id = _default_bvf_hall_id(db, club)
    if not hall_id:
        raise HTTPException(
            status_code=422,
            detail=(
                "Съставът е запазен локално. За сезонна заявка в СЕК трябва зала (hallId). "
                "Синхронизирай залите от BVF Admin / клубен профил (db.bvf.bg → Зали), "
                "после опитай пак."
            ),
        )

    # Youth / default league = 0. Висша/А НВГ (1/2) са за мъже/жени при нужда.
    league = 0
    try:
        created = _bvf_post_json(
            f"/api/clubs/{int(club.bvf_club_id)}/season-applications?season={int(year)}",
            token,
            {"ageGroup": int(age_group), "league": int(league), "hallId": int(hall_id)},
        )
    except HTTPException as exc:
        detail = _strip_sek_quotes(str(exc.detail or ""))
        low = detail.lower()
        if _sek_carding_not_started_message(detail):
            raise _http_sek_carding_not_started(detail, year=year) from exc
        if "window" in low or "shut" in low or "затвор" in low or "приключил" in low or "deadline" in low:
            if sek_carding_window_open(year) is False:
                raise _http_sek_carding_not_started(detail, year=year) from exc
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Съставът е запазен локално. СЕК отказа сезонната заявка за "
                    f"{sek_season_label(year)}: {detail}. Прозорецът вероятно е затворен."
                ),
            ) from exc
        if "already" in low or "вече" in low:
            # Race: refresh and accept existing
            overview2 = _sek_season_overview(club, token, year)
            entries2 = overview2.get("entries") if isinstance(overview2.get("entries"), list) else []
            for entry in entries2:
                if isinstance(entry, dict) and _sek_entry_matches_age_sex(entry, age=age, sex=sex):
                    return {
                        "created": False,
                        "entry": entry,
                        "window_open": True,
                        "age_group": age_group,
                    }
        raise HTTPException(
            status_code=409,
            detail=(
                f"Съставът е запазен локално. Неуспешна сезонна заявка в СЕК за "
                f"{sek_season_label(year)} · {age_group_label(age)}: {detail}"
            ),
        ) from exc

    return {
        "created": True,
        "entry": created if isinstance(created, dict) else {},
        "window_open": True,
        "age_group": age_group,
        "hall_id": hall_id,
    }


def _sek_player_ids_on_card_index(token: str, card_index_id: int) -> set[int]:
    raw = _bvf_get_soft(f"/api/card-indexes/{int(card_index_id)}/players", token)
    ids: set[int] = set()
    if not isinstance(raw, list):
        return ids
    for row in raw:
        pid = _extract_sek_license_player_id(row) if isinstance(row, dict) else None
        if pid is not None:
            ids.add(int(pid))
    return ids


def _reconcile_members_with_sek_roster(
    local: BvfCardIndex, *, token: str, card_index_id: int
) -> int:
    """Отворен или върнат лиценз: synced=true само ако играчът е реално в СЕК."""
    cid = int(card_index_id)
    on_sek = _sek_player_ids_on_card_index(token, cid)
    reset = 0
    for mem in local.members or []:
        pid = _ensure_member_bvf_player_id(mem, mem.athlete)
        if not pid:
            if mem.synced:
                mem.synced = False
                reset += 1
            continue
        if int(pid) in on_sek:
            mem.synced = True
            mem.sek_bvf_card_index_id = cid
        elif mem.synced:
            mem.synced = False
            reset += 1
    return reset


def _post_player_to_sek_card_index(
    token: str,
    *,
    card_index_id: int,
    bvf_player_id: int,
    year: int | None = None,
    age: int | None = None,
    sex: int | None = None,
) -> tuple[str, str | None]:
    """Връща (status, detail): added | already | error."""
    url = f"{BVF_API_BASE}/api/card-indexes/{int(card_index_id)}/players"
    pid = int(bvf_player_id)
    with httpx.Client(timeout=BVF_TIMEOUT) as client:
        res = client.post(
            url,
            headers={**_bvf_headers(token), "Content-Type": "application/json"},
            json={"playerId": pid},
        )
        if res.status_code < 400:
            return "added", None
        body = (res.text or "").strip()
        low = body.lower()
        if res.status_code in (400, 409) and (
            "already" in low or "exist" in low or "duplicate" in low or "вече" in low
        ):
            return "already", None
        res2 = client.post(
            url,
            headers=_bvf_headers(token),
            data={"playerId": str(pid)},
        )
        if res2.status_code < 400:
            return "added", None
        body2 = (res2.text or res.text or "").strip()
        low2 = body2.lower()
        if res2.status_code in (400, 409) and (
            "already" in low2 or "exist" in low2 or "duplicate" in low2 or "вече" in low2
        ):
            return "already", None
        if _sek_carding_closed_message(body2 or body):
            raise _http_sek_carding_closed(
                body2 or body,
                year=year,
                age=age,
                sex=sex,
            )
        return "error", _strip_sek_quotes(body2 or body)[:240] or f"HTTP {res2.status_code}"


def _preflight_forms_for_sek_roster_adds(
    db: Session,
    local: BvfCardIndex,
    club: Club,
    token: str,
    *,
    on_sek: set[int],
) -> None:
    """Качва локална Форма 03 преди add към лиценза (СЕК често изисква документ в профила)."""
    year = int(local.year or datetime.utcnow().year)
    for mem in local.members or []:
        athlete = mem.athlete
        if not athlete or not athlete.bvf_player_id:
            continue
        if int(athlete.bvf_player_id) in on_sek:
            continue
        docs = athlete_docs_as_dicts(athlete)
        if _sek_docs_have_form_03(docs, year):
            continue
        _push_one_athlete_carding_form_to_sek(
            db, athlete=athlete, club=club, token=token, season_year=year
        )
    db.flush()


def _sync_open_sek_license_roster(
    local: BvfCardIndex,
    *,
    db: Session,
    club: Club,
    token: str,
    card_index_id: int,
) -> dict[str, Any]:
    """Сверка + качване на липсващи при отворен/върнат (неподписан) лиценз."""
    cid = int(card_index_id)
    reconciled = 0
    if not _card_index_locked_by_sek(local):
        reconciled = _reconcile_members_with_sek_roster(local, token=token, card_index_id=cid)
    on_sek = _sek_player_ids_on_card_index(token, cid)
    _preflight_forms_for_sek_roster_adds(db, local, club, token, on_sek=on_sek)
    summary = _sync_local_members_to_sek_card_index(
        local,
        db=db,
        token=token,
        card_index_id=cid,
        only_pending=True,
        known_on_sek=on_sek,
    )
    summary["reconciled_unsynced"] = reconciled
    return summary


def _player_sync_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "player_sync": rows,
        "players_added": len([r for r in rows if r.get("status") == "added"]),
        "players_already_on_license": len([r for r in rows if r.get("status") == "already"]),
        "players_failed": len([r for r in rows if r.get("status") == "error"]),
        "players_skipped": len([r for r in rows if r.get("status") == "skipped"]),
    }


def _sync_local_members_to_sek_card_index(
    local: BvfCardIndex,
    *,
    db: Session,
    token: str,
    card_index_id: int,
    only_pending: bool = False,
    known_on_sek: set[int] | None = None,
) -> dict[str, Any]:
    year = int(local.year or datetime.utcnow().year)
    cid = int(card_index_id)
    on_sek: set[int] | None = (
        known_on_sek
        if known_on_sek is not None
        else (_sek_player_ids_on_card_index(token, cid) if only_pending else None)
    )
    universal_ids = universal_athlete_ids_for_season(db, club_id=int(local.club_id), season_year=year)
    rows: list[dict[str, Any]] = []
    for mem in local.members or []:
        athlete = mem.athlete
        eff_pid = _ensure_member_bvf_player_id(mem, athlete)
        base: dict[str, Any] = {
            "athlete_id": mem.athlete_id,
            "athlete_name": athlete.athlete_name if athlete else None,
            "bvf_player_id": eff_pid,
        }
        if not eff_pid:
            rows.append(
                {
                    **base,
                    "status": "skipped",
                    "detail": "Няма СЕК id за играч (профилът няма БФВ id — свържи по ЕГН или „Създай в СЕК“).",
                }
            )
            continue
        if only_pending and on_sek is not None:
            pid = int(eff_pid)
            if pid in on_sek:
                rows.append({**base, "status": "skipped", "detail": "Вече в състава на лиценза в СЕК"})
                continue
            # Иначе: липсва в СЕК — винаги опитай POST, дори локално да е „synced“.
        elif only_pending and not _member_needs_sek_sync(mem, local, cid):
            rows.append({**base, "status": "skipped", "detail": "Вече маркиран като в СЕК"})
            continue
        if athlete:
            roster_peers = [m.athlete for m in (local.members or []) if m.athlete]
            ok_fit, age_reason = athlete_can_join_card_index(
                db,
                athlete,
                club_id=int(local.club_id),
                season_year=year,
                age=int(local.age),
                sex=int(local.sex),
                age_group=local.age_group,
                universal_ids=universal_ids,
                roster_peers=roster_peers,
            )
            if not ok_fit:
                rows.append(
                    {
                        **base,
                        "status": "error",
                        "detail": (
                            f"Не отговаря на лиценза "
                            f"„{sek_license_category_label(int(local.age), int(local.sex or 0))}“: "
                            f"{age_reason or 'грешна възрастова група'}"
                        ),
                    }
                )
                continue
        try:
            st, detail = _post_player_to_sek_card_index(
                token,
                card_index_id=cid,
                bvf_player_id=int(eff_pid),
                year=int(local.year or year),
                age=int(local.age) if local.age is not None else None,
                sex=int(local.sex) if local.sex is not None else None,
            )
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            st, detail = "error", str(exc)[:240]
        if st in ("added", "already"):
            on_sek_after = _sek_player_ids_on_card_index(token, cid)
            if int(eff_pid) in on_sek_after:
                mem.synced = True
                mem.sek_bvf_card_index_id = cid
            else:
                st = "error"
                hint = " Провери Форма 03 / 03-A / 03-B в профила на състезателя в СЕК."
                detail = f"{detail or 'СЕК не потвърди играча в състава на лиценза.'}{hint}"
                mem.synced = False
        rows.append({**base, "status": st, "detail": detail})
    summary = _player_sync_summary(rows)
    summary["sek_roster_count"] = len(_sek_player_ids_on_card_index(token, cid))
    return summary


@router.post("/card-indexes/local/{local_id}/submit")
def submit_local_card_index_to_federation(
    local_id: int,
    payload: SignCardIndexIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """
    Главен треньор записва картотечния отбор в БФВ.
    Без write token: само локално; статусът остава ready_for_head.
    """
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, payload.club_id)
    local = _local_card_index(db, club, local_id, with_roster=True)
    detail = _detail_payload(db, local, current_user)
    sign_when_ready = bool(detail["all_ready"])

    try:
        token = _token_matches_club(payload.bvf_token, club)
    except HTTPException as exc:
        if local.bvf_card_index_id:
            raise
        raise HTTPException(
            status_code=503,
            detail=(
                "Съставът е готов при нас, но няма връзка към БФВ / write token. "
                f"Причина: {exc.detail}"
            ),
        ) from exc

    year = int(local.year)
    age = int(local.age)
    sex = int(local.sex)

    if local.bvf_card_index_id:
        remote_chk = _bvf_get_soft(f"/api/card-indexes/{int(local.bvf_card_index_id)}", token)
        if isinstance(remote_chk, dict):
            _ensure_sek_license_matches_local(local, remote_chk, bvf_id=int(local.bvf_card_index_id))
            if remote_chk.get("isSigned") is True:
                old_cid = int(local.bvf_card_index_id)
                _backfill_member_sek_license_ids(local, old_cid)
                pending = [
                    m
                    for m in (local.members or [])
                    if _member_needs_sek_sync(m, local, old_cid)
                ]
                if not pending:
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            "Лицензът в СЕК е заключен. Няма нови състезатели за допълнителен лиценз — "
                            "добави състезател в състава и натисни отново „Импортирай“."
                        ),
                    )
                if not club.bvf_club_id:
                    raise HTTPException(status_code=422, detail="Клубът няма БФВ id")
                _raise_if_sek_carding_not_open_yet(year)
                _ensure_sek_season_application_entry(
                    db, club, token, year=year, age=age, sex=sex
                )
                data = {
                    "ClubId": str(int(club.bvf_club_id)),
                    "Year": str(year),
                    "Age": sek_card_index_multipart_age(age, sex),
                    "Sex": str(sex),
                }
                data.update(_sek_staff_form_for_card_index(db, local))
                try:
                    created = _bvf_post_multipart("/api/card-indexes", token, data, files={})
                except HTTPException as exc:
                    raise HTTPException(
                        status_code=int(getattr(exc, "status_code", 502) or 502),
                        detail=(
                            f"Съставът е локално. Неуспешно създаване на допълнителен лиценз в СЕК: "
                            f"{exc.detail}"
                        ),
                    ) from exc
                if not isinstance(created, dict) or not created.get("id"):
                    raise HTTPException(status_code=502, detail="БФВ не върна нов card index")
                _ensure_sek_license_matches_local(local, created, bvf_id=int(created["id"]))
                local.bvf_card_index_id = int(created["id"])
                local.is_signed = False
                local.status = "synced"
                db.commit()
                db.refresh(local)

        cid = int(local.bvf_card_index_id)
        try:
            _push_card_index_staff_to_sek(db, local, club, token)
        except HTTPException:
            pass
        player_sync = _sync_open_sek_license_roster(
            local, db=db, club=club, token=token, card_index_id=cid
        )
        db.commit()
        if sign_when_ready:
            out = submit_card_index_to_federation(cid, payload, db, current_user)
            if isinstance(out, dict):
                out.update(player_sync)
            return out
        return _submit_after_roster_sync(
            db, local, club, token, player_sync, sign_when_ready=False
        )

    if not club.bvf_club_id:
        raise HTTPException(status_code=422, detail="Клубът няма БФВ id")

    remote_rows = _list_sek_card_indexes(club, token)
    alt_years = _alt_sek_years_for_age_sex(remote_rows, age=age, sex=sex, exclude_year=year)

    # Ако в СЕК вече има лиценз за тройката — свързваме, вместо да създаваме наново.
    existing_remote = _find_matching_sek_card_index(
        club,
        token,
        year=year,
        age=age,
        sex=sex,
        remote_rows=remote_rows,
        prefer_unsigned=True,
    )
    remote: dict | None = existing_remote

    if not remote:
        # Преди auto-create: ако календарът още не е отворен — ясно съобщение, без обещания.
        _raise_if_sek_carding_not_open_yet(year)
        # Преди „Добави лиценз“: трябва сезонна заявка (participation) за age/sex/year.
        _ensure_sek_season_application_entry(
            db, club, token, year=year, age=age, sex=sex
        )
        data = {
            "ClubId": str(int(club.bvf_club_id)),
            "Year": str(year),
            "Age": sek_card_index_multipart_age(age, sex),
            "Sex": str(sex),
        }
        data.update(_sek_staff_form_for_card_index(db, local))
        try:
            created = _bvf_post_multipart("/api/card-indexes", token, data, files={})
            if isinstance(created, dict) and created.get("id"):
                _ensure_sek_license_matches_local(
                    local, created, bvf_id=int(created["id"])
                )
                remote = created
        except HTTPException as exc:
            bvf_detail = str(exc.detail or "").strip()
            status = int(getattr(exc, "status_code", 0) or 0)
            if _sek_carding_not_started_message(bvf_detail) or sek_carding_window_open(year) is False:
                local.status = "pending_bvf_sign"
                db.commit()
                raise _http_sek_carding_not_started(bvf_detail, year=year) from exc
            if _sek_carding_closed_message(bvf_detail):
                local.status = "pending_bvf_sign"
                db.commit()
                raise _http_sek_carding_closed(
                    bvf_detail,
                    year=year,
                    age=age,
                    sex=sex,
                    alt_years=alt_years,
                ) from exc
            # Refresh list — create may have raced or exists under same triple.
            remote_rows = _list_sek_card_indexes(club, token)
            alt_years = _alt_sek_years_for_age_sex(remote_rows, age=age, sex=sex, exclude_year=year)
            remote = _find_matching_sek_card_index(
                club,
                token,
                year=year,
                age=age,
                sex=sex,
                remote_rows=remote_rows,
                prefer_unsigned=True,
            )
            if remote is None:
                if status == 401:
                    raise HTTPException(
                        status_code=401,
                        detail=(
                            "Съставът е запазен локално. Ключът е невалиден или сменен — "
                            "запази новия ApiKey в BVF Admin."
                        ),
                    ) from exc
                if status == 403:
                    raise HTTPException(
                        status_code=403,
                        detail=(
                            "Съставът е запазен локално. Ключът няма право за запис на Лицензи. "
                            "Създай токен с Лицензи = Четене и запис и го запиши в платформата. "
                            f"СЕК: {_strip_sek_quotes(bvf_detail)}"
                        ),
                    ) from exc
                # Ако отказът е преди стартовата дата — не обещавай „Добави лиценз“ сега.
                if sek_carding_window_open(year) is False or _sek_carding_not_started_message(bvf_detail):
                    raise _http_sek_carding_not_started(bvf_detail, year=year) from exc
                # Няма лиценз за този Year в СЕК (често: пишеш 2026/27, а лицензите са в 2025/26).
                raise _http_sek_no_license_for_season(
                    year=year,
                    age=age,
                    sex=sex,
                    alt_years=alt_years,
                    bvf_detail=bvf_detail,
                    remote_rows=remote_rows,
                ) from exc

    if not isinstance(remote, dict) or not remote.get("id"):
        raise _http_sek_no_license_for_season(
            year=year,
            age=age,
            sex=sex,
            alt_years=alt_years,
            remote_rows=remote_rows,
        )

    cid = _bind_local_to_sek_card_index(local, remote)
    if remote.get("isSigned") is True:
        local.is_signed = True
        local.status = "signed"
        db.commit()
        raise HTTPException(
            status_code=409,
            detail=(
                f"Съставът е свързан с вече подписан лиценз в СЕК за сезон {sek_season_label(year)}. "
                "Локално е маркиран като signed. Допълнителни промени се правят в db.bvf.bg."
            ),
        )
    local.status = "synced"
    db.commit()

    try:
        _push_card_index_staff_to_sek(db, local, club, token)
    except HTTPException:
        pass

    try:
        player_sync = _sync_open_sek_license_roster(
            local, db=db, club=club, token=token, card_index_id=cid
        )
    except HTTPException:
        db.commit()
        raise
    db.commit()
    if sign_when_ready:
        out = submit_card_index_to_federation(cid, payload, db, current_user)
        if isinstance(out, dict):
            out.update(player_sync)
        return out
    return _submit_after_roster_sync(
        db, local, club, token, player_sync, sign_when_ready=False
    )


def _submit_after_roster_sync(
    db: Session,
    local: BvfCardIndex,
    club: Club,
    token: str,
    player_sync: dict[str, Any],
    *,
    sign_when_ready: bool,
) -> dict[str, Any]:
    added = int(player_sync.get("players_added") or 0)
    already = int(player_sync.get("players_already_on_license") or 0)
    failed = int(player_sync.get("players_failed") or 0)
    on_sek = player_sync.get("sek_roster_count")
    parts = [
        f"В СЕК на лиценза: {on_sek} състезател(и)" if on_sek is not None else None,
        f"нови: {added}" if added else None,
        f"вече бяха: {already}" if already else None,
    ]
    msg = "Съставът е синхронизиран с отворения лиценз в СЕК."
    if parts:
        msg += " " + ", ".join(p for p in parts if p) + "."

    form_summary: dict[str, Any] | None = None
    form_uploads: list[dict[str, Any]] = []
    if failed == 0 and not sign_when_ready:
        try:
            form_uploads = _push_roster_carding_forms_to_sek(db, local=local, club=club, token=token)
            form_summary = _form_upload_summary(form_uploads)
            db.commit()
        except Exception as exc:  # noqa: BLE001
            msg += f" Форми: неуспешен опит за качване ({str(exc)[:120]})."
        else:
            if form_summary:
                fu = int(form_summary.get("forms_uploaded") or 0)
                fa = int(form_summary.get("forms_already_in_sek") or 0)
                ff = int(form_summary.get("forms_failed") or 0)
                if fu or fa or ff:
                    msg += f" Форми в СЕК: {fu} качени, {fa} вече имаха."
                    if ff:
                        failed_details = [
                            f"{r.get('athlete_name')}: {r.get('detail') or r.get('status')}"
                            for r in form_uploads
                            if r.get("status") in ("error", "missing_local_form")
                        ]
                        msg += f" Грешки при форми ({ff}): " + "; ".join(failed_details[:3])
                        if len(failed_details) > 3:
                            msg += "…"

    if failed:
        err_names = [
            f"{r.get('athlete_name')}: {r.get('detail')}"
            for r in (player_sync.get("player_sync") or [])
            if r.get("status") == "error"
        ]
        msg += f" Неуспешни ({failed}): " + "; ".join(err_names[:4])
        if len(err_names) > 4:
            msg += "…"
    elif not sign_when_ready and form_summary is None:
        msg += (
            " За заключване: Форма 03 в СЕК (+), снимка и ЕГН за всички, после отново „Импортирай“."
        )
    out: dict[str, Any] = {
        "ok": failed == 0,
        "synced_only": True,
        "sign_blocked": not sign_when_ready,
        "status": local.status,
        "bvf_card_index_id": local.bvf_card_index_id,
        "message": msg,
        **player_sync,
    }
    if form_summary is not None:
        out["form_uploads"] = form_uploads
        out.update(form_summary)
    return out


@router.post("/card-indexes/local/{local_id}/sync-sek-roster")
def sync_local_roster_to_open_sek_license(
    local_id: int,
    payload: SignCardIndexIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Качва липсващите в отворен/върнат лиценз в СЕК без подписване."""
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, payload.club_id)
    token = _token_matches_club(payload.bvf_token, club)
    local = _local_card_index(db, club, local_id, with_roster=True)
    if _card_index_locked_by_sek(local):
        raise HTTPException(
            status_code=409,
            detail="Лицензът е заключен в СЕК. Нови състезатели → допълнителен лиценз.",
        )
    if not local.bvf_card_index_id:
        raise HTTPException(
            status_code=422,
            detail="Няма свързан лиценз в СЕК. Първо „Импортирай“ за свързване/създаване.",
        )
    remote = _bvf_get_soft(f"/api/card-indexes/{int(local.bvf_card_index_id)}", token)
    if isinstance(remote, dict) and remote.get("isSigned") is True:
        raise HTTPException(status_code=409, detail="Лицензът в СЕК е подписан и е заключен.")
    cid = int(local.bvf_card_index_id)
    player_sync = _sync_open_sek_license_roster(
        local, db=db, club=club, token=token, card_index_id=cid
    )
    db.commit()
    return _submit_after_roster_sync(
        db, local, club, token, player_sync, sign_when_ready=False
    )


class ClubPhysicalBulkIn(BaseModel):
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None
    only_pending: bool = True
    athlete_ids: list[int] = Field(default_factory=list)


@router.get("/physical/club-preview")
def preview_club_physical_from_tests(
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Преглед: кои свързани със СЕК имат тестове за Height/Weight/FullExtent/Attack/Block."""
    from app.services.physical_from_tests import find_matching_synced, latest_bvf_fields_from_tests

    club = _club_for_user(db, current_user, club_id)
    athletes = (
        db.query(Athlete)
        .filter(Athlete.club_id == club.id, Athlete.bvf_player_id.isnot(None), Athlete.is_active.is_(True))
        .order_by(Athlete.athlete_name.asc())
        .all()
    )
    items = []
    ready = already = no_tests = 0
    for a in athletes:
        preview = latest_bvf_fields_from_tests(db, a.id)
        matched = find_matching_synced(db, a.id, preview["fields"]) if preview["has_data"] else None
        if not preview["has_data"]:
            status = "no_tests"
            no_tests += 1
        elif matched is not None:
            status = "already_synced"
            already += 1
        else:
            status = "ready"
            ready += 1
        items.append(
            {
                "athlete_id": a.id,
                "athlete_name": a.athlete_name,
                "bvf_player_id": a.bvf_player_id,
                "bvf_player_number": a.bvf_player_number,
                "status": status,
                "measured_at": preview.get("measured_at"),
                "fields": preview.get("fields") or {},
                "has_data": bool(preview.get("has_data")),
            }
        )
    return {
        "club_id": club.id,
        "total_linked": len(athletes),
        "ready": ready,
        "already_synced": already,
        "no_tests": no_tests,
        "items": items,
        "mapping": [
            {"field": "height_cm", "test": "ANTH_HEIGHT", "bvf": "Height", "label": "Височина"},
            {"field": "weight_kg", "test": "ANTH_WEIGHT", "bvf": "Weight", "label": "Тегло"},
            {"field": "full_extent_cm", "test": "ANTH_REACH", "bvf": "FullExtent", "label": "Размах / разтег"},
            {"field": "attack_cm", "test": "PHYS_JUMP_APPROACH", "bvf": "Attack", "label": "Атака"},
            {"field": "block_cm", "test": "PHYS_JUMP_2ARM", "bvf": "Block", "label": "Блок"},
        ],
    }


@router.post("/physical/club-send-from-tests")
def club_send_physical_from_tests(
    payload: ClubPhysicalBulkIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Изпраща физическите данни от тестовете към СЕК за всички (или избрани) свързани състезатели."""
    from app.services.physical_from_tests import (
        find_matching_synced,
        latest_bvf_fields_from_tests,
        upsert_pending_from_tests,
    )

    club = _club_for_user(db, current_user, payload.club_id)
    try:
        token = _token_matches_club(payload.bvf_token, club)
    except HTTPException as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Няма валидна БФВ връзка / write token за developments. {exc.detail}",
        ) from exc

    q = db.query(Athlete).filter(
        Athlete.club_id == club.id,
        Athlete.bvf_player_id.isnot(None),
        Athlete.is_active.is_(True),
    )
    if payload.athlete_ids:
        q = q.filter(Athlete.id.in_([int(x) for x in payload.athlete_ids]))
    athletes = q.order_by(Athlete.athlete_name.asc()).all()

    sent = skipped_synced = skipped_no_tests = errors = 0
    results: list[dict] = []
    for a in athletes:
        preview = latest_bvf_fields_from_tests(db, a.id)
        if not preview["has_data"]:
            skipped_no_tests += 1
            results.append({"athlete_id": a.id, "athlete_name": a.athlete_name, "status": "no_tests"})
            continue
        matched = find_matching_synced(db, a.id, preview["fields"])
        if matched is not None and payload.only_pending:
            skipped_synced += 1
            results.append(
                {
                    "athlete_id": a.id,
                    "athlete_name": a.athlete_name,
                    "status": "already_synced",
                    "bvf_development_id": matched.bvf_development_id,
                }
            )
            continue
        try:
            row = upsert_pending_from_tests(db, a.id, user_id=current_user.id)
            if row is None:
                skipped_no_tests += 1
                results.append({"athlete_id": a.id, "athlete_name": a.athlete_name, "status": "no_tests"})
                continue
            _push_physical_row_to_bvf(row, a, token)
            db.commit()
            db.refresh(row)
            sent += 1
            results.append(
                {
                    "athlete_id": a.id,
                    "athlete_name": a.athlete_name,
                    "status": "sent",
                    "bvf_development_id": row.bvf_development_id,
                    "fields": preview["fields"],
                }
            )
        except HTTPException as exc:
            db.rollback()
            errors += 1
            results.append(
                {
                    "athlete_id": a.id,
                    "athlete_name": a.athlete_name,
                    "status": "error",
                    "error": str(exc.detail),
                }
            )
        except Exception as exc:
            db.rollback()
            errors += 1
            results.append(
                {
                    "athlete_id": a.id,
                    "athlete_name": a.athlete_name,
                    "status": "error",
                    "error": str(exc)[:200],
                }
            )

    return {
        "ok": errors == 0,
        "sent": sent,
        "skipped_synced": skipped_synced,
        "skipped_no_tests": skipped_no_tests,
        "errors": errors,
        "results": results,
    }


class UniversalPlayerIn(BaseModel):
    athlete_id: int
    season_year: int | None = None
    push_to_sek: bool = True
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None


class UniversalSyncIn(BaseModel):
    season_year: int | None = None
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None


class UniversalPushIn(BaseModel):
    bvf_token: Optional[str] = None
    club_id: Optional[int] = None


def _optional_bvf_token(club: Club, token: str | None) -> str | None:
    try:
        return _token_matches_club(token, club)
    except HTTPException:
        return None


def _require_bvf_token(club: Club, token: str | None) -> str:
    return _token_matches_club(token, club)


def _sek_sex_code(raw: Any) -> int | None:
    """СЕК Sex: 0 male, 1 female, 2 unknown / string variants."""
    if raw is None:
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        if raw in (0, 1):
            return int(raw)
        return None
    s = str(raw).strip().lower()
    if s in ("0", "male", "m", "мъжки", "момчета", "момче"):
        return 0
    if s in ("1", "female", "f", "женски", "момичета", "момиче"):
        return 1
    return None


def _sek_player_display_name(player: dict | None) -> str | None:
    if not isinstance(player, dict):
        return None
    parts = [
        str(player.get("firstName") or "").strip(),
        str(player.get("middleName") or "").strip(),
        str(player.get("lastName") or "").strip(),
    ]
    name = " ".join(p for p in parts if p)
    return name or None


def _parse_sek_universal_item(item: dict) -> dict[str, Any]:
    """Нормализира ClubUniversalPlayerDto (+ вложен player)."""
    player = item.get("player") if isinstance(item.get("player"), dict) else {}
    pid = item.get("playerId") or item.get("player_id") or player.get("id")
    number = player.get("number") or item.get("playerNumber") or item.get("number")
    season = item.get("season") or item.get("seasonYear") or item.get("year")
    sex = _sek_sex_code(item.get("gender"))
    if sex is None:
        sex = _sek_sex_code(player.get("sex"))
    cup_id = item.get("id")
    return {
        "cup_id": int(cup_id) if cup_id is not None else None,
        "player_id": int(pid) if pid is not None else None,
        "player_number": int(number) if number is not None else None,
        "season": int(season) if season is not None else None,
        "sex": sex,
        "name": _sek_player_display_name(player),
        "raw": item,
    }


def _find_athlete_for_sek_player(db: Session, club: Club, *, player_id: int | None, player_number: int | None) -> Athlete | None:
    if player_id is not None:
        by_id = (
            db.query(Athlete)
            .filter(Athlete.club_id == club.id, Athlete.bvf_player_id == int(player_id))
            .first()
        )
        if by_id:
            return by_id
    if player_number is not None:
        by_num = (
            db.query(Athlete)
            .filter(Athlete.club_id == club.id, Athlete.bvf_player_number == int(player_number))
            .first()
        )
        if by_num:
            # Ако имаме вътрешен id от СЕК — заключваме връзката за следващи sync-ове.
            if player_id is not None and not by_num.bvf_player_id:
                by_num.bvf_player_id = int(player_id)
            return by_num
    return None


def _serialize_universal(db: Session, row: BvfUniversalPlayer, season_year: int) -> dict[str, Any]:
    athlete = row.athlete
    teams = _season_carded_teams(db, [row.athlete_id], season_year, club_id=int(row.club_id)).get(int(row.athlete_id), [])
    labels = [t.get("label") for t in teams if t.get("label")]
    return {
        "id": row.id,
        "athlete_id": row.athlete_id,
        "athlete_name": athlete.athlete_name if athlete else None,
        "bvf_player_id": row.bvf_player_id or (athlete.bvf_player_id if athlete else None),
        "bvf_player_number": athlete.bvf_player_number if athlete else None,
        "birth_year": athlete_birth_year(athlete) if athlete else None,
        "sex": int(row.sex),
        "season_year": int(row.season_year),
        "team_labels": labels,
        "teams_count": len(labels),
        "synced": bool(row.bvf_universal_id),
        "bvf_universal_id": row.bvf_universal_id,
    }


def _sek_post_universal(club: Club, token: str, player_id: int, season: int) -> tuple[int | None, str | None]:
    url = f"{BVF_API_BASE}/api/clubs/{int(club.bvf_club_id)}/universal-players"
    try:
        with httpx.Client(timeout=BVF_TIMEOUT) as client:
            res = client.post(
                url,
                headers={**_bvf_headers(token), "Content-Type": "application/json"},
                json={"playerId": int(player_id), "season": int(season)},
            )
    except httpx.HTTPError as exc:
        return None, str(exc)[:200]
    if res.status_code < 400:
        try:
            body = res.json()
            uid = body.get("id") if isinstance(body, dict) else None
            return (int(uid) if uid is not None else None), None
        except Exception:
            return None, None
    return None, (res.text or f"БФВ {res.status_code}")[:220]


def _sek_delete_universal(club: Club, token: str, cup_id: int) -> str | None:
    url = f"{BVF_API_BASE}/api/clubs/{int(club.bvf_club_id)}/universal-players/{int(cup_id)}"
    try:
        with httpx.Client(timeout=BVF_TIMEOUT) as client:
            res = client.delete(url, headers=_bvf_headers(token))
    except httpx.HTTPError as exc:
        return str(exc)[:200]
    if res.status_code < 400:
        return None
    return (res.text or f"БФВ {res.status_code}")[:220]


def _upsert_local_universal(
    db: Session,
    club: Club,
    *,
    athlete: Athlete,
    year: int,
    sex: int,
    bvf_player_id: int | None,
    bvf_universal_id: int | None,
    declared_by_user_id: int | None = None,
) -> BvfUniversalPlayer:
    row = (
        db.query(BvfUniversalPlayer)
        .filter(
            BvfUniversalPlayer.club_id == club.id,
            BvfUniversalPlayer.season_year == year,
            BvfUniversalPlayer.sex == int(sex),
        )
        .first()
    )
    if not row:
        row = BvfUniversalPlayer(club_id=club.id, season_year=year, sex=int(sex))
        db.add(row)
    row.athlete_id = athlete.id
    if bvf_player_id is not None:
        row.bvf_player_id = int(bvf_player_id)
    elif athlete.bvf_player_id:
        row.bvf_player_id = int(athlete.bvf_player_id)
    if bvf_universal_id is not None:
        row.bvf_universal_id = int(bvf_universal_id)
    if declared_by_user_id is not None:
        row.declared_by_user_id = declared_by_user_id
    return row


@router.get("/universal-players")
def list_universal_players(
    season_year: int | None = None,
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """По един универсален на пол за сезона. Само главен треньор."""
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, club_id)
    year = int(season_year or datetime.utcnow().year)
    rows = (
        db.query(BvfUniversalPlayer)
        .options(joinedload(BvfUniversalPlayer.athlete))
        .filter(BvfUniversalPlayer.club_id == club.id, BvfUniversalPlayer.season_year == year)
        .all()
    )
    by_sex = {int(r.sex): _serialize_universal(db, r, year) for r in rows}

    candidates = (
        db.query(Athlete)
        .filter(Athlete.club_id == club.id, Athlete.is_active.is_(True), Athlete.bvf_player_id.isnot(None))
        .order_by(Athlete.athlete_name.asc())
        .all()
    )
    taken = {int(r.athlete_id) for r in rows}
    teams_map = _season_carded_teams(db, [a.id for a in candidates], year, club_id=int(club.id)) if candidates else {}
    cand_out = []
    for a in candidates:
        sex = athlete_sex_code(a)
        if sex is None:
            continue
        teams = teams_map.get(int(a.id), [])
        labels = [t.get("label") for t in teams if t.get("label")]
        teams_count = len(labels)
        cand_out.append(
            {
                "id": a.id,
                "athlete_name": a.athlete_name,
                "bvf_player_id": a.bvf_player_id,
                "bvf_player_number": a.bvf_player_number,
                "birth_year": athlete_birth_year(a),
                "gender": a.gender,
                "sex": sex,
                "team_labels": labels,
                "teams_count": teams_count,
                "taken": a.id in taken,
                # За 3-та картотека трябва универсален статус.
                "needs_universal": teams_count >= 2 and a.id not in taken,
                "eligible_hint": (
                    "вече в 2+ отбора — нужен е универсален статус"
                    if teams_count >= 2 and a.id not in taken
                    else None
                ),
            }
        )
    cand_out.sort(key=lambda c: (0 if c.get("needs_universal") else 1, (c.get("athlete_name") or "").lower()))

    pending_push = [by_sex[s] for s in (1, 0) if by_sex.get(s) and not by_sex[s].get("synced")]

    return {
        "season_year": year,
        "rule": (
            "Правило на СЕК: обикновен състезател — най-много 2 картотеки; "
            "универсален — 3 и повече. По 1 момиче и 1 момче за сезон. "
            "Избери при нас → Изпрати към СЕК, или Зареди от СЕК ако вече са там."
        ),
        "girls": by_sex.get(1),
        "boys": by_sex.get(0),
        "candidates": cand_out,
        "pending_push_count": len(pending_push),
        "synced_count": sum(1 for s in (1, 0) if by_sex.get(s) and by_sex[s].get("synced")),
    }


@router.post("/universal-players")
def declare_universal_player(
    payload: UniversalPlayerIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, payload.club_id)
    year = int(payload.season_year or datetime.utcnow().year)
    athlete = _athlete_for_bvf_action(db, current_user, int(payload.athlete_id))
    if athlete.club_id != club.id:
        raise HTTPException(status_code=403, detail="Състезателят не е от този клуб")
    if not athlete.bvf_player_id:
        raise HTTPException(status_code=422, detail="Няма връзка със СЕК (липсва БФВ id)")
    sex = athlete_sex_code(athlete)
    if sex is None:
        raise HTTPException(status_code=422, detail="Липсва пол на състезателя")

    existing = (
        db.query(BvfUniversalPlayer)
        .filter(
            BvfUniversalPlayer.club_id == club.id,
            BvfUniversalPlayer.season_year == year,
            BvfUniversalPlayer.sex == int(sex),
        )
        .first()
    )
    if existing and int(existing.athlete_id) != int(athlete.id):
        raise HTTPException(
            status_code=409,
            detail="Вече има универсален състезател за този пол през сезона. Първо го премахни.",
        )

    row = _upsert_local_universal(
        db,
        club,
        athlete=athlete,
        year=year,
        sex=int(sex),
        bvf_player_id=int(athlete.bvf_player_id),
        bvf_universal_id=existing.bvf_universal_id if existing else None,
        declared_by_user_id=current_user.id,
    )

    sek_error = None
    if payload.push_to_sek and club.bvf_club_id:
        token = _optional_bvf_token(club, payload.bvf_token)
        if not token:
            sek_error = "Няма БФВ ключ/token — записан само при нас. Натисни „Изпрати към СЕК“ след връзка."
        else:
            uid, sek_error = _sek_post_universal(club, token, int(athlete.bvf_player_id), year)
            if uid:
                row.bvf_universal_id = uid
                sek_error = None
    db.commit()
    db.refresh(row)
    synced = bool(row.bvf_universal_id)
    return {
        "item": _serialize_universal(db, row, year),
        "sek_error": sek_error,
        "message": (
            "Записан в СЕК."
            if synced
            else "Записан при нас. Изпрати към СЕК с бутона на слота (трябва write ключ)."
        ),
    }


@router.post("/universal-players/{local_id}/push")
def push_universal_player_to_sek(
    local_id: int,
    payload: UniversalPushIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    """Изпраща вече избран локален универсален слот към СЕК."""
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, payload.club_id)
    if not club.bvf_club_id:
        raise HTTPException(status_code=422, detail="Клубът няма БФВ id")
    row = (
        db.query(BvfUniversalPlayer)
        .options(joinedload(BvfUniversalPlayer.athlete))
        .filter(BvfUniversalPlayer.id == int(local_id), BvfUniversalPlayer.club_id == club.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Няма такъв универсален състезател")
    athlete = row.athlete
    pid = row.bvf_player_id or (athlete.bvf_player_id if athlete else None)
    if not pid:
        raise HTTPException(status_code=422, detail="Липсва БФВ player id за изпращане")
    if row.bvf_universal_id:
        return {
            "item": _serialize_universal(db, row, int(row.season_year)),
            "message": "Вече е в СЕК.",
            "sek_error": None,
        }

    token = _require_bvf_token(club, payload.bvf_token)
    uid, sek_error = _sek_post_universal(club, token, int(pid), int(row.season_year))
    if sek_error and not uid:
        raise HTTPException(status_code=502, detail=sek_error)
    if uid:
        row.bvf_universal_id = uid
        row.bvf_player_id = int(pid)
        db.commit()
        db.refresh(row)
    return {
        "item": _serialize_universal(db, row, int(row.season_year)),
        "message": "Изпратен към СЕК.",
        "sek_error": None,
    }


@router.post("/universal-players/sync")
def sync_universal_players_from_sek(
    payload: UniversalSyncIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, payload.club_id)
    year = int(payload.season_year or datetime.utcnow().year)
    token = _require_bvf_token(club, payload.bvf_token)
    if not club.bvf_club_id:
        raise HTTPException(status_code=422, detail="Клубът няма БФВ id")
    remote = _bvf_get(f"/api/clubs/{int(club.bvf_club_id)}/universal-players", token)
    if not isinstance(remote, list):
        raise HTTPException(status_code=502, detail="СЕК универсални не е списък")

    parsed_all = [_parse_sek_universal_item(item) for item in remote if isinstance(item, dict)]
    remote_seasons = sorted({p["season"] for p in parsed_all if p.get("season") is not None})
    for_year = [p for p in parsed_all if p.get("season") == year]
    # Ако за избрания сезон няма нищо, но в СЕК има други години — не мълчим.
    if not for_year and parsed_all:
        # Ако има точно една друга година — sync-ваме нея и казваме в отговора.
        if len(remote_seasons) == 1:
            year = int(remote_seasons[0])
            for_year = [p for p in parsed_all if p.get("season") == year]
        else:
            return {
                "ok": False,
                "synced": 0,
                "season_year": year,
                "remote_total": len(parsed_all),
                "remote_for_season": 0,
                "remote_seasons": remote_seasons,
                "unmatched": [],
                "message": (
                    f"В СЕК няма универсални за сезон {payload.season_year or year}. "
                    f"Има записи за: {', '.join(str(s) for s in remote_seasons)}. Смени сезона и опитай пак."
                ),
            }

    synced = 0
    unmatched: list[dict[str, Any]] = []
    for parsed in for_year:
        pid = parsed.get("player_id")
        pnum = parsed.get("player_number")
        if not pid and not pnum:
            unmatched.append(
                {
                    "reason": "missing_player_id",
                    "name": parsed.get("name"),
                    "cup_id": parsed.get("cup_id"),
                }
            )
            continue
        athlete = _find_athlete_for_sek_player(db, club, player_id=pid, player_number=pnum)
        if not athlete:
            unmatched.append(
                {
                    "reason": "not_in_platform",
                    "name": parsed.get("name") or f"СЕК #{pnum or pid}",
                    "bvf_player_id": pid,
                    "bvf_player_number": pnum,
                    "sex": parsed.get("sex"),
                    "cup_id": parsed.get("cup_id"),
                    "hint": "Свържи състезателя в платформата (link по ЕГН / import) и зареди пак.",
                }
            )
            continue
        # Слотът в СЕК е по gender — предпочитаме СЕК, после локалния пол.
        sex = parsed.get("sex")
        if sex is None:
            sex = athlete_sex_code(athlete)
        if sex is None:
            unmatched.append(
                {
                    "reason": "missing_gender",
                    "name": athlete.athlete_name,
                    "athlete_id": athlete.id,
                    "bvf_player_id": pid,
                    "cup_id": parsed.get("cup_id"),
                    "hint": "Попълни пола в профила на състезателя.",
                }
            )
            continue
        if pid and not athlete.bvf_player_id:
            athlete.bvf_player_id = int(pid)
        if pnum and not athlete.bvf_player_number:
            athlete.bvf_player_number = int(pnum)
        _upsert_local_universal(
            db,
            club,
            athlete=athlete,
            year=year,
            sex=int(sex),
            bvf_player_id=int(pid) if pid is not None else athlete.bvf_player_id,
            bvf_universal_id=parsed.get("cup_id"),
        )
        synced += 1
    db.commit()

    msg_parts = [f"Заредени от СЕК: {synced}"]
    if unmatched:
        msg_parts.append(f"без локален профил: {len(unmatched)}")
    return {
        "ok": True,
        "synced": synced,
        "season_year": year,
        "remote_total": len(parsed_all),
        "remote_for_season": len(for_year),
        "remote_seasons": remote_seasons,
        "unmatched": unmatched,
        "message": ". ".join(msg_parts) + ".",
    }


@router.delete("/universal-players/{local_id}")
def withdraw_universal_player(
    local_id: int,
    club_id: int | None = None,
    bvf_token: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_role(UserRole.club_head_coach, UserRole.platform_admin, UserRole.federation_admin)
    ),
):
    _require_submit_role(current_user)
    club = _club_for_user(db, current_user, club_id)
    row = (
        db.query(BvfUniversalPlayer)
        .filter(BvfUniversalPlayer.id == int(local_id), BvfUniversalPlayer.club_id == club.id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Няма такъв универсален състезател")
    teams = _season_carded_teams(db, [row.athlete_id], int(row.season_year), club_id=int(club.id)).get(
        int(row.athlete_id), []
    )
    if len(teams) > 2:
        raise HTTPException(
            status_code=409,
            detail="Първо го махни от излишните картотеки (да остане в най-много 2), после свали статуса.",
        )
    sek_error = None
    if club.bvf_club_id and row.bvf_universal_id:
        token = _optional_bvf_token(club, bvf_token)
        if not token:
            raise HTTPException(
                status_code=422,
                detail="Има запис в СЕК — нужен е БФВ ключ, за да се махне и там. Или премахни първо в db.bvf.bg.",
            )
        sek_error = _sek_delete_universal(club, token, int(row.bvf_universal_id))
        if sek_error:
            raise HTTPException(status_code=502, detail=sek_error)
    db.delete(row)
    db.commit()
    return {"ok": True, "sek_error": sek_error}
