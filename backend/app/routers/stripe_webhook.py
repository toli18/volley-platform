"""Stripe webhooks (platform account, Connect direct charges)."""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Request
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.services.stripe_fees import parse_checkout_session_completed, record_stripe_checkout_completed, stripe_configured
from app.settings import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["Stripe"])


@router.get("/stripe/webhook")
async def stripe_webhook_probe():
    """Browser GET returns 404-like confusion; Stripe only POSTs here."""
    return {
        "ok": True,
        "message": "Webhook endpoint is active. Stripe sends POST requests with a signed body.",
    }


@router.post("/stripe/webhook")
async def stripe_webhook(request: Request):
    if not stripe_configured():
        raise HTTPException(status_code=503, detail="Stripe not configured")

    payload = await request.body()
    sig_header = request.headers.get("stripe-signature") or ""
    secret = (settings.stripe_webhook_secret or "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="STRIPE_WEBHOOK_SECRET not configured")

    import stripe

    stripe.api_key = settings.stripe_secret_key.strip()
    try:
        event = stripe.Webhook.construct_event(payload, sig_header, secret)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid payload") from exc
    except stripe.error.SignatureVerificationError as exc:
        raise HTTPException(status_code=400, detail="Invalid signature") from exc

    etype = str(event.get("type") or "")
    if etype == "checkout.session.completed":
        parsed = parse_checkout_session_completed(event)
        if parsed:
            session_id, athlete_id, month_key, amount_eur = parsed
            db: Session = SessionLocal()
            try:
                created = record_stripe_checkout_completed(
                    db,
                    session_id=session_id,
                    athlete_id=athlete_id,
                    month_key=month_key,
                    amount_eur=amount_eur,
                )
                if created:
                    logger.info(
                        "Stripe fee recorded athlete=%s month=%s session=%s",
                        athlete_id,
                        month_key,
                        session_id,
                    )
            finally:
                db.close()

    elif etype == "account.updated":
        obj = event.get("data", {}).get("object") or {}
        acct_id = str(obj.get("id") or "")
        if acct_id:
            from app.models import Club
            from app.services.stripe_fees import sync_club_stripe_status

            db = SessionLocal()
            try:
                club = db.query(Club).filter(Club.stripe_connect_account_id == acct_id).first()
                if club:
                    sync_club_stripe_status(club, db=db)
            finally:
                db.close()

    return {"received": True}