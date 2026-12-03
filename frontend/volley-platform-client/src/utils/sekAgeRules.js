/** СЕК възрастови кохорти.
 * Юношески: своя група или една нагоре; Под 14 + БФВ: до 6 от мини/детски.
 * Мъже/Жени (99): всички възрасти от клуба със същия пол.
 */

export const U14_LOWER_PLAYUP_MAX = 6;

export const AGE_LADDER = [12, 13, 14, 16, 18, 20, 99];

const AGE_LABELS = {
  12: "Детски",
  13: "Мини",
  14: "Под 14",
  16: "Под 16",
  18: "Под 18",
  20: "Под 20",
  99: "Мъже / Жени",
};

/** Имена на лицензите в db.bvf.bg (колона за сезона). U13 ≈ Мини (13), не „под 13“. */
const SEK_LICENSE_LABELS = {
  "12_0": "Момчета - Детски Волейбол",
  "12_1": "Момичета - Детски Волейбол",
  "13_0": "Момчета - Мини Волейбол",
  "13_1": "Момичета - Мини Волейбол",
  "14_0": "Момчета под 14г.",
  "14_1": "Момичета под 14г.",
  "16_0": "Момчета под 16г.",
  "16_1": "Момичета под 16г.",
  "18_0": "Момчета под 18г.",
  "18_1": "Момичета под 18г.",
  "20_0": "Момчета под 20г.",
  "20_1": "Момичета под 20г.",
  "99_0": "Мъже",
  "99_1": "Жени",
};

export function ageGroupLabel(code) {
  return AGE_LABELS[Number(code)] || `До ${code}`;
}

export function sekLicenseCategoryLabel(age, sex = 0) {
  const key = `${Number(age)}_${Number(sex)}`;
  return SEK_LICENSE_LABELS[key] || ageGroupLabel(age);
}

/** Етикет за dropdown „Назначи треньор“ — платформа + СЕК. */
export function ageAssignOptionLabel(age, sex = 0) {
  const a = Number(age);
  const platform = ageGroupLabel(a);
  const sek = sekLicenseCategoryLabel(a, sex);
  if (a === 13) {
    return `${platform} (U13) → СЕК: ${sek}`;
  }
  if (a === 14) {
    return `${platform} (U14) → СЕК: ${sek}`;
  }
  return `${platform} → СЕК: ${sek}`;
}

export function resolveAgeCode(age, ageGroup) {
  const raw = String(ageGroup || "")
    .toLowerCase()
    .replace(/[\s-]+/g, "");
  if (raw.includes("детск")) return 12;
  if (raw.includes("мини")) return 13;
  if (raw.includes("под14")) return 14;
  if (raw.includes("под16")) return 16;
  if (raw.includes("под18")) return 18;
  if (raw.includes("под20")) return 20;
  if (raw.includes("мъже") || raw.includes("жени") || raw.includes("висша")) return 99;
  const code = Number(age);
  if (AGE_LADDER.includes(code)) return code;
  return code || 12;
}

/** Естествена група. Сезон 2022/23: Детски=2012; сезон 2026 → Детски=2016. */
export function naturalAgeCode(birthYear, seasonYear) {
  const y = Number(seasonYear);
  const by = Number(birthYear);
  if (!Number.isFinite(y) || !Number.isFinite(by)) return null;
  if (by >= y - 10) return 12;
  if (by === y - 11) return 13;
  if (by === y - 12) return 14;
  if (by === y - 14 || by === y - 13) return 16;
  if (by === y - 16 || by === y - 15) return 18;
  if (by === y - 18 || by === y - 17) return 20;
  return 99;
}

export function u14CohortBirthYear(seasonYear) {
  return Number(seasonYear) - 12;
}

export function isU14LowerGroupPlayup(birthYear, seasonYear) {
  const by = Number(birthYear);
  const y = Number(seasonYear);
  if (!Number.isFinite(by) || !Number.isFinite(y)) return false;
  if (by === u14CohortBirthYear(y)) return false;
  const nat = naturalAgeCode(by, y);
  return nat === 12 || nat === 13;
}

export function countU14LowerPlayups(members, seasonYear, excludeAthleteId = null) {
  let n = 0;
  for (const m of members || []) {
    if (excludeAthleteId != null && Number(m.athlete_id) === Number(excludeAthleteId)) continue;
    const by = Number(m.birth_year);
    if (!Number.isFinite(by)) continue;
    if (isU14LowerGroupPlayup(by, seasonYear)) n += 1;
  }
  return n;
}

export function allowedAgeCodes(birthYear, seasonYear) {
  const nat = naturalAgeCode(birthYear, seasonYear);
  if (nat == null) return new Set();
  const idx = AGE_LADDER.indexOf(nat);
  const allowed = new Set([nat]);
  if (idx >= 0 && idx + 1 < AGE_LADDER.length) allowed.add(AGE_LADDER[idx + 1]);
  if (nat === 12 || nat === 13) allowed.add(14);
  // Мъже/Жени — всички възрасти.
  allowed.add(99);
  return allowed;
}

export function athleteFitsAgeGroup(
  birthYear,
  seasonYear,
  age,
  ageGroup,
  rosterMembers = null,
  excludeAthleteId = null,
) {
  const code = resolveAgeCode(age, ageGroup);
  // Мъже / Жени: без възрастово ограничение (полът се гледа на сървъра).
  if (code >= 99) return { ok: true, reason: null };
  const by = Number(birthYear);
  if (!Number.isFinite(by)) return { ok: false, reason: "липсва година на раждане" };
  const allowed = allowedAgeCodes(by, seasonYear);
  if (!allowed.has(code)) {
    const nat = naturalAgeCode(by, seasonYear);
    return {
      ok: false,
      reason: `родени ${by} са за ${ageGroupLabel(nat)}, не за ${ageGroupLabel(code)}`,
    };
  }
  if (code === 14 && isU14LowerGroupPlayup(by, seasonYear) && Array.isArray(rosterMembers)) {
    const already = countU14LowerPlayups(rosterMembers, seasonYear, excludeAthleteId);
    if (already >= U14_LOWER_PLAYUP_MAX) {
      return {
        ok: false,
        reason: `В Под 14 са допустими най-много ${U14_LOWER_PLAYUP_MAX} от по-ниски групи (в отбора: ${already}).`,
      };
    }
  }
  return { ok: true, reason: null };
}

export function ageRuleHint(seasonYear, age, ageGroup) {
  const y = Number(seasonYear);
  const code = resolveAgeCode(age, ageGroup);
  const label = ageGroupLabel(code);
  if (code >= 99) {
    return `${label}: всички състезатели от клуба със същия пол (без ограничение по възраст).`;
  }
  if (code === 14) {
    const cohort = u14CohortBirthYear(y);
    return (
      `${label} сезон ${y}: родени ${cohort} + до ${U14_LOWER_PLAYUP_MAX} от по-ниски (мини/детски). ` +
      "Останалите групи: своя или една стъпка нагоре."
    );
  }
  const years = [];
  for (let by = y - 50; by <= y; by += 1) {
    if (allowedAgeCodes(by, y).has(code)) years.push(by);
  }
  if (!years.length) return `${label}: няма допустими години на раждане.`;
  const lo = years[0];
  const hi = years[years.length - 1];
  const band = lo === hi ? `родени ${lo}` : `родени ${lo}–${hi}`;
  return `${label} сезон ${y}: ${band}. Своя група или една стъпка нагоре.`;
}
