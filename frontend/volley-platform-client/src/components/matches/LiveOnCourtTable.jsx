import { shortPlayerName } from "../../utils/matchPositions";

export default function LiveOnCourtTable({ rows = [] }) {
  return (
    <div className="liveOnCourtTableWrap">
      <table className="liveOnCourtTable">
        <caption>На терена</caption>
        <thead>
          <tr>
            <th>#</th>
            <th>Играч</th>
            <th>Атака</th>
            <th>Поср. +</th>
            <th>Сервис</th>
            <th>Блок</th>
            <th>Точки</th>
            <th>Грешки</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.athlete_id}>
              <td>{row.jersey_number}</td>
              <td>{shortPlayerName(row.athlete_name) || row.athlete_name}</td>
              <td>{row.attackLabel}</td>
              <td>{row.passLabel}</td>
              <td>{row.serveLabel}</td>
              <td>{row.blocks || "—"}</td>
              <td>{row.points || "—"}</td>
              <td>{row.errors || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
