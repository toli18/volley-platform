import { useCallback, useEffect, useState } from "react";

import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { normalizeError } from "../../utils/normalizeError";
import { Button, Card } from "../ui";

export default function StripeConnectCard({ toast }) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadFailed(false);
      const res = await axiosInstance.get(API_PATHS.CLUB_STRIPE_CONNECT_STATUS);
      setStatus(res.data || {});
    } catch (err) {
      setLoadFailed(true);
      setStatus(null);
      toast?.error(normalizeError(err, "Неуспешно зареждане на Stripe статус."));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const startOnboarding = async (forceNew = false) => {
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.CLUB_STRIPE_CONNECT_ONBOARDING, null, {
        params: {
          return_path: "/coach/bvf-admin?tab=consent",
          refresh_path: "/coach/bvf-admin?tab=consent",
          force_new: forceNew,
        },
      });
      const url = res.data?.url;
      if (url) window.location.href = url;
      else toast?.error("Stripe не върна линк за onboarding.");
    } catch (err) {
      toast?.error(normalizeError(err, "Неуспешен Stripe onboarding."));
    } finally {
      setBusy(false);
    }
  };

  const toggleOnline = async (enabled) => {
    try {
      setBusy(true);
      const res = await axiosInstance.put(API_PATHS.CLUB_STRIPE_ONLINE_PAYMENTS, { enabled });
      setStatus(res.data || {});
      toast?.success(
        enabled
          ? "Онлайн плащанията са включени за родителския портал."
          : "Онлайн плащанията са изключени.",
      );
    } catch (err) {
      toast?.error(normalizeError(err, "Неуспешна промяна."));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <p className="uiMuted" style={{ margin: 0 }}>Зареждане Stripe…</p>;
  }

  const configured = Boolean(status?.configured);
  const charges = Boolean(status?.charges_enabled);
  const online = Boolean(status?.online_payments_enabled);

  return (
    <Card
      title="Онлайн такси (Stripe)"
      subtitle="Плащания с карта в EUR към банковата сметка на клуба. Volley Coach: 0% такса."
    >
      {loadFailed ? (
        <p className="uiMuted" style={{ marginTop: 0 }}>
          Неуспешно зареждане на Stripe статус. Натиснете „Обнови“ или проверете Railway deploy.
        </p>
      ) : !configured ? (
        <p className="uiMuted" style={{ marginTop: 0 }}>
          Липсва секретен ключ на сървъра. В Railway → Variables добавете{" "}
          <strong>STRIPE_SECRET_KEY</strong> (от Stripe → Developers → API keys → Secret key,
          sandbox <em>volley-platform</em>, започва с <code>sk_test_</code>), после redeploy.
        </p>
      ) : (
        <>
          <p className="uiMuted" style={{ marginTop: 0, fontSize: 14 }}>
            Статус:{" "}
            {charges ? (
              <span className="uiBadge uiBadge--success">Сметката приема плащания</span>
            ) : (
              <span className="uiBadge uiBadge--warning">Нужен onboarding</span>
            )}{" "}
            {online ? (
              <span className="uiBadge uiBadge--info">Включено за родители</span>
            ) : (
              <span className="uiBadge uiBadge--secondary">Изключено за родители</span>
            )}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            <Button type="button" variant="primary" disabled={busy} onClick={() => startOnboarding(false)}>
              {charges ? "Обнови данни в Stripe" : "Свържи банкова сметка"}
            </Button>
            {charges ? (
              online ? (
                <Button type="button" variant="secondary" disabled={busy} onClick={() => toggleOnline(false)}>
                  Спри онлайн плащания
                </Button>
              ) : (
                <Button type="button" variant="secondary" disabled={busy} onClick={() => toggleOnline(true)}>
                  Включи за родители
                </Button>
              )
            ) : null}
            <Button type="button" variant="ghost" disabled={busy} onClick={load}>
              Обнови
            </Button>
          </div>
          {status?.account_id ? (
            <p className="uiMuted" style={{ marginTop: 10, fontSize: 13, lineHeight: 1.45 }}>
              Завършете onboarding в един пас, без да натискате пак зеления бутон по средата.
              Ако сте на телефон за поддръжка и цикълите, натиснете „Продължаване“ и не затваряйте таба.
              {" "}
              <button
                type="button"
                className="uiLinkButton"
                style={{ fontSize: 13, padding: 0 }}
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Това изтрива връзката с текущия Stripe акаунт и създава нов. Ползвайте само ако onboarding е напълно блокиран.",
                    )
                  ) {
                    startOnboarding(true);
                  }
                }}
              >
                Започни с нов Stripe акаунт
              </button>
            </p>
          ) : null}
        </>
      )}
      {!configured ? (
        <div style={{ marginTop: 12 }}>
          <Button type="button" variant="ghost" disabled={busy} onClick={load}>
            Обнови
          </Button>
        </div>
      ) : null}
    </Card>
  );
}