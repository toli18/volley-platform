import { useMemo, useState } from "react";

import { positionShort, shortPlayerName } from "../../utils/matchPositions";
import { formatLiveSelectedName } from "../../utils/liveBoardHandoff";
import {
  MATCH_ACTION_LABEL,
  MATCH_TEAM_STAT_ACTIONS,
} from "../../utils/matchStatActions";

function findCourtRole(court = [], ...roles) {
  const want = new Set(roles.map((r) => String(r).toUpperCase()));
  return (court || []).find((p) => want.has(String(p?.role || "").toUpperCase())) || null;
}

function DoubleSubDrawer({ open, onClose, court = [], bench = [], busy, onConfirm }) {
  const [setterInId, setSetterInId] = useState("");
  const [oppositeInId, setOppositeInId] = useState("");

  const starterSetter = findCourtRole(court, "A");
  const starterOpposite = findCourtRole(court, "O");

  const setterBench = useMemo(() => {
    const rows = [...(bench || [])];
    rows.sort((a, b) => {
      const aS = String(a.position || "").toUpperCase() === "S" ? 0 : 1;
      const bS = String(b.position || "").toUpperCase() === "S" ? 0 : 1;
      if (aS !== bS) return aS - bS;
      return (a.jersey_number || 0) - (b.jersey_number || 0);
    });
    return rows;
  }, [bench]);

  const oppositeBench = useMemo(() => {
    const rows = [...(bench || [])];
    rows.sort((a, b) => {
      const aO = String(a.position || "").toUpperCase() === "OPP" ? 0 : 1;
      const bO = String(b.position || "").toUpperCase() === "OPP" ? 0 : 1;
      if (aO !== bO) return aO - bO;
      return (a.jersey_number || 0) - (b.jersey_number || 0);
    });
    return rows;
  }, [bench]);

  if (!open) return null;

  const canConfirm =
    starterSetter &&
    starterOpposite &&
    setterInId &&
    oppositeInId &&
    Number(setterInId) !== Number(oppositeInId);

  return (
    <div className="matchLiveSubOverlay" role="dialog" aria-modal="true" aria-label="Двойна смяна">
      <button type="button" className="matchLiveSubBackdrop" aria-label="Затвори" onClick={onClose} />
      <div className="matchLiveSubDrawer">
        <div className="matchLiveSubHead">
          <strong>Двойна смяна</strong>
          <button type="button" className="matchLiveStatsClose" onClick={onClose}>
            ✕
          </button>
        </div>
        {starterSetter && starterOpposite ? (
          <p className="matchLiveSubHint">
            Двойна смяна: смяна на{" "}
            <strong>
              #{starterSetter.jersey_number} {shortPlayerName(starterSetter.athlete_name)} (Р)
            </strong>{" "}
            и{" "}
            <strong>
              #{starterOpposite.jersey_number} {shortPlayerName(starterOpposite.athlete_name)} (Д)
            </strong>
            . Новият Р влиза на мястото на Д, новият Д на мястото на Р.
          </p>
        ) : (
          <p className="matchLiveSubEmpty">На корта няма ясни Р и Д (схема 5-1).</p>
        )}

        <div className="matchLiveSubSection">
          <label className="matchLiveSubLabel" htmlFor="double-sub-setter">
            Нов разпределител (резерва)
          </label>
          <select
            id="double-sub-setter"
            className="matchLiveDoubleSelect"
            value={setterInId}
            disabled={busy || !starterSetter}
            onChange={(e) => setSetterInId(e.target.value)}
          >
            <option value="">Избери…</option>
            {setterBench.map((p) => (
              <option key={`ds-s-${p.athlete_id}`} value={p.athlete_id}>
                #{p.jersey_number} {shortPlayerName(p.athlete_name)} · {positionShort(p.position)}
              </option>
            ))}
          </select>
        </div>

        <div className="matchLiveSubSection">
          <label className="matchLiveSubLabel" htmlFor="double-sub-opp">
            Нов диагонал (резерва)
          </label>
          <select
            id="double-sub-opp"
            className="matchLiveDoubleSelect"
            value={oppositeInId}
            disabled={busy || !starterOpposite}
            onChange={(e) => setOppositeInId(e.target.value)}
          >
            <option value="">Избери…</option>
            {oppositeBench.map((p) => (
              <option key={`ds-o-${p.athlete_id}`} value={p.athlete_id}>
                #{p.jersey_number} {shortPlayerName(p.athlete_name)} · {positionShort(p.position)}
              </option>
            ))}
          </select>
        </div>

        <div className="matchLiveSubActions">
          <button type="button" className="matchLiveUndo" disabled={busy} onClick={onClose}>
            Отказ
          </button>
          <button
            type="button"
            className="matchLiveNext"
            disabled={busy || !canConfirm}
            onClick={() => onConfirm?.(Number(setterInId), Number(oppositeInId))}
          >
            Потвърди двойна смяна
          </button>
        </div>
      </div>
    </div>
  );
}

