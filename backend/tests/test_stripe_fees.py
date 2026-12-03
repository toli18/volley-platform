from app.services.stripe_fees import parse_checkout_session_completed


def test_parse_checkout_session_completed_metadata():
    event = {
        "data": {
            "object": {
                "object": "checkout.session",
                "id": "cs_test_abc",
                "payment_status": "paid",
                "amount_total": 1500,
                "metadata": {
                    "athlete_id": "42",
                    "month_key": "2026-12",
                    "fee_amount_eur": "15",
                },
            }
        }
    }
    parsed = parse_checkout_session_completed(event)
    assert parsed == ("cs_test_abc", 42, "2026-12", 15.0)