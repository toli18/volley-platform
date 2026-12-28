/**
 * Shared live-stat groups, grades, phase rules, and POST action names.
 * Action strings stay identical to the live stat API.
 */

export const MATCH_STAT_GROUPS_LEFT = [
  {
    id: "attack",
    label: "Атака",
    ctx: "always",
    requirePlayer: true,
    options: [
      { action: "kill", label: "#", hint: "Точка", tone: "good" },
      { action: "attack_zero", label: "!", hint: "В игра", tone: "neutral" },
      { action: "attack_error", label: "=", hint: "Грешка", tone: "bad" },
    ],
  },
  {
    id: "serve",
    label: "Сервис",
    ctx: "serve",
    requirePlayer: false,
    options: [
      { action: "ace", label: "#", hint: "Ас", tone: "good" },
      { action: "serve_in", label: "!", hint: "В игра", tone: "neutral" },
      { action: "error", label: "=", hint: "Грешка", tone: "bad" },
    ],
  },
  {
    id: "block",
    label: "Блок",
    ctx: "always",
    requirePlayer: true,
    options: [
      { action: "block", label: "#", hint: "Точка", tone: "good" },
      { action: "block_touch", label: "!", hint: "В игра", tone: "neutral" },
      { action: "block_error", label: "=", hint: "Блок-аут", tone: "bad" },
    ],
  },
  {
    id: "opp_attack",
    label: "Ат.OPP",
    ctx: "always",
    requirePlayer: false,
    action: "opp_point",
    tone: "bad",
  },
  {
    id: "opp_error",
    label: "Гр.OPP",
    ctx: "always",
    requirePlayer: false,
    action: "opp_error",
    tone: "good",
  },
  {
    id: "indiv_error",
    label: "Гр.Инд",
    ctx: "always",
    requirePlayer: true,
    action: "indiv_error",
    tone: "bad",
  },
];

export const MATCH_STAT_GROUPS_RIGHT = [
  {
    id: "pass",
    label: "Поср.",
    ctx: "receive",
    requirePlayer: true,
    options: [
      { action: "pass_3", label: "#", hint: "Перф.", tone: "good" },
      { action: "pass_2", label: "+", hint: "Добра", tone: "plus" },
      { action: "pass_1", label: "−", hint: "Слабо", tone: "minus" },
      { action: "pass_error", label: "=", hint: "Грешка", tone: "bad" },
    ],
  },
  {
    id: "set",
    label: "Вдиг.",
    ctx: "always",
    requirePlayer: true,
    options: [
      { action: "set_hash", label: "#", hint: "Перф.", tone: "good" },
      { action: "set_plus", label: "+", hint: "Добра", tone: "plus" },
      { action: "set_minus", label: "−", hint: "Слабо", tone: "minus" },
      { action: "set_error", label: "=", hint: "Грешка", tone: "bad" },
    ],
  },
  {
    id: "dig",
    label: "Защита",
    ctx: "always",
    requirePlayer: true,
    options: [
      { action: "dig_plus", label: "+", hint: "Добра", tone: "plus" },
      { action: "dig_zero", label: "!", hint: "В игра", tone: "neutral" },
      { action: "dig_minus", label: "−", hint: "Прехв.", tone: "minus" },
    ],
  },
  {
    id: "free_ball",
    label: "Free",
    ctx: "always",
    requirePlayer: true,
    action: "free_ball",
    tone: "neutral",
  },
];

/** Personal groups shown on the tapped player. */
export const MATCH_PERSONAL_STAT_GROUPS = [
  MATCH_STAT_GROUPS_LEFT[0],
  MATCH_STAT_GROUPS_LEFT[1],
  MATCH_STAT_GROUPS_LEFT[2],
  MATCH_STAT_GROUPS_LEFT[5],
  MATCH_STAT_GROUPS_RIGHT[0],
  MATCH_STAT_GROUPS_RIGHT[1],
  MATCH_STAT_GROUPS_RIGHT[2],
  MATCH_STAT_GROUPS_RIGHT[3],
];

/** Team actions that do not need a selected player. */
export const MATCH_TEAM_STAT_ACTIONS = [
  { id: "opp_attack", label: "Ат.OPP", action: "opp_point", tone: "bad" },
  { id: "opp_error", label: "Гр.OPP", action: "opp_error", tone: "good" },
  { id: "our_point", label: "Точка", action: "our_point", tone: "good" },
];

export const SERVE_TERMINAL_ACTIONS = new Set(["ace", "serve_in", "error"]);

