import { eventCaption, eventTone } from "../../utils/liveMatchAnalytics";

export default function LiveTimeoutPanel({ analytics, onClose = null }) {
  const rotations = analytics?.rotations || [];
  const recent = analytics?.recent || [];

  return (
    <aside className="liveTimeoutPanel" aria-label="Таймаут">
      <div className="liveTimeoutPanelHead">
        <strong>Таймаут</strong>
        {onClose ? (
          <button type="button" className="liveTimeoutPanelClose" onClick={onClose}>
            Затвори
          </button>
        ) : null}
      </div>

      <div className="liveTimeoutRotations" aria-label="Side-out по ротации">
        {rotations.map((row) => (
          <div
            key={row.rotation}
            className={`liveTimeoutRot${row.current ? " is-current" : ""}`}
          >
            <span>R{row.rotation}</span>
            <span className="liveTimeoutBar" aria-hidden>
              <span style={{ width: `${row.pct || 0}%` }} />
            </span>
            <span>{row.total ? `${row.won}/${row.total}` : "—"}</span>
          </div>
        ))}
      </div>

      <p className="liveTimeoutNote">
        <strong>За таймаута</strong>
        {analytics?.timeoutNote || "Все още няма точки за бележка към таймаута."}
      </p>

      <div className="liveTimeoutRecent">
        <strong>Последни действия</strong>
        {recent.length ? (
          <ul>
            {recent.map((ev) => (
              <li key={ev.id}>
                <span className={`liveTimeoutDot liveTimeoutDot--${eventTone(ev.action)}`} aria-hidden />
                <span>{eventCaption(ev)}</span>
                <span>
                  {ev.our_score}:{ev.opp_score}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>Няма записани действия в гейма.</p>
        )}
      </div>
    </aside>
  );
}
