import { useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { apiClient } from "../../../utils/auth";
import { API_PATHS } from "../../../utils/apiPaths";
import { AdminHero, Button, Card, Input } from "../../../components/ui";
import { useToast } from "../../../components/ToastProvider";

const REGION_OPTIONS = ["Витоша", "Струма", "Тракия", "Странджа", "Добруджа", "Хемус", "Неразпределен"];

function pickPrefill(searchParams, locationState) {
  const fromState = locationState?.pilotPrefill || {};
  const get = (key) => {
    const q = searchParams.get(key);
    if (q != null && String(q).trim()) return String(q).trim();
    const s = fromState[key];
    if (s != null && String(s).trim()) return String(s).trim();
    return "";
  };
  return {
    name: get("name") || get("club_name"),
    city: get("city"),
    region: get("region"),
    contact_name: get("contact_name"),
    contact_phone: get("contact_phone") || get("phone"),
  };
}

export default function CreateClub() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const initial = useMemo(() => pickPrefill(searchParams, location.state), [searchParams, location.state]);

  const [name, setName] = useState(initial.name);
  const [city, setCity] = useState(initial.city);
  const [region, setRegion] = useState(initial.region);
  const [contactName, setContactName] = useState(initial.contact_name);
  const [contactPhone, setContactPhone] = useState(initial.contact_phone);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const toast = useToast();

  const fromPilot = Boolean(initial.name || initial.contact_name || location.state?.pilotPrefill);

  const submit = async () => {
    if (!name.trim()) {
      setError("Името на клуба е задължително");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const payload = {
        name: name.trim(),
        is_active: true,
      };
      if (city.trim()) payload.city = city.trim();
      if (contactName.trim()) payload.contact_name = contactName.trim();
      if (contactPhone.trim()) payload.contact_phone = contactPhone.trim();
      if (region.trim() && region !== "Неразпределен") payload.bvf_region = region.trim();

      await apiClient(API_PATHS.CLUBS_CREATE, {
        method: "POST",
        data: payload,
      });

      toast.success(`Клуб "${name.trim()}" е създаден успешно.`);
      navigate("/admin/clubs");
    } catch (err) {
      setError(err.message || "Възникна грешка при създаване на клуб");
      toast.error(err?.message || "Възникна грешка при създаване на клуб");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="uiPage adminTheme">
      <AdminHero
        title="Създай клуб"
        subtitle={
          fromPilot
            ? "Формата е попълнена от пилотна заявка. Провери и създай клуба."
            : "Добави нов клуб в системата с активен достъп."
        }
      />

      {error && <div className="uiAlert uiAlert--danger">{error}</div>}

      <Card style={{ maxWidth: 520 }}>
        <div style={{ display: "grid", gap: 10 }}>
          <Input
            label="Име на клуб *"
            placeholder="Име на клуб"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Град"
            placeholder="Град"
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          <Input
            as="select"
            label="Регион"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          >
            <option value="">—</option>
            {REGION_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Input>
          <Input
            label="Лице за контакт"
            placeholder="Име на контакт"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
          />
          <Input
            label="Телефон"
            placeholder="Телефон"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
          />
          <Button onClick={submit} disabled={loading}>
            {loading ? "Създаване..." : "Създай"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
