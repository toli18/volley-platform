"""Stripe Connect: club onboarding and parent fee checkout (EUR, 0% platform fee)."""

from __future__ import annotations

import logging
import re
from datetime import datetime
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Athlete, AthletePayment, Club, User, UserRole
from app.services.athlete_stats_window import month_in_athlete_history
from app.services.club_membership_consent import club_monthly_fees_enabled, resolve_club_fee_settings
from app.services.fee_exemption import athlete_fee_exempt_for_month
from app.services.parent_portal_notify import queue_fee_paid
from app.settings import settings

logger = logging.getLogger(__name__)

MONTH_RE = re.compile(r"^\d{4}-\d{2}$")


def _stripe_field(obj: Any, key: str, default: Any = None) -> Any:
    """Read a field from a Stripe SDK object or plain dict (stripe>=17 drops dict .get())."""
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    if hasattr(obj, key):
        val = getattr(obj, key)
        if val is not None:
            return val
    try:
        return obj[key]
    except (KeyError, TypeError):
        return default


def stripe_configured() -> bool:
    return bool((settings.stripe_secret_key or "").strip())


def _stripe():
    if not stripe_configured():
        raise HTTPException(status_code=503, detail="Онлайн плащанията не са конфигурирани (липсва STRIPE_SECRET_KEY).")
    import stripe

    stripe.api_key = settings.stripe_secret_key.strip()
    return stripe


def _http_exception_from_stripe(exc: Exception) -> HTTPException:
    import stripe

    if isinstance(exc, stripe.error.StripeError):
        msg = (getattr(exc, "user_message", None) or str(exc) or "").strip()
        logger.warning("Stripe API error: %s", msg)
        hint = (
            " Проверете в Stripe Dashboard дали Connect е активиран "
            "(платформата трябва да е настроена, не само API ключ)."
        )
        if "connect" in msg.lower() or "signed up" in msg.lower():
            detail = f"Stripe: {msg}.{hint}"
        else:
            detail = f"Stripe: {msg}" if msg else "Stripe отхвърли заявката."
        return HTTPException(status_code=502, detail=detail)
    logger.exception("Unexpected error in Stripe fees")
    return HTTPException(status_code=500, detail="Вътрешна грешка при връзка със Stripe.")


def club_stripe_ready(club: Club | None) -> bool:
    if club is None or not stripe_configured():
        return False
    if not bool(getattr(club, "stripe_online_payments_enabled", False)):
        return False
    acct = (getattr(club, "stripe_connect_account_id", None) or "").strip()
    if not acct:
        return False
    return bool(getattr(club, "stripe_charges_enabled", False))


def sync_club_stripe_status(club: Club, *, db: Session | None = None) -> dict[str, Any]:
    """Pull charges/payouts flags from Stripe and persist on club."""
    acct_id = (club.stripe_connect_account_id or "").strip()
    out = {
        "account_id": acct_id or None,
        "charges_enabled": bool(club.stripe_charges_enabled),
        "payouts_enabled": bool(club.stripe_payouts_enabled),
        "online_payments_enabled": bool(club.stripe_online_payments_enabled),
    }
    if not acct_id or not stripe_configured():
        return out

    stripe = _stripe()
    try:
        acct = stripe.Account.retrieve(acct_id)
    except Exception as exc:
        logger.warning("Stripe account retrieve for club %s: %s", club.id, exc)
        return out

    charges = bool(_stripe_field(acct, "charges_enabled"))
    payouts = bool(_stripe_field(acct, "payouts_enabled"))
    if not charges:
        caps = _stripe_field(acct, "capabilities")
        card_cap = _stripe_field(caps, "card_payments") if caps is not None else None
        cap_status = (_stripe_field(card_cap, "status") or "").strip()
        if cap_status == "active":
            charges = True
    club.stripe_charges_enabled = charges
    club.stripe_payouts_enabled = payouts
    if charges and payouts and club.stripe_online_payments_enabled is False:
        club.stripe_online_payments_enabled = True
    if db is not None:
        db.commit()
        db.refresh(club)

    return {
        "account_id": acct_id,
        "charges_enabled": charges,
        "payouts_enabled": payouts,
        "online_payments_enabled": bool(club.stripe_online_payments_enabled),
        "details_submitted": bool(_stripe_field(acct, "details_submitted")),
    }


def _stripe_connect_account_metadata(club: Club) -> dict[str, str]:
    return {"club_id": str(club.id), "club_name": (club.name or "")[:200]}