function flattenGroups(groups) {
  const out = [];
  for (const g of groups) {
    if (g.options?.length) {
      for (const opt of g.options) {
        out.push({ action: opt.action, label: `${g.label} ${opt.label}`, tone: opt.tone, ctx: g.ctx });
      }
    } else if (g.action) {
      out.push({ action: g.action, label: g.label, tone: g.tone || "neutral", ctx: g.ctx });
    }
  }
  return out;
}

export const MATCH_STAT_SIDE_LEFT = flattenGroups(MATCH_STAT_GROUPS_LEFT);
export const MATCH_STAT_SIDE_RIGHT = flattenGroups(MATCH_STAT_GROUPS_RIGHT);

export const MATCH_ACTION_LABEL = {
  kill: "Атака #",
  attack_zero: "Атака 0",
  attack_error: "Атака −",
  ace: "Ас #",
  serve_in: "Сервис 0",
  error: "Грешка сервис",
  block: "Блок #",
  block_touch: "Блок touch / 0",
  block_error: "Блок −",
  dig: "Защита",
  dig_plus: "Защита +",
  dig_zero: "Защита 0",
  dig_minus: "Защита −",
  set_hash: "Вдигане #",
  set_plus: "Вдигане +",
  set_minus: "Вдигане −",
  set_error: "Грешка вдигане",
  pass_1: "Пос. −",
  pass_2: "Пос. +",
  pass_3: "Пос. #",
  pass_error: "Грешка поср.",
  free_ball: "Free ball",
  opp_point: "Атака / точка на противника",
  our_point: "Точка НИЕ",
  opp_error: "Грешка на противника",
  team_error: "Отборна грешка",
  indiv_error: "Индивидуална грешка (мрежа, улавяне, двойно, линия…)",
  substitution: "Смяна",
};

export const SCORE_ACTIONS = new Set([
  "kill",
  "ace",
  "block",
  "our_point",
  "opp_error",
  "attack_error",
  "error",
  "pass_error",
  "opp_point",
  "team_error",
  "indiv_error",
  "block_error",
  "set_error",
]);

export function actionAffectsScore(action) {
  return SCORE_ACTIONS.has(action);
}

export function actionEnabledForPhase(ctx, phase) {
  if (!ctx || ctx === "always") return true;
  if (phase === "base") return true;
  if (ctx === "serve") return phase === "serve";
  if (ctx === "receive") return phase === "receive";
  return true;
}

export function isLiberoRole(role) {
  const key = String(role || "").toUpperCase();
  return key === "L" || key === "Л";
}

export function isLiberoPlayer(player) {
  return isLiberoRole(player?.role) || isLiberoRole(player?.position);
}

export function personalGroupsForPhase(phase, { zone = null, role = null } = {}) {
  let groups = MATCH_PERSONAL_STAT_GROUPS.filter((g) => actionEnabledForPhase(g.ctx, phase));
  if (isLiberoRole(role)) {
    groups = groups.filter((g) => g.id !== "serve" && g.id !== "block");
  }
  if (phase === "serve" && Number(zone) === 1 && !isLiberoRole(role)) {
    return groups.filter((g) => g.id === "serve");
  }
  if (phase === "serve") {
    return groups.filter((g) => g.id !== "serve");
  }
  return groups;
}

export const GRADE_LEGEND = [
  { symbol: "#", hint: "Точка", tone: "good" },
  { symbol: "+", hint: "Позитивно", tone: "plus" },
  { symbol: "!", hint: "В игра", tone: "neutral" },
  { symbol: "−", hint: "Негативно", tone: "minus" },
  { symbol: "=", hint: "Грешка", tone: "bad" },
];

export function gradeTone(grade) {
  const label = String(grade?.label || "");
  if (label === "#") return "good";
  if (label === "+") return "plus";
  if (label === "!" || label === "0") return "neutral";
  if (label === "−" || label === "-") return "minus";
  if (label === "=" || label === "Гр") return "bad";
  return grade?.tone || "neutral";
}

export function findStatGroup(groupId) {
  return MATCH_PERSONAL_STAT_GROUPS.find((g) => g.id === groupId) || null;
}

export function findGrade(action) {
  const key = String(action || "");
  for (const group of MATCH_PERSONAL_STAT_GROUPS) {
    const grade = group.options?.find((opt) => opt.action === key);
    if (grade) return grade;
  }
  return null;
}

export function gradeEventLabel(action) {
  const grade = findGrade(action);
  if (!grade) return MATCH_ACTION_LABEL[action] || action || "";
  return grade.hint ? `${grade.label} ${grade.hint}` : grade.label;
}
