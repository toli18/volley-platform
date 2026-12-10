import { useEffect, useMemo, useState } from "react";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";

function pickLabel(row) {
  if (!row || typeof row !== "object") return "";
  return (
    row.name ||
    row.title ||
    row.label ||
    row.fullName ||
    row.shortName ||
    String(row.id ?? "")
  );
}

function pickId(row) {
  if (row == null) return "";
  if (typeof row !== "object") return String(row);
  return row.id ?? row.ageGroupId ?? row.regionId ?? row.championshipId ?? "";
}

function flattenStandings(standings, championship) {
  if (Array.isArray(standings)) return standings;
  if (standings && typeof standings === "object") {
    if (Array.isArray(standings.rows)) return standings.rows;
    if (Array.isArray(standings.teams)) return standings.teams;
  }
  if (championship && typeof championship === "object") {
    const stages = championship.stages || championship.groups || [];
    if (Array.isArray(stages) && stages.length) {
      const rows = [];
      for (const stage of stages) {
        const table = stage?.standings || stage?.table || stage?.ranking || [];
        if (Array.isArray(table)) {
          for (const r of table) rows.push({ ...r, _stage: pickLabel(stage) });
        }
      }
      if (rows.length) return rows;
    }
  }
  return [];
}

function standingCells(row) {
  const team =
    row.teamName ||
    row.team ||
    row.clubName ||
    row.club ||
    row.name ||
    pickLabel(row);
  const played = row.played ?? row.games ?? row.matches ?? row.p ?? "-";
  const wins = row.wins ?? row.w ?? "-";
  const losses = row.losses ?? row.l ?? "-";
  const points = row.points ?? row.pts ?? row.score ?? "-";
  const sets = row.setsRatio || row.setRatio || row.sets || null;
  return { team, played, wins, losses, points, sets, stage: row._stage };
}

export default function RisStandingsSection() {
  const [ageGroupId, setAgeGroupId] = useState("");
  const [regionId, setRegionId] = useState("");
  const [championshipId, setChampionshipId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        setLoading(true);
        setError("");
        const params = {};
        if (ageGroupId) params.age_group_id = Number(ageGroupId);
        if (regionId) params.region_id = Number(regionId);
        if (championshipId) params.championship_id = Number(championshipId);
        const res = await axiosInstance.get(API_PATHS.PUBLIC_RIS_STANDINGS, { params });
        if (!cancelled) setData(res.data || null);
      } catch {
        if (!cancelled) {
          setError("Класиранията от RIS временно не са достъпни.");
          setData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [ageGroupId, regionId, championshipId]);

  const ageGroups = Array.isArray(data?.age_groups) ? data.age_groups : [];
  const regions = Array.isArray(data?.regions) ? data.regions : [];
  const championships = Array.isArray(data?.championships) ? data.championships : [];
  const rows = useMemo(
    () => flattenStandings(data?.standings, data?.championship),
    [data]
  );
  const nextGames = useMemo(() => {
    const nd = data?.next_day;
    if (!nd) return [];
    if (Array.isArray(nd.games)) return nd.games;
    if (Array.isArray(nd)) return nd;
    return [];
  }, [data]);

  return (
    <section className="landingSection landingRis">
      <div className="landingSectionHead">
        <h2 className="landingSectionTitle">Класирания и резултати (RIS БФВ)</h2>
        <p className="landingSectionSub">
          Живи данни от състезателния календар на Българската федерация по волейбол.
        </p>
      </div>

      <div className="landingRisFilters">
        <label className="landingFilter">
          <span>Възраст</span>
          <select
            className="uiInput"
            value={ageGroupId}
            onChange={(e) => {
              setAgeGroupId(e.target.value);
              setChampionshipId("");
            }}
          >
            <option value="">Всички</option>
            {ageGroups.map((g) => {
              const id = pickId(g);
              return (
                <option key={String(id)} value={String(id)}>
                  {pickLabel(g)}
                </option>
              );
            })}
          </select>
        </label>
        <label className="landingFilter">
          <span>Регион</span>
          <select
            className="uiInput"
            value={regionId}
            onChange={(e) => setRegionId(e.target.value)}
          >
            <option value="">Всички</option>
            {regions.map((g) => {
              const id = pickId(g);
              return (
                <option key={String(id)} value={String(id)}>
                  {pickLabel(g)}
                </option>
              );
            })}
          </select>
        </label>
        <label className="landingFilter">
          <span>Първенство</span>
          <select
            className="uiInput"
            value={championshipId}
            onChange={(e) => setChampionshipId(e.target.value)}
          >
            <option value="">Изберете първенство</option>
            {championships.map((g) => {
              const id = pickId(g);
              return (
                <option key={String(id)} value={String(id)}>
                  {pickLabel(g)}
                </option>
              );
            })}
          </select>
        </label>
      </div>

      {loading ? <p className="landingMuted">Зареждане...</p> : null}
      {error ? <p className="uiErrorText">{error}</p> : null}

      {!loading && !error && championshipId && rows.length === 0 ? (
        <p className="landingMuted">Няма класиране за избраното първенство.</p>
      ) : null}

      {rows.length > 0 ? (
        <div className="landingRisTableWrap">
          <table className="landingRisTable">
            <thead>
              <tr>
                <th>#</th>
                <th>Отбор</th>
                <th>М</th>
                <th>П</th>
                <th>З</th>
                <th>Т</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const c = standingCells(row);
                return (
                  <tr key={`${c.team}-${idx}`}>
                    <td>{row.rank ?? row.position ?? idx + 1}</td>
                    <td>
                      {c.team}
                      {c.stage ? <span className="landingRisStage">{c.stage}</span> : null}
                    </td>
                    <td>{c.played}</td>
                    <td>{c.wins}</td>
                    <td>{c.losses}</td>
                    <td>{c.points}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {!championshipId && !loading && !error ? (
        <p className="landingMuted">Изберете първенство, за да видите класирането.</p>
      ) : null}

      {nextGames.length > 0 ? (
        <div className="landingRisNext">
          <h3 className="landingRisNextTitle">Предстоящи мачове</h3>
          <ul className="landingRisNextList">
            {nextGames.slice(0, 8).map((g, idx) => {
              const home =
                g.homeTeamName || g.homeTeam || g.home || g.teamA || g.hostName || "Домакин";
              const away =
                g.awayTeamName || g.awayTeam || g.away || g.teamB || g.guestName || "Гост";
              const when = g.begTime || g.startTime || g.date || g.day || "";
              return (
                <li key={String(g.id ?? idx)}>
                  <span className="landingRisNextMatch">
                    {typeof home === "object" ? pickLabel(home) : home}
                    {" vs "}
                    {typeof away === "object" ? pickLabel(away) : away}
                  </span>
                  {when ? <span className="landingRisNextWhen">{String(when)}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
