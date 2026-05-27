/**
 * Trading Journal: wpisy dzienne, streak, kalendarz aktywności, tygodniowy cel Pn–Pt (5 dni),
 * cele własne (tekst) oraz opcjonalnie cele mierzalne vs statement (OverviewStats).
 * Persystencja per profil — nie jest powiązana z pojedynczym statementem.
 */

import { getJournalProfileKey } from "./auth";
import { OVERVIEW_BE_DEFAULT, computeOverviewStats, type OverviewStats, type RowInput } from "./overviewStats";
import { getUserStorageItem, setUserStorageItem } from "./userStorage";

export const JOURNAL_STORAGE_KEY = "tradesis_journal_v1";
/** Minimalna długość treści, żeby dzień liczył się do streak (jak w planie ~20–40). */
export const JOURNAL_MIN_CONTENT_LENGTH = 30;

export type GoalComparator = "gte" | "lte";

/** Metryki porównywalne z `computeOverviewStats` (i liczba trade’ów). */
export type GoalMetric =
  | ""
  | "tradeWinPct"
  | "profitFactor"
  | "avgWinLossRatio"
  | "maxDrawdown"
  | "totalNet"
  | "expectancy"
  | "recoveryFactor"
  | "tradeCount";

export type JournalGoal = {
  id: string;
  metric: GoalMetric;
  target: number;
  comparator: GoalComparator;
};

export type GoalEvalStatus = "met" | "not_met" | "no_data";

export type GoalEvalResult = {
  goalId: string;
  status: GoalEvalStatus;
  actualValue: number | null;
  detail?: string;
};

export type JournalEntry = {
  id: string;
  dayISO: string;
  content: string;
  updatedAt: string;
};

export type GoalsPeriod = {
  startISO: string;
  endISO: string;
};

export type JournalStreak = {
  current: number;
  best: number;
  /** Ostatni dzień kalendarzowy (lokalny YYYY-MM-DD), który podbił streak. */
  lastStreakDayISO: string | null;
};

/** Wpis historii treści celu własnego (snapshot przy zapisie). */
export type CustomJournalGoalHistoryEntry = {
  savedAt: string;
  text: string;
};

/** Cel opisowy użytkownika (niepowiązany ze statystykami importu). */
export type CustomJournalGoal = {
  id: string;
  /** Treść celu — użytkownik sam ocenia realizację. */
  text: string;
  /** Aktywny = w użyciu; wstrzymany = świadomie odłożony. */
  lifecycle: "active" | "paused";
  /** Ostatnie wersje tekstu (max ~30 wpisów na cel). */
  history: CustomJournalGoalHistoryEntry[];
};

export type JournalState = {
  profileKey: string;
  entries: JournalEntry[];
  goalsPeriod: GoalsPeriod;
  goals: JournalGoal[];
  /** Do 3 celów tekstowych (osobiste), niezależnych od KPI z aplikacji. */
  customGoals: CustomJournalGoal[];
  streak: JournalStreak;
  /** Dni z poprawnym wpisem (streak / heatmap), unikalne YYYY-MM-DD lokalne. */
  completedDays: string[];
  goalResults: GoalEvalResult[];
  lastEvaluationAt: string | null;
};

export type PositionLike = {
  profit: number;
  openTime: Date;
  closeTime: Date | null;
  volume: number;
};

const GOAL_METRIC_OPTIONS: { value: GoalMetric; label: string }[] = [
  { value: "", label: "-- no goal --" },
  { value: "tradeWinPct", label: "Win rate (%)" },
  { value: "profitFactor", label: "Profit factor" },
  { value: "avgWinLossRatio", label: "Avg R:R (avg win / avg loss)" },
  { value: "maxDrawdown", label: "Max drawdown (USD)" },
  { value: "totalNet", label: "Net profit (USD)" },
  { value: "expectancy", label: "Expectancy (USD)" },
  { value: "recoveryFactor", label: "Recovery factor" },
  { value: "tradeCount", label: "Position count" },
];

const defaultGoalsPeriod = (): GoalsPeriod => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const toISO = (d: Date) => localDayISO(d);
  return { startISO: toISO(start), endISO: toISO(end) };
};

const newId = () => `${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 10)}`;

/** Klucz persystencji — izolowany per zalogowane konto (nie współdzielony między użytkownikami). */
export function journalProfileKeyFromStorage(): string {
  return getJournalProfileKey();
}

