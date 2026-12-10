import { useState } from "react";
import { Button, Input, Modal } from "../ui";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import { normalizeError } from "../../utils/normalizeError";

const BVF_REGIONS = ["Витоша", "Струма", "Тракия", "Странджа", "Добруджа", "Хемус"];

const EMPTY = {
  club_name: "",
  city: "",
  region: "",
  teams_count: "",
  coaches_count: "",
  contact_name: "",
  note: "",
  website: "",
};

export default function PilotRequestModal({ open, onClose, toast }) {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  const setField = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const reset = () => {
    setForm(EMPTY);
    setError("");
    setDoneMsg("");
    setBusy(false);
  };

  const handleClose = () => {
    reset();
    onClose?.();
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setDoneMsg("");
    const club = form.club_name.trim();
    const contact = form.contact_name.trim();
    if (!club || !contact) {
      setError("Попълнете име на клуб и контактно лице.");
      return;
    }
    try {
      setBusy(true);
      const res = await axiosInstance.post(API_PATHS.PUBLIC_PILOT_REQUEST, {
        club_name: club,
        city: form.city.trim() || null,
        region: form.region.trim() || null,
        teams_count: form.teams_count.trim() || null,
        coaches_count: form.coaches_count.trim() || null,
        contact_name: contact,
        note: form.note.trim() || null,
        website: form.website || "",
      });
      const msg = res.data?.message || "Заявката е получена.";
      setDoneMsg(msg);
      toast?.success?.(msg);
    } catch (err) {
      const message = normalizeError(err, "Неуспешно изпращане на заявката.");
      setError(message);
      toast?.error?.(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={handleClose} title="Заяви пилот за твоя клуб" size="wide" showClose>
      {doneMsg ? (
        <div className="landingPilotDone">
          <p>{doneMsg}</p>
          <Button type="button" onClick={handleClose}>
            Затвори
          </Button>
        </div>
      ) : (
        <form className="landingPilotForm" onSubmit={submit}>
          <Input
            label="Име на клуба"
            value={form.club_name}
            onChange={setField("club_name")}
            required
            placeholder="напр. ВК Троян"
          />
          <Input label="Град" value={form.city} onChange={setField("city")} placeholder="напр. Троян" />
          <label className="uiLabel" htmlFor="pilot-region">
            Регион БФВ
          </label>
          <select
            id="pilot-region"
            className="uiInput"
            value={form.region}
            onChange={setField("region")}
          >
            <option value="">Изберете регион</option>
            {BVF_REGIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <div className="landingPilotRow">
            <Input
              label="Брой групи"
              value={form.teams_count}
              onChange={setField("teams_count")}
              placeholder="напр. 4"
            />
            <Input
              label="Брой треньори"
              value={form.coaches_count}
              onChange={setField("coaches_count")}
              placeholder="напр. 2"
            />
          </div>
          <Input
            label="Контактно лице"
            value={form.contact_name}
            onChange={setField("contact_name")}
            required
            placeholder="Име и фамилия"
          />
          <label className="uiLabel" htmlFor="pilot-note">
            Бележка
          </label>
          <textarea
            id="pilot-note"
            className="uiInput landingPilotNote"
            rows={3}
            value={form.note}
            onChange={setField("note")}
            placeholder="Кратко за клуба и какво ви трябва"
          />
          {/* honeypot */}
          <input
            type="text"
            name="website"
            value={form.website}
            onChange={setField("website")}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            className="landingPilotHoney"
          />
          {error ? <p className="uiErrorText">{error}</p> : null}
          <div className="landingPilotActions">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={busy}>
              Отказ
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Изпращане..." : "Изпрати заявка"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
