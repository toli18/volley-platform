"""Head coach: Stripe Connect onboarding for club fee payouts."""

from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies.roles import require_role
from app.models import Club, User, UserRole
from app.routers.bvf_admin import _club_for_user, _ensure_head_with_club
from app.services.stripe_fees import (
    create_account_onboarding_link,
    stripe_configured,
    sync_club_stripe_status,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/club-head", tags=["Club Head — Stripe"])


class StripeConnectStatusOut(BaseModel):
    configured: bool = False
    account_id: Optional[str] = None
    charges_enabled: bool = False
    payouts_enabled: bool = False
    online_payments_enabled: bool = False
    details_submitted: bool = False


class StripeOnboardingLinkOut(BaseModel):
    url: str


class StripeOnlinePaymentsToggle(BaseModel):
    enabled: bool


@router.get("/stripe-connect/status", response_model=StripeConnectStatusOut)
def stripe_connect_status(
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(UserRole.club_head_coach, UserRole.platform_admin)),
):
    try:
        _ensure_head_with_club(current_user)
        club = _club_for_user(db, current_user, club_id)
        if not stripe_configured():
            return StripeConnectStatusOut(configured=False)
        synced = sync_club_stripe_status(club, db=db)
        return StripeConnectStatusOut(
            configured=True,
            account_id=synced.get("account_id"),
            charges_enabled=bool(synced.get("charges_enabled")),
            payouts_enabled=bool(synced.get("payouts_enabled")),
            online_payments_enabled=bool(synced.get("online_payments_enabled")),
            details_submitted=bool(synced.get("details_submitted")),
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("stripe_connect_status failed for user %s", getattr(current_user, "id", None))
        raise HTTPException(status_code=500, detail=f"Неуспешен Stripe статус: {exc}") from exc


@router.post("/stripe-connect/onboarding-link", response_model=StripeOnboardingLinkOut)
def stripe_connect_onboarding_link(
    return_path: str = Query("/coach/bvf-admin", description="SPA path after Stripe onboarding"),
    refresh_path: str = Query("/coach/bvf-admin", description="SPA path if link expires"),
    force_new: bool = Query(False, description="Discard saved connect account and create a new one"),
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(UserRole.club_head_coach, UserRole.platform_admin)),
):
    _ensure_head_with_club(current_user)
    club = _club_for_user(db, current_user, club_id)
    if not stripe_configured():
        raise HTTPException(status_code=503, detail="STRIPE_SECRET_KEY не е зададен на сървъра.")
    if force_new:
        club.stripe_connect_account_id = None
        club.stripe_charges_enabled = False
        club.stripe_payouts_enabled = False
        db.commit()
        db.refresh(club)

    def _norm(path: str) -> str:
        p = (path or "").strip()
        if not p.startswith("/"):
            p = "/" + p
        return p

    url = create_account_onboarding_link(
        db,
        club,
        return_url=_norm(return_path),
        refresh_url=_norm(refresh_path),
    )
    return StripeOnboardingLinkOut(url=url)


@router.put("/stripe-connect/online-payments", response_model=StripeConnectStatusOut)
def stripe_toggle_online_payments(
    payload: StripeOnlinePaymentsToggle,
    club_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(UserRole.club_head_coach, UserRole.platform_admin)),
):
    _ensure_head_with_club(current_user)
    club: Club = _club_for_user(db, current_user, club_id)
    if payload.enabled:
        synced = sync_club_stripe_status(club, db=db)
        if not synced.get("charges_enabled"):
            raise HTTPException(
                status_code=409,
                detail="Първо завършете Stripe onboarding (банкова сметка и верификация).",
            )
        club.stripe_online_payments_enabled = True
    else:
        club.stripe_online_payments_enabled = False
    db.commit()
    db.refresh(club)
    synced = sync_club_stripe_status(club, db=db)
    return StripeConnectStatusOut(
        configured=stripe_configured(),
        account_id=synced.get("account_id"),
        charges_enabled=bool(synced.get("charges_enabled")),
        payouts_enabled=bool(synced.get("payouts_enabled")),
        online_payments_enabled=bool(synced.get("online_payments_enabled")),
        details_submitted=bool(synced.get("details_submitted")),
    )