import { useEffect, useMemo, useState } from "react";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";

function pickLabel(row) {
  if (!row || typeof row !== "object") return "";
  return (
    row.displayName ||
    row.label ||
    row.name ||
    row.title ||
    row.shortName ||
    row.fullName ||
    String(row.id ?? "")
  );
}

function pickId(row) {
  if (row == null) return "";
  if (typeof row !== "object") return String(row);
  return row.id ?? row.ageGroupId ?? row.regionId ?? row.championshipId ?? "";
}

function teamName(team) {
  if (!team) return "-";
  if (typeof team === "string") return team;
  if (typeof team !== "object") return String(team);
  return (team.displayName || team.name || "-").trim() || "-";
}

function championshipMatchesRegion(champ, regionId) {
  if (!regionId) return true;
  const regions = Array.isArray(champ?.regions) ? champ.regions : [];
  if (!regions.length) return true; // национални / без регион
  return regions.some((r) => String(pickId(r)) === String(regionId));
}

export default function RisStandingsSection() {
  const [ageGroupId, setAgeGroupId] = useState("");
  const [regionId, setRegionId] = useState("");
  const [championshipId, setChampionshipId] = useState("");
  const [activeCompId, setActiveCompId] = useState("");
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
        if (cancelled) return;
        const payload = res.data || null;
        setData(payload);
        const comps = Array.isArray(payload?.championship?.competitions)
          ? payload.championship.competitions
          : [];
        if (comps.length) {
          setActiveCompId((prev) => {
            if (prev && comps.some((c) => String(c.id) === String(prev))) return prev;
            return String(comps[0].id);
          });
        } else {
          setActiveCompId("");
        }
      } catch {
        if (!cancelled) {
          setError("Класиранията временно не са достъпни.");
          setData(null);
          setActiveCompId("");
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
  const championships = useMemo(() => {
    const rows = Array.isArray(data?.championships) ? data.championships : [];
    return rows.filter((c) => championshipMatchesRegion(c, regionId));
  }, [data, regionId]);

  const championship = data?.championship || null;
  const competitions = useMemo(
    () => (Array.isArray(championship?.competitions) ? championship.competitions : []),
    [championship]
  );
  const activeComp =
    competitions.find((c) => String(c.id) === String(activeCompId)) || competitions[0] || null;
  const standings = Array.isArray(activeComp?.standings)
    ? activeComp.standings
    : Array.isArray(championship?.finalStandings)
      ? championship.finalStandings
      : [];
  const bracket = activeComp?.bracket || null;

  const nextGames = useMemo(() => {
    const nd = data?.next_day;
    if (!nd) return [];
    if (Array.isArray(nd.games)) return nd.games;
    if (Array.isArray(nd)) return nd;
    return [];
  }, [data]);

  const champTitle = championship?.label || championship?.name || "";

  return (
    <section className="landingSection landingRis" id="standings">
      <div className="landingSectionHead">
        <h2 className="landingSectionTitle">Класирания и резултати</h2>
        <p className="landingSectionSub">
          Актуални класирания и предстоящи мачове от състезателния календар.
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
              setActiveCompId("");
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
            onChange={(e) => {
              setRegionId(e.target.value);
              setChampionshipId("");
              setActiveCompId("");
            }}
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
            onChange={(e) => {
              setChampionshipId(e.target.value);
              setActiveCompId("");
            }}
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

      {!championshipId && !loading && !error ? (
        <p className="landingMuted">Изберете първенство, за да видите класирането.</p>
      ) : null}

      {championshipId && champTitle && !loading ? (
        <p className="landingRisChampTitle">{champTitle}</p>
      ) : null}

      {championshipId && competitions.length > 1 ? (
        <div className="landingRisCompTabs" role="tablist" aria-label="Групи">
          {competitions.map((c) => (
            <button
              key={String(c.id)}
              type="button"
              role="tab"
              aria-selected={String(activeComp?.id) === String(c.id)}
              className={`landingRisCompTab${String(activeComp?.id) === String(c.id) ? " is-active" : ""}`}
              onClick={() => setActiveCompId(String(c.id))}
            >
              {c.name || `Група ${c.id}`}
            </button>
          ))}
        </div>
      ) : null}

      {championshipId && !loading && !error && standings.length === 0 && bracket ? (
        <p className="landingMuted">Елиминационна фаза. Таблицацата се показва при групова фаза.</p>
      ) : null}

      {championshipId && !loading && !error && standings.length === 0 && !bracket ? (
        <p className="landingMuted">Няма класиране за избраното първенство все още.</p>
      ) : null}

      {standings.length > 0 ? (
        <div className="landingRisTableWrap">
          <table className="landingRisTable">
            <thead>
              <tr>
                <th>#</th>
                <th>Отбор</th>
                <th>М</th>
                <th>П</th>
                <th>З</th>
                <th>С</th>
                <th>Т</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row, idx) => {
                const team = teamName(row.team || row.club || row);
                const played = row.played ?? row.games ?? row.matches ?? 0;
                const wins = row.won ?? row.wins ?? row.w ?? 0;
                const losses = row.lost ?? row.losses ?? row.l ?? 0;
                const setsWon = row.setsWon ?? row.sets_won;
                const setsLost = row.setsLost ?? row.sets_lost;
                const sets =
                  setsWon != null || setsLost != null
                    ? `${setsWon ?? 0}:${setsLost ?? 0}`
                    : row.setsRatio || row.sets || "-";
                const points = row.points ?? row.pts ?? 0;
                return (
                  <tr key={`${team}-${row.rank ?? idx}`}>
                    <td>{row.rank ?? row.position ?? idx + 1}</td>
                    <td>{team}</td>
                    <td>{played}</td>
                    <td>{wins}</td>
                    <td>{losses}</td>
                    <td>{sets}</td>
                    <td>
                      <strong>{points}</strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {nextGames.length > 0 ? (
        <div className="landingRisNext">
          <h3 className="landingRisNextTitle">Предстоящи мачове</h3>
          <ul className="landingRisNextList">
            {nextGames.slice(0, 8).map((g, idx) => {
              const home = teamName(g.homeTeam || g.home || g.hostName);
              const away = teamName(g.awayTeam || g.away || g.guestName);
              const when = g.begTime || g.startTime || g.begDate || g.date || "";
              return (
                <li key={String(g.id ?? idx)}>
                  <span className="landingRisNextMatch">
                    {home} vs {away}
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