def _create_stripe_connect_account_id(*, country: str, email: str | None, metadata: dict[str, str]) -> str:
    """Stripe Connect: Accounts v2 (stripe>=17). Legacy v1 create is rejected on new platforms."""
    from stripe import StripeClient

    # Express: platform pays Stripe fees (application); chargeback losses stay with Stripe (stripe).
    params: dict[str, object] = {
        "dashboard": "express",
        "identity": {"country": country.lower()},
        "defaults": {
            "currency": "eur",
            "responsibilities": {
                "fees_collector": "application",
                "losses_collector": "stripe",
            },
        },
        "configuration": {
            "merchant": {
                "capabilities": {"card_payments": {"requested": True}},
            },
        },
        "metadata": metadata,
        "include": ["configuration.merchant", "identity", "requirements", "defaults"],
    }
    if email:
        params["contact_email"] = email

    client = StripeClient(settings.stripe_secret_key.strip())
    try:
        account = client.v2.core.accounts.create(params)
    except Exception as exc:
        raise _http_exception_from_stripe(exc) from exc

    acct_id = (getattr(account, "id", None) or "").strip()
    if not acct_id and isinstance(account, dict):
        acct_id = (account.get("id") or "").strip()
    if not acct_id:
        raise HTTPException(status_code=502, detail="Stripe върна акаунт без id.")
    return acct_id


def ensure_connect_account(db: Session, club: Club) -> str:
    existing = (club.stripe_connect_account_id or "").strip()
    if existing:
        return existing

    country = (settings.stripe_connect_country or "BG").strip().upper() or "BG"
    email = (club.contact_email or "").strip() or None
    metadata = _stripe_connect_account_metadata(club)
    try:
        acct_id = _create_stripe_connect_account_id(country=country, email=email, metadata=metadata)
    except HTTPException:
        raise
    except Exception as exc:
        raise _http_exception_from_stripe(exc) from exc
    club.stripe_connect_account_id = acct_id
    try:
        db.commit()
        db.refresh(club)
    except Exception as exc:
        db.rollback()
        logger.exception("DB error saving stripe_connect_account_id for club %s", club.id)
        raise HTTPException(
            status_code=500,
            detail="Базата данни не е обновена (липсва ли миграцията за Stripe?).",
        ) from exc
    return acct_id


def _abs_portal_url(path: str) -> str:
    p = (path or "").strip()
    if p.startswith("http://") or p.startswith("https://"):
        return p
    if not p.startswith("/"):
        p = "/" + p
    return f"{_public_portal_base()}{p}"


def create_account_onboarding_link(db: Session, club: Club, *, return_url: str, refresh_url: str) -> str:
    acct_id = ensure_connect_account(db, club)
    stripe = _stripe()
    link_type = "account_onboarding"
    try:
        acct = stripe.Account.retrieve(acct_id)
        if bool(_stripe_field(acct, "details_submitted")):
            link_type = "account_update"
    except Exception as exc:
        logger.warning("Stripe account retrieve for link type club %s: %s", club.id, exc)
    try:
        link = stripe.AccountLink.create(
            account=acct_id,
            refresh_url=_abs_portal_url(refresh_url),
            return_url=_abs_portal_url(return_url),
            type=link_type,
        )
    except Exception as exc:
        raise _http_exception_from_stripe(exc) from exc
    return str(link.url)


def _public_portal_base() -> str:
    base = (settings.parent_portal_public_url or settings.api_public_url or "").strip().rstrip("/")
    if not base:
        raise HTTPException(status_code=503, detail="Липсва PARENT_PORTAL_PUBLIC_URL за return URL.")
    return base


def _validate_month_key(month_key: str) -> str:
    value = (month_key or "").strip()
    if not MONTH_RE.match(value):
        raise HTTPException(status_code=422, detail="month_key трябва да е YYYY-MM")
    month = int(value[5:7])
    if month < 1 or month > 12:
        raise HTTPException(status_code=422, detail="Невалиден месец")
    return value


def _fee_amount_eur(club: Club) -> float:
    cfg = resolve_club_fee_settings(club)
    return float(cfg["fee_amount"])


def parent_fee_checkout_allowed(
    db: Session,
    athlete: Athlete,
    club: Club,
    month_key: str,
) -> tuple[float, None] | tuple[None, str]:
    if not club_monthly_fees_enabled(club):
        return None, "Клубът не събира месечни такси."
    if not club_stripe_ready(club):
        return None, "Клубът още не приема плащания с карта."
    if not month_in_athlete_history(athlete, month_key):
        return None, "Месецът е извън периода на състезателя в клуба."
    exempt, _ = athlete_fee_exempt_for_month(athlete, club, month_key)
    if exempt:
        return None, "Състезателят е освободен от такса за този месец."

    existing = (
        db.query(AthletePayment)
        .filter(AthletePayment.athlete_id == athlete.id, AthletePayment.month_key == month_key)
        .first()
    )
    if existing:
        return None, f"Таксата за {month_key} вече е платена."

    amount = _fee_amount_eur(club)
    if amount <= 0:
        return None, "Сумата на таксата не е зададена."
    return amount, None