function loadJournalMap(): Record<string, JournalState> {
  try {
    const raw = getUserStorageItem(JOURNAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, JournalState>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveJournalMap(map: Record<string, JournalState>) {
  setUserStorageItem(JOURNAL_STORAGE_KEY, JSON.stringify(map));
}

export function defaultJournalState(profileKey: string): JournalState {
  const period = defaultGoalsPeriod();
  return {
    profileKey,
    entries: [],
    goalsPeriod: period,
    goals: [
      { id: newId(), metric: "", target: 0, comparator: "gte" },
      { id: newId(), metric: "", target: 0, comparator: "gte" },
      { id: newId(), metric: "", target: 0, comparator: "gte" },
    ],
    customGoals: [
      { id: newId(), text: "", lifecycle: "active", history: [] },
      { id: newId(), text: "", lifecycle: "active", history: [] },
      { id: newId(), text: "", lifecycle: "active", history: [] },
    ],
    streak: { current: 0, best: 0, lastStreakDayISO: null },
    completedDays: [],
    goalResults: [],
    lastEvaluationAt: null,
  };
}

export function loadJournalState(profileKey: string): JournalState {
  const map = loadJournalMap();
  const raw = map[profileKey];
  if (!raw || typeof raw !== "object") return defaultJournalState(profileKey);

  const merged = defaultJournalState(profileKey);
  merged.entries = Array.isArray(raw.entries) ? raw.entries : [];
  merged.goalsPeriod =
    raw.goalsPeriod &&
    typeof raw.goalsPeriod.startISO === "string" &&
    typeof raw.goalsPeriod.endISO === "string"
      ? raw.goalsPeriod
      : merged.goalsPeriod;
  merged.goals =
    Array.isArray(raw.goals) && raw.goals.length > 0
      ? raw.goals.slice(0, 3).map((g) => ({
          id: typeof g?.id === "string" ? g.id : newId(),
          metric: (g?.metric as GoalMetric) ?? "",
          target: typeof g?.target === "number" && Number.isFinite(g.target) ? g.target : 0,
          comparator: g?.comparator === "lte" ? "lte" : "gte",
        }))
      : merged.goals;
  while (merged.goals.length < 3) {
    merged.goals.push({ id: newId(), metric: "", target: 0, comparator: "gte" });
  }
  merged.customGoals =
    Array.isArray(raw.customGoals) && raw.customGoals.length > 0
      ? raw.customGoals.slice(0, 3).map((g) => {
          const id = typeof g?.id === "string" ? g.id : newId();
          const text = typeof g?.text === "string" ? g.text : "";
          const lifecycle = g?.lifecycle === "paused" ? "paused" : "active";
          let history: CustomJournalGoalHistoryEntry[] = [];
          if (Array.isArray((g as CustomJournalGoal)?.history)) {
            history = ((g as CustomJournalGoal).history ?? [])
              .filter(
                (h): h is CustomJournalGoalHistoryEntry =>
                  !!h && typeof h.savedAt === "string" && typeof h.text === "string",
              )
              .slice(-30);
          }
          if (history.length === 0 && text.trim()) {
            history = [{ savedAt: new Date().toISOString(), text }];
          }
          return { id, text, lifecycle, history };
        })
      : merged.customGoals;
  while (merged.customGoals.length < 3) {
    merged.customGoals.push({ id: newId(), text: "", lifecycle: "active", history: [] });
  }
  merged.streak =
    raw.streak &&
    typeof raw.streak.current === "number" &&
    typeof raw.streak.best === "number"
      ? {
          current: raw.streak.current,
          best: raw.streak.best,
          lastStreakDayISO:
            typeof raw.streak.lastStreakDayISO === "string" || raw.streak.lastStreakDayISO === null
              ? raw.streak.lastStreakDayISO
              : null,
        }
      : merged.streak;
  merged.completedDays = Array.isArray(raw.completedDays) ? [...new Set(raw.completedDays)] : [];
  merged.goalResults = Array.isArray(raw.goalResults) ? raw.goalResults : [];
  merged.lastEvaluationAt =
    typeof raw.lastEvaluationAt === "string" || raw.lastEvaluationAt === null ? raw.lastEvaluationAt : null;
  merged.profileKey = profileKey;
  return reconcileJournalCompletionState(merged);
}

/** Dni YYYY-MM-DD z wpisem spełniającym minimalną długość (po trim). */
function qualifyingDayISOsFromEntries(entries: JournalEntry[]): Set<string> {
  const s = new Set<string>();
  for (const e of entries) {
    if (e.content.trim().length >= JOURNAL_MIN_CONTENT_LENGTH) {
      s.add(e.dayISO);
    }
  }
  return s;
}

/** Najdłuższy ciąg kolejnych dni kalendarzowych w posortowanej rosnąco liście ISO. */
function longestConsecutiveStreak(sortedAsc: string[]): number {
  if (sortedAsc.length === 0) return 0;
  let maxR = 1;
  let run = 1;
  for (let i = 1; i < sortedAsc.length; i += 1) {
    const gap = calendarDaysBetweenEarlierAndLater(sortedAsc[i - 1]!, sortedAsc[i]!);
    if (gap === 1) {
      run += 1;
      maxR = Math.max(maxR, run);
    } else {
      run = 1;
    }
  }
  return maxR;
}

/** Długość łańcucha kolejnych dni z końcem w `endISO` (wszystkie muszą być w `set`). */
function streakChainEndingAt(endISO: string, set: Set<string>): number {
  let n = 0;
  const start = parseLocalDay(endISO);
  let d = start ? new Date(start.getFullYear(), start.getMonth(), start.getDate()) : null;
  while (d) {
    const iso = localDayISO(d);
    if (!set.has(iso)) break;
    n += 1;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/**
 * Spójny zestaw `completedDays` i streak wyłącznie z treści wpisów (≥ min. znaków).
 * Naprawia sytuacje, gdy localStorage miał rozjazd względem faktycznych wpisów.
 */
export function reconcileJournalCompletionState(state: JournalState): JournalState {
  const qualifying = qualifyingDayISOsFromEntries(state.entries);
  const completedDays = [...qualifying].sort();
  const sortedAsc = completedDays;

  let current = 0;
  let lastStreakDayISO: string | null = null;
  if (sortedAsc.length > 0) {
    const last = sortedAsc[sortedAsc.length - 1]!;
    current = streakChainEndingAt(last, qualifying);
    lastStreakDayISO = current > 0 ? last : null;
  }

  const longestRun = longestConsecutiveStreak(sortedAsc);
  const best = Math.max(state.streak.best, longestRun, current);

  return {
    ...state,
    completedDays,
    streak: { current, best, lastStreakDayISO },
  };
}

export function saveJournalState(profileKey: string, state: JournalState) {
  const map = loadJournalMap();
  map[profileKey] = { ...state, profileKey };
  saveJournalMap(map);
}

/** Dzień kalendarzowy w strefie lokalnej jako YYYY-MM-DD. */
export function localDayISO(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Ile dni wstecz (włącznie z dzisiaj) można wybrać przy wpisie dziennika. */
export const JOURNAL_ENTRY_DAY_LOOKBACK = 5;

/** Min./maks. data pola wpisu: [dzisiaj − lookback, dzisiaj]. */
export function journalEntryDateBounds(): { minISO: string; maxISO: string } {
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const min = new Date(today);
  min.setDate(min.getDate() - JOURNAL_ENTRY_DAY_LOOKBACK);
  return { minISO: localDayISO(min), maxISO: localDayISO(today) };
}

export function clampDayISOToJournalBounds(dayISO: string): string {
  const { minISO, maxISO } = journalEntryDateBounds();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayISO)) return maxISO;
  if (dayISO < minISO) return minISO;
  if (dayISO > maxISO) return maxISO;
  return dayISO;
}

/** Ustawia widok miesiąca kalendarza aktywności tak, aby zawierał podany dzień. */
export function setJournalCalendarMonthToDayISO(dayISO: string): void {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayISO.trim());
  if (!m) return;
  sessionStorage.setItem(JOURNAL_SESSION_CAL_YM, `${m[1]}-${m[2]}`);
}

function parseLocalDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Różnica w dniach kalendarzowych między dwoma datami lokalnymi YYYY-MM-DD. */
export function calendarDaysBetweenEarlierAndLater(earlierISO: string, laterISO: string): number {
  const a = parseLocalDay(earlierISO);
  const b = parseLocalDay(laterISO);
  if (!a || !b) return NaN;
  const diff = (b.getTime() - a.getTime()) / 86400000;
  return Math.round(diff);
}

export function defaultComparatorForMetric(metric: GoalMetric): GoalComparator {
  if (metric === "maxDrawdown") return "lte";
  return "gte";
}

/** Pozycje z zamknięciem/open w [start, end] według closeTime ?? openTime. */
export function filterPositionsForGoalsPeriod(positions: PositionLike[], period: GoalsPeriod): PositionLike[] {
  if (!period.startISO || !period.endISO) return [];
  const start = new Date(`${period.startISO}T00:00:00`);
  const end = new Date(`${period.endISO}T23:59:59.999`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  return positions.filter((p) => {
    const t = p.closeTime ?? p.openTime;
    return t >= start && t <= end;
  });
}

function positionsToRows(positions: PositionLike[]): RowInput[] {
  return positions.map((p) => ({
    profit: p.profit,
    openTime: p.openTime,
    closeTime: p.closeTime,
    volume: p.volume,
  }));
}

function statValueForMetric(stats: OverviewStats, metric: GoalMetric): number | null {
  switch (metric) {
    case "tradeWinPct":
      return stats.tradeWinPct;
    case "profitFactor":
      return stats.profitFactor;
    case "avgWinLossRatio":
      return stats.avgWinLossRatio;
    case "maxDrawdown":
      return stats.maxDrawdown;
    case "totalNet":
      return stats.totalNet;
    case "expectancy":
      return stats.expectancy;
    case "recoveryFactor":
      return stats.recoveryFactor;
    case "tradeCount":
      return stats.tradeCount;
    default:
      return null;
  }
}

/**
 * Ocena celów dla już przefiltrowanych pozycji (np. tylko okres celów).
 * @returns zaktualizowany stan z goalResults i lastEvaluationAt.
 */
export function evaluateJournalGoals(state: JournalState, positionsInPeriod: PositionLike[], breakEvenUsd: number): JournalState {
  const be = Number.isFinite(breakEvenUsd) && breakEvenUsd >= 0 ? breakEvenUsd : OVERVIEW_BE_DEFAULT;
  const rows = positionsToRows(positionsInPeriod);
  const stats = computeOverviewStats(rows, be);
  const evaluatedAt = new Date().toISOString();
  const results: GoalEvalResult[] = [];

  for (const goal of state.goals.slice(0, 3)) {
    if (!goal.metric) {
      results.push({ goalId: goal.id, status: "no_data", actualValue: null, detail: "No metric selected." });
      continue;
    }
    if (stats.tradeCount === 0) {
      results.push({
        goalId: goal.id,
        status: "no_data",
        actualValue: null,
        detail: "No positions in selected period (after date filter).",
      });
      continue;
    }

    const raw = statValueForMetric(stats, goal.metric);
    if (raw === null || !Number.isFinite(raw)) {
      results.push({ goalId: goal.id, status: "no_data", actualValue: null });
      continue;
    }

    let actual = raw;
    let detail: string | undefined;

    if (goal.metric === "profitFactor" && stats.totalLossesAbs <= 0 && stats.totalProfits > 0) {
      actual = stats.profitFactor;
    }
    if (goal.metric === "avgWinLossRatio" && stats.losses === 0 && stats.wins > 0) {
      detail = "No losses - R:R is unlimited (goal treated as met when there are wins).";
    }

    const cmp = goal.comparator === "lte" ? raw <= goal.target : raw >= goal.target;
    if (goal.metric === "profitFactor" && stats.totalLossesAbs <= 0 && stats.classifiedCount === 0) {
      results.push({
        goalId: goal.id,
        status: "no_data",
        actualValue: raw,
        detail: "No losses in sample - PF has no classical definition.",
      });
      continue;
    }

    const met =
      goal.metric === "avgWinLossRatio" && stats.losses === 0 && stats.wins > 0 ? true : cmp;

    results.push({
      goalId: goal.id,
      status: met ? "met" : "not_met",
      actualValue: actual,
      detail,
    });
  }

  return {
    ...state,
    goalResults: results,
    lastEvaluationAt: evaluatedAt,
  };
}

/** Upsert jednego wpisu na dzień (ostatnia wersja wygrywa). Streak / completedDays z rekonsyliacji wpisów. */
export function upsertJournalEntry(state: JournalState, dayISO: string, content: string): JournalState {
  const idx = state.entries.findIndex((e) => e.dayISO === dayISO);
  const updatedAt = new Date().toISOString();
  let next: JournalState;
  if (idx >= 0) {
    const entries = [...state.entries];
    entries[idx] = { ...entries[idx], content, updatedAt };
    next = { ...state, entries };
  } else {
    next = {
      ...state,
      entries: [...state.entries, { id: newId(), dayISO, content, updatedAt }],
    };
  }
  return reconcileJournalCompletionState(next);
}

export function persistGoalEvaluationAfterImport(
  getActivePositions: () => PositionLike[],
  breakEvenUsd: number,
): void {
  const profileKey = journalProfileKeyFromStorage();
  let state = loadJournalState(profileKey);
  const inPeriod = filterPositionsForGoalsPeriod(getActivePositions(), state.goalsPeriod);
  state = evaluateJournalGoals(state, inPeriod, breakEvenUsd);
  saveJournalState(profileKey, state);
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Etykieta czasu dla historii celów własnych (PL). */
function formatCustomGoalHistoryTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
    return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(d);
  } catch {
    return iso.slice(0, 16);
  }
}

function formatMetricActual(metric: GoalMetric, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (metric === "tradeWinPct") return `${value.toFixed(1)}%`;
  if (metric === "totalNet" || metric === "expectancy" || metric === "maxDrawdown") return value.toFixed(2);
  if (metric === "tradeCount") return String(Math.round(value));
  return value >= 999 && metric === "profitFactor" ? "∞" : value.toFixed(2);
}

function goalStatusLabel(status: GoalEvalStatus): string {
  if (status === "met") return "✓ Goal met";
  if (status === "not_met") return "✗ Below target";
  return "○ No data";
}

/** Krótka etykieta na pasku filtrów (Custom Dashboard). */
function metricStripAbbr(metric: GoalMetric): string {
  switch (metric) {
    case "tradeWinPct":
      return "WR";
    case "profitFactor":
      return "PF";
    case "avgWinLossRatio":
      return "R:R";
    case "maxDrawdown":
      return "DD";
    case "totalNet":
      return "Net";
    case "expectancy":
      return "EXP";
    case "recoveryFactor":
      return "RF";
    case "tradeCount":
      return "N";
    default:
      return "?";
  }
}

/**
 * Kompaktowy pasek statusu celów KPI na filter strip — tylko gdy użytkownik ustawił ≥1 metrykę.
 * Ocena na bieżąco z aktywnego statementu (bez zapisu do localStorage).
 */
export function renderJournalKpiFilterStripHtml(
  getActivePositions: () => PositionLike[],
  breakEvenUsd: number,
): string {
  const state = loadJournalState(journalProfileKeyFromStorage());
  const configured = state.goals.filter((g) => g.metric);
  if (configured.length === 0) return "";

  const inPeriod = filterPositionsForGoalsPeriod(getActivePositions(), state.goalsPeriod);
  const evaluated = evaluateJournalGoals(state, inPeriod, breakEvenUsd);

  const pills = configured.map((goal) => {
    const res = evaluated.goalResults.find((r) => r.goalId === goal.id);
    const status = res?.status ?? "no_data";
    const pillClass =
      status === "met"
        ? "journal-kpi-pill--met"
        : status === "not_met"
          ? "journal-kpi-pill--fail"
          : "journal-kpi-pill--na";
    const abbr = metricStripAbbr(goal.metric);
    const comp = goal.comparator === "lte" ? "≤" : "≥";
    const actualStr =
      res?.actualValue != null && goal.metric ? formatMetricActual(goal.metric, res.actualValue) : "—";
  const title = `${GOAL_METRIC_OPTIONS.find((o) => o.value === goal.metric)?.label ?? abbr}: ${comp} ${goal.target} · now ${actualStr} · ${goalStatusLabel(status)}`;
    return `<span class="journal-kpi-pill ${pillClass}" title="${escapeHtml(title)}">${escapeHtml(abbr)}</span>`;
  });

  return `<div class="filter-strip-journal-kpi filter-strip-journal-kpi--nav" role="button" tabindex="0" aria-label="Go to journal - KPI goals" title="Click: journal, KPI goals section">
  <span class="filter-strip-journal-kpi-label">KPI</span>
  ${pills.join("")}
</div>`;
}

export const JOURNAL_SESSION_CAL_YM = "journal_cal_ym";
export const JOURNAL_SESSION_PREVIEW_DAY = "journal_preview_day";

/** Poniedziałek tygodnia zawierającego `ref` (czas lokalny). */
export function getMondayOfWeek(ref: Date): Date {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const dayMon0 = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dayMon0);
  return d;
}

/** Miesąc widoku kalendarza z sessionStorage (`YYYY-MM`) lub bieżący. */
export function parseJournalViewMonthFromSession(): { year: number; monthIndex: number } {
  try {
    const raw = sessionStorage.getItem(JOURNAL_SESSION_CAL_YM);
    if (!raw || !/^\d{4}-\d{2}$/.test(raw)) throw new Error("bad");
    const [ys, ms] = raw.split("-");
    const year = Number(ys);
    const monthIndex = Number(ms) - 1;
    if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11) throw new Error("range");
    return { year, monthIndex };
  } catch {
    const n = new Date();
    return { year: n.getFullYear(), monthIndex: n.getMonth() };
  }
}

export function formatJournalYm(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

export function shiftJournalMonth(year: number, monthIndex: number, delta: number): { year: number; monthIndex: number } {
  const d = new Date(year, monthIndex + delta, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

const WEEKDAY_HEADERS_PL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/**
 * Siatka miesiąca (Pn pierwsza kolumna): aktywne dni z `completedDays`.
 */
export function buildMonthActivityCalendarHtml(
  year: number,
  monthIndex: number,
  completedDays: Set<string>,
): string {
  const first = new Date(year, monthIndex, 1);
  const lastDate = new Date(year, monthIndex + 1, 0).getDate();
  const pad = (first.getDay() + 6) % 7;
  const cells: string[] = [];
  for (let i = 0; i < pad; i += 1) {
    cells.push(`<div class="journal-cal-cell journal-cal-cell--pad" aria-hidden="true"></div>`);
  }
  for (let d = 1; d <= lastDate; d += 1) {
    const dt = new Date(year, monthIndex, d);
    const iso = localDayISO(dt);
    const done = completedDays.has(iso);
    const wd = dt.getDay();
    const weekend = wd === 0 || wd === 6;
    cells.push(`<div class="journal-cal-cell${done ? " journal-cal-cell--done" : ""}${weekend ? " journal-cal-cell--weekend" : ""}" title="${escapeHtml(iso)}">
  <span class="journal-cal-daynum">${d}</span>
</div>`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(`<div class="journal-cal-cell journal-cal-cell--pad" aria-hidden="true"></div>`);
  }
  const head = WEEKDAY_HEADERS_PL.map((h) => `<div class="journal-cal-head">${h}</div>`).join("");
  const grid = cells.join("");
  return `<div class="journal-cal-weekdays">${head}</div><div class="journal-cal-grid">${grid}</div>`;
}

/** Pięć kropek Pn–Pt dla bieżącego tygodnia; zaliczenie = wpis we wszystkie 5 dni robocze. */
export function buildWeekdayWorkweekStripHtml(completedDays: Set<string>): {
  html: string;
  workdaysDone: number;
  weekComplete: boolean;
} {
  const mon = getMondayOfWeek(new Date());
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;
  let workdaysDone = 0;
  const dots = labels
    .map((label, i) => {
      const dt = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
      const iso = localDayISO(dt);
      const done = completedDays.has(iso);
      if (done) workdaysDone += 1;
      return `<div class="journal-week-dot-wrap">
  <span class="journal-week-dot${done ? " journal-week-dot--on" : ""}" role="img" aria-label="${label} ${done ? "done" : "empty"}"></span>
  <span class="journal-week-dot-label">${label}</span>
</div>`;
    })
    .join("");
  const weekComplete = workdaysDone >= 5;
  const status = weekComplete
    ? "Week completed - entries on all workdays."
    : `${workdaysDone}/5 workdays with an entry (min. ${JOURNAL_MIN_CONTENT_LENGTH} chars).`;
  const html = `<div class="journal-week-dots-row">${dots}</div>
<p class="journal-week-dots-status${weekComplete ? " journal-week-dots-status--ok" : ""}">${escapeHtml(status)}</p>`;
  return { html, workdaysDone, weekComplete };
}

export type JournalViewModel = {
  state: JournalState;
  /** Wybrany dzień w edytorze (może pochodzić z listy wpisów). */
  editorDayISO: string | null;
  positionsInGoalPeriod: number;
  evaluated: JournalState;
};

export function prepareJournalViewModel(
  positions: PositionLike[],
  breakEvenUsd: number,
  editorDayISO?: string | null,
): JournalViewModel {
  const profileKey = journalProfileKeyFromStorage();
  const state = loadJournalState(profileKey);
  const inPeriod = filterPositionsForGoalsPeriod(positions, state.goalsPeriod);
  const evaluated = evaluateJournalGoals(state, inPeriod, breakEvenUsd);
  return {
    state,
    editorDayISO: editorDayISO && /^\d{4}-\d{2}-\d{2}$/.test(editorDayISO) ? editorDayISO : null,
    positionsInGoalPeriod: inPeriod.length,
    evaluated,
  };
}

export function renderJournalInnerHtml(vm: JournalViewModel): string {
  const { evaluated: s, positionsInGoalPeriod, editorDayISO } = vm;
  const entryForDay = (iso: string) => s.entries.find((e) => e.dayISO === iso);
  const bounds = journalEntryDateBounds();
  const selectedDay = clampDayISOToJournalBounds(editorDayISO ?? bounds.maxISO);
  const draftContent = entryForDay(selectedDay)?.content ?? "";

  const goalsHtml = s.goals
    .slice(0, 3)
    .map((goal, index) => {
      const res = s.goalResults.find((r) => r.goalId === goal.id);
      const statusClass =
        res?.status === "met" ? "journal-goal-row--met" : res?.status === "not_met" ? "journal-goal-row--fail" : "journal-goal-row--na";
      const opts = GOAL_METRIC_OPTIONS.map(
        (o) => `<option value="${o.value}" ${goal.metric === o.value ? "selected" : ""}>${escapeHtml(o.label)}</option>`,
      ).join("");
      const comp = goal.comparator === "lte" ? "≤" : "≥";
      const hint = res ? `${goalStatusLabel(res.status)} (${comp} ${goal.target})` : "";
      const actual =
        res && res.actualValue !== null && goal.metric
          ? formatMetricActual(goal.metric, res.actualValue)
          : "—";
      const kpiStatus = res?.status ?? "no_data";
      const badge =
        kpiStatus === "met" ? "✓" : kpiStatus === "not_met" ? "✗" : "○";
      const badgeTone =
        kpiStatus === "met" ? "journal-kpi-badge--met" : kpiStatus === "not_met" ? "journal-kpi-badge--fail" : "journal-kpi-badge--na";
      return `<div class="journal-goal-row journal-kpi-card glass ${statusClass}" data-journal-goal-index="${index}" data-kpi-status="${kpiStatus}">
      <div class="journal-kpi-badge ${badgeTone}" aria-hidden="true">${badge}</div>
      <div class="journal-kpi-card-body">
      <div class="journal-goal-fields">
        <label class="journal-goal-label">Goal ${index + 1}
          <select id="journal-goal-metric-${index}" class="journal-goal-select" data-journal-goal-field="metric">${opts}</select>
        </label>
        <label class="journal-goal-label">Target value
          <input id="journal-goal-target-${index}" type="number" step="any" class="journal-goal-input" data-journal-goal-field="target" value="${Number.isFinite(goal.target) ? goal.target : ""}" />
        </label>
        <span class="journal-goal-comp-hint muted" id="journal-goal-comp-${index}">${escapeHtml(comp)}</span>
      </div>
      <div class="journal-goal-result">
        <div class="journal-goal-actual"><span class="muted">Current:</span> <strong>${escapeHtml(actual)}</strong></div>
        <div class="journal-goal-status muted">${escapeHtml(res?.detail ?? hint)}</div>
      </div>
      </div>
    </div>`;
    })
    .join("");

  const lastEval = s.lastEvaluationAt
    ? `${s.lastEvaluationAt.slice(0, 10)} ${s.lastEvaluationAt.slice(11, 16)}`
    : "—";

  const completedSet = new Set(s.completedDays);
  const { year: calY, monthIndex: calM } = parseJournalViewMonthFromSession();
  const monthTitle = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(calY, calM, 1));
  const calGridHtml = buildMonthActivityCalendarHtml(calY, calM, completedSet);
  const weekStrip = buildWeekdayWorkweekStripHtml(completedSet);

  const previewDayRaw = sessionStorage.getItem(JOURNAL_SESSION_PREVIEW_DAY);
  const previewDay =
    previewDayRaw && /^\d{4}-\d{2}-\d{2}$/.test(previewDayRaw) ? previewDayRaw : null;
  const previewEntry = previewDay ? s.entries.find((e) => e.dayISO === previewDay) : null;
  const previewBlock = previewEntry
    ? `<p class="journal-history-preview-date">${escapeHtml(previewEntry.dayISO)} · updated ${escapeHtml(previewEntry.updatedAt.slice(0, 16).replace("T", " "))}</p>
<div class="journal-history-preview-text">${escapeHtml(previewEntry.content)}</div>`
    : `<p class="muted journal-history-preview-placeholder">Choose a day from history - full content preview on the right.</p>`;

  const sortedEntries = [...s.entries].sort((a, b) => (a.dayISO < b.dayISO ? 1 : -1));
  const entryListHtml =
    sortedEntries.length === 0
      ? `<p class="muted">No saved entries.</p>`
      : `<ul class="journal-history-ul" id="journal-history-ul">
      ${sortedEntries.map(
        (e) => `<li class="journal-history-li" data-journal-history-day="${escapeHtml(e.dayISO)}">
  <button type="button" class="journal-history-preview-btn${previewDay === e.dayISO ? " journal-history-preview-btn--active" : ""}" data-journal-preview-day="${escapeHtml(e.dayISO)}">${escapeHtml(e.dayISO)}</button>
  <span class="journal-history-snippet muted">${escapeHtml(e.content.slice(0, 56))}${e.content.length > 56 ? "…" : ""}</span>
  <button type="button" class="btn-ghost journal-history-edit-btn" data-journal-edit-day="${escapeHtml(e.dayISO)}">Edit</button>
</li>`,
      ).join("")}
    </ul>`;

  const renderCustomGoalCard = (idx: number, title: string, primary: boolean): string => {
    const g = s.customGoals[idx] ?? {
      id: newId(),
      text: "",
      lifecycle: "active" as const,
      history: [],
    };
    const isActive = g.lifecycle !== "paused";
    const statusClass = isActive ? "journal-custom-status--active" : "journal-custom-status--paused";
    const statusLabel = isActive ? "Active" : "Paused";
    const toggleLabel = isActive ? "Pause" : "Activate";
    const histSorted = [...(g.history ?? [])].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1)).slice(0, 12);
    const historyHtml =
      histSorted.length === 0
        ? `<p class="muted journal-custom-history-empty">No entries yet - first save adds an item to history.</p>`
        : `<ul class="journal-custom-history-ul">${histSorted
            .map(
              (h) => `<li class="journal-custom-history-li">
    <time class="journal-custom-history-time" datetime="${escapeHtml(h.savedAt)}">${escapeHtml(formatCustomGoalHistoryTime(h.savedAt))}</time>
    <p class="journal-custom-history-snippet">${escapeHtml(h.text.length > 140 ? `${h.text.slice(0, 140)}…` : h.text)}</p>
  </li>`,
            )
            .join("")}</ul>`;
    const taRows = primary ? 10 : 5;
    const taClass = primary ? "journal-custom-textarea journal-custom-textarea--primary" : "journal-custom-textarea";
    const cardClass = primary ? "journal-custom-card journal-custom-card--primary glass" : "journal-custom-card glass";
    return `<article class="${cardClass}">
      <div class="journal-custom-card-head">
        <span class="journal-custom-status ${statusClass}">${statusLabel}</span>
        <button type="button" class="btn-ghost journal-custom-toggle-btn" data-journal-custom-toggle="${idx}">${escapeHtml(toggleLabel)}</button>
      </div>
      <label class="journal-custom-label">${escapeHtml(title)}
        <textarea id="journal-custom-${idx}" class="${taClass}" rows="${taRows}" placeholder="Goal content...">${escapeHtml(g.text)}</textarea>
      </label>
      <div class="journal-custom-history-wrap">
        <span class="journal-custom-history-title">Version history</span>
        ${historyHtml}
      </div>
    </article>`;
  };

  return `
  <div class="journal-layout journal-layout--stack">
    <div class="journal-top-row">
      <article class="journal-card glass journal-card--activity">
        <div class="journal-activity-head">
          <div>
            <h4 class="journal-card-subtitle journal-card-subtitle--tight">Journal activity</h4>
            <p class="muted journal-activity-meta">🔥 Streak <strong>${s.streak.current}</strong> · record <strong>${s.streak.best}</strong></p>
          </div>
          <div class="journal-cal-nav">
            <button type="button" class="btn-ghost journal-cal-nav-btn" id="journal-cal-prev" aria-label="Previous month">‹</button>
            <span class="journal-cal-month-label">${escapeHtml(monthTitle)}</span>
            <button type="button" class="btn-ghost journal-cal-nav-btn" id="journal-cal-next" aria-label="Next month">›</button>
          </div>
        </div>
        <div class="journal-cal-body">${calGridHtml}</div>
        <p class="muted journal-cal-legend">Color = day with entry >= ${JOURNAL_MIN_CONTENT_LENGTH} chars · weekend gray</p>
      </article>
      <article class="journal-card glass journal-card--weekdots">
        <h4 class="journal-card-subtitle">Workweek (Mon-Fri)</h4>
        <p class="muted journal-week-lead">Complete the week: entry on <strong>all 5</strong> workdays (weekend does not count).</p>
        ${weekStrip.html}
      </article>
    </div>

    <article class="journal-card glass journal-card--editor">
      <h3 class="journal-card-title">Journal</h3>
      <p class="muted journal-card-desc">Notes are tied to profile. Entry >= ${JOURNAL_MIN_CONTENT_LENGTH} chars counts toward streak and Mon-Fri workweek. Entry date: only <strong>today</strong> or up to <strong>${JOURNAL_ENTRY_DAY_LOOKBACK} days</strong> back (older entries are preview-only in history below).</p>
      <div class="journal-editor-toolbar">
        <label class="journal-field journal-field--inline">Day
          <input type="date" id="journal-entry-day" min="${escapeHtml(bounds.minISO)}" max="${escapeHtml(bounds.maxISO)}" value="${escapeHtml(selectedDay)}" />
        </label>
        <button type="button" class="btn-primary" id="journal-save-entry">Save entry</button>
      </div>
      <label class="journal-field journal-field--grow">
        Content
        <textarea id="journal-entry-body" class="journal-textarea-large" rows="16" placeholder="Assumptions, emotions, mistakes, plan for tomorrow...">${escapeHtml(draftContent)}</textarea>
      </label>
    </article>

    <article class="journal-card glass journal-card--history">
      <div class="journal-history-split">
        <div class="journal-history-list-col">
          <h4 class="journal-card-subtitle">Entry history</h4>
          ${entryListHtml}
        </div>
        <div class="journal-history-preview-col glass">
          <h4 class="journal-card-subtitle journal-preview-title">Preview</h4>
          <div class="journal-history-preview-inner" id="journal-history-preview-inner">${previewBlock}</div>
        </div>
      </div>
    </article>

    <section class="journal-bottom-section">
      <article class="journal-card glass journal-card--kpi-panel" id="journal-kpi-panel-anchor">
        <h3 class="journal-section-title">Measurable goals (statement)</h3>
        <p class="muted journal-section-lead">Comparison against positions from the active document in selected period (close or open date). Status: <span class="journal-kpi-legend"><span class="journal-kpi-legend-i journal-kpi-pill--met">✓</span> met</span> · <span class="journal-kpi-legend"><span class="journal-kpi-legend-i journal-kpi-pill--fail">✗</span> not met</span> · <span class="journal-kpi-legend"><span class="journal-kpi-legend-i journal-kpi-pill--na">○</span> no data</span>.</p>
        <div class="journal-period-row">
          <label>From<input type="date" id="journal-period-start" value="${escapeHtml(s.goalsPeriod.startISO)}" /></label>
          <label>To<input type="date" id="journal-period-end" value="${escapeHtml(s.goalsPeriod.endISO)}" /></label>
        </div>
        <p class="muted journal-pos-count">Positions in period (active file): <strong>${positionsInGoalPeriod}</strong></p>
        <div class="journal-goals-list journal-goals-list--visual">${goalsHtml}</div>
        <div class="journal-goals-actions">
          <button type="button" class="btn-secondary" id="journal-save-goals">Save KPI goals</button>
          <button type="button" class="btn-secondary" id="journal-recheck-goals">Re-check</button>
        </div>
        <p class="muted journal-last-eval">Last KPI evaluation: ${escapeHtml(lastEval)}</p>
      </article>

      <div class="journal-custom-section">
        <h3 class="journal-section-title journal-section-title--secondary">Custom goals</h3>
        <p class="muted journal-section-lead">Text without automatic import-based validation - intent, plan, rules.</p>
        <div class="journal-custom-grid">
          ${renderCustomGoalCard(0, "Main goal", true)}
          ${renderCustomGoalCard(1, "Goal 2", false)}
          ${renderCustomGoalCard(2, "Goal 3", false)}
        </div>
        <div class="journal-custom-actions">
          <button type="button" class="btn-primary" id="journal-save-custom-goals">Save custom goals</button>
        </div>
      </div>
    </section>
  </div>`;
}

export type TradingJournalDeps = {
  render: () => void;
  getActivePositions: () => PositionLike[];
  getBreakEvenUsd: () => number;
};

/**
 * Eventy dla widoku Trading Journal — wywołać z `bindEvents()` po każdym `render()`.
 */
export function attachTradingJournalListeners(deps: TradingJournalDeps): void {
  const { render, getActivePositions, getBreakEvenUsd } = deps;

  const saveEntryBtn = document.querySelector<HTMLButtonElement>("#journal-save-entry");
  const dayInput = document.querySelector<HTMLInputElement>("#journal-entry-day");
  const bodyTa = document.querySelector<HTMLTextAreaElement>("#journal-entry-body");

  if (saveEntryBtn && dayInput && bodyTa) {
    saveEntryBtn.addEventListener("click", () => {
      let dayISO = dayInput.value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayISO)) return;
      dayISO = clampDayISOToJournalBounds(dayISO);
      const profileKey = journalProfileKeyFromStorage();
      let state = loadJournalState(profileKey);
      state = upsertJournalEntry(state, dayISO, bodyTa.value);
      saveJournalState(profileKey, state);
      const inPeriod = filterPositionsForGoalsPeriod(getActivePositions(), state.goalsPeriod);
      state = evaluateJournalGoals(state, inPeriod, getBreakEvenUsd());
      saveJournalState(profileKey, state);
      setJournalCalendarMonthToDayISO(dayISO);
      render();
    });
  }

  const histUl = document.querySelector<HTMLUListElement>("#journal-history-ul");
  if (histUl) {
    histUl.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement | null;
      if (!t) return;
      const editBtn = t.closest<HTMLElement>("[data-journal-edit-day]");
      if (editBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const day = editBtn.getAttribute("data-journal-edit-day");
        if (day) {
          const { minISO, maxISO } = journalEntryDateBounds();
          if (day >= minISO && day <= maxISO) {
            sessionStorage.setItem("journal_editor_day", day);
          } else {
            sessionStorage.setItem(JOURNAL_SESSION_PREVIEW_DAY, day);
          }
        }
        render();
        return;
      }
      const li = t.closest<HTMLElement>("[data-journal-history-day]");
      if (li) {
        const day = li.getAttribute("data-journal-history-day");
        if (day) sessionStorage.setItem(JOURNAL_SESSION_PREVIEW_DAY, day);
        render();
      }
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-journal-custom-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.getAttribute("data-journal-custom-toggle");
      const idx = raw !== null ? Number.parseInt(raw, 10) : NaN;
      if (!Number.isFinite(idx) || idx < 0 || idx > 2) return;
      const profileKey = journalProfileKeyFromStorage();
      const state = loadJournalState(profileKey);
      const cg = state.customGoals.slice(0, 3).map((g) => ({ ...g, id: g?.id ?? newId() }));
      while (cg.length < 3) cg.push({ id: newId(), text: "", lifecycle: "active", history: [] });
      const cur = cg[idx];
      if (!cur) return;
      cg[idx] = {
        ...cur,
        lifecycle: cur.lifecycle === "paused" ? "active" : "paused",
      };
      saveJournalState(profileKey, { ...state, customGoals: cg });
      render();
    });
  });

  document.querySelector("#journal-cal-prev")?.addEventListener("click", () => {
    const { year, monthIndex } = parseJournalViewMonthFromSession();
    const p = shiftJournalMonth(year, monthIndex, -1);
    sessionStorage.setItem(JOURNAL_SESSION_CAL_YM, formatJournalYm(p.year, p.monthIndex));
    render();
  });
  document.querySelector("#journal-cal-next")?.addEventListener("click", () => {
    const { year, monthIndex } = parseJournalViewMonthFromSession();
    const p = shiftJournalMonth(year, monthIndex, 1);
    sessionStorage.setItem(JOURNAL_SESSION_CAL_YM, formatJournalYm(p.year, p.monthIndex));
    render();
  });

  document.querySelector("#journal-save-custom-goals")?.addEventListener("click", () => {
    const profileKey = journalProfileKeyFromStorage();
    const state = loadJournalState(profileKey);
    const texts = [0, 1, 2].map(
      (i) => document.querySelector<HTMLTextAreaElement>(`#journal-custom-${i}`)?.value ?? "",
    );
    const customGoals = state.customGoals.slice(0, 3).map((g, i): CustomJournalGoal => {
      const lifecycle: CustomJournalGoal["lifecycle"] = g?.lifecycle === "paused" ? "paused" : "active";
      const base = {
        id: g?.id ?? newId(),
        text: g?.text ?? "",
        lifecycle,
        history: [...(g?.history ?? [])],
      };
      const newText = texts[i] ?? "";
      const prevText = base.text;
      let history = base.history.slice(-30);
      if (newText.trim() && newText !== prevText) {
        history = [...history, { savedAt: new Date().toISOString(), text: newText }].slice(-30);
      }
      return {
        ...base,
        text: newText,
        history,
      };
    });
    while (customGoals.length < 3) {
      customGoals.push({ id: newId(), text: "", lifecycle: "active", history: [] });
    }
    saveJournalState(profileKey, { ...state, customGoals });
    render();
  });

  const saveGoalsBtn = document.querySelector<HTMLButtonElement>("#journal-save-goals");
  const recheckBtn = document.querySelector<HTMLButtonElement>("#journal-recheck-goals");
  const periodStart = document.querySelector<HTMLInputElement>("#journal-period-start");
  const periodEnd = document.querySelector<HTMLInputElement>("#journal-period-end");

  const readGoalsFromDom = (): JournalGoal[] => {
    const profileKey = journalProfileKeyFromStorage();
    const base = loadJournalState(profileKey).goals.slice(0, 3);
    return [0, 1, 2].map((i) => {
      const sel = document.querySelector<HTMLSelectElement>(`#journal-goal-metric-${i}`);
      const inp = document.querySelector<HTMLInputElement>(`#journal-goal-target-${i}`);
      const id = base[i]?.id ?? newId();
      const metric = (sel?.value ?? "") as GoalMetric;
      const raw = inp?.value?.trim() ?? "";
      const target = parseFloat(raw);
      return {
        id,
        metric,
        target: Number.isFinite(target) ? target : 0,
        comparator: defaultComparatorForMetric(metric),
      };
    });
  };

  const updateCompHints = () => {
    [0, 1, 2].forEach((i) => {
      const sel = document.querySelector<HTMLSelectElement>(`#journal-goal-metric-${i}`);
      const hint = document.querySelector<HTMLElement>(`#journal-goal-comp-${i}`);
      if (!sel || !hint) return;
      const comp = defaultComparatorForMetric((sel.value as GoalMetric) ?? "");
      hint.textContent = comp === "lte" ? "≤" : "≥";
    });
  };

  document.querySelectorAll<HTMLSelectElement>(".journal-goal-select").forEach((sel) => {
    sel.addEventListener("change", updateCompHints);
  });

  if (saveGoalsBtn && periodStart && periodEnd) {
    saveGoalsBtn.addEventListener("click", () => {
      const profileKey = journalProfileKeyFromStorage();
      let state = loadJournalState(profileKey);
      state = {
        ...state,
        goalsPeriod: { startISO: periodStart.value, endISO: periodEnd.value },
        goals: readGoalsFromDom(),
      };
      const inPeriod = filterPositionsForGoalsPeriod(getActivePositions(), state.goalsPeriod);
      state = evaluateJournalGoals(state, inPeriod, getBreakEvenUsd());
      saveJournalState(profileKey, state);
      render();
    });
  }

  if (recheckBtn) {
    recheckBtn.addEventListener("click", () => {
      const profileKey = journalProfileKeyFromStorage();
      let state = loadJournalState(profileKey);
      if (periodStart && periodEnd) {
        state = {
          ...state,
          goalsPeriod: { startISO: periodStart.value, endISO: periodEnd.value },
          goals: readGoalsFromDom(),
        };
      }
      const inPeriod = filterPositionsForGoalsPeriod(getActivePositions(), state.goalsPeriod);
      state = evaluateJournalGoals(state, inPeriod, getBreakEvenUsd());
      saveJournalState(profileKey, state);
      render();
    });
  }
}