function SubDrawer({ open, onClose, selected, bench = [], liberoId = null, busy, onConfirm }) {
  const [inId, setInId] = useState(null);

  const selectedIsLibero =
    Boolean(selected) &&
    (String(selected.position || "").toUpperCase() === "L" ||
      String(selected.role || "").toUpperCase() === "L" ||
      (liberoId && Number(selected.athlete_id) === Number(liberoId)));
  const outId = selected && !selectedIsLibero ? Number(selected.athlete_id) : null;

  if (!open) return null;

  return (
    <div className="matchLiveSubOverlay" role="dialog" aria-modal="true" aria-label="Смяна">
      <button type="button" className="matchLiveSubBackdrop" aria-label="Затвори" onClick={onClose} />
      <div className="matchLiveSubDrawer">
        <div className="matchLiveSubHead">
          <strong>Смяна</strong>
          <button type="button" className="matchLiveStatsClose" onClick={onClose}>
            ✕
          </button>
        </div>
        <p className="matchLiveSubHint">
          Само полеви играч ↔ резерва. Либеро ↔ център е автоматично и не се брои за смяна.
        </p>

        <div className="matchLiveSubSection">
          <div className="matchLiveSubLabel">Излиза</div>
          {outId ? (
            <div className="matchLiveSubChip is-active" aria-current="true">
              #{selected.jersey_number} {shortPlayerName(selected.athlete_name)} ·{" "}
              {positionShort(selected.position)}
            </div>
          ) : selectedIsLibero ? (
            <p className="matchLiveSubEmpty">
              Избран е либерото — затвори и избери полеви играч от корта (не либеро).
            </p>
          ) : (
            <p className="matchLiveSubEmpty">Първо избери полеви състезател от корта.</p>
          )}
        </div>

        <div className="matchLiveSubSection">
          <div className="matchLiveSubLabel">Влиза (резерва)</div>
          {bench.length === 0 ? (
            <p className="matchLiveSubEmpty">Няма свободни от резервата.</p>
          ) : (
            bench.map((p) => (
              <button
                key={`in-${p.athlete_id}`}
                type="button"
                className={`matchLiveSubChip${Number(inId) === Number(p.athlete_id) ? " is-active" : ""}`}
                disabled={busy || !outId}
                onClick={() => setInId(p.athlete_id)}
              >
                #{p.jersey_number} {shortPlayerName(p.athlete_name)} · {positionShort(p.position)}
              </button>
            ))
          )}
        </div>

        <div className="matchLiveSubActions">
          <button type="button" className="matchLiveUndo" disabled={busy} onClick={onClose}>
            Отказ
          </button>
          <button
            type="button"
            className="matchLiveNext"
            disabled={busy || !outId || !inId}
            onClick={() => onConfirm?.(Number(outId), Number(inId))}
          >
            Потвърди смяна
          </button>
        </div>
      </div>
    </div>
  );
}

