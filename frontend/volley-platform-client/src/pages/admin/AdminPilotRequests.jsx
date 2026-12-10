import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { AdminHero, AdminSection, Button, Card, EmptyState } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import { normalizeError } from "../../utils/normalizeError";

const STATUS_LABELS = {
  new: "Нова",
  contacted: "Контакт",
  activated: "Активиран",
  declined: "Отказ",
};

const STATUS_TABS = [
  { id: "all", label: "Всички" },
  { id: "new", label: "Нова" },
  { id: "contacted", label: "Контакт" },
  { id: "activated", label: "Активиран" },
  { id: "declined", label: "Отказ" },
];

function buildClubPrefill(row) {
  return {
    name: row.club_name || "",
    city: row.city || "",
    region: row.region || "",
    contact_name: row.contact_name || "",
    contact_phone: row.contact_phone || row.phone || "",
    pilot_request_id: row.id,
  };
}

export default function AdminPilotRequests() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const toast = useToast();
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axiosInstance.get(API_PATHS.PILOT_REQUESTS, { params: { limit: 100 } });
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch (err) {
      toast.error(normalizeError(err));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateRow = async (id, patch) => {
    try {
      const res = await axiosInstance.patch(API_PATHS.PILOT_REQUEST_UPDATE(id), patch);
      setItems((prev) => prev.map((x) => (x.id === id ? res.data : x)));
    } catch (err) {
      toast.error(normalizeError(err));
    }
  };

  const markAllSeen = async () => {
    try {
      await axiosInstance.post(API_PATHS.PILOT_REQUESTS_READ_ALL);
      setItems((prev) => prev.map((x) => ({ ...x, admin_seen: true })));
      toast.success("Всички заявки са маркирани като видяни.");
    } catch (err) {
      toast.error(normalizeError(err));
    }
  };

  const counts = useMemo(() => {
    const base = { all: items.length, new: 0, contacted: 0, activated: 0, declined: 0 };
    for (const row of items) {
      if (base[row.status] != null) base[row.status] += 1;
    }
    return base;
  }, [items]);

  const filtered = useMemo(() => {
    if (statusFilter === "all") return items;
    return items.filter((x) => x.status === statusFilter);
  }, [items, statusFilter]);

  const unread = items.filter((x) => !x.admin_seen).length;

  const goCreateClub = (row) => {
    const prefill = buildClubPrefill(row);
    const params = new URLSearchParams();
    if (prefill.name) params.set("name", prefill.name);
    if (prefill.city) params.set("city", prefill.city);
    if (prefill.region) params.set("region", prefill.region);
    if (prefill.contact_name) params.set("contact_name", prefill.contact_name);
    if (prefill.contact_phone) params.set("contact_phone", prefill.contact_phone);
    if (prefill.pilot_request_id) params.set("pilot_request_id", String(prefill.pilot_request_id));
    navigate(`/admin/clubs/new?${params.toString()}`, { state: { pilotPrefill: prefill } });
  };

  return (
    <div className="uiPage adminTheme">
      <AdminHero
        title="Пилотни заявки"
        subtitle="Заявки от /pilot/ — създавай клуб и треньори от тук."
        actions={
          <>
            <Button variant="secondary" onClick={load}>Обнови</Button>
            {unread > 0 ? (
              <Button variant="secondary" onClick={markAllSeen}>Маркирай всички видяни ({unread})</Button>
            ) : null}
            <Link className="uiBtn uiBtn--primary" to="/admin/clubs/new" style={{ textDecoration: "none" }}>
              + Нов клуб
            </Link>
          </>
        }
      />

      <div className="adminFilterTabs" role="tablist" aria-label="Филтър по статус">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`adminFilterTab${active ? " is-active" : ""}`}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.label}
              <span className="adminFilterTabCount">{counts[tab.id] || 0}</span>
            </button>
          );
        })}
      </div>

      <AdminSection title={`Заявки (${filtered.length})`}>
        {loading ? <p className="uiMuted">Зареждане...</p> : null}
        {!loading && filtered.length === 0 ? (
          <EmptyState
            title="Няма заявки"
            description={
              items.length === 0
                ? "Когато клуб попълни формата на /pilot/, ще се появи тук и в известията."
                : "Няма заявки с този статус."
            }
          />
        ) : null}
        {!loading && filtered.length > 0 ? (
          <div style={{ display: "grid", gap: 12 }}>
            {filtered.map((row) => {
              const canCreateClub = row.status === "new" || row.status === "contacted";
              return (
                <Card key={row.id} style={{ border: row.admin_seen ? undefined : "1px solid #86efac" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <strong>{row.club_name}</strong>
                      {!row.admin_seen ? <span className="uiBadge uiBadge--success" style={{ marginLeft: 8 }}>Ново</span> : null}
                      <div className="uiMuted" style={{ fontSize: 14, marginTop: 4 }}>
                        {[row.city, row.region].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </div>
                    <span className="uiBadge">{STATUS_LABELS[row.status] || row.status}</span>
                  </div>
                  <div style={{ fontSize: 14, marginTop: 10, display: "grid", gap: 4 }}>
                    <div><b>Контакт:</b> {row.contact_name}</div>
                    <div><b>Отбори / треньори:</b> {row.teams_count || "—"} / {row.coaches_count || "—"}</div>
                    {row.note ? <div><b>Бележка:</b> {row.note}</div> : null}
                    <div className="uiMuted">{row.created_at ? new Date(row.created_at).toLocaleString("bg-BG") : ""}</div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    <select
                      className="uiInput"
                      value={row.status}
                      onChange={(e) => updateRow(row.id, { status: e.target.value, admin_seen: true })}
                      style={{ maxWidth: 160 }}
                    >
                      {Object.entries(STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                    {canCreateClub ? (
                      <Button variant="primary" onClick={() => goCreateClub(row)}>
                        + Създай клуб
                      </Button>
                    ) : null}
                    {!row.admin_seen ? (
                      <Button variant="secondary" onClick={() => updateRow(row.id, { admin_seen: true })}>
                        Маркирай видяна
                      </Button>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>
        ) : null}
      </AdminSection>
    </div>
  );
}
