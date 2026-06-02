/**
 * Trading Journal: wpisy dzienne, streak, kalendarz aktywności, tygodniowy cel Pn–Pt (5 dni),
 * cele własne (tekst) oraz opcjonalnie cele mierzalne vs statement (OverviewStats).
 * Persystencja per profil — nie jest powiązana z pojedynczym statementem.
 */

import { getJournalProfileKey } from "./auth";
import {
  destroyJournalRichEditor,
  focusJournalRichEditor,
  getJournalRichEditorHtml,
  insertJournalPositionRefChip,
  insertJournalRichEditorHtml,
  journalContentPlainText,
  mountJournalRichEditor,
} from "./journalRichEditor";
import { ensureJournalPositionRefMenuGlobalClose } from "./journalPositionRefMenu";
import {
  deleteJournalSnippet,
  getJournalSnippetById,
  loadJournalSnippets,
  renameJournalSnippet,
  saveJournalSnippet,
  suggestSnippetLabelFromHtml,
  type JournalSnippetKind,
} from "./journalSavedSnippets";
import {
  formatPositionRefLabel,
  formatStatementUploadedAt,
  loadStatementDocuments,
  positionRefKey,
  statementPlatformLabel,
  type StatementDocumentSummary,
} from "./statementStore";
import { OVERVIEW_BE_DEFAULT, computeOverviewStats, type OverviewStats, type RowInput } from "./overviewStats";
import { loadTradingStyleFilter, type TradingStyleFilter } from "./tradingStyleFilter";
import { getUserStorageItem, setUserStorageItem } from "./userStorage";

export const JOURNAL_STORAGE_KEY = "tradesis_journal_v1";
/** Streak: dowolna niepusta notatka po trim (Duolingo-style). */
export const JOURNAL_STREAK_MIN_CHARS = 1;
/** „Pełna” refleksja — mocniejszy highlight na kalendarzu. */
export const JOURNAL_REFLECTION_MIN_CHARS = 30;
/** @deprecated Użyj JOURNAL_REFLECTION_MIN_CHARS — zachowane dla kompatybilności. */
export const JOURNAL_MIN_CONTENT_LENGTH = JOURNAL_REFLECTION_MIN_CHARS;

export type JournalDayActivity = "none" | "streak" | "reflection";

/** Poziom aktywności dnia na podstawie treści wpisu (plain text z HTML). */
export function dayActivityFromContent(content: string): JournalDayActivity {
  const len = journalContentPlainText(content).length;
  if (len >= JOURNAL_REFLECTION_MIN_CHARS) return "reflection";
  if (len >= JOURNAL_STREAK_MIN_CHARS) return "streak";
  return "none";
}

/** Szybkie prompty wstawiane do edytora. */
export const JOURNAL_PROMPTS: readonly { id: string; label: string; html: string }[] = [
  { id: "well", label: "What went well?", html: "<h2>What went well</h2><p></p>" },
  { id: "mistake", label: "Mistake", html: "<h2>Mistake / lesson</h2><p></p>" },
  { id: "emotion", label: "Emotions", html: "<h2>Emotions</h2><p></p>" },
  { id: "tomorrow", label: "Tomorrow", html: "<h2>Plan for tomorrow</h2><p></p>" },
  { id: "market", label: "Market context", html: "<h2>Market context</h2><p></p>" },
] as const;

/** Szablony startowe (HTML). */
export const JOURNAL_TEMPLATES: readonly { id: string; label: string; body: string }[] = [
  {
    id: "post-session",
    label: "Post-session",
    body: "<h2>Session summary</h2><p></p><h2>What I did well</h2><p></p><h2>What to improve</h2><p></p><h2>Rule adherence</h2><p></p>",
  },
  {
    id: "pre-market",
    label: "Pre-market",
    body: "<h2>Bias / plan</h2><p></p><h2>Key levels</h2><p></p><h2>Risk limit today</h2><p></p>",
  },
  {
    id: "psychology",
    label: "Psychology",
    body: "<h2>State before trading</h2><p></p><h2>During trades</h2><p></p><h2>After close</h2><p></p>",
  },
] as const;

/** Wybrany dzień edytora — utrzymywany między renderami (nie resetuje się na „dziś”). */
export const JOURNAL_SELECTED_DAY_KEY = "journal_selected_day";

/** Maks. dni wstecz przy wyborze daty wpisu (edycja historii bez limitu 5 dni). */
export const JOURNAL_ENTRY_MAX_LOOKBACK_DAYS = 365;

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
  /** Statement (import), do którego odnosi się wpis — id z `tradesis_statement_docs`. */
  statementId?: string | null;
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

export type ActivityGoalPeriod = "week" | "month" | "quarter" | "year";
export type ActivityGoalWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Cel aktywności journalu:
 * - period: okres rozliczenia (week/month/quarter/year),
 * - targetEntries: ile wpisów użytkownik chce wykonać w okresie,
 * - weekdays: preferowane dni tygodnia (0=Sun..6=Sat),
 * - tradingStyle: styl, dla którego cel jest ustawiony.
 */
