"""Локален сезон → назначение треньор → състав (Форма 03) → заявка към главния."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models import Athlete, AthleteBvfDocument, BvfCardIndex, BvfUniversalPlayer, User
from app.services.athlete_photo import has_cached_photo

AGE_GROUP_LABELS: dict[int, str] = {
    12: "Детски",
    13: "Мини",
    14: "Под 14",
    16: "Под 16",
    18: "Под 18",
    20: "Под 20",
    99: "Мъже / Жени",
}

# СЕК SeasonApplication.AgeGroup (0–13) → (локален age, sex 0=М/1=Ж, етикет).
# Редът следва UI-то на db.bvf.bg: момичета/момчета по възрастови ленти, после жени/мъже.
SEK_SEASON_AGE_GROUP_MAP: dict[int, tuple[int, int, str]] = {
    0: (12, 1, "Детски"),
    1: (12, 0, "Детски"),
    2: (13, 1, "Мини"),
    3: (13, 0, "Мини"),
    4: (14, 1, "Под 14"),
    5: (14, 0, "Под 14"),
    6: (16, 1, "Под 16"),
    7: (16, 0, "Под 16"),
    8: (18, 1, "Под 18"),
    9: (18, 0, "Под 18"),
    10: (20, 1, "Под 20"),
    11: (20, 0, "Под 20"),
    12: (99, 1, "Жени"),
    13: (99, 0, "Мъже"),
}

SEK_LEAGUE_LABELS: dict[int, str] = {
    0: "",
    1: "Висша лига",
    2: "А НВГ",
}


def sek_season_label(year: int | None) -> str:
    """СЕК Year = началната година на сезона: 2025 → „2025/2026“."""
    try:
        y = int(year)
    except (TypeError, ValueError):
        return "—"
    return f"{y}/{y + 1}"


# Известни стартове на картотекиране (от db.bvf.bg tooltip „Добави лиценз“).
# Ключ = СЕК Year (отваряща година). Стойност = дата YYYY-MM-DD.
SEK_CARDING_START_BY_YEAR: dict[int, str] = {
    2026: "2026-09-15",
}


def sek_carding_start_iso(year: int | None) -> str | None:
    try:
        return SEK_CARDING_START_BY_YEAR.get(int(year))
    except (TypeError, ValueError):
        return None


def sek_carding_start_label(year: int | None) -> str | None:
    iso = sek_carding_start_iso(year)
    if not iso:
        return None
    try:
        y, m, d = iso.split("-")
        return f"{int(d):02d}.{int(m):02d}.{y}"
    except Exception:
        return iso


def sek_carding_window_open(year: int | None, today: datetime | None = None) -> bool | None:
    """
    True/False ако имаме известна стартова дата; None ако няма hardcoded календар.
    """
    iso = sek_carding_start_iso(year)
    if not iso:
        return None
    try:
        start = datetime.strptime(iso, "%Y-%m-%d").date()
    except ValueError:
        return None
    d = (today or datetime.utcnow()).date()
    return d >= start


def default_sek_season_year(today: datetime | None = None) -> int:
    """
    Подразбиране за СЕК Year (отваряща година).

    Волейболният сезон YYYY/YYYY+1 тече грубо авг–юни. Преди август още сме в
    предишния сезон (Year = calendar_year − 1). От август нататък — текущата година.
    UI винаги показва и етикета YYYY/YYYY+1, за да не се бърка с календарната година.
    """
    d = today or datetime.utcnow()
    if int(d.month) >= 8:
        return int(d.year)
    return int(d.year) - 1


def age_group_label(age: int) -> str:
    return AGE_GROUP_LABELS.get(int(age), f"До {age}")


# Етикети в db.bvf.bg → Лицензи (колона за сезона). Няма отделна „под 13“ — U13 ≈ Мини (age=13).
SEK_LICENSE_CATEGORY_LABELS: dict[tuple[int, int], str] = {
    (12, 0): "Момчета - Детски Волейбол",
    (12, 1): "Момичета - Детски Волейбол",
    (13, 0): "Момчета - Мини Волейбол",
    (13, 1): "Момичета - Мини Волейбол",
    (14, 0): "Момчета под 14г.",
    (14, 1): "Момичета под 14г.",
    (16, 0): "Момчета под 16г.",
    (16, 1): "Момичета под 16г.",
    (18, 0): "Момчета под 18г.",
    (18, 1): "Момичета под 18г.",
    (20, 0): "Момчета под 20г.",
    (20, 1): "Момичета под 20г.",
    (99, 0): "Мъже",
    (99, 1): "Жени",
}


def sek_license_category_label(age: int, sex: int = 0) -> str:
    """Как се показва лицензът в СЕК (не само краткият платформен етикет „Мини“ / „Под 14“)."""
    try:
        key = (int(age), int(sex))
    except (TypeError, ValueError):
        return age_group_label(int(age) if age is not None else 0)
    if key in SEK_LICENSE_CATEGORY_LABELS:
        return SEK_LICENSE_CATEGORY_LABELS[key]
    sex_lbl = "Жени" if key[1] == 1 else "Мъже"
    return f"{age_group_label(key[0])} · {sex_lbl}"


def map_sek_season_age_group(age_group: int) -> tuple[int, int, str] | None:
    """Връща (age, sex, label) или None ако кодът е неизвестен."""
    try:
        key = int(age_group)
    except (TypeError, ValueError):
        return None
    return SEK_SEASON_AGE_GROUP_MAP.get(key)


def local_age_sex_to_sek_age_group(age: int, sex: int) -> int | None:
    """Обратно: локален age+sex → СЕК AgeGroup (0–13)."""
    try:
        a, s = int(age), int(sex)
    except (TypeError, ValueError):
        return None
    for code, (mapped_age, mapped_sex, _lbl) in SEK_SEASON_AGE_GROUP_MAP.items():
        if mapped_age == a and mapped_sex == s:
            return int(code)
    return None


def _sex_from_sek_age_group_label(label: str, default: int = 0) -> int:
    low = (label or "").lower()
    if "момичета" in low:
        return 1
    if "момчета" in low:
        return 0
    if "жени" in low:
        return 1
    if "мъже" in low:
        return 0
    return int(default)


# Лицензи (/api/card-indexes): POST поле Age ≠ platform age и ≠ SeasonApplication AgeGroup.
# Наблюдение в db.bvf.bg: POST Age = platform band − 1 (POST 12 → ред „Мини“, POST 11 → „Детски“).
# Сезонни заявки (/season-applications) ползват JSON ageGroup enum 0–13.
SEK_CARD_INDEX_YOUTH_BANDS: tuple[int, ...] = (12, 13, 14, 16, 18, 20)


def sek_card_index_post_age(platform_age: int) -> int:
    """Platform age (12=Детски, 13=Мини, …) → стойност за multipart Age при създаване на лиценз."""
    a = int(platform_age)
    if a in SEK_CARD_INDEX_YOUTH_BANDS:
        return a - 1
    return a


def platform_age_from_sek_card_index_raw_age(raw_i: int) -> int | None:
    """Обратно от GET `age`, когато липсва read-only `ageGroup`."""
    if raw_i in (*SEK_CARD_INDEX_YOUTH_BANDS, 99):
        return raw_i
    if raw_i + 1 in SEK_CARD_INDEX_YOUTH_BANDS:
        return raw_i + 1
    return None


def platform_age_sex_from_sek_card_index(row: dict) -> tuple[int, int]:
    """
    Нормализира ред от GET /card-indexes към локални age (12,13,14,…) и sex.
    `ageGroup` (read-only) е най-надежден; `age` може да е POST encoding, enum 0–13 или platform band.
    """
    sex = int(row.get("sex") or 0)
    label = (row.get("ageGroup") or "").strip()
    if label:
        code = resolve_age_code(None, label)
        return int(code), _sex_from_sek_age_group_label(label, sex)

    try:
        raw_i = int(row.get("age") if row.get("age") is not None else 0)
    except (TypeError, ValueError):
        raw_i = 0

    plat = platform_age_from_sek_card_index_raw_age(raw_i)
    if plat is not None:
        return plat, sex

    if 0 <= raw_i <= 13:
        mapped = map_sek_season_age_group(raw_i)
        if mapped:
            ma, ms, _ = mapped
            return int(ma), int(ms)

    return raw_i if raw_i else 12, sex


def sek_card_index_multipart_age(platform_age: int, sex: int) -> str:
    """Multipart Age при POST /api/card-indexes (виж sek_card_index_post_age)."""
    _ = sex
    return str(sek_card_index_post_age(int(platform_age)))


def sek_entry_age_group_label(age_group: int, league: int | None = None) -> str:
    mapped = map_sek_season_age_group(age_group)
    base = mapped[2] if mapped else f"Група {age_group}"
    league_lbl = SEK_LEAGUE_LABELS.get(int(league or 0), "")
    if league_lbl and int(age_group) >= 12:
        return f"{base} · {league_lbl}"
    return base


def card_index_display_label(ci) -> str:
    age_lbl = (getattr(ci, "age_group", None) or "").strip() or age_group_label(int(ci.age))
    sex_lbl = "Жени" if int(getattr(ci, "sex", 0) or 0) == 1 else "Мъже"
    return f"{age_lbl} · {sex_lbl} · {ci.year}"


def looks_like_form_03(doc_type: int | None, description: str | None) -> bool:
    desc = (description or "").lower()
    compact = desc.replace(" ", "").replace("-", "")
    return (
        doc_type == 2
        or "форм" in desc
        or "03а" in compact
        or "03a" in compact
        or "03b" in compact
        or "форма03" in compact
        or "форма0" in compact
    )


def athlete_docs_as_dicts(athlete: Athlete) -> list[dict[str, Any]]:
    return [
        {
            "doc_type": d.doc_type,
            "description": d.description,
            "season_year": d.season_year,
        }
        for d in (athlete.bvf_documents or [])
    ]


def athlete_has_form_03(athlete: Athlete, season_year: int, db: Session | None = None) -> bool:
    """Истинска подписана Форма 03/03-А за сезона, или реален документ в БФВ.
    В СЕК за сезона без наша/федерална форма не се брои — формата трябва вече да е изпратена и подписана.
    """
    if db is not None:
        from app.services.carding_form import athlete_has_signed_carding_form

        if athlete_has_signed_carding_form(db, athlete, int(season_year)):
            return True

    return _docs_count_as_form_03(athlete.bvf_documents or [], int(season_year))


def _doc_fields(d: Any) -> tuple[Any, str, Any, str]:
    if isinstance(d, dict):
        return d.get("doc_type"), d.get("description") or "", d.get("season_year"), str(d.get("bvf_document_id") or "")
    if isinstance(d, (tuple, list)) and len(d) >= 3:
        bid = str(d[3] if len(d) > 3 else "")
        return d[0], d[1] or "", d[2], bid
    return (
        getattr(d, "doc_type", None),
        getattr(d, "description", None) or "",
        getattr(d, "season_year", None),
        str(getattr(d, "bvf_document_id", None) or ""),
    )


def _doc_matches_season_year(season_year: int, sy: Any, description: str) -> bool:
    """Документът от СЕК е за този сезон — не броим стари форми от минали години."""
    year_i = int(season_year)
    year_s = str(year_i)
    desc = (description or "").lower()
    if sy is not None:
        try:
            if int(sy) == year_i:
                return True
        except (TypeError, ValueError):
            pass
    if year_s in (description or ""):
        return True
    # Сезон 2026/2027 — често в описанието
    if f"{year_i}/{year_i + 1}" in desc.replace(" ", ""):
        return True
    if f"{year_i - 1}/{year_i}" in desc.replace(" ", ""):
        return True
    return False


def _docs_count_as_form_03(docs: list, season_year: int) -> bool:
    real_docs = []
    for d in docs:
        doc_type, description, sy, bid = _doc_fields(d)
        if bid.startswith("local-form03-") or bid.startswith("local-"):
            continue
        real_docs.append((doc_type, description, sy))
    season_docs = [
        d
        for d in real_docs
        if _doc_matches_season_year(season_year, d[2], d[1]) and looks_like_form_03(d[0], d[1])
    ]
    return bool(season_docs)


def form_03_athlete_ids(
    db: Session,
    *,
    club_id: int,
    season_year: int,
    athlete_ids: set[int] | list[int] | None = None,
) -> set[int]:
    """Подписана локална форма или огледален СЕК документ — без N+1."""
    from app.services.carding_form import signed_carding_form_athlete_ids

    found = signed_carding_form_athlete_ids(db, int(club_id), int(season_year), athlete_ids)
    remaining: set[int] | None
    if athlete_ids is not None:
        remaining = {int(x) for x in athlete_ids} - found
        if not remaining:
            return found
    else:
        remaining = None

    q = db.query(
        AthleteBvfDocument.athlete_id,
        AthleteBvfDocument.doc_type,
        AthleteBvfDocument.description,
        AthleteBvfDocument.season_year,
        AthleteBvfDocument.bvf_document_id,
    )
    if remaining is not None:
        q = q.filter(AthleteBvfDocument.athlete_id.in_(remaining))
    else:
        q = q.join(Athlete, Athlete.id == AthleteBvfDocument.athlete_id).filter(
            Athlete.club_id == int(club_id)
        )

    by_ath: dict[int, list[tuple]] = {}
    for aid, doc_type, description, sy, bid in q.all():
        by_ath.setdefault(int(aid), []).append((doc_type, description, sy, bid))

    year = int(season_year)
    for aid, docs in by_ath.items():
        if aid in found:
            continue
        if _docs_count_as_form_03(docs, year):
            found.add(aid)
    return found


def eligible_athlete_payload(
    athlete: Athlete,
    season_year: int,
    db: Session | None = None,
    *,
    has_form: bool | None = None,
    has_photo: bool | None = None,
    is_universal: bool = False,
) -> dict[str, Any]:
    if has_form is None:
        has_form = athlete_has_form_03(athlete, season_year, db=db)
    if has_photo is None:
        has_photo = has_cached_photo(athlete.id) or bool(athlete.bvf_photo_id)
    by = athlete_birth_year(athlete)
    nat = natural_age_code(by, int(season_year)) if by else None
    return {
        "id": athlete.id,
        "athlete_name": athlete.athlete_name,
        "bvf_player_id": athlete.bvf_player_id,
        "bvf_player_number": athlete.bvf_player_number,
        "birth_year": by if by is not None else athlete.birth_year,
        "gender": athlete.gender,
        "has_egn": bool((athlete.egn or "").strip()),
        "has_photo": bool(has_photo),
        "has_form_03": bool(has_form),
        "natural_age": nat,
        "natural_age_label": age_group_label(nat) if nat is not None else None,
        "eligible_for_roster": bool(athlete.bvf_player_id),
        "is_universal": bool(is_universal),
    }


def athlete_sex_code(athlete: Athlete) -> int | None:
    g = (getattr(athlete, "gender", None) or "").strip().lower()
    if g in ("female", "f", "ж", "женски"):
        return 1
    if g in ("male", "m", "м", "мъжки"):
        return 0
    return None


# Най-млада → най-възрастна. Юношески лицензи: естествена група или една нагоре.
# Мъже/Жени (99): всички възрасти от клуба (същия пол) — без „две възрасти“.
AGE_LADDER: tuple[int, ...] = (12, 13, 14, 16, 18, 20, 99)

# БФВ ДП подрастващи: Под 14 = кохорта (season−12) + до 6 от по-ниски (мини/детски).
U14_LOWER_PLAYUP_MAX = 6


def athlete_birth_year(athlete: Athlete) -> int | None:
    by = getattr(athlete, "birth_year", None)
    if by:
        try:
            return int(by)
        except (TypeError, ValueError):
            pass
    bd = getattr(athlete, "birth_date", None)
    if bd is not None and getattr(bd, "year", None):
        return int(bd.year)
    egn = "".join(ch for ch in str(getattr(athlete, "egn", None) or "") if ch.isdigit())
    if len(egn) != 10:
        return None
    yy = int(egn[0:2])
    mm = int(egn[2:4])
    if mm > 40:
        return 2000 + yy
    if mm > 20:
        return 1800 + yy
    by = 1900 + yy
    if by < 1950 and yy < 30:
        return 2000 + yy
    return by


def natural_age_code(birth_year: int, season_year: int) -> int:
    """Естествена възрастова група по година на раждане за сезон YEAR (напр. 2026 = 2026/27).

    Кохортите следват БФВ (сезон 2022/23: Детски=2012, Мини=2011, Под 14=2010,
    Под 16=2008/09, Под 18=2006/07) — изместени с (season_year − 2022).
    """
    y = int(season_year)
    by = int(birth_year)
    if by >= y - 10:
        return 12
    if by == y - 11:
        return 13
    if by == y - 12:
        return 14
    if by in (y - 14, y - 13):
        return 16
    if by in (y - 16, y - 15):
        return 18
    if by in (y - 18, y - 17):
        return 20
    return 99


def resolve_age_code(age: int | None, age_group: str | None = None) -> int:
    """Код на групата по етикет (Детски/Мини/…) — по-надеждно от суровото число."""
    raw = (age_group or "").lower().replace(" ", "").replace("-", "")
    if "детск" in raw:
        return 12
    if "мини" in raw:
        return 13
    if "под14" in raw:
        return 14
    if "под16" in raw:
        return 16
    if "под18" in raw:
        return 18
    if "под20" in raw:
        return 20
    if "мъже" in raw or "жени" in raw or "висша" in raw:
        return 99
    try:
        code = int(age)
    except (TypeError, ValueError):
        return 12
    if code in AGE_LADDER:
        return code
    mapped = SEK_SEASON_AGE_GROUP_MAP.get(code)
    if mapped:
        return int(mapped[0])
    return code


def u14_cohort_birth_year(season_year: int) -> int:
    return int(season_year) - 12


def is_u14_lower_group_playup(birth_year: int, season_year: int) -> bool:
    """Мини/детски в Под 14 (брои се към лимита U14_LOWER_PLAYUP_MAX), не кохортата 2014."""
    try:
        by = int(birth_year)
    except (TypeError, ValueError):
        return False
    if by == u14_cohort_birth_year(int(season_year)):
        return False
    nat = natural_age_code(by, int(season_year))
    return nat in (12, 13)


def count_u14_lower_playups(
    athletes: list[Athlete],
    season_year: int,
    *,
    exclude_athlete_id: int | None = None,
) -> int:
    n = 0
    for a in athletes:
        if a is None:
            continue
        if exclude_athlete_id is not None and int(a.id) == int(exclude_athlete_id):
            continue
        by = athlete_birth_year(a)
        if by is None:
            continue
        if is_u14_lower_group_playup(by, int(season_year)):
            n += 1
    return n


def allowed_age_codes(birth_year: int, season_year: int) -> set[int]:
    nat = natural_age_code(birth_year, season_year)
    idx = AGE_LADDER.index(nat)
    allowed = {nat}
    if idx + 1 < len(AGE_LADDER):
        allowed.add(AGE_LADDER[idx + 1])
    # Мини/детски → Под 14 (БФВ; броене в отбора — U14_LOWER_PLAYUP_MAX).
    if nat in (12, 13):
        allowed.add(14)
    # Мъже/Жени приемат всички възрасти (вкл. юноши) — освен възрастовите лицензи.
    allowed.add(99)
    return allowed


def birth_years_for_age_code(season_year: int, age_code: int) -> list[int]:
    """Рождени години, допустими в тази група.

    Юношески: естествени + една по-млада група.
    Мъже/Жени (99): всички години в клуба.
    """
    y = int(season_year)
    code = int(age_code)
    if code >= 99:
        return list(range(y - 50, y + 1))
    years: list[int] = []
    for by in range(y - 50, y + 1):
        if code in allowed_age_codes(by, y):
            years.append(by)
    return years


def card_index_age_rule_hint(season_year: int, age_code: int, age_group: str | None = None) -> str:
    code = resolve_age_code(age_code, age_group)
    label = age_group_label(code)
    if int(code) >= 99:
        return (
            f"{label}: всички състезатели от клуба със същия пол "
            f"(без ограничение по възраст / „две възрасти“)."
        )
    if int(code) == 14:
        cohort = u14_cohort_birth_year(int(season_year))
        return (
            f"{label} сезон {season_year}: родени {cohort} (своя група) + "
            f"до {U14_LOWER_PLAYUP_MAX} от по-ниски (мини/детски, напр. {cohort - 1} / {cohort - 2}). "
            "Една стъпка нагоре за останалите групи."
        )
    years = birth_years_for_age_code(season_year, code)
    if not years:
        return f"{label}: няма допустими години на раждане."
    lo, hi = min(years), max(years)
    if lo == hi:
        band = f"родени {lo}"
    else:
        band = f"родени {lo}–{hi}"
    return (
        f"{label} сезон {season_year}: {band}. "
        "СЕК: своята група или една нагоре — без по-големи в по-малка група."
    )


def athlete_fits_card_index_rules(
    athlete: Athlete,
    *,
    season_year: int,
    age: int,
    sex: int,
    age_group: str | None = None,
    roster_peers: list[Athlete] | None = None,
) -> tuple[bool, str | None]:
    """Пол + възраст: юношески = своя/една нагоре; Мъже/Жени = само пол."""
    want_sex = int(sex)
    got_sex = athlete_sex_code(athlete)
    if got_sex is None:
        return False, "липсва пол"
    if got_sex != want_sex:
        return False, "полът не съвпада с отбора"

    age_code = resolve_age_code(age, age_group)
    # Мъже / Жени — картотекират се всички от клуба със същия пол.
    if int(age_code) >= 99:
        return True, None

    by = athlete_birth_year(athlete)
    if by is None:
        return False, "липсва година на раждане"

    allowed = allowed_age_codes(by, int(season_year))
    if age_code not in allowed:
        nat = natural_age_code(by, int(season_year))
        return False, (
            f"родени {by} са за {age_group_label(nat)}, не за {age_group_label(age_code)} "
            f"(разрешена е само една група нагоре)"
        )
    if int(age_code) == 14 and is_u14_lower_group_playup(by, int(season_year)) and roster_peers is not None:
        already = count_u14_lower_playups(
            roster_peers,
            int(season_year),
            exclude_athlete_id=int(athlete.id),
        )
        if already >= U14_LOWER_PLAYUP_MAX:
            return (
                False,
                f"В Под 14 са допустими най-много {U14_LOWER_PLAYUP_MAX} състезателя от по-ниски групи "
                f"(мини/детски); в отбора вече има {already}.",
            )
    return True, None


def universal_athlete_ids_for_season(db: Session, *, club_id: int, season_year: int) -> set[int]:
    rows = (
        db.query(BvfUniversalPlayer.athlete_id)
        .filter(
            BvfUniversalPlayer.club_id == int(club_id),
            BvfUniversalPlayer.season_year == int(season_year),
        )
        .all()
    )
    return {int(r[0]) for r in rows}


def athlete_can_join_card_index(
    db: Session,
    athlete: Athlete,
    *,
    club_id: int,
    season_year: int,
    age: int,
    sex: int,
    age_group: str | None = None,
    universal_ids: set[int] | None = None,
    roster_peers: list[Athlete] | None = None,
) -> tuple[bool, str | None]:
    """Стандартни СЕК правила или универсален състезател (същия пол) за сезона."""
    ok, reason = athlete_fits_card_index_rules(
        athlete,
        season_year=int(season_year),
        age=int(age),
        sex=int(sex),
        age_group=age_group,
        roster_peers=roster_peers,
    )
    if ok:
        return True, None
    ids = universal_ids
    if ids is None:
        ids = universal_athlete_ids_for_season(db, club_id=int(club_id), season_year=int(season_year))
    if int(athlete.id) in ids:
        got_sex = athlete_sex_code(athlete)
        if got_sex is not None and got_sex == int(sex):
            return True, "универсален — допустим във всички възрастови лицензи (същия пол)"
    return False, reason


def coach_display_name(db: Session, user_id: int | None) -> str | None:
    if not user_id:
        return None
    u = db.query(User).filter(User.id == int(user_id)).first()
    return u.name if u else None


def _local_card_index_locked_by_sek(local: BvfCardIndex) -> bool:
    if bool(local.is_signed):
        return True
    return (local.status or "").strip().lower() == "signed"


def serialize_card_index_row(db: Session, local: BvfCardIndex) -> dict[str, Any]:
    status = (local.status or "").strip()
    locked = _local_card_index_locked_by_sek(local)
    return {
        "id": local.id,
        "bvf_card_index_id": local.bvf_card_index_id,
        "year": local.year,
        "age": local.age,
        "age_group": local.age_group or age_group_label(local.age),
        "sek_license_label": sek_license_category_label(int(local.age), int(local.sex or 0)),
        "sex": local.sex,
        "status": local.status,
        "is_signed": bool(local.is_signed),
        "members_count": len(local.members or []),
        "assigned_coach_user_id": local.assigned_coach_user_id,
        "assigned_coach_name": coach_display_name(db, local.assigned_coach_user_id),
        "second_coach_user_id": getattr(local, "second_coach_user_id", None),
        "second_coach_name": coach_display_name(db, getattr(local, "second_coach_user_id", None)),
        "physiotherapist_name": (getattr(local, "doctor_name", None) or "").strip() or None,
        "doctor_name": (getattr(local, "doctor_name", None) or "").strip() or None,
        "season_application_id": local.season_application_id,
        "requested_at": local.requested_at.isoformat() if local.requested_at else None,
        "request_note": local.request_note,
        "created_by_user_id": local.created_by_user_id,
        "local_only": local.bvf_card_index_id is None,
        "can_delete": True,
        "sek_locked": locked,
    }


def list_ready_for_head(db: Session, club_id: int, limit: int = 24) -> list[dict[str, Any]]:
    rows = (
        db.query(BvfCardIndex)
        .filter(BvfCardIndex.club_id == club_id, BvfCardIndex.status == "ready_for_head")
        .order_by(BvfCardIndex.id.desc())
        .limit(limit)
        .all()
    )
    return [serialize_card_index_row(db, r) for r in rows]
