export default function LiveKpiBar({ analytics, local = false }) {
  const side = analytics?.sideOut;
  const attack = analytics?.attack;
  const receive = analytics?.receive;
  return (
    <div className="liveKpiBar" aria-label="Показатели на гейма">
      <div className="liveKpiItem">
        <span>SIDE-OUT</span>
        <strong>{side?.label || "—"}</strong>
        <em>{side?.frac || "0/0"}</em>
      </div>
      <div className="liveKpiItem">
        <span>АТАКА</span>
        <strong>{attack?.label || "—"}</strong>
        <em>{attack?.frac || "0/0"}</em>
      </div>
      <div className="liveKpiItem">
        <span>ПОСРЕЩАНЕ +</span>
        <strong>{receive?.label || "—"}</strong>
        <em>{receive?.frac || "0/0"}</em>
      </div>
      <div className="liveKpiItem">
        <span>ГРЕШКИ</span>
        <strong>{analytics?.errors ?? 0}</strong>
      </div>
      <div className={`liveKpiSync${local ? " is-local" : ""}`} title={local ? "Локален запис" : "Синхронизирано"}>
        {local ? "локално" : "SYNC"}
      </div>
    </div>
  );
}
