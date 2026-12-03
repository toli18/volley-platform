import { useState } from "react";

import ParentPushPrompt from "./ParentPushPrompt";
import ParentScheduleViews from "./ParentScheduleViews";
import { ParentPortalTabPanel } from "./ParentPortalLayout";
import ParentCoachContact, { parentHasCoachContact } from "./ParentCoachContact";
import ParentPortalFeed from "./ParentPortalFeed";
import ParentDevelopmentSection from "./ParentDevelopmentSection";
import ParentAbsenceNoticeSection from "./ParentAbsenceNoticeSection";
import ParentSchoolExcuseSection from "./ParentSchoolExcuseSection";
import { IconCalendar, IconEuro } from "./parentPortalIcons";
import { Button, Card, EmptyState, Input } from "../ui";
import { formatMoney } from "../../utils/currency";
import { normalizeError } from "../../utils/normalizeError";
import { competitionKindLabel, isCompetitionEvent } from "../../utils/competitionKinds";
import { abbreviateTeamName } from "../../utils/parentPortalSchedule";
import axiosInstance from "../../utils/apiClient";
import { API_PATHS } from "../../utils/apiPaths";
import {
  EventTypeChip,
  IconClock,
  IconLocation,
} from "./parentPortalIcons";
import {
  filterAttendanceByPeriod,
  formatCompetitionsMonthLabel,
  formatDaysUntil,
  formatFeeDueLabel,
  formatPaidAtBg,
  summarizeAttendanceRows,
} from "../../utils/parentPortalDates";

function HighlightEventBlock({ item, variant, onAckChange, formatDateBg }) {
  const isComp = variant === "competition" || isCompetitionEvent(item);
  const cancelled = Boolean(item?.is_cancelled);
  const daysUntil = item && !cancelled ? formatDaysUntil(item.date) : null;
  if (!item || cancelled) {
    return (
      <p className="parentPortalHighlightMuted parentPortalNextEventEmpty">
        {isComp ? "Няма предстоящо състезание." : "Няма предстояща тренировка."}
      </p>
    );
  }
  const changeClass = item.highlight_change ? " parentPortalNextEventBlock--change parentPortalNextEventBlock--ackBtn" : "";
  const handleAck = () => {
    if (!item.highlight_change || !onAckChange) return;
    onAckChange({ markerKey: item.change_marker_key || null, date: item.date });
  };
  return (
    <div
      role={item.highlight_change ? "button" : undefined}
      tabIndex={item.highlight_change ? 0 : undefined}
      onClick={item.highlight_change ? handleAck : undefined}
      onKeyDown={
        item.highlight_change
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleAck();
              }
            }
          : undefined
      }
      className={`parentPortalNextEventBlock${isComp ? " parentPortalNextEventBlock--competition" : ""}${changeClass}`}
    >
      <p className="parentPortalHighlightMetaRow">
        <EventTypeChip variant={isComp ? "competition" : "training"} label={isComp ? competitionKindLabel(item) : "Тренировка"} />
        {daysUntil ? <span className="parentPortalDaysUntil">{daysUntil}</span> : null}
      </p>
      <p className="parentPortalHighlightMain">{formatDateBg(item.date)}</p>
      <p className="parentPortalHighlightDetail parentPortalHighlightDetail--iconRow">
        <IconClock className="parentPortalInlineIcon" size={16} />
        <span>
          {item.start_time} – {item.end_time}
          {item.team_name ? (
            <span className="parentPortalHighlightTeam" title={item.team_name}>
              {" "}
              · {abbreviateTeamName(item.team_name)}
            </span>
          ) : null}
        </span>
      </p>
      {isComp && item.opponent_name ? (
        <p className="parentPortalHighlightDetail" title={item.opponent_name}>
          vs {item.opponent_name}
        </p>
      ) : null}
      {item.location ? (
        <p className="parentPortalHighlightDetail parentPortalHighlightDetail--iconRow" title={item.location}>
          <IconLocation className="parentPortalInlineIcon" size={16} />
          <span>{item.location}</span>
        </p>
      ) : null}
    </div>
  );
}

function ParentAgendaRecord({ date, time, meta, metaTitle, badge, badgeClass, cancelled }) {
  return (
    <article className={`parentPortalAgendaRecord${cancelled ? " is-cancelled" : ""}`}>
      <span className="parentPortalAgendaRecordDate">{date}</span>
      {time ? <span className="parentPortalAgendaRecordTime">{time}</span> : null}
      {meta ? (
        <span className="parentPortalAgendaRecordMeta" title={metaTitle || meta}>
          {meta}
        </span>
      ) : null}
      <span className={`uiBadge ${badgeClass}`}>{badge}</span>
    </article>
  );
}