export type JournalActivityGoal = {
  period: ActivityGoalPeriod;
  targetEntries: number;
  weekdays: ActivityGoalWeekday[];
  tradingStyle: TradingStyleFilter;
  startISO: string;
  endISO: string;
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
  activityGoal: JournalActivityGoal;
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

const DEFAULT_ACTIVITY_WEEKDAYS_BY_STYLE: Record<TradingStyleFilter, ActivityGoalWeekday[]> = {
  scalping: [1, 2, 3, 4, 5],
  intraday: [1, 2, 3, 4, 5],
  general: [1, 2, 3, 4, 5, 6],
};

function defaultActivityTargetFor(style: TradingStyleFilter, period: ActivityGoalPeriod): number {
  if (period === "week") return style === "general" ? 4 : 5;
  if (period === "month") return style === "general" ? 16 : 20;
  if (period === "quarter") return style === "general" ? 48 : 60;
  return style === "general" ? 180 : 240;
}

function periodBoundsForActivityGoal(period: ActivityGoalPeriod, ref: Date = new Date()): {
  startISO: string;
  endISO: string;
} {
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const end = new Date(start);
  if (period === "week") {
    const mon = getMondayOfWeek(ref);
    start.setFullYear(mon.getFullYear(), mon.getMonth(), mon.getDate());
    end.setFullYear(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
  } else if (period === "month") {
    start.setDate(1);
    end.setFullYear(ref.getFullYear(), ref.getMonth() + 1, 0);
  } else if (period === "quarter") {
    const qStartMonth = Math.floor(ref.getMonth() / 3) * 3;
    start.setFullYear(ref.getFullYear(), qStartMonth, 1);
    end.setFullYear(ref.getFullYear(), qStartMonth + 3, 0);
  } else {
    start.setFullYear(ref.getFullYear(), 0, 1);
    end.setFullYear(ref.getFullYear(), 11, 31);
  }
  return { startISO: localDayISO(start), endISO: localDayISO(end) };
}

function defaultJournalActivityGoal(style: TradingStyleFilter = loadTradingStyleFilter()): JournalActivityGoal {
  const period: ActivityGoalPeriod = "week";
  const { startISO, endISO } = periodBoundsForActivityGoal(period);
  return {
    period,
    targetEntries: defaultActivityTargetFor(style, period),
    weekdays: [...DEFAULT_ACTIVITY_WEEKDAYS_BY_STYLE[style]],
    tradingStyle: style,
    startISO,
    endISO,
  };
}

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
  const activityGoal = defaultJournalActivityGoal();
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
    activityGoal,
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
  merged.entries = Array.isArray(raw.entries)
    ? raw.entries.map((e) => ({
        id: typeof e?.id === "string" ? e.id : newId(),
        dayISO: typeof e?.dayISO === "string" ? e.dayISO : "",
        content: typeof e?.content === "string" ? e.content : "",
        updatedAt: typeof e?.updatedAt === "string" ? e.updatedAt : new Date().toISOString(),
        statementId:
          typeof (e as JournalEntry)?.statementId === "string"
            ? (e as JournalEntry).statementId
            : null,
      }))
    : [];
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
  const rawGoal = (raw as Partial<JournalState>).activityGoal;
  const goalStyle =
    rawGoal?.tradingStyle === "scalping" || rawGoal?.tradingStyle === "intraday" || rawGoal?.tradingStyle === "general"
      ? rawGoal.tradingStyle
      : loadTradingStyleFilter();
  const goalPeriod =
    rawGoal?.period === "week" || rawGoal?.period === "month" || rawGoal?.period === "quarter" || rawGoal?.period === "year"
      ? rawGoal.period
      : "week";
  const weekdaysRaw = Array.isArray(rawGoal?.weekdays) ? rawGoal.weekdays : [];
  const weekdays = [...new Set(weekdaysRaw)]
    .map((d) => Number(d))
    .filter((d): d is ActivityGoalWeekday => Number.isInteger(d) && d >= 0 && d <= 6);
  merged.activityGoal = {
    period: goalPeriod,
    tradingStyle: goalStyle,
    targetEntries:
      typeof rawGoal?.targetEntries === "number" && Number.isFinite(rawGoal.targetEntries) && rawGoal.targetEntries > 0
        ? Math.max(1, Math.round(rawGoal.targetEntries))
        : defaultActivityTargetFor(goalStyle, goalPeriod),
    weekdays: weekdays.length > 0 ? weekdays : [...DEFAULT_ACTIVITY_WEEKDAYS_BY_STYLE[goalStyle]],
    startISO:
      typeof rawGoal?.startISO === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawGoal.startISO)
        ? rawGoal.startISO
        : periodBoundsForActivityGoal(goalPeriod).startISO,
    endISO:
      typeof rawGoal?.endISO === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawGoal.endISO)
        ? rawGoal.endISO
        : periodBoundsForActivityGoal(goalPeriod).endISO,
  };
  if (merged.activityGoal.endISO < merged.activityGoal.startISO) {
    const tmp = merged.activityGoal.startISO;
    merged.activityGoal.startISO = merged.activityGoal.endISO;
    merged.activityGoal.endISO = tmp;
  }
  merged.completedDays = Array.isArray(raw.completedDays) ? [...new Set(raw.completedDays)] : [];
  merged.goalResults = Array.isArray(raw.goalResults) ? raw.goalResults : [];
  merged.lastEvaluationAt =
    typeof raw.lastEvaluationAt === "string" || raw.lastEvaluationAt === null ? raw.lastEvaluationAt : null;
  merged.profileKey = profileKey;
  return reconcileJournalCompletionState(merged);
}

/** Dni z wpisem liczącym się do streak (niepusta treść). */
function streakDayISOsFromEntries(entries: JournalEntry[]): Set<string> {
  const s = new Set<string>();
  for (const e of entries) {
    if (dayActivityFromContent(e.content) !== "none") {
      s.add(e.dayISO);
    }
  }
  return s;
}

/** Dni z dłuższą refleksją (highlight na kalendarzu). */
function reflectionDayISOsFromEntries(entries: JournalEntry[]): Set<string> {
  const s = new Set<string>();
  for (const e of entries) {
    if (dayActivityFromContent(e.content) === "reflection") {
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
  const qualifying = streakDayISOsFromEntries(state.entries);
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

/** Nagłówek edytora: „Today” lub sformatowana data wybranego dnia. */
export function formatJournalEditorTitle(dayISO: string, todayISO: string = localDayISO()): string {
  if (dayISO === todayISO) return "Today";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayISO);
  if (!m) return dayISO;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** Min./maks. data pola wpisu: [dzisiaj − max lookback, dzisiaj]. */
export function journalEntryDateBounds(): { minISO: string; maxISO: string } {
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const min = new Date(today);
  min.setDate(min.getDate() - JOURNAL_ENTRY_MAX_LOOKBACK_DAYS);
  return { minISO: localDayISO(min), maxISO: localDayISO(t) };
}

export function clampDayISOToJournalBounds(dayISO: string): string {
  const { minISO, maxISO } = journalEntryDateBounds();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayISO)) return maxISO;
  if (dayISO < minISO) return minISO;
  if (dayISO > maxISO) return maxISO;
  return dayISO;
}

/** Aktualnie wybrany dzień w edytorze (sessionStorage, przetrwa re-render). */
export function getJournalSelectedDayISO(): string {
  const raw = sessionStorage.getItem(JOURNAL_SELECTED_DAY_KEY);
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return clampDayISOToJournalBounds(raw);
  }
  const today = localDayISO();
  sessionStorage.setItem(JOURNAL_SELECTED_DAY_KEY, today);
  return today;
}

