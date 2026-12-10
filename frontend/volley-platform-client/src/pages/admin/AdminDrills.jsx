// src/pages/admin/AdminDrills.jsx
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import {
  AdminHero,
  Button,
  EmptyState,
  Input,
  SearchField,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui";
import { useToast } from "../../components/ToastProvider";

const normalizeFastApiError = (err) => {
  const detail = err?.response?.data?.detail;
  if (!detail) return err?.message || "Грешка при заявката";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail?.[0]?.msg || "Validation error (422)";
  return "Грешка при заявката";
};

const FALLBACK_CATEGORIES = [
  "Техническа подготовка",
  "Тактическа подготовка",
  "Физическа подготовка",
  "Загрявка",
  "Игра",
  "Комбинации",
  "Защита",
  "Блокада",
  "Сервис",
  "Посрещане",
  "Нападение",
  "Разпределяне",
  "Преход",
  "Друго",
];

const FALLBACK_LEVELS = ["Начинаещи", "Средно ниво", "Напреднали", "Всички нива"];

const STATUS_OPTIONS = [
  { value: "approved", label: "Одобрено" },
  { value: "pending", label: "Чака одобрение" },
  { value: "rejected", label: "Отказано" },
];

export default function AdminDrills() {
  const [drills, setDrills] = useState([]);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const toast = useToast();

  const fetchDrills = async () => {
    try {
      setLoading(true);
      setError("");

      let res;
      try {
        res = await axiosInstance.get(API_PATHS.DRILLS_LIST_ALIAS);
      } catch {
        res = await axiosInstance.get(API_PATHS.DRILLS_LIST);
      }

      const data = res.data;
      setDrills(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(normalizeFastApiError(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDrills();
  }, []);

  const deleteDrill = async (id) => {
    if (!window.confirm("Сигурен ли си, че искаш да изтриеш упражнението?")) return;

    try {
      await axiosInstance.delete(API_PATHS.DRILL_DELETE(id));
      await fetchDrills();
      toast.success("Упражнението е изтрито успешно.");
    } catch (e) {
      toast.error("Грешка: " + normalizeFastApiError(e));
    }
  };

  const categoryOptions = useMemo(() => {
    const fromData = drills.map((d) => d.category).filter(Boolean);
    return Array.from(new Set([...FALLBACK_CATEGORIES, ...fromData])).sort();
  }, [drills]);

  const levelOptions = useMemo(() => {
    const fromData = drills.map((d) => d.level).filter(Boolean);
    return Array.from(new Set([...FALLBACK_LEVELS, ...fromData])).sort();
  }, [drills]);

  const filteredDrills = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return drills.filter((d) => {
      if (categoryFilter && String(d.category || "") !== categoryFilter) return false;
      if (levelFilter && String(d.level || "") !== levelFilter) return false;
      if (statusFilter && String(d.status || "").toLowerCase() !== statusFilter) return false;
      if (!normalizedQuery) return true;
      const haystack = [d.id, d.title, d.name, d.description, d.status, d.category, d.level]
        .map((value) => String(value || "").toLowerCase())
        .join(" ");
      return haystack.includes(normalizedQuery);
    });
  }, [drills, query, categoryFilter, levelFilter, statusFilter]);

  const getStatusMeta = (status) => {
    const normalized = String(status || "").toLowerCase();
    if (normalized === "approved") return { label: "Одобрено", className: "uiBadge uiBadge--success" };
    if (normalized === "rejected") return { label: "Отказано", className: "uiBadge uiBadge--danger" };
    if (normalized === "pending") return { label: "Чака одобрение", className: "uiBadge" };
    return { label: status || "Неизвестен", className: "uiBadge" };
  };

  return (
    <div className="uiPage adminTheme">
      <AdminHero
        title="Всички упражнения"
        subtitle="Пълен каталог за админ преглед, редакция и изтриване."
        actions={
          <Button onClick={fetchDrills} variant="secondary" size="sm">
            Обнови
          </Button>
        }
      />

      <div className="adminListFilters">
        <SearchField
          placeholder="Търси по ID, заглавие, описание..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Търсене на упражнения"
        />
        <Input
          as="select"
          label="Категория"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="">Всички категории</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Input>
        <Input as="select" label="Ниво" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
          <option value="">Всички нива</option>
          {levelOptions.map((lv) => (
            <option key={lv} value={lv}>
              {lv}
            </option>
          ))}
        </Input>
        <Input as="select" label="Статус" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Всички статуси</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Input>
      </div>

      {loading && <p>Зареждане...</p>}

      {error && <div className="uiAlert uiAlert--danger">Грешка: {error}</div>}

      {!loading && !error && filteredDrills.length === 0 && (
        <EmptyState
          title={drills.length === 0 ? "Няма упражнения" : "Няма резултати"}
          description={
            drills.length === 0
              ? "Няма налични записи за админ преглед."
              : "Промени филтрите или търсенето и опитай отново."
          }
        />
      )}

      {!loading && !error && filteredDrills.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Заглавие</TableHead>
              <TableHead>Описание</TableHead>
              <TableHead>Статус</TableHead>
              <TableHead>Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredDrills.map((d) => {
              const statusMeta = getStatusMeta(d.status);
              return (
                <TableRow key={d.id}>
                  <TableCell>{d.id}</TableCell>
                  <TableCell>{d.title || d.name || "няма име"}</TableCell>
                  <TableCell>
                    <div className="adminClamp2" title={d.description || ""}>
                      {d.description || "няма описание"}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className={statusMeta.className}>{statusMeta.label}</span>
                  </TableCell>
                  <TableCell>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Button as={Link} to={`/drills/${d.id}`} variant="secondary" size="sm">
                        Преглед
                      </Button>
                      <Button as={Link} to={`/admin/drills/${d.id}/edit`} variant="ghost" size="sm">
                        Редакция
                      </Button>
                      <Button onClick={() => deleteDrill(d.id)} variant="danger" size="sm">
                        Изтрий
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