/** Корт в центъра, бутони за статистика отляво и отдясно (горе → долу). */
export default function MatchLiveSideStats({
  selected = null,
  disabled = false,
  phase = "base",
  onStat,
  onOpenBoard = null,
  onSub = null,
  onDoubleSub = null,
  onCloseDoubleSub = null,
  doubleSub = null,
  court = [],
  bench = [],
  liberoId = null,
  busy = false,
  events = [],
  analyticsRight = null,
  subSignal = 0,
  doubleSignal = 0,
  children,
}) {
  const [subOpen, setSubOpen] = useState(false);
  const [doubleOpen, setDoubleOpen] = useState(false);
  const [seenSubSignal, setSeenSubSignal] = useState(0);
  const [seenDoubleSignal, setSeenDoubleSignal] = useState(0);
  const doubleActive = Boolean(doubleSub?.active);
  void phase;

  if (subSignal && subSignal !== seenSubSignal) {
    setSeenSubSignal(subSignal);
    setSubOpen(true);
  }
  if (doubleSignal && doubleSignal !== seenDoubleSignal) {
    setSeenDoubleSignal(doubleSignal);
    if (!doubleActive) setDoubleOpen(true);
  }

  const subBtn = onSub ? (
    <button
      type="button"
      className="matchLiveStatBtn matchLiveSideBtn matchLiveStatBtn--sub"
      disabled={disabled}
      onClick={() => setSubOpen(true)}
      title="Смяна полеви ↔ резерва (не либеро)"
    >
      Смяна
    </button>
  ) : null;

  const doubleSubBtn =
    onDoubleSub || onCloseDoubleSub ? (
      <button
        type="button"
        className={`matchLiveStatBtn matchLiveSideBtn matchLiveStatBtn--doubleSub${doubleActive ? " is-active" : ""}`}
        disabled={disabled || busy || (doubleActive ? !onCloseDoubleSub : !onDoubleSub)}
        onClick={() => {
          if (doubleActive) {
            onCloseDoubleSub?.();
            return;
          }
          setDoubleOpen(true);
        }}
        title={
          doubleActive
            ? "Връща титулярните Р и Д на местата на заместниците"
            : "Двойна смяна Р ↔ Д (5-1)"
        }
      >
        {doubleActive ? "Затвори дв." : "Дв.смяна"}
      </button>
    ) : null;

  const boardBtn = onOpenBoard ? (
    <button
      type="button"
      className="matchLiveStatBtn matchLiveSideBtn matchLiveStatBtn--board"
      onClick={onOpenBoard}
      title="Тактическа дъска"
    >
      Дъска
    </button>
  ) : null;

  return (
    <div className={`matchLiveCourtRow matchLiveCourtRow--sides${analyticsRight ? " matchLiveCourtRow--analytics" : ""}`}>
      <div className="matchLiveSideCol matchLiveSideCol--left" role="group" aria-label="Отборни действия">
        {MATCH_TEAM_STAT_ACTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`matchLiveStatBtn matchLiveSideBtn matchLiveStatBtn--${item.tone || "neutral"}`}
            disabled={disabled}
            onClick={() => onStat?.(item.action)}
            title={MATCH_ACTION_LABEL[item.action] || item.label}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="matchLiveCourtMain">
        <div className={`matchLiveSelected matchLiveSideSelected${selected ? " is-picked" : ""}`}>
          {selected ? (
            <>
              <span className="matchLiveSelectedMark">Избран</span>
              <span className="matchLiveSelectedName">{formatLiveSelectedName(selected)}</span>
              {selected.role || selected.position ? (
                <span className="matchLiveSelectedRole">
                  {positionShort(selected.position || selected.role)}
                  {selected.zone != null ? ` · з.${selected.zone}` : ""}
                </span>
              ) : null}
            </>
          ) : (
            <span>{disabled ? "Въвеждането е спряно" : "Натисни състезател за действие"}</span>
          )}
        </div>
        {children}
        <div className="matchLiveEvents matchLiveEvents--compact matchLiveSideEvents">
          {(events || []).slice(0, 4).map((ev) => {
            const isSub = ev.action === "substitution";
            const nameBit = isSub
              ? `${shortPlayerName(ev.athlete_name) || "—"} → ${shortPlayerName(ev.related_athlete_name) || "—"}`
              : ev.athlete_name
                ? shortPlayerName(ev.athlete_name)
                : "—";
            return (
              <div key={ev.id} className="matchLiveEventRow">
                <span>R{ev.rotation}</span>
                <span>{nameBit}</span>
                <span>{MATCH_ACTION_LABEL[ev.action] || ev.action}</span>
                <span>
                  {ev.our_score}:{ev.opp_score}
                </span>
                {ev.video_offset_sec != null ? (
                  <span>
                    {Math.floor(Number(ev.video_offset_sec) / 60)}:
                    {String(Math.floor(Number(ev.video_offset_sec) % 60)).padStart(2, "0")}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <div className="matchLiveSideCol matchLiveSideCol--right" role="group" aria-label="Смени и дъска">
        {subBtn}
        {doubleSubBtn}
        {boardBtn}
        {analyticsRight}
      </div>
      {onSub ? (
        <SubDrawer
          key={subOpen ? "open" : "closed"}
          open={subOpen}
          onClose={() => setSubOpen(false)}
          selected={selected}
          bench={bench}
          liberoId={liberoId}
          busy={busy}
          onConfirm={(outId, inId) => {
            setSubOpen(false);
            onSub(outId, inId);
          }}
        />
      ) : null}
      {onDoubleSub ? (
        <DoubleSubDrawer
          key={doubleOpen ? "open" : "closed"}
          open={doubleOpen}
          onClose={() => setDoubleOpen(false)}
          court={court}
          bench={bench}
          busy={busy}
          onConfirm={(setterInId, oppositeInId) => {
            setDoubleOpen(false);
            onDoubleSub(setterInId, oppositeInId);
          }}
        />
      ) : null}
    </div>
  );
}