export function setJournalSelectedDayISO(dayISO: string): void {
  const clamped = clampDayISOToJournalBounds(dayISO);
  sessionStorage.setItem(JOURNAL_SELECTED_DAY_KEY, clamped);
  setJournalCalendarMonthToDayISO(clamped);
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

/** Powiązanie wpisu z wybranym statementem (bez zmiany treści). */
export function setJournalEntryStatementId(
  state: JournalState,
  dayISO: string,
  statementId: string | null,
): JournalState {
  const idx = state.entries.findIndex((e) => e.dayISO === dayISO);
  const sid = statementId && statementId.trim() ? statementId.trim() : null;
  if (idx < 0) {
    return {
      ...state,
      entries: [
        ...state.entries,
        { id: newId(), dayISO, content: "", updatedAt: new Date().toISOString(), statementId: sid },
      ],
    };
  }
  const entries = [...state.entries];
  entries[idx] = { ...entries[idx], statementId: sid };
  return { ...state, entries };
}

/** Upsert jednego wpisu na dzień (ostatnia wersja wygrywa). Pusty wpis usuwa rekord na ten dzień. */
export function upsertJournalEntry(state: JournalState, dayISO: string, content: string): JournalState {
  const plainLen = journalContentPlainText(content).length;
  const idx = state.entries.findIndex((e) => e.dayISO === dayISO);
  if (plainLen < JOURNAL_STREAK_MIN_CHARS) {
    if (idx < 0) return reconcileJournalCompletionState(state);
    const entries = state.entries.filter((e) => e.dayISO !== dayISO);
    return reconcileJournalCompletionState({ ...state, entries });
  }
  const updatedAt = new Date().toISOString();
  let next: JournalState;
  if (idx >= 0) {
    const entries = [...state.entries];
    entries[idx] = { ...entries[idx], content, updatedAt };
    next = { ...state, entries };
  } else {
    next = {
      ...state,
      entries: [...state.entries, { id: newId(), dayISO, content, updatedAt, statementId: null }],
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
 * Kompaktowy kalendarz przy edytorze — klikalne dni do wyboru wpisu.
 */
export function buildMiniJournalCalendarHtml(
  year: number,
  monthIndex: number,
  streakDays: Set<string>,
  reflectionDays: Set<string>,
  selectedDayISO: string,
): string {
  const todayISO = localDayISO();
  const first = new Date(year, monthIndex, 1);
  const lastDate = new Date(year, monthIndex + 1, 0).getDate();
  const pad = (first.getDay() + 6) % 7;
  const cells: string[] = [];
  for (let i = 0; i < pad; i += 1) {
    cells.push(`<span class="journal-mini-cal-pad" aria-hidden="true"></span>`);
  }
  for (let d = 1; d <= lastDate; d += 1) {
    const dt = new Date(year, monthIndex, d);
    const iso = localDayISO(dt);
    const done = streakDays.has(iso);
    const deep = reflectionDays.has(iso);
    const isSelected = iso === selectedDayISO;
    const isToday = iso === todayISO;
    const cls = [
      "journal-mini-cal-day",
      done ? "journal-mini-cal-day--done" : "",
      deep ? "journal-mini-cal-day--reflection" : "",
      isSelected ? "journal-mini-cal-day--selected" : "",
      isToday ? "journal-mini-cal-day--today" : "",
    ]
      .filter(Boolean)
      .join(" ");
    cells.push(`<button type="button" class="${cls}" data-journal-pick-day="${iso}" aria-label="${escapeHtml(iso)}${done ? ", has note" : ""}" aria-pressed="${isSelected ? "true" : "false"}">${d}</button>`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(`<span class="journal-mini-cal-pad" aria-hidden="true"></span>`);
  }
  const head = WEEKDAY_HEADERS_PL.map((h) => `<span class="journal-mini-cal-head">${h.slice(0, 1)}</span>`).join("");
  return `<div class="journal-mini-cal-weekdays">${head}</div><div class="journal-mini-cal-grid">${cells.join("")}</div>`;
}

/** Panel mini-kalendarza (nawigacja miesiąca + skrót „Today”). */
export function renderJournalMiniCalendarPanelHtml(
  year: number,
  monthIndex: number,
  streakDays: Set<string>,
  reflectionDays: Set<string>,
  selectedDayISO: string,
): string {
  const monthTitle = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" }).format(
    new Date(year, monthIndex, 1),
  );
  const grid = buildMiniJournalCalendarHtml(year, monthIndex, streakDays, reflectionDays, selectedDayISO);
  return `<aside class="journal-mini-cal" aria-label="Pick a day to journal">
  <div class="journal-mini-cal-top">
    <span class="journal-mini-cal-title">Days</span>
    <div class="journal-mini-cal-nav">
      <button type="button" class="btn-ghost journal-mini-cal-nav-btn" id="journal-mini-cal-prev" aria-label="Previous month">‹</button>
      <span class="journal-mini-cal-month">${escapeHtml(monthTitle)}</span>
      <button type="button" class="btn-ghost journal-mini-cal-nav-btn" id="journal-mini-cal-next" aria-label="Next month">›</button>
    </div>
  </div>
  <button type="button" class="btn-ghost journal-mini-cal-today" id="journal-mini-cal-today">Jump to today</button>
  <div class="journal-mini-cal-body">${grid}</div>
  <p class="muted journal-mini-cal-legend"><span class="journal-mini-cal-legend-dot journal-mini-cal-legend-dot--done"></span> note · <span class="journal-mini-cal-legend-dot journal-mini-cal-legend-dot--reflection"></span> deep</p>
</aside>`;
}

/** Pięć kropek Pn–Pt — bonus tygodnia (nie warunek streak). */
export function buildWeekdayWorkweekStripHtml(streakDays: Set<string>): {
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
      const done = streakDays.has(iso);
      if (done) workdaysDone += 1;
      return `<div class="journal-week-dot-wrap">
  <span class="journal-week-dot${done ? " journal-week-dot--on" : ""}" role="img" aria-label="${label} ${done ? "done" : "empty"}"></span>
  <span class="journal-week-dot-label">${label}</span>
</div>`;
    })
    .join("");
  const weekComplete = workdaysDone >= 5;
  const status = weekComplete
    ? "Weekly bonus — you journaled every workday this week."
    : `${workdaysDone}/5 workdays this week (bonus, not required for streak).`;
  const html = `<div class="journal-week-dots-row">${dots}</div>
<p class="journal-week-dots-status${weekComplete ? " journal-week-dots-status--ok" : ""}">${escapeHtml(status)}</p>`;
  return { html, workdaysDone, weekComplete };
}

function renderJournalStreakHeroHtml(
  s: JournalState,
): string {
  const goal = s.activityGoal ?? defaultJournalActivityGoal();
  const rangeStartISO = goal.startISO;
  const rangeEndISO = goal.endISO >= goal.startISO ? goal.endISO : goal.startISO;
  const inPeriod = s.completedDays.filter((iso) => iso >= rangeStartISO && iso <= rangeEndISO);
  const matchDays = inPeriod.filter((iso) => {
    const d = parseLocalDay(iso);
    return d ? goal.weekdays.includes(d.getDay() as ActivityGoalWeekday) : false;
  });
  const progress = matchDays.length;
  const pct = Math.max(0, Math.min(100, Math.round((progress / Math.max(1, goal.targetEntries)) * 100)));
  const weekdaysLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
  const rangeLabel = `${rangeStartISO} → ${rangeEndISO}`;
  const periodLabel = goal.period === "week" ? "week" : goal.period === "month" ? "month" : goal.period === "quarter" ? "quarter" : "year";
  const chips = weekdaysLabels
    .map((label, day) => {
      const active = goal.weekdays.includes(day as ActivityGoalWeekday);
      return `<button type="button" class="journal-activity-day-chip${active ? " journal-activity-day-chip--active" : ""}" data-journal-activity-weekday="${day}" aria-pressed="${active}">${label}</button>`;
    })
    .join("");

  return `<article class="journal-card glass journal-card--activity-goal">
  <div class="journal-activity-goal-head">
    <h3 class="journal-card-title">Set activity goal</h3>
    <p class="muted journal-activity-goal-sub">Plan your journaling cadence for ${escapeHtml(goal.tradingStyle)} trading.</p>
  </div>
  <div class="journal-activity-goal-controls">
    <label class="journal-activity-goal-label">Period
      <select id="journal-activity-period" class="journal-goal-select">
        <option value="week" ${goal.period === "week" ? "selected" : ""}>Week</option>
        <option value="month" ${goal.period === "month" ? "selected" : ""}>Month</option>
        <option value="quarter" ${goal.period === "quarter" ? "selected" : ""}>Quarter</option>
        <option value="year" ${goal.period === "year" ? "selected" : ""}>Year</option>
      </select>
    </label>
    <label class="journal-activity-goal-label">Trading style
      <select id="journal-activity-style" class="journal-goal-select">
        <option value="scalping" ${goal.tradingStyle === "scalping" ? "selected" : ""}>Scalping</option>
        <option value="intraday" ${goal.tradingStyle === "intraday" ? "selected" : ""}>Intraday</option>
        <option value="general" ${goal.tradingStyle === "general" ? "selected" : ""}>General</option>
      </select>
    </label>
    <label class="journal-activity-goal-label">Target entries / ${periodLabel}
      <input id="journal-activity-target" type="number" min="1" step="1" class="journal-goal-input" value="${goal.targetEntries}" />
    </label>
    <div class="journal-activity-goal-label journal-activity-range-field">
      <span>Date range</span>
      <button type="button" id="journal-activity-range-trigger" class="journal-activity-range-trigger" aria-haspopup="dialog" aria-expanded="false">${escapeHtml(rangeLabel)}</button>
      <div id="journal-activity-range-popover" class="journal-activity-range-popover glass" hidden>
        <div class="journal-activity-range-popover-head">
          <button type="button" class="btn-ghost journal-mini-cal-nav-btn" id="journal-activity-range-prev" aria-label="Previous month">‹</button>
          <strong id="journal-activity-range-month"></strong>
          <button type="button" class="btn-ghost journal-mini-cal-nav-btn" id="journal-activity-range-next" aria-label="Next month">›</button>
        </div>
        <div id="journal-activity-range-grid"></div>
      </div>
      <input id="journal-activity-start" type="hidden" value="${escapeHtml(goal.startISO)}" />
      <input id="journal-activity-end" type="hidden" value="${escapeHtml(goal.endISO)}" />
    </div>
  </div>
  <div class="journal-activity-goal-days">
    <span class="muted">Journal days</span>
    <div class="journal-activity-day-chips">${chips}</div>
  </div>
  <div class="journal-activity-progress">
    <div class="journal-activity-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${goal.targetEntries}" aria-valuenow="${progress}">
      <span class="journal-activity-progress-fill" style="width:${pct}%"></span>
    </div>
    <p class="journal-activity-progress-text"><strong>${progress}</strong> / ${goal.targetEntries} entries in ${rangeStartISO} → ${rangeEndISO} (only selected days count)</p>
  </div>
  <div class="journal-activity-actions">
    <button type="button" class="btn-secondary" id="journal-activity-apply-style">Apply style defaults</button>
    <button type="button" class="btn-primary" id="journal-save-activity-goal">Save activity goal</button>
  </div>
</article>`;
}

function formatStatementMetaLine(stmt: StatementDocumentSummary): string {
  return `${stmt.positions.length} positions · ${statementPlatformLabel(stmt.platform)} · ${formatStatementUploadedAt(stmt.uploadedAt)}`;
}

function renderJournalStatementPickerHtml(
  statements: StatementDocumentSummary[],
  entryStatementId: string | null,
): string {
  const active = entryStatementId ? statements.find((s) => s.id === entryStatementId) : null;
  const triggerName = active ? active.name : "No statement linked";
  const triggerMeta = active
    ? formatStatementMetaLine(active)
    : "Link positions from an imported file";

  const menuItems = [
    `<button type="button" class="journal-stmt-option${!entryStatementId ? " journal-stmt-option--active" : ""}" data-journal-stmt-option="" role="option" aria-selected="${!entryStatementId}">
  <span class="journal-stmt-option-check" aria-hidden="true"></span>
  <span class="journal-stmt-option-body">
    <span class="journal-stmt-option-title">No statement</span>
    <span class="journal-stmt-option-sub muted">Write without trade links</span>
  </span>
</button>`,
    ...statements.map((s) => {
      const isActive = entryStatementId === s.id;
      const shortId = s.id.length > 14 ? `${s.id.slice(0, 12)}…` : s.id;
      return `<button type="button" class="journal-stmt-option${isActive ? " journal-stmt-option--active" : ""}" data-journal-stmt-option="${escapeHtml(s.id)}" role="option" aria-selected="${isActive}" title="ID: ${escapeHtml(s.id)}">
  <span class="journal-stmt-option-check" aria-hidden="true"></span>
  <span class="journal-stmt-option-body">
    <span class="journal-stmt-option-title">${escapeHtml(s.name)}</span>
    <span class="journal-stmt-option-sub muted">${escapeHtml(formatStatementMetaLine(s))} · <code class="journal-stmt-option-id">${escapeHtml(shortId)}</code></span>
  </span>
</button>`;
    }),
  ].join("");

  return `<div class="journal-stmt-picker" data-journal-stmt-picker>
  <button type="button" class="journal-stmt-picker-trigger" data-journal-stmt-trigger aria-haspopup="listbox" aria-expanded="false">
    <span class="journal-stmt-picker-value">
      <span class="journal-stmt-picker-name">${escapeHtml(triggerName)}</span>
      <span class="journal-stmt-picker-meta muted">${escapeHtml(triggerMeta)}</span>
    </span>
    <span class="journal-stmt-picker-chevron" aria-hidden="true"></span>
  </button>
  <div class="journal-stmt-picker-menu journal-scroll" data-journal-stmt-menu hidden role="listbox">
    ${menuItems}
  </div>
</div>`;
}

function renderJournalStatementContextHtml(
  statements: StatementDocumentSummary[],
  entryStatementId: string | null,
): string {
  const emptyImportMsg =
    statements.length === 0
      ? `<p class="muted journal-context-empty">Import a statement first (Import Trades) to link positions.</p>`
      : "";

  const stmtPicker = statements.length === 0 ? "" : renderJournalStatementPickerHtml(statements, entryStatementId);

  const activeStmt = entryStatementId ? statements.find((s) => s.id === entryStatementId) : null;
  const positionsPanel = activeStmt
    ? renderJournalPositionsPickerHtml(activeStmt)
    : `<p class="muted journal-positions-hint">Use <kbd>/trade</kbd> in the note or pick a statement and click a position.</p>`;

  return `<div class="journal-context glass-inner">
  <div class="journal-context-head">
    <span class="journal-context-title">Trade context</span>
  </div>
  ${emptyImportMsg}
  ${stmtPicker}
  <div class="journal-positions-wrap" id="journal-positions-wrap">${positionsPanel}</div>
</div>`;
}

function renderJournalPositionsPickerHtml(stmt: StatementDocumentSummary): string {
  if (stmt.positions.length === 0) {
    return `<p class="muted">No positions in this statement.</p>`;
  }
  const rows = stmt.positions
    .slice()
    .sort((a, b) => (a.closeTime ?? a.openTime).getTime() - (b.closeTime ?? b.openTime).getTime())
    .map((p) => {
      const key = positionRefKey(p);
      const label = formatPositionRefLabel(p);
      const side = p.side === "buy" ? "Buy" : "Sell";
      const profitClass = p.profit >= 0 ? "journal-pos-row--win" : "journal-pos-row--loss";
      const when = p.closeTime ?? p.openTime;
      const whenText = when.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      return `<button type="button" class="journal-pos-row ${profitClass}" data-insert-pos="${escapeHtml(stmt.id)}" data-pos-ticket="${escapeHtml(key)}" data-pos-symbol="${escapeHtml(p.symbol)}" data-pos-side="${escapeHtml(p.side)}" data-pos-profit="${p.profit}" title="Insert reference · ticket ${escapeHtml(p.ticket || String(p.index))}">
  <span class="journal-pos-row-main">${escapeHtml(label)}</span>
  <span class="journal-pos-row-meta muted">${escapeHtml(side)} · ${p.volume} lot · ${escapeHtml(whenText)}</span>
</button>`;
    })
    .join("");
  return `<div class="journal-positions-head">
  <span class="journal-positions-head-title">${escapeHtml(stmt.name)}</span>
  <span class="journal-positions-head-meta muted">${stmt.positions.length} positions · click to insert chip</span>
</div>
<div class="journal-positions-list journal-scroll">${rows}</div>`;
}

function renderSavedSnippetChipHtml(snippet: { id: string; label: string; kind: JournalSnippetKind }): string {
  const chipClass = snippet.kind === "template" ? "journal-chip journal-chip--template journal-chip--saved" : "journal-chip journal-chip--saved";
  return `<span class="journal-chip-wrap">
  <button type="button" class="${chipClass}" data-journal-saved-snippet="${escapeHtml(snippet.id)}" title="${escapeHtml(snippet.label)}">${escapeHtml(snippet.label)}</button>
  <button type="button" class="journal-chip-icon-btn" data-rename-journal-snippet="${escapeHtml(snippet.id)}" title="Zmień nazwę" aria-label="Zmień nazwę">✎</button>
  <button type="button" class="journal-chip-icon-btn journal-chip-icon-btn--danger" data-delete-journal-snippet="${escapeHtml(snippet.id)}" title="Usuń" aria-label="Usuń">×</button>
</span>`;
}

/** Inline zmiana nazwy zapisanego quick/template (bez window.prompt). */
function beginInlineJournalSnippetRename(
  renameBtn: HTMLButtonElement,
  profileKey: string,
  onSaved: () => void,
): void {
  const wrap = renameBtn.closest(".journal-chip-wrap");
  const id = renameBtn.getAttribute("data-rename-journal-snippet");
  if (!wrap || !id || wrap.classList.contains("journal-chip-wrap--renaming")) return;

  const snippet = getJournalSnippetById(profileKey, id);
  if (!snippet) return;

  const hidden = [...wrap.children] as HTMLElement[];
  wrap.classList.add("journal-chip-wrap--renaming");
  for (const el of hidden) el.hidden = true;

  const input = document.createElement("input");
  input.type = "text";
  input.className = "journal-chip-rename-input";
  input.value = snippet.label;
  input.maxLength = 64;
  input.setAttribute("aria-label", "Nazwa szablonu");
  wrap.appendChild(input);
  input.focus();
  input.select();

  let finished = false;
  const cleanup = () => {
    input.remove();
    wrap.classList.remove("journal-chip-wrap--renaming");
    for (const el of hidden) el.hidden = false;
  };

  const commit = () => {
    if (finished) return;
    const nextName = input.value.trim();
    if (!nextName) {
      finished = true;
      cleanup();
      return;
    }
    if (nextName === snippet.label) {
      finished = true;
      cleanup();
      return;
    }
    if (!renameJournalSnippet(profileKey, id, nextName)) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    finished = true;
    cleanup();
    onSaved();
  };

  const cancel = () => {
    if (finished) return;
    finished = true;
    cleanup();
  };

  input.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      commit();
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      cancel();
    }
  });
  input.addEventListener("blur", () => commit());
}