function PeriodFilterSelect({ value, onChange, id, options }) {
  return (
    <Input as="select" id={id} className="parentPortalPeriodSelect" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Период">
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </Input>
  );
}

function FeeHighlightBody({
  currentFee,
  feeDueDay,
  feeCoach,
  formatMonthKey,
  formatMoney,
  formatPaidAtBg,
  formatFeeDueLabel,
  onOpenFees,
  onlineCheckoutAvailable,
  payableAmount,
  onPayOnline,
  payBusy,
}) {
  const statusBadge = currentFee?.paid ? (
    <button type="button" className="uiBadge uiBadge--success parentPortalFeeStatusBadgeBtn" onClick={onOpenFees}>
      Платена
    </button>
  ) : (
    <button type="button" className="uiBadge uiBadge--danger parentPortalFeeStatusBadgeBtn" onClick={onOpenFees}>
      Неплатена
    </button>
  );

  return (
    <>
      {currentFee?.paid ? (
        <>
          <p className="parentPortalHighlightMain">{statusBadge}</p>
          <p className="parentPortalHighlightDetail">
            {formatMoney(currentFee.amount)}
            {currentFee.paid_at ? ` · ${new Date(currentFee.paid_at).toLocaleDateString("bg-BG")}` : ""}
          </p>
          {currentFee.last_paid_at && currentFee.last_paid_month_key && currentFee.last_paid_month_key !== currentFee.month_key ? (
            <p className="parentPortalHighlightDetail parentPortalHighlightDetail--feeMeta">
              Последно плащане: {formatPaidAtBg(currentFee.last_paid_at)}
              {currentFee.last_paid_month_key ? ` (${formatMonthKey(currentFee.last_paid_month_key)})` : ""}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p className="parentPortalHighlightMain">{statusBadge}</p>
          {payableAmount > 0 ? (
            <p className="parentPortalHighlightDetail">
              Дължима сума: <strong>{formatMoney(payableAmount)}</strong>
            </p>
          ) : null}
          {onlineCheckoutAvailable ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={payBusy}
              onClick={onPayOnline}
              style={{ marginTop: 8 }}
            >
              {payBusy ? "Подготовка…" : "Плати с карта (Stripe)"}
            </Button>
          ) : null}
          <p className="parentPortalHighlightDetail parentPortalHighlightDetail--feeDue">
            <span className="uiBadge uiBadge--warning">Срок</span> {formatFeeDueLabel(feeDueDay, currentFee?.month_key)}
          </p>
          {currentFee?.last_paid_at ? (
            <p className="parentPortalHighlightDetail parentPortalHighlightDetail--feeMeta">
              Последно плащане: {formatPaidAtBg(currentFee.last_paid_at)}
              {currentFee.last_paid_month_key ? ` (${formatMonthKey(currentFee.last_paid_month_key)})` : ""}
            </p>
          ) : null}
        </>
      )}
      {parentHasCoachContact(feeCoach) ? (
        <ParentCoachContact coach={feeCoach} className="parentPortalContactBox--fee" />
      ) : null}
    </>
  );
}

const PROFILE_SECTIONS = [
  { id: "fees", label: "Такси" },
  { id: "attendance", label: "Присъствие" },
  { id: "development", label: "Развитие" },
  { id: "school_excuse", label: "Извинителни бележки" },
];

export default function ParentPortalProfileContent({
  profile,
  activeTab,
  isSession,
  token,
  scheduleRefreshKey,
  highlightDates,
  fetchScheduleMonth,
  formatMonthKey,
  formatDateBg,
  formatShortDate,
  onAckScheduleChange,
  onAckFeeHighlight,
  attendancePeriod,
  setAttendancePeriod,
  feesPeriod,
  setFeesPeriod,
  attendanceOptions,
  feesOptions,
  statusLabel,
  statusBadgeClass,
  onSwitchTab,
  profileSection = "fees",
  setProfileSection,
  onProfileRefresh,
}) {
  const [payBusy, setPayBusy] = useState(false);
  const feesEnabled = profile.monthly_fees_enabled !== false;
  const currentFee = profile.current_month_fee;
  const feeCoach = profile.fee_coach || {};
  const attendanceSummary = profile.attendance_summary || {};
  const feeDueDay = currentFee?.due_day ?? profile.fee_due_day ?? 10;
  const scheduleMonthKey = profile.schedule_month_key || new Date().toISOString().slice(0, 7);
  const competitionsMonthLabel = formatCompetitionsMonthLabel(profile.competitions_this_month ?? 0, scheduleMonthKey);
  const visibleSections = feesEnabled
    ? PROFILE_SECTIONS
    : PROFILE_SECTIONS.filter((s) => s.id !== "fees");
  const fallbackSection = feesEnabled ? "fees" : "attendance";
  const section = visibleSections.some((s) => s.id === profileSection)
    ? profileSection
    : fallbackSection;

  const allAttendance = profile.last_attendance ?? [];
  const allPayments = profile.monthly_payments ?? [];
  const visibleAttendance = filterAttendanceByPeriod(allAttendance, attendancePeriod);
  const visibleAttendanceSummary = summarizeAttendanceRows(visibleAttendance);
  const visiblePayments = allPayments.slice(0, Number(feesPeriod) || 3);

  const attendanceHomeParts = [];
  if (attendanceSummary.present) attendanceHomeParts.push(`${attendanceSummary.present} присъства`);
  if (attendanceSummary.late) attendanceHomeParts.push(`${attendanceSummary.late} закъсня`);
  if (attendanceSummary.absent) attendanceHomeParts.push(`${attendanceSummary.absent} отсъства`);

  const openFees = () => {
    if (!feesEnabled) return;
    if (profile.fee_change_highlight) onAckFeeHighlight?.();
    onSwitchTab?.("profile", "fees");
  };

  const handlePayOnline = async () => {
    if (!currentFee?.online_checkout_available || currentFee?.paid) return;
    try {
      setPayBusy(true);
      const path = isSession
        ? API_PATHS.PARENT_PORTAL_FEE_CHECKOUT_ME
        : API_PATHS.PARENT_PORTAL_FEE_CHECKOUT_TOKEN(token);
      const res = await axiosInstance.post(path, { month_key: currentFee.month_key });
      const url = res.data?.checkout_url;
      if (url) window.location.href = url;
    } catch (err) {
      window.alert(normalizeError(err, "Неуспешно стартиране на плащането."));
    } finally {
      setPayBusy(false);
    }
  };

  const eventsBlock = (
    <section className="parentPortalHighlightCard parentPortalHighlightCard--schedule">
      <h2 className="parentPortalHighlightTitle parentPortalHighlightTitle--desktop">Следващи събития</h2>
      <div className="parentPortalNextEventsStack">
        <HighlightEventBlock item={profile.next_training} variant="training" onAckChange={onAckScheduleChange} formatDateBg={formatDateBg} />
        <div className="parentPortalNextEventDivider" role="presentation" />
        <HighlightEventBlock item={profile.next_competition} variant="competition" onAckChange={onAckScheduleChange} formatDateBg={formatDateBg} />
      </div>
      {competitionsMonthLabel ? (
        <p className="parentPortalCompetitionsMonth">
          <span className="uiBadge uiBadge--warning">{competitionsMonthLabel}</span>
        </p>
      ) : null}
    </section>
  );

  const feeBlock = (
    <section
      className={`parentPortalHighlightCard ${currentFee?.paid ? "parentPortalHighlightCard--paid" : "parentPortalHighlightCard--unpaid"}${profile.fee_change_highlight ? " parentPortalHighlightCard--change parentPortalHighlightCard--ackBtn" : ""}`}
    >
      <h2 className="parentPortalHighlightTitle parentPortalHighlightTitle--desktop">Такса — {formatMonthKey(currentFee?.month_key)}</h2>
      <FeeHighlightBody
        currentFee={currentFee}
        feeDueDay={feeDueDay}
        feeCoach={feeCoach}
        formatMonthKey={formatMonthKey}
        formatMoney={formatMoney}
        formatPaidAtBg={formatPaidAtBg}
        formatFeeDueLabel={formatFeeDueLabel}
        onOpenFees={openFees}
        onlineCheckoutAvailable={Boolean(currentFee?.online_checkout_available)}
        payableAmount={Number(currentFee?.payable_amount || 0)}
        onPayOnline={handlePayOnline}
        payBusy={payBusy}
      />
      <Button type="button" variant="secondary" size="sm" onClick={openFees} style={{ marginTop: 10 }}>
        Към такси
      </Button>
    </section>
  );

  const feeStatusBar = (
    <button
      type="button"
      className={`parentPortalFeeStatusBar ${currentFee?.paid ? "parentPortalFeeStatusBar--paid" : "parentPortalFeeStatusBar--unpaid"}${profile.fee_change_highlight ? " parentPortalFeeStatusBar--change" : ""}`}
      onClick={openFees}
      aria-label={`Такса ${formatMonthKey(currentFee?.month_key)} — ${currentFee?.paid ? "платена" : "неплатена"}. Отвори такси.`}
    >
      <span className="parentPortalHighlightFoldLead">
        <IconEuro className="parentPortalInlineIcon" size={20} />
        Такса — {formatMonthKey(currentFee?.month_key)}
        {profile.fee_change_highlight ? (
          <span className="parentPortalUnreadDot parentPortalUnreadDot--inline" aria-hidden />
        ) : null}
      </span>
      <span className={`uiBadge ${currentFee?.paid ? "uiBadge--success" : "uiBadge--danger"}`}>
        {currentFee?.paid ? "Платена" : "Неплатена"}
      </span>
    </button>
  );

  const attendanceCard = (
    <Card
      title="Присъствие"
      subtitle={
        attendancePeriod === "30d"
          ? `Показани ${visibleAttendance.length} записа (последните 30 дни)`
          : visibleAttendance.length !== allAttendance.length
            ? `Показани ${visibleAttendance.length} от ${allAttendance.length} записа`
            : undefined
      }
      actions={
        <PeriodFilterSelect id="parent-attendance-period" value={attendancePeriod} onChange={setAttendancePeriod} options={attendanceOptions} />
      }
    >
      <div className="parentPortalBadgeRow">
        <span className="uiBadge uiBadge--success">Присъства: {visibleAttendanceSummary.present}</span>
        <span className="uiBadge uiBadge--warning">Закъсня: {visibleAttendanceSummary.late}</span>
        <span className="uiBadge uiBadge--danger">Отсъства: {visibleAttendanceSummary.absent}</span>
        <span className="uiBadge uiBadge--secondary">Извинен: {visibleAttendanceSummary.excused}</span>
        <span className="uiBadge uiBadge--info">Процент: {visibleAttendanceSummary.attendance_rate_percent}%</span>
      </div>
      {!visibleAttendanceSummary.total ? (
        <p className="parentPortalHighlightMuted" style={{ marginTop: 12 }}>
          Още няма маркирани тренировки — процентът ще се появи след първото присъствие.
        </p>
      ) : null}
      {allAttendance.length === 0 ? (
        <EmptyState title="Няма записани присъствия" description="Ще се показват след маркиране от треньора." />
      ) : visibleAttendance.length === 0 ? (
        <EmptyState title="Няма записи за избрания период" description="Променете филтъра или изчакайте маркиране от треньора." />
      ) : (
        <div className="parentPortalAgendaRecords">
          {visibleAttendance.map((row, idx) => (
            <ParentAgendaRecord
              key={`${row.date}-${row.team_id || row.team_name || idx}`}
              date={formatShortDate(row.date)}
              meta={row.team_name ? abbreviateTeamName(row.team_name) : null}
              metaTitle={row.team_name || undefined}
              badge={statusLabel(row.status, row.is_cancelled)}
              badgeClass={statusBadgeClass(row.status, row.is_cancelled)}
              cancelled={row.is_cancelled}
            />
          ))}
        </div>
      )}
    </Card>
  );

  const feesCard = (
    <Card
      title="Такси"
      subtitle={
        allPayments.length > 3
          ? `Показани ${visiblePayments.length} от ${allPayments.length} месеца`
          : "История на месечните такси"
      }
      actions={
        <PeriodFilterSelect id="parent-fees-period" value={feesPeriod} onChange={setFeesPeriod} options={feesOptions} />
      }
    >
      {!currentFee?.paid && currentFee?.online_checkout_available ? (
        <div style={{ marginBottom: 12 }}>
          <p className="uiMuted" style={{ marginTop: 0 }}>
            Текущ месец ({formatMonthKey(currentFee?.month_key)}): {formatMoney(currentFee?.payable_amount || 0)}
          </p>
          <Button type="button" variant="primary" disabled={payBusy} onClick={handlePayOnline}>
            {payBusy ? "Подготовка…" : "Плати с карта (Stripe)"}
          </Button>
        </div>
      ) : null}
      {visiblePayments.length === 0 ? (
        <EmptyState title="Няма записани такси" description="Историята ще се появи след първото плащане." />
      ) : (
        <div className="parentPortalAgendaRecords">
          {visiblePayments.map((row) => (
            <ParentAgendaRecord
              key={row.month_key}
              date={formatMonthKey(row.month_key)}
              time={row.paid ? formatMoney(row.amount) : "—"}
              meta={
                row.paid_at
                  ? new Date(row.paid_at).toLocaleDateString("bg-BG", { day: "numeric", month: "short", year: "numeric" })
                  : null
              }
              badge={row.paid ? "Платено" : "Неплатено"}
              badgeClass={row.paid ? "uiBadge--success" : "uiBadge--danger"}
            />
          ))}
        </div>
      )}
    </Card>
  );

  const documentsBlock =
    profile.membership_consent?.has_signed || profile.carding_form?.has_signed ? (
      <div className="parentPortalProfileDocs">
        {profile.membership_consent?.has_signed ? (
          <div className="parentPortalProfileDocRow">
            <p className="uiMuted" style={{ margin: 0, fontSize: 13 }}>
              Клубно заявление — подписано
              {profile.membership_consent.signed_at
                ? ` на ${new Date(profile.membership_consent.signed_at).toLocaleDateString("bg-BG")}`
                : ""}
              .
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  const path = isSession
                    ? API_PATHS.PARENT_PORTAL_MEMBERSHIP_CONSENT_PREVIEW_ME
                    : API_PATHS.PARENT_PORTAL_MEMBERSHIP_CONSENT_PREVIEW_TOKEN(token);
                  const res = await axiosInstance.get(path, { responseType: "blob" });
                  const url = URL.createObjectURL(res.data);
                  window.open(url, "_blank", "noopener,noreferrer");
                  setTimeout(() => URL.revokeObjectURL(url), 60_000);
                } catch {
                  /* ignore */
                }
              }}
            >
              Преглед заявление
            </Button>
          </div>
        ) : null}
        {profile.carding_form?.has_signed ? (
          <div className="parentPortalProfileDocRow">
            <p className="uiMuted" style={{ margin: 0, fontSize: 13 }}>
              {profile.carding_form.form_kind === "03a" ? "Форма 0-3 А" : "Форма 0-3"} — сезон{" "}
              {profile.carding_form.season_label || profile.carding_form.season_year}
              {profile.carding_form.signed_at
                ? ` · ${new Date(profile.carding_form.signed_at).toLocaleDateString("bg-BG")}`
                : ""}
              {profile.carding_form.needs_parent2_sign
                ? " · липсва подпис на родител 2"
                : ""}
              .
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  const path = isSession
                    ? API_PATHS.PARENT_PORTAL_CARDING_FORM_PREVIEW_ME
                    : API_PATHS.PARENT_PORTAL_CARDING_FORM_PREVIEW_TOKEN(token);
                  const res = await axiosInstance.get(path, { responseType: "blob" });
                  const url = URL.createObjectURL(res.data);
                  window.open(url, "_blank", "noopener,noreferrer");
                  setTimeout(() => URL.revokeObjectURL(url), 60_000);
                } catch {
                  /* ignore */
                }
              }}
            >
              Преглед Форма 03
            </Button>
          </div>
        ) : null}
      </div>
    ) : null;

  return (
    <>
      <ParentPortalTabPanel tabId="home" activeTab={activeTab}>
        <ParentPushPrompt isSession={isSession} legacyToken={isSession ? null : token} />

        {feesEnabled ? (
          <>
            <div className="parentPortalHighlightDesktopOnly parentPortalFeeDesktopTop">{feeBlock}</div>
            <div className="parentPortalHighlightFold parentPortalFeeFoldTop">{feeStatusBar}</div>
          </>
        ) : null}

        <Card title="Предварително извинение" className="parentPortalAbsenceHomeCard">
          <ParentAbsenceNoticeSection
            notices={profile.absence_notices || []}
            isSession={isSession}
            token={token}
            onChanged={onProfileRefresh}
            formatShortDate={formatShortDate}
          />
        </Card>

        <div className="parentPortalHomeStack">
          <Card title="Новини от треньора">
            <ParentPortalFeed items={profile.team_feed || []} />
          </Card>

          <Card title="Присъствие">
            {attendanceSummary.total ? (
              <>
                <p className="parentPortalAttendanceHomeStat">
                  <strong>{attendanceSummary.attendance_rate_percent}%</strong>
                  {attendanceHomeParts.length ? (
                    <span> · {attendanceHomeParts.join(", ")}</span>
                  ) : null}
                </p>
                <Button type="button" variant="secondary" size="sm" onClick={() => onSwitchTab?.("profile", "attendance")}>
                  Пълен списък
                </Button>
              </>
            ) : (
              <>
                <p className="parentPortalHighlightMuted">
                  Още няма маркирани тренировки — процентът ще се появи след първото присъствие.
                </p>
                <Button type="button" variant="secondary" size="sm" onClick={() => onSwitchTab?.("profile", "attendance")}>
                  Виж присъствие
                </Button>
              </>
            )}
          </Card>
        </div>

        <div className="parentPortalHighlightGrid">
          <details className="parentPortalDetails parentPortalHighlightFold" open>
            <summary className="parentPortalDetailsSummary parentPortalHighlightFoldSummary">
              <span className="parentPortalHighlightFoldLead">
                <IconCalendar className="parentPortalInlineIcon" size={20} />
                Следващи събития
              </span>
            </summary>
            <div className="parentPortalDetailsBody">{eventsBlock}</div>
          </details>

          <div className="parentPortalHighlightDesktopOnly">{eventsBlock}</div>
        </div>
      </ParentPortalTabPanel>

      <ParentPortalTabPanel tabId="schedule" activeTab={activeTab} className="parentPortalTabPanel--schedule">
        <section className="parentPortalScheduleSection">
          <Card title={`График — ${formatMonthKey(scheduleMonthKey)}`}>
            <ParentScheduleViews
              key={scheduleRefreshKey}
              token={isSession ? undefined : token}
              fetchScheduleMonth={isSession ? fetchScheduleMonth : undefined}
              initialItems={profile.monthly_schedule || []}
              scheduleMonthKey={profile.schedule_month_key}
              formatMonthKey={formatMonthKey}
              highlightDates={highlightDates}
              onAckScheduleChange={onAckScheduleChange}
            />
          </Card>
        </section>
      </ParentPortalTabPanel>

      <ParentPortalTabPanel tabId="profile" activeTab={activeTab}>
        <Card title="Състезател">
          {profile.club_name || feeCoach.club_name ? (
            <p className="parentPortalHighlightMuted" style={{ marginTop: 0 }}>
              {profile.club_name || feeCoach.club_name}
            </p>
          ) : null}

          <div className="parentPortalInfoGrid" style={{ marginTop: 12 }}>
            {profile.birth_year ? <span className="uiBadge">Роден/а: {profile.birth_year}</span> : null}
            {profile.parent_name ? <span className="uiBadge">Родител: {profile.parent_name}</span> : null}
            {profile.parent_phone ? <span className="uiBadge">Телефон: {profile.parent_phone}</span> : null}
            {feesEnabled ? (
              <span className={`uiBadge ${currentFee?.paid ? "uiBadge--success" : "uiBadge--danger"}`}>
                Такса {formatMonthKey(currentFee?.month_key)}: {currentFee?.paid ? "платена" : "неплатена"}
              </span>
            ) : null}
            {attendanceSummary.total ? (
              <span className="uiBadge uiBadge--info">Присъствие: {attendanceSummary.attendance_rate_percent}%</span>
            ) : null}
          </div>

          <div style={{ marginTop: 14 }}>
            <p className="parentPortalProfileSectionLabel">Контакт с треньора</p>
            <ParentCoachContact coach={feeCoach} className="parentPortalContactBox--athleteDetails" />
            {!parentHasCoachContact(feeCoach) ? (
              <p className="parentPortalHighlightMuted">Няма въведен телефон или контакт за треньора.</p>
            ) : null}
          </div>

          {documentsBlock ? (
            <div style={{ marginTop: 14 }}>
              <p className="parentPortalProfileSectionLabel">Документи</p>
              {documentsBlock}
            </div>
          ) : null}
        </Card>

        <div className="parentPortalProfileSectionTabs" role="tablist" aria-label="Раздели в профила">
          {visibleSections.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={section === s.id}
              className={`parentPortalProfileSectionTab${section === s.id ? " is-active" : ""}`}
              onClick={() => setProfileSection?.(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>

        {feesEnabled && section === "fees" ? feesCard : null}
        {section === "attendance" ? attendanceCard : null}
        {section === "development" ? (
          <ParentDevelopmentSection
            isSession={isSession}
            token={token}
            variant="tab"
            preferEmptyState
          />
        ) : null}
        {section === "school_excuse" ? (
          <ParentSchoolExcuseSection isSession={isSession} token={token} onSaved={onProfileRefresh} />
        ) : null}
      </ParentPortalTabPanel>
    </>
  );
}
