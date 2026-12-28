import { useMemo, useState } from "react";

import { MATCH_ACTION_LABEL } from "../../utils/matchStatActions";
import { formatCameraOffset } from "../../utils/matchCamera";

const KIND_LABEL = {
  rally_start: "Начало на разиграване",
  rally_end: "Край на разиграване",
  action: "Действие",
};

const CORRECT_ACTIONS = [
  "serve_in",
  "ace",
  "error",
  "pass_3",
  "pass_2",
  "pass_1",
  "pass_error",
  "set_hash",
  "set_plus",
  "set_minus",
  "set_error",
  "kill",
  "attack_zero",
  "attack_error",
  "block",
  "block_touch",
  "block_error",
  "dig_plus",
  "dig_zero",
  "dig_minus",
  "opp_point",
  "opp_error",
  "indiv_error",
];

const NO_PLAYER = new Set(["opp_point", "our_point", "opp_error"]);

function playerLabel(row) {
  if (row.jersey_number != null && row.athlete_name) return `№ ${row.jersey_number} ${row.athlete_name}`;
  if (row.jersey_number != null) return `№ ${row.jersey_number}`;
  if (row.athlete_name) return row.athlete_name;
  return "играчът не е сигурен";
}

export default function MatchLiveProposalQueue({
  proposals = [],
  vision,
  roster = [],
  disabled = false,
  onConfirm,
  onCorrect,
  onReject,
}) {
  const [editingId, setEditingId] = useState(null);
  const [action, setAction] = useState("pass_2");
  const [athleteId, setAthleteId] = useState("");

  const rows = useMemo(() => proposals.filter((row) => row.status === "pending"), [proposals]);
  const detail = vision?.detail || "Разпознаването чака картина от телефона.";

  const startCorrect = (row) => {
    setEditingId(row.id);
    setAction(row.action || "pass_2");
    setAthleteId(row.athlete_id ? String(row.athlete_id) : "");
  };

  return (
    <div className="matchLiveProposalQueue">
      <div className="matchLiveProposalHead">
        <strong>Предложения от видеото</strong>
        <span>{rows.length ? `${rows.length} за преглед` : "няма чакащи"}</span>
      </div>
      <p className="matchLiveProposalHint">{detail}</p>
      {rows.length === 0 ? (
        <p className="matchLiveProposalEmpty">
          Ръчното отбелязване остава. Непотвърденото предложение не влиза в статистиката.
        </p>
      ) : (
        <ul className="matchLiveProposalList">
          {rows.map((row) => {
            const editing = editingId === row.id;
            const canConfirm = row.kind !== "action" || !row.needs_correction;
            return (
              <li key={row.id} className="matchLiveProposalCard">
                <div className="matchLiveProposalMeta">
                  <strong>{KIND_LABEL[row.kind] || "Предложение"}</strong>
                  <span>
                    {formatCameraOffset(row.video_offset_sec)} · {row.confidence}%
                  </span>
                </div>
                <p>
                  {row.action ? MATCH_ACTION_LABEL[row.action] || row.action : row.note || "Действието не е сигурно"}
                  {row.kind === "action" || row.jersey_number != null ? ` · ${playerLabel(row)}` : ""}
                </p>
                {row.note && row.action ? <p className="matchLiveProposalNote">{row.note}</p> : null}
                {editing ? (
                  <div className="matchLiveProposalEdit">
                    <label>
                      Действие
                      <select value={action} onChange={(event) => setAction(event.target.value)}>
                        {CORRECT_ACTIONS.map((item) => (
                          <option key={item} value={item}>
                            {MATCH_ACTION_LABEL[item] || item}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Играч
                      <select value={athleteId} onChange={(event) => setAthleteId(event.target.value)}>
                        <option value="">без играч</option>
                        {roster.map((player) => (
                          <option key={player.athlete_id} value={player.athlete_id}>
                            № {player.jersey_number} {player.athlete_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={disabled || (!NO_PLAYER.has(action) && !athleteId)}
                      onClick={() =>
                        onCorrect(row.id, {
                          action,
                          athlete_id: athleteId ? Number(athleteId) : null,
                        }).then(() => setEditingId(null))
                      }
                    >
                      Запиши корекцията
                    </button>
                  </div>
                ) : (
                  <div className="matchLiveProposalActions">
                    {canConfirm ? (
                      <button type="button" disabled={disabled} onClick={() => onConfirm(row.id)}>
                        Потвърди
                      </button>
                    ) : null}
                    <button type="button" disabled={disabled} onClick={() => startCorrect(row)}>
                      Коригирай
                    </button>
                    <button type="button" disabled={disabled} onClick={() => onReject(row.id)}>
                      Отхвърли
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