function renderJournalPromptToolbarHtml(profileKey: string): string {
  const saved = loadJournalSnippets(profileKey);
  const savedQuick = saved.filter((s) => s.kind === "quick");
  const savedTemplates = saved.filter((s) => s.kind === "template");

  const builtInPrompts = JOURNAL_PROMPTS.map(
    (p) =>
      `<button type="button" class="journal-chip" data-journal-prompt-id="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`,
  ).join("");
  const builtInTemplates = JOURNAL_TEMPLATES.map(
    (t) =>
      `<button type="button" class="journal-chip journal-chip--template" data-journal-template="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`,
  ).join("");

  const customQuick = savedQuick.map((s) => renderSavedSnippetChipHtml(s)).join("");
  const customTemplates = savedTemplates.map((s) => renderSavedSnippetChipHtml(s)).join("");

  return `<div class="journal-prompts-block">
  <div class="journal-prompts-toolbar">
    <button type="button" class="btn-secondary journal-snippet-save-btn" data-save-journal-snippet="template">Save template</button>
  </div>
  <div class="journal-prompt-row">
    <span class="journal-prompt-label muted">Quick add</span>
    <div class="journal-chips">${builtInPrompts}${customQuick}</div>
  </div>
  <div class="journal-prompt-row">
    <span class="journal-prompt-label muted">Templates</span>
    <div class="journal-chips">${builtInTemplates}${customTemplates}</div>
  </div>
</div>`;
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
  if (editorDayISO && /^\d{4}-\d{2}-\d{2}$/.test(editorDayISO)) {
    setJournalSelectedDayISO(editorDayISO);
  }
  const profileKey = journalProfileKeyFromStorage();
  const state = loadJournalState(profileKey);
  const inPeriod = filterPositionsForGoalsPeriod(positions, state.goalsPeriod);
  const evaluated = evaluateJournalGoals(state, inPeriod, breakEvenUsd);
  const selectedDayISO = getJournalSelectedDayISO();
  return {
    state,
    editorDayISO: selectedDayISO,
    positionsInGoalPeriod: inPeriod.length,
    evaluated,
  };
}