def create_parent_fee_checkout_session(
    db: Session,
    athlete: Athlete,
    *,
    month_key: str,
    success_path: str,
    cancel_path: str,
) -> str:
    month_key = _validate_month_key(month_key)
    if not athlete.club_id:
        raise HTTPException(status_code=422, detail="Състезателят няма клуб.")
    club = db.query(Club).filter(Club.id == athlete.club_id).first()
    if not club:
        raise HTTPException(status_code=404, detail="Клубът не е намерен.")

    amount, err = parent_fee_checkout_allowed(db, athlete, club, month_key)
    if err:
        raise HTTPException(status_code=409, detail=err)

    sync_club_stripe_status(club, db=db)
    if not club_stripe_ready(club):
        raise HTTPException(status_code=409, detail="Клубът още не може да приема плащания (Stripe onboarding).")

    acct_id = (club.stripe_connect_account_id or "").strip()
    assert acct_id and amount is not None

    base = _public_portal_base()
    success_url = f"{base}{success_path}"
    cancel_url = f"{base}{cancel_path}"

    athlete_name = (athlete.athlete_name or "").strip() or f"Състезател #{athlete.id}"
    product_name = f"Месечна такса {month_key} - {athlete_name}"
    unit_amount = int(round(amount * 100))

    stripe = _stripe()
    session = stripe.checkout.Session.create(
        mode="payment",
        line_items=[
            {
                "price_data": {
                    "currency": "eur",
                    "unit_amount": unit_amount,
                    "product_data": {"name": product_name[:120]},
                },
                "quantity": 1,
            }
        ],
        success_url=success_url + ("&" if "?" in success_url else "?") + "fee_payment=success",
        cancel_url=cancel_url + ("&" if "?" in cancel_url else "?") + "fee_payment=cancelled",
        metadata={
            "athlete_id": str(athlete.id),
            "month_key": month_key,
            "club_id": str(club.id),
            "fee_amount_eur": str(amount),
        },
        stripe_account=acct_id,
    )
    return str(session.url)


def record_stripe_checkout_completed(
    db: Session,
    *,
    session_id: str,
    athlete_id: int,
    month_key: str,
    amount_eur: float,
) -> bool:
    """Create AthletePayment if missing. Returns True if a new row was created."""
    month_key = _validate_month_key(month_key)
    session_id = (session_id or "").strip()
    if not session_id:
        return False

    by_session = (
        db.query(AthletePayment)
        .filter(AthletePayment.stripe_checkout_session_id == session_id)
        .first()
    )
    if by_session:
        return False

    existing = (
        db.query(AthletePayment)
        .filter(AthletePayment.athlete_id == athlete_id, AthletePayment.month_key == month_key)
        .first()
    )
    if existing:
        if not existing.stripe_checkout_session_id:
            existing.stripe_checkout_session_id = session_id
            if not existing.note:
                existing.note = "Stripe"
            db.commit()
        return False

    athlete = db.query(Athlete).filter(Athlete.id == athlete_id).first()
    if not athlete:
        logger.warning("Stripe webhook: athlete %s not found", athlete_id)
        return False

    coach_id = int(athlete.coach_id or 0)
    if not coach_id:
        head = (
            db.query(User.id)
            .filter(User.club_id == athlete.club_id, User.role == UserRole.club_head_coach)
            .order_by(User.id.asc())
            .first()
        )
        coach_id = int(head[0]) if head else 1

    payment = AthletePayment(
        athlete_id=athlete_id,
        coach_id=coach_id,
        month_key=month_key,
        amount=float(amount_eur),
        paid_at=datetime.utcnow(),
        payment_source="stripe",
        stripe_checkout_session_id=session_id,
        note="Stripe",
    )
    db.add(payment)
    db.commit()
    queue_fee_paid(athlete_id, month_key, float(amount_eur))
    return True


def parse_checkout_session_completed(event: dict) -> Optional[tuple[str, int, str, float]]:
    obj = event.get("data", {}).get("object") or {}
    if obj.get("object") != "checkout.session":
        return None
    if obj.get("payment_status") != "paid" and obj.get("status") != "complete":
        return None

    meta = obj.get("metadata") or {}
    try:
        athlete_id = int(meta.get("athlete_id"))
        month_key = _validate_month_key(str(meta.get("month_key") or ""))
    except (TypeError, ValueError):
        return None

    amount_total = obj.get("amount_total")
    if amount_total is not None:
        amount_eur = float(amount_total) / 100.0
    else:
        try:
            amount_eur = float(meta.get("fee_amount_eur") or 0)
        except (TypeError, ValueError):
            amount_eur = 0.0

    session_id = str(obj.get("id") or "")
    if not session_id:
        return None
    return session_id, athlete_id, month_key, amount_eur