export function renderJournalInnerHtml(vm: JournalViewModel): string {
  const { evaluated: s, positionsInGoalPeriod, editorDayISO } = vm;
  const entryForDay = (iso: string) => s.entries.find((e) => e.dayISO === iso);
  const selectedDay = clampDayISOToJournalBounds(editorDayISO ?? getJournalSelectedDayISO());
  const entryForSelectedDay = entryForDay(selectedDay);
  const draftContent = entryForSelectedDay?.content ?? "";
  const draftPlain = journalContentPlainText(draftContent);
  const entryStatementId = entryForSelectedDay?.statementId ?? null;
  const statements = loadStatementDocuments();
  const statementContextHtml = renderJournalStatementContextHtml(statements, entryStatementId);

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

  const streakSet = new Set(s.completedDays);
  const reflectionSet = reflectionDayISOsFromEntries(s.entries);
  const { year: calY, monthIndex: calM } = parseJournalViewMonthFromSession();
  const streakHeroHtml = renderJournalStreakHeroHtml(s);
  const promptToolbarHtml = renderJournalPromptToolbarHtml(journalProfileKeyFromStorage());
  const miniCalHtml = renderJournalMiniCalendarPanelHtml(calY, calM, streakSet, reflectionSet, selectedDay);
  const todayISO = localDayISO();

  const sortedEntries = [...s.entries].sort((a, b) => (a.dayISO < b.dayISO ? 1 : -1));
  const entryListHtml =
    sortedEntries.length === 0
      ? `<p class="muted">No saved entries.</p>`
      : `<ul class="journal-history-ul" id="journal-history-ul">
      ${sortedEntries.map(
        (e) => `<li class="journal-history-li" data-journal-history-day="${escapeHtml(e.dayISO)}">
  <button type="button" class="journal-history-day-btn${selectedDay === e.dayISO ? " journal-history-day-btn--active" : ""}" data-journal-edit-day="${escapeHtml(e.dayISO)}">${escapeHtml(e.dayISO)}</button>
  <span class="journal-history-snippet muted">${escapeHtml(journalContentPlainText(e.content).slice(0, 56))}${journalContentPlainText(e.content).length > 56 ? "…" : ""}</span>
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
    ${streakHeroHtml}

    <article class="journal-card glass journal-card--editor journal-card--editor-hero">
      <div class="journal-editor-split">
        <div class="journal-editor-main">
          <div class="journal-editor-head">
            <h3 class="journal-card-title">${escapeHtml(formatJournalEditorTitle(selectedDay, todayISO))}</h3>
            <div class="journal-editor-toolbar">
              <span class="journal-save-status muted" id="journal-save-status" aria-live="polite"></span>
              <button type="button" class="btn-secondary" id="journal-save-entry">Save now</button>
            </div>
          </div>
          ${promptToolbarHtml}
          <label class="journal-field journal-field--grow">
            <span class="journal-field-label">Your notes · ${escapeHtml(selectedDay)}${draftPlain ? "" : " (empty)"}</span>
            <div id="journal-rich-editor" class="journal-rich-editor-mount" data-selected-day="${escapeHtml(selectedDay)}"></div>
          </label>
        </div>
        <div class="journal-editor-sidebar">
          ${miniCalHtml}
          ${statementContextHtml}
        </div>
      </div>
    </article>

    <article class="journal-card glass journal-card--history">
      <h4 class="journal-card-subtitle">Entry history</h4>
      ${entryListHtml}
    </article>

    <details class="journal-accordion glass journal-accordion--goals" id="journal-kpi-panel-anchor" open>
      <summary class="journal-accordion-summary">Goals & KPI (optional)</summary>
      <div class="journal-accordion-body journal-bottom-section">
        <article class="journal-card journal-card--kpi-panel journal-card--flat">
          <h3 class="journal-section-title">Measurable goals (statement)</h3>
          <p class="muted journal-section-lead">Comparison against positions from the active document in selected period. Status: <span class="journal-kpi-legend"><span class="journal-kpi-legend-i journal-kpi-pill--met">✓</span> met</span> · <span class="journal-kpi-legend"><span class="journal-kpi-legend-i journal-kpi-pill--fail">✗</span> not met</span> · <span class="journal-kpi-legend"><span class="journal-kpi-legend-i journal-kpi-pill--na">○</span> no data</span>.</p>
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
          <p class="muted journal-section-lead">Personal intent, plan, rules — no automatic validation.</p>
          <div class="journal-custom-grid">
            ${renderCustomGoalCard(0, "Main goal", true)}
            ${renderCustomGoalCard(1, "Goal 2", false)}
            ${renderCustomGoalCard(2, "Goal 3", false)}
          </div>
          <div class="journal-custom-actions">
            <button type="button" class="btn-primary" id="journal-save-custom-goals">Save custom goals</button>
          </div>
        </div>
      </div>
    </details>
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

  destroyJournalRichEditor();

  const saveEntryBtn = document.querySelector<HTMLButtonElement>("#journal-save-entry");
  const richMount = document.querySelector<HTMLElement>("#journal-rich-editor");
  const saveStatusEl = document.querySelector<HTMLElement>("#journal-save-status");

  let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

  const persistJournalEntry = (dayISO: string, content: string, opts?: { silent?: boolean }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayISO)) return;
    const clamped = clampDayISOToJournalBounds(dayISO);
    const profileKey = journalProfileKeyFromStorage();
    let state = loadJournalState(profileKey);
    state = upsertJournalEntry(state, clamped, content);
    const inPeriod = filterPositionsForGoalsPeriod(getActivePositions(), state.goalsPeriod);
    state = evaluateJournalGoals(state, inPeriod, getBreakEvenUsd());
    saveJournalState(profileKey, state);
    if (!opts?.silent && saveStatusEl) saveStatusEl.textContent = "Saved";
  };

  const scheduleAutosave = () => {
    if (saveStatusEl) saveStatusEl.textContent = "Saving…";
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      persistJournalEntry(getJournalSelectedDayISO(), getJournalRichEditorHtml(), { silent: false });
      autosaveTimer = null;
    }, 700);
  };

  const flushAutosaveTimer = () => {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
  };

  const pickJournalEditorDay = (day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    const oldDay = getJournalSelectedDayISO();
    flushAutosaveTimer();
    persistJournalEntry(oldDay, getJournalRichEditorHtml(), { silent: true });
    const next = clampDayISOToJournalBounds(day);
    setJournalSelectedDayISO(next);
    render();
  };

  const selectedDay = getJournalSelectedDayISO();
  const profileKey = journalProfileKeyFromStorage();
  const initialContent = loadJournalState(profileKey).entries.find((e) => e.dayISO === selectedDay)?.content ?? "";

  if (richMount) {
    mountJournalRichEditor(richMount, {
      initialContent,
      placeholder: "Write freely — each saved note can count toward your activity goal…",
      onUpdate: scheduleAutosave,
    });
  }

  ensureJournalPositionRefMenuGlobalClose();
  const shiftJournalCalMonth = (delta: number) => {
    const { year, monthIndex } = parseJournalViewMonthFromSession();
    const p = shiftJournalMonth(year, monthIndex, delta);
    sessionStorage.setItem(JOURNAL_SESSION_CAL_YM, formatJournalYm(p.year, p.monthIndex));
    render();
  };

  document.querySelectorAll<HTMLButtonElement>("[data-journal-pick-day]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const day = btn.getAttribute("data-journal-pick-day");
      if (day) pickJournalEditorDay(day);
    });
  });

  document.querySelector("#journal-mini-cal-today")?.addEventListener("click", () => {
    pickJournalEditorDay(localDayISO());
  });

  document.querySelector("#journal-mini-cal-prev")?.addEventListener("click", () => shiftJournalCalMonth(-1));
  document.querySelector("#journal-mini-cal-next")?.addEventListener("click", () => shiftJournalCalMonth(1));

  const stmtPicker = document.querySelector<HTMLElement>("[data-journal-stmt-picker]");
  const stmtTrigger = stmtPicker?.querySelector<HTMLButtonElement>("[data-journal-stmt-trigger]");
  const stmtMenu = stmtPicker?.querySelector<HTMLElement>("[data-journal-stmt-menu]");

  const closeStmtMenu = () => {
    if (!stmtMenu || !stmtTrigger) return;
    stmtMenu.hidden = true;
    stmtTrigger.setAttribute("aria-expanded", "false");
    stmtPicker?.classList.remove("journal-stmt-picker--open");
  };

  const openStmtMenu = () => {
    if (!stmtMenu || !stmtTrigger) return;
    stmtMenu.hidden = false;
    stmtTrigger.setAttribute("aria-expanded", "true");
    stmtPicker?.classList.add("journal-stmt-picker--open");
  };

  stmtTrigger?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (!stmtMenu) return;
    if (!stmtMenu.hidden) {
      closeStmtMenu();
      return;
    }
    openStmtMenu();
    const onDocClick = (docEv: MouseEvent) => {
      if (stmtPicker?.contains(docEv.target as Node)) return;
      closeStmtMenu();
      document.removeEventListener("click", onDocClick, true);
    };
    requestAnimationFrame(() => document.addEventListener("click", onDocClick, true));
  });

  stmtPicker?.querySelectorAll<HTMLButtonElement>("[data-journal-stmt-option]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const id = (btn.getAttribute("data-journal-stmt-option") ?? "").trim();
      const day = getJournalSelectedDayISO();
      const pk = journalProfileKeyFromStorage();
      flushAutosaveTimer();
      persistJournalEntry(day, getJournalRichEditorHtml(), { silent: true });
      let state = loadJournalState(pk);
      state = setJournalEntryStatementId(state, day, id || null);
      saveJournalState(pk, state);
      closeStmtMenu();
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-insert-pos]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const stmtId = btn.getAttribute("data-insert-pos");
      const ticket = btn.getAttribute("data-pos-ticket");
      const symbol = btn.getAttribute("data-pos-symbol");
      const side = btn.getAttribute("data-pos-side");
      const profitRaw = btn.getAttribute("data-pos-profit");
      if (!stmtId || !ticket || !symbol) return;
      insertJournalPositionRefChip(stmtId, ticket, {
        symbol,
        side: side === "sell" ? "sell" : "buy",
        profit: Number(profitRaw) || 0,
      });
      focusJournalRichEditor();
      scheduleAutosave();
    });
  });

  if (saveEntryBtn) {
    saveEntryBtn.addEventListener("click", () => {
      flushAutosaveTimer();
      persistJournalEntry(getJournalSelectedDayISO(), getJournalRichEditorHtml());
      render();
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-journal-prompt-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-journal-prompt-id");
      const prompt = JOURNAL_PROMPTS.find((p) => p.id === id);
      if (!prompt) return;
      const plain = journalContentPlainText(getJournalRichEditorHtml());
      if (plain) insertJournalRichEditorHtml("<p></p>");
      insertJournalRichEditorHtml(prompt.html);
      focusJournalRichEditor();
      scheduleAutosave();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-journal-template]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-journal-template");
      const template = JOURNAL_TEMPLATES.find((t) => t.id === id);
      if (!template) return;
      const plain = journalContentPlainText(getJournalRichEditorHtml());
      if (plain) {
        insertJournalRichEditorHtml(`<hr><p></p>${template.body}`);
      } else {
        mountJournalRichEditor(richMount!, {
          initialContent: template.body,
          onUpdate: scheduleAutosave,
        });
      }
      focusJournalRichEditor();
      scheduleAutosave();
    });
  });

  const applySavedTemplateBody = (body: string) => {
    const plain = journalContentPlainText(getJournalRichEditorHtml());
    if (plain) {
      insertJournalRichEditorHtml(`<hr><p></p>${body}`);
    } else if (richMount) {
      mountJournalRichEditor(richMount, {
        initialContent: body,
        onUpdate: scheduleAutosave,
      });
    }
    focusJournalRichEditor();
    scheduleAutosave();
  };

  document.querySelectorAll<HTMLButtonElement>("[data-save-journal-snippet]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.getAttribute("data-save-journal-snippet") as JournalSnippetKind | null;
      if (kind !== "quick" && kind !== "template") return;
      const html = getJournalRichEditorHtml().trim();
      if (!journalContentPlainText(html) && !html.includes("<img")) {
        window.alert("Write something in the editor first, then save as template.");
        return;
      }
      const suggested = suggestSnippetLabelFromHtml(html, kind);
      const name = window.prompt("Template name", suggested);
      if (name === null) return;
      try {
        saveJournalSnippet(profileKey, kind, name, html);
        render();
      } catch (err) {
        window.alert(err instanceof Error ? err.message : "Nie udało się zapisać.");
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-journal-saved-snippet]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-journal-saved-snippet");
      if (!id) return;
      const snippet = getJournalSnippetById(profileKey, id);
      if (!snippet) return;
      if (snippet.kind === "quick") {
        const plain = journalContentPlainText(getJournalRichEditorHtml());
        if (plain) insertJournalRichEditorHtml("<p></p>");
        insertJournalRichEditorHtml(snippet.html);
      } else {
        applySavedTemplateBody(snippet.html);
      }
      focusJournalRichEditor();
      scheduleAutosave();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-rename-journal-snippet]").forEach((btn) => {
    btn.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
    });
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      beginInlineJournalSnippetRename(btn, profileKey, render);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-delete-journal-snippet]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const id = btn.getAttribute("data-delete-journal-snippet");
      if (!id) return;
      const snippet = getJournalSnippetById(profileKey, id);
      if (!snippet) return;
      if (!window.confirm(`Usunąć „${snippet.label}”?`)) return;
      deleteJournalSnippet(profileKey, id);
      render();
    });
  });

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
          pickJournalEditorDay(day);
        }
        return;
      }
    });
  }

  const activityPeriodSel = document.querySelector<HTMLSelectElement>("#journal-activity-period");
  const activityStyleSel = document.querySelector<HTMLSelectElement>("#journal-activity-style");
  const activityTargetInp = document.querySelector<HTMLInputElement>("#journal-activity-target");
  const activityStartInp = document.querySelector<HTMLInputElement>("#journal-activity-start");
  const activityEndInp = document.querySelector<HTMLInputElement>("#journal-activity-end");
  const activityRangeTrigger = document.querySelector<HTMLButtonElement>("#journal-activity-range-trigger");
  const activityRangePopover = document.querySelector<HTMLElement>("#journal-activity-range-popover");
  const activityRangeMonthLabel = document.querySelector<HTMLElement>("#journal-activity-range-month");
  const activityRangeGrid = document.querySelector<HTMLElement>("#journal-activity-range-grid");
  const activityRangePrev = document.querySelector<HTMLButtonElement>("#journal-activity-range-prev");
  const activityRangeNext = document.querySelector<HTMLButtonElement>("#journal-activity-range-next");
  const saveActivityBtn = document.querySelector<HTMLButtonElement>("#journal-save-activity-goal");
  const applyActivityDefaultsBtn = document.querySelector<HTMLButtonElement>("#journal-activity-apply-style");

  const readSelectedActivityWeekdays = (): ActivityGoalWeekday[] => {
    const days: ActivityGoalWeekday[] = [];
    document.querySelectorAll<HTMLElement>("[data-journal-activity-weekday]").forEach((btn) => {
      const raw = btn.getAttribute("data-journal-activity-weekday");
      const day = raw !== null ? Number.parseInt(raw, 10) : NaN;
      const pressed = btn.getAttribute("aria-pressed") === "true";
      if (pressed && Number.isInteger(day) && day >= 0 && day <= 6) {
        days.push(day as ActivityGoalWeekday);
      }
    });
    return [...new Set(days)];
  };

  document.querySelectorAll<HTMLElement>("[data-journal-activity-weekday]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pressed = btn.getAttribute("aria-pressed") === "true";
      btn.setAttribute("aria-pressed", pressed ? "false" : "true");
      btn.classList.toggle("journal-activity-day-chip--active", !pressed);
    });
  });

  if (activityRangeTrigger && activityRangePopover && activityRangeMonthLabel && activityRangeGrid) {
    const parsedStart = /^\d{4}-\d{2}-\d{2}$/.test(activityStartInp?.value ?? "") ? (activityStartInp?.value ?? "") : localDayISO();
    const parsedEnd = /^\d{4}-\d{2}-\d{2}$/.test(activityEndInp?.value ?? "") ? (activityEndInp?.value ?? "") : parsedStart;
    let draftStartISO = parsedStart;
    let draftEndISO = parsedEnd >= parsedStart ? parsedEnd : parsedStart;
    const base = parseLocalDay(draftStartISO) ?? new Date();
    let monthYear = base.getFullYear();
    let monthIndex = base.getMonth();

    const isInRange = (iso: string, startISO: string, endISO: string) => iso >= startISO && iso <= endISO;

    const calendarHtml = (year: number, month: number, startISO: string, endISO: string): string => {
      const first = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0).getDate();
      const pad = (first.getDay() + 6) % 7;
      const weekHead = ["M", "T", "W", "T", "F", "S", "S"]
        .map((h) => `<span class="journal-activity-cal-head">${h}</span>`)
        .join("");
      const cells: string[] = [];
      for (let i = 0; i < pad; i += 1) cells.push(`<span class="journal-activity-cal-pad" aria-hidden="true"></span>`);
      for (let d = 1; d <= lastDay; d += 1) {
        const dt = new Date(year, month, d);
        const iso = localDayISO(dt);
        const selectedEdge = iso === startISO || iso === endISO;
        const inRange = isInRange(iso, startISO, endISO);
        const cls = [
          "journal-activity-cal-day",
          inRange ? "journal-activity-cal-day--in-range" : "",
          selectedEdge ? "journal-activity-cal-day--edge" : "",
        ]
          .filter(Boolean)
          .join(" ");
        cells.push(`<button type="button" class="${cls}" data-journal-activity-day="${iso}">${d}</button>`);
      }
      while (cells.length % 7 !== 0) cells.push(`<span class="journal-activity-cal-pad" aria-hidden="true"></span>`);
      return `<div class="journal-activity-cal-weekdays">${weekHead}</div><div class="journal-activity-cal-grid">${cells.join("")}</div>`;
    };

    const repaintRangeCalendar = () => {
      activityRangeMonthLabel.textContent = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(
        new Date(monthYear, monthIndex, 1),
      );
      activityRangeGrid.innerHTML = calendarHtml(monthYear, monthIndex, draftStartISO, draftEndISO);
      activityRangeGrid.querySelectorAll<HTMLElement>("[data-journal-activity-day]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const iso = btn.getAttribute("data-journal-activity-day");
          if (!iso) return;
          if (draftStartISO && draftEndISO && draftStartISO !== draftEndISO) {
            draftStartISO = iso;
            draftEndISO = iso;
          } else if (iso < draftStartISO) {
            draftStartISO = iso;
            draftEndISO = draftStartISO;
          } else {
            draftEndISO = iso;
          }
          if (activityStartInp) activityStartInp.value = draftStartISO;
          if (activityEndInp) activityEndInp.value = draftEndISO >= draftStartISO ? draftEndISO : draftStartISO;
          activityRangeTrigger.textContent = `${activityStartInp?.value ?? draftStartISO} → ${activityEndInp?.value ?? draftEndISO}`;
          repaintRangeCalendar();
        });
      });
    };

    const closeRangePopover = () => {
      activityRangePopover.hidden = true;
      activityRangeTrigger.setAttribute("aria-expanded", "false");
    };

    activityRangeTrigger.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const opening = activityRangePopover.hidden;
      if (!opening) {
        closeRangePopover();
        return;
      }
      activityRangePopover.hidden = false;
      activityRangeTrigger.setAttribute("aria-expanded", "true");
      repaintRangeCalendar();
      const onDocClick = (docEv: MouseEvent) => {
        if (
          activityRangePopover.contains(docEv.target as Node) ||
          activityRangeTrigger.contains(docEv.target as Node)
        ) {
          return;
        }
        closeRangePopover();
        document.removeEventListener("click", onDocClick, true);
      };
      requestAnimationFrame(() => document.addEventListener("click", onDocClick, true));
    });

    activityRangePrev?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const shifted = shiftJournalMonth(monthYear, monthIndex, -1);
      monthYear = shifted.year;
      monthIndex = shifted.monthIndex;
      repaintRangeCalendar();
    });
    activityRangeNext?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const shifted = shiftJournalMonth(monthYear, monthIndex, 1);
      monthYear = shifted.year;
      monthIndex = shifted.monthIndex;
      repaintRangeCalendar();
    });
  }

  applyActivityDefaultsBtn?.addEventListener("click", () => {
    const style = (activityStyleSel?.value ?? "general") as TradingStyleFilter;
    const period = (activityPeriodSel?.value ?? "week") as ActivityGoalPeriod;
    const target = defaultActivityTargetFor(style, period);
    const bounds = periodBoundsForActivityGoal(period);
    if (activityTargetInp) activityTargetInp.value = String(target);
    if (activityStartInp) activityStartInp.value = bounds.startISO;
    if (activityEndInp) activityEndInp.value = bounds.endISO;
    if (activityRangeTrigger) activityRangeTrigger.textContent = `${bounds.startISO} → ${bounds.endISO}`;
    document.querySelectorAll<HTMLElement>("[data-journal-activity-weekday]").forEach((btn) => {
      const raw = btn.getAttribute("data-journal-activity-weekday");
      const day = raw !== null ? Number.parseInt(raw, 10) : NaN;
      const active =
        Number.isInteger(day) &&
        day >= 0 &&
        day <= 6 &&
        DEFAULT_ACTIVITY_WEEKDAYS_BY_STYLE[style].includes(day as ActivityGoalWeekday);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.classList.toggle("journal-activity-day-chip--active", active);
    });
  });

  saveActivityBtn?.addEventListener("click", () => {
    const profileKey = journalProfileKeyFromStorage();
    const state = loadJournalState(profileKey);
    const period = (activityPeriodSel?.value ?? "week") as ActivityGoalPeriod;
    const tradingStyle = (activityStyleSel?.value ?? "general") as TradingStyleFilter;
    const rawTarget = Number.parseInt(activityTargetInp?.value ?? "", 10);
    const rawStart = (activityStartInp?.value ?? "").trim();
    const rawEnd = (activityEndInp?.value ?? "").trim();
    const fallbackBounds = periodBoundsForActivityGoal(period);
    const startISO = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : fallbackBounds.startISO;
    const endCandidate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : fallbackBounds.endISO;
    const endISO = endCandidate >= startISO ? endCandidate : startISO;
    const weekdays = readSelectedActivityWeekdays();
    const activityGoal: JournalActivityGoal = {
      period: period === "month" || period === "quarter" || period === "year" ? period : "week",
      tradingStyle:
        tradingStyle === "scalping" || tradingStyle === "intraday" || tradingStyle === "general"
          ? tradingStyle
          : "general",
      targetEntries: Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : 1,
      startISO,
      endISO,
      weekdays:
        weekdays.length > 0
          ? weekdays
          : [...DEFAULT_ACTIVITY_WEEKDAYS_BY_STYLE[tradingStyle === "scalping" || tradingStyle === "intraday" ? tradingStyle : "general"]],
    };
    saveJournalState(profileKey, { ...state, activityGoal });
    render();
  });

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
