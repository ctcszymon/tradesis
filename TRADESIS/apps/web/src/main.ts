import "./style.css";
import {
  clearSession,
  getCurrentUser,
  isAuthenticated as authIsAuthenticated,
  setSession,
  verifyCredentials,
} from "./auth";
import {
  getUserStorageItem,
  migrateLegacyGlobalStorageIfNeeded,
  removeUserStorageItem,
  setUserStorageItem,
} from "./userStorage";
import {
  OVERVIEW_BE_DEFAULT,
  classifyNet,
  buildInteractiveBalanceChartModel,
  buildBalanceChartModel,
  computeOverviewStats,
} from "./overviewStats";
import {
  buildCalendarActiveDayMap,
  buildCalendarDayStats,
  buildCalendarMonths,
  type CalendarOutcomeFilter,
} from "./calendarStats";
import {
  isMainViewInStyleFilter,
  loadTradingStyleFilter,
  renderTradingStyleFiltersHtml,
  saveTradingStyleFilter,
  TRADING_STYLE_VISIBLE_VIEWS,
  type MainViewId,
  type TradingStyleFilter,
} from "./tradingStyleFilter";
import { mountTradingViewAdvancedChart } from "./tradingViewAdvancedChart";
import {
  attachTradingJournalListeners,
  journalProfileKeyFromStorage,
  persistGoalEvaluationAfterImport,
  prepareJournalViewModel,
  renderJournalInnerHtml,
  renderJournalKpiFilterStripHtml,
  saveJournalState,
} from "./tradingJournal";

/**
 * Minimalny shell aplikacji TRADESIS.
 * Kontrakt:
 * - panel logowania przy wejściu; konta wbudowane w `auth.ts`.
 * - dane (profil, statementy, dziennik) w localStorage per użytkownik — bez współdzielenia.
 * - po zalogowaniu dashboard importu statementów + przycisk „Import sample traders” (dane syntetyczne).
 * - sidebar: podgląd profilu / EXP; klik → `#profile` (ustawienia profilu).
 * - Overview: `#overview` — główny widok statystyk (interaktywny wykres + KPI) na pozycjach po filtrach.
 */
const THEME_STORAGE_KEY = "tradesis_theme";
const SIDEBAR_COLLAPSED_KEY = "tradesis_sidebar_collapsed";
const PROFILE_STORAGE_KEY = "tradesis_profile";
const PROFILE_GAMIFICATION_KEY = "tradesis_profile_gamification";
const STATEMENT_HISTORY_STORAGE_KEY = "tradesis_statement_history";
const STATEMENT_DOCS_STORAGE_KEY = "tradesis_statement_docs";
const MAX_PROFIT_CANDLES_STORAGE_KEY = "tradesis_max_profit_candles_v1";
/** Po kliknięciu KPI na filter strip — przewiń dziennik do sekcji celów mierzalnych. */
const JOURNAL_SCROLL_TO_KPI_KEY = "journal_scroll_to_kpi";
/** Próg BE (USD) dla Overview — jak tolerancja w Manticore. */
const OVERVIEW_BE_STORAGE_KEY = "tradesis_overview_be_usd";
/** Opcjonalne saldo początkowe: skala wykresu salda + % netto na Overview. */
const OVERVIEW_CAPITAL_STORAGE_KEY = "tradesis_overview_capital_base";
/** Limit rozmiaru awatara (data URL w localStorage). */
const PROFILE_AVATAR_MAX_BYTES = 750_000;
const LOGOUT_ANIMATION_MS = 520;
const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

type UserProfile = {
  firstName: string;
  lastName: string;
  /** Widoczny nick w UI (pasek, sidebar). */
  nickname: string;
  email: string;
  avatarDataUrl: string | null;
};

const defaultUserProfile = (): UserProfile => {
  const user = getCurrentUser();
  return {
    firstName: "",
    lastName: "",
    nickname: user?.displayName ?? "Trader",
    email: user?.email ?? "",
    avatarDataUrl: null,
  };
};

/** Bezpieczne wstawianie tekstu użytkownika do HTML. */
const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Ikony linii (trend) dla Calendar — zamiast emoji; spójne z wizualnym językiem dashboardu. */
const CALENDAR_ICON_BEST_PANEL = `<svg class="calendar-ui-icon calendar-ui-icon--panel" viewBox="0 0 20 20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" d="M3 13 8 8l3 3 7-8"/></svg>`;
const CALENDAR_ICON_WORST_PANEL = `<svg class="calendar-ui-icon calendar-ui-icon--panel" viewBox="0 0 20 20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" d="M3 7 8 12l3-3 7 8"/></svg>`;
const CALENDAR_ICON_BEST_BADGE = `<svg class="calendar-ui-icon calendar-ui-icon--badge" viewBox="0 0 14 14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" d="M2 9 6 5l2 2 6-6"/></svg>`;
const CALENDAR_ICON_WORST_BADGE = `<svg class="calendar-ui-icon calendar-ui-icon--badge" viewBox="0 0 14 14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" d="M2 5 6 9l2-2 6 6"/></svg>`;

const loadUserProfile = (): UserProfile => {
  try {
    const raw = getUserStorageItem(PROFILE_STORAGE_KEY);
    if (!raw) return defaultUserProfile();
    const data = JSON.parse(raw) as Partial<UserProfile>;
    const base = defaultUserProfile();
    const rawAvatar = typeof data.avatarDataUrl === "string" ? data.avatarDataUrl : null;
    const safeAvatar =
      rawAvatar &&
      rawAvatar.length < 1_200_000 &&
      /^data:image\/(jpeg|png|jpg|gif|webp);base64,/i.test(rawAvatar)
        ? rawAvatar
        : null;
    return {
      firstName: typeof data.firstName === "string" ? data.firstName : base.firstName,
      lastName: typeof data.lastName === "string" ? data.lastName : base.lastName,
      nickname: typeof data.nickname === "string" && data.nickname.trim() ? data.nickname.trim() : base.nickname,
      email: typeof data.email === "string" ? data.email : base.email,
      avatarDataUrl: safeAvatar,
    };
  } catch {
    return defaultUserProfile();
  }
};

const saveUserProfile = (profile: UserProfile) => {
  setUserStorageItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
};

const loadOverviewBreakEvenUsd = (): number => {
  try {
    const raw = getUserStorageItem(OVERVIEW_BE_STORAGE_KEY);
    if (raw === null) return OVERVIEW_BE_DEFAULT;
    const n = parseFloat(raw);
    return Number.isFinite(n) && n >= 0 ? n : OVERVIEW_BE_DEFAULT;
  } catch {
    return OVERVIEW_BE_DEFAULT;
  }
};

/**
 * Opcjonalna baza do wyświetlenia % netto; `null` = tylko kwota.
 * Priorytet: ręczna wartość z localStorage → saldo z parsowanego statementu (Summary → Balance).
 * @returns liczba > 0 albo `null`
 */
const loadOverviewCapitalBase = (): number | null => {
  try {
    const raw = getUserStorageItem(OVERVIEW_CAPITAL_STORAGE_KEY);
    if (raw !== null && raw !== "") {
      const n = parseFloat(raw);
      if (Number.isFinite(n) && n > 0) return n;
    }
  } catch {
    /* ignore */
  }
  const fromStatement = getActiveDocument()?.statementCapitalUsd;
  if (fromStatement != null && Number.isFinite(fromStatement) && fromStatement > 0) return fromStatement;
  return null;
};

/** Format kwoty jak w Manticore (2 miejsca). */
const money = (n: number) => n.toFixed(2);

const percentStr = (n: number) => `${n.toFixed(1)}%`;

type OverviewInfoSpec = { formula: string; comment: string };

const overviewInfoBlock = (info: OverviewInfoSpec) => `<div class="overview-info-tooltip" role="note">
  <div class="overview-info-formula">${escapeHtml(info.formula)}</div>
  <div class="overview-info-comment">${escapeHtml(info.comment)}</div>
</div>`;

const overviewStatHead = (title: string, info: OverviewInfoSpec | null) => `<div class="overview-stat-head">
  <span class="overview-stat-title">${escapeHtml(title)}</span>
  ${
    info
      ? `<details class="overview-stat-details">
    <summary class="overview-info-btn" aria-label="Info: ${escapeHtml(title)}">i</summary>
    ${overviewInfoBlock(info)}
  </details>`
      : ""
  }
</div>`;

const overviewV2StatHead = (title: string, info: OverviewInfoSpec) => `<div class="overview-v2-stat-head">
  <span class="overview-stat-title">${escapeHtml(title)}</span>
  <span class="overview-v2-info-wrap" tabindex="0" aria-label="Info: ${escapeHtml(title)}">
    <span class="overview-v2-info-btn">i</span>
    ${overviewInfoBlock(info)}
  </span>
</div>`;

const recoveryFactorHint = (rf: number) =>
  rf >= 1.5
    ? "strong drawdown recovery"
    : rf >= 1
      ? "stable drawdown recovery"
      : rf >= 0.5
        ? "moderate recovery"
        : "weak recovery";

/**
 * Gauge Win / BE / Loss — ta sama geometria co `Gauge.tsx` (Manticore).
 */
const renderOverviewGaugeHtml = (greenCount: number, blueCount: number, redCount: number, scale = 1.5) => {
  const gaugeWidth = 120;
  const gaugeHeight = 64;
  const arcPath = "M 16 56 A 44 44 0 0 1 104 56";
  const strokeWidth = 12;
  const total = greenCount + blueCount + redCount;
  type Seg = { key: string; count: number; color: string; badgeBg: string; textColor: string };
  const segments: Seg[] = [
    {
      key: "wins",
      count: greenCount,
      color: "#009883",
      badgeBg: "rgba(0, 152, 131, 0.3)",
      textColor: "#009883",
    },
    {
      key: "breakeven",
      count: blueCount,
      color: "#2b67f9",
      badgeBg: "rgba(43, 103, 249, 0.3)",
      textColor: "#2b67f9",
    },
    {
      key: "losses",
      count: redCount,
      color: "#f33844",
      badgeBg: "rgba(243, 56, 68, 0.3)",
      textColor: "#f33844",
    },
  ];
  let currentOffset = 0;
  const arcParts = segments.map((segment) => {
    const length = total > 0 ? (segment.count / total) * 100 : 0;
    const dashArray = `${length} ${100 - length}`;
    const dashOffset = -currentOffset;
    currentOffset += length;
    return { ...segment, dashArray, dashOffset, hasArc: length > 0 };
  });
  const sw = gaugeWidth * scale;
  const sh = gaugeHeight * scale;
  const coloredPaths = arcParts
    .filter((s) => s.hasArc)
    .map(
      (s) =>
        `<path d="${arcPath}" fill="none" stroke="${s.color}" stroke-width="${strokeWidth}" stroke-linecap="butt" pathLength="100" stroke-dasharray="${s.dashArray}" stroke-dashoffset="${s.dashOffset}" />`,
    )
    .join("");
  const badges = arcParts
    .map(
      (s) =>
        `<span class="overview-gauge-badge" style="background:${s.badgeBg};color:${s.textColor}">${s.count}</span>`,
    )
    .join("");
  return `<div class="overview-gauge-root" style="width:${sw}px">
  <svg class="overview-gauge-svg" width="${sw}" height="${sh}" viewBox="0 0 ${gaugeWidth} ${gaugeHeight}" aria-hidden="true">
    <path class="overview-gauge-track" d="${arcPath}" fill="none" stroke="rgba(148,163,184,0.42)" stroke-width="${strokeWidth}" stroke-linecap="butt" pathLength="100" />
    ${coloredPaths}
  </svg>
  <div class="overview-gauge-badges">${badges}</div>
</div>`;
};

/** Nazwa w pasku i sidebarze — preferowany nick. */
const profileShortLabel = () => {
  const p = loadUserProfile();
  const nick = p.nickname.trim();
  if (nick) return nick;
  const full = `${p.firstName} ${p.lastName}`.trim();
  return full || getCurrentUser()?.displayName || "Trader";
};

/**
 * Inicjały do awatara: imię+nazwisko, inaczej nick.
 * @returns 1–2 znaki ASCII (uppercase).
 */
const profileInitialsForAvatar = (): string => {
  const p = loadUserProfile();
  const a = p.firstName.trim().charAt(0);
  const b = p.lastName.trim().charAt(0);
  if (a && b) return `${a}${b}`.toUpperCase();
  const nick = p.nickname.trim();
  if (nick.length >= 2) return nick.slice(0, 2).toUpperCase();
  if (nick.length === 1) return `${nick}${nick}`.toUpperCase();
  const label = profileShortLabel();
  return label.slice(0, 2).toUpperCase() || "??";
};

const getAppHashRoute = () => location.hash.replace(/^#\/?/, "");

const isProfileRoute = () => getAppHashRoute() === "profile";

const isOverviewRoute = () => {
  const route = getAppHashRoute();
  return route === "overview" || route === "overview-v2" || route === "psychology";
};
const isOverviewMainRoute = () => {
  const route = getAppHashRoute();
  return route === "overview" || route === "overview-v2";
};
const isOverviewLegacyRoute = () => getAppHashRoute() === "overview-legacy";
const isTradingViewRoute = () => getAppHashRoute() === "tradingview";
const isMarketsRoute = () => getAppHashRoute() === "markets";
const isCalendarRoute = () => getAppHashRoute() === "calendar";
const isJournalRoute = () => getAppHashRoute() === "journal";
const isMaxProfitSimulatorRoute = () => getAppHashRoute() === "max-profit-simulator";
const isPsychologyRoute = () => getAppHashRoute() === "psychology";
const isTimeRoute = () => getAppHashRoute() === "time";
const isTradesRoute = () =>
  !isOverviewRoute() &&
  !isOverviewLegacyRoute() &&
  !isTradingViewRoute() &&
  !isMarketsRoute() &&
  !isCalendarRoute() &&
  !isJournalRoute() &&
  !isMaxProfitSimulatorRoute() &&
  !isPsychologyRoute() &&
  !isTimeRoute() &&
  !isProfileRoute();

let tradingStyleFilter: TradingStyleFilter | null = null;

const getTradingStyleFilter = (): TradingStyleFilter => {
  if (tradingStyleFilter === null) tradingStyleFilter = loadTradingStyleFilter();
  return tradingStyleFilter;
};

const setTradingStyleFilter = (filter: TradingStyleFilter) => {
  tradingStyleFilter = filter;
  saveTradingStyleFilter(filter);
};

const getCurrentMainViewId = (): MainViewId => {
  if (isTradesRoute()) return "trades";
  if (isOverviewMainRoute()) return "overview";
  if (isMarketsRoute()) return "markets";
  if (isCalendarRoute()) return "calendar";
  if (isTimeRoute()) return "time";
  if (isPsychologyRoute()) return "psychology";
  if (isJournalRoute()) return "journal";
  if (isMaxProfitSimulatorRoute()) return "max-profit-simulator";
  if (isTradingViewRoute()) return "tradingview";
  return "trades";
};

const navigateToMainView = (view: MainViewId) => {
  switch (view) {
    case "trades":
      location.hash = "";
      break;
    case "overview":
      location.hash = "#overview";
      break;
    case "markets":
      location.hash = "#markets";
      break;
    case "calendar":
      location.hash = "#calendar";
      break;
    case "time":
      location.hash = "#time";
      break;
    case "psychology":
      location.hash = "#psychology";
      break;
    case "journal":
      location.hash = "#journal";
      break;
    case "max-profit-simulator":
      location.hash = "#max-profit-simulator";
      break;
    case "tradingview":
      location.hash = "#tradingview";
      break;
    default:
      location.hash = "";
  }
};

/** Gdy aktywna zakładka nie pasuje do filtra — przejdź do pierwszej dostępnej. */
const ensureRouteVisibleForStyleFilter = (filter: TradingStyleFilter) => {
  const current = getCurrentMainViewId();
  if (isMainViewInStyleFilter(current, filter)) return;
  const first = TRADING_STYLE_VISIBLE_VIEWS[filter][0];
  if (first) navigateToMainView(first);
};

const renderSidebarNavItem = (
  view: MainViewId,
  active: boolean,
  label: string,
  iconHtml: string,
  extraClass = "",
): string => {
  if (!isMainViewInStyleFilter(view, getTradingStyleFilter())) return "";
  const iconClass = view === "tradingview" ? "nav-icon nav-icon--tv" : "nav-icon";
  return `<button class="nav-item${active ? " active" : ""}${extraClass}" type="button" data-main-view="${view}" title="${escapeHtml(label)}"><span class="${iconClass}">${iconHtml}</span><span>${escapeHtml(label)}</span></button>`;
};

/** Jeden wykres salda w czasie z kolorowaniem odcinków: zielony (saldo > start), czerwony (saldo < start). */
const renderPsychologyTimelineChartHtml = (orderedRows: PositionRecord[], startingBalanceForChart: number): string => {
  const rowsByIndex = new Map(orderedRows.map((row) => [row.index, row]));
  const inputs = orderedRows.map((r) => ({
    index: r.index,
    symbol: r.symbol,
    profit: r.profit,
    openTime: r.openTime,
    closeTime: r.closeTime,
    volume: r.volume,
  }));
  const chart = buildInteractiveBalanceChartModel(inputs, startingBalanceForChart, 0);
  if (!chart) return `<div class="psych-stage-empty muted">No chart data.</div>`;
  const L = chart.chartLeft;
  const R = chart.chartRight;
  const chartBottom = chart.chartBottom;
  const chartTop = chart.chartTop;
  const points = chart.points;
  if (!points.length) return `<div class="psych-stage-empty muted">No chart points.</div>`;
  const ticks = chart.yTicks
    .map(
      (tk) => `<g>
  <line x1="${L}" y1="${tk.y}" x2="${R}" y2="${tk.y}" class="overview-v2-grid-line" />
  <text x="${L - 12}" y="${tk.y + 4}" text-anchor="end" class="overview-v2-grid-label">${money(tk.value)}</text>
</g>`,
    )
    .join("");
  const startY = (() => {
    const minY = chart.minY;
    const maxY = chart.maxY;
    const span = Math.max(1e-6, maxY - minY);
    return chartTop + ((maxY - startingBalanceForChart) / span) * (chartBottom - chartTop);
  })();
  const pathSegments = points
    .slice(1)
    .map((p, i) => {
      const prev = points[i]!;
      const tone =
        p.balanceAfter > startingBalanceForChart
          ? "plus"
          : p.balanceAfter < startingBalanceForChart
            ? "minus"
            : "flat";
      return `<line x1="${prev.x}" y1="${prev.y}" x2="${p.x}" y2="${p.y}" class="psych-timeline-segment psych-timeline-segment--${tone}" />`;
    })
    .join("");
  const markers = points
    .map((p) => {
      const tone =
        p.balanceAfter > startingBalanceForChart
          ? "plus"
          : p.balanceAfter < startingBalanceForChart
            ? "minus"
            : "flat";
      return `<circle cx="${p.x}" cy="${p.y}" r="2.8" class="psych-timeline-dot psych-timeline-dot--${tone}"><title>#${p.index} • ${escapeHtml(p.symbol)} • ${p.timeLabel} • PnL ${moneySigned(p.profit)} USD • balance ${moneySigned(p.balanceAfter)} USD</title></circle>`;
    })
    .join("");
  const hitMarkers = points
    .map((p) => {
      const pointRow = rowsByIndex.get(p.index);
      const copyTvLine = pointRow ? encodeURIComponent(buildTradingViewTaskLine(pointRow)) : "";
      const markerWidth = 22;
      const markerHeight = 8;
      const markerX = p.x - markerWidth / 2;
      const markerY = chartBottom + 16;
      const tone =
        p.balanceAfter > startingBalanceForChart
          ? "plus"
          : p.balanceAfter < startingBalanceForChart
            ? "minus"
            : "flat";
      return `<rect
  x="${markerX}"
  y="${markerY}"
  width="${markerWidth}"
  height="${markerHeight}"
  rx="4"
  ry="4"
  class="psych-timeline-point psych-timeline-point--${tone}"
  tabindex="0"
  role="button"
  aria-label="Position ${p.index}, ${p.symbol}, result ${moneySigned(p.profit)} USD, balance ${moneySigned(p.balanceAfter)} USD"
  data-chart-x="${p.x}"
  data-index="${p.index}"
  data-symbol="${escapeHtml(p.symbol)}"
  data-profit="${p.profit}"
  data-balance="${p.balanceAfter}"
  data-time="${escapeHtml(p.timeLabel)}"
  data-copy-tv-line="${copyTvLine}"
></rect>`;
    })
    .join("");
  const finishBalance = points[points.length - 1]!.balanceAfter;
  const glowCls =
    finishBalance > startingBalanceForChart
      ? "overview-v2-chart-wrap--pos"
      : finishBalance < startingBalanceForChart
        ? "overview-v2-chart-wrap--neg"
        : "overview-v2-chart-wrap--neutral";
  return `<div class="psych-stage-chart-wrap overview-v2-chart-wrap ${glowCls}" data-start-balance="${startingBalanceForChart}" data-default-glow="${glowCls}">
  <svg class="overview-equity-svg" viewBox="0 0 1600 320" width="100%" height="320" preserveAspectRatio="none" aria-hidden="true">
    ${ticks}
    <line x1="${L}" y1="${chartBottom}" x2="${R}" y2="${chartBottom}" class="overview-v2-axis-line" />
    <line x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-axis-line" />
    <rect x="${L}" y="${chartTop}" width="${R - L}" height="${Math.max(0, startY - chartTop)}" class="psych-zone psych-zone--plus" />
    <rect x="${L}" y="${startY}" width="${R - L}" height="${Math.max(0, chartBottom - startY)}" class="psych-zone psych-zone--minus" />
    <line x1="${L}" y1="${startY}" x2="${R}" y2="${startY}" class="psych-zone-baseline" />
    ${pathSegments}
    ${markers}
    <line id="psych-timeline-crosshair" x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-crosshair" hidden />
    ${hitMarkers}
  </svg>
  <div id="psych-timeline-tooltip" class="overview-v2-tooltip" hidden></div>
</div>`;
};

type ProfileGamification = {
  totalExp: number;
};

type StatementHistoryItem = {
  id: string;
  name: string;
  platform: Platform;
  uploadedAt: string;
  positionsCount: number;
  net: number;
  winRate: number;
};

type PersistedPositionRecord = Omit<PositionRecord, "openTime" | "closeTime"> & {
  openTime: string;
  closeTime: string | null;
};

type PersistedStatementDocument = Omit<StatementDocument, "uploadedAt" | "positions"> & {
  uploadedAt: string;
  positions: PersistedPositionRecord[];
};

type CandleBar = {
  time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
};

type PersistedCandleBar = Omit<CandleBar, "time"> & { time: string };

const loadProfileGamification = (): ProfileGamification => {
  try {
    const raw = getUserStorageItem(PROFILE_GAMIFICATION_KEY);
    if (!raw) return { totalExp: 340 };
    const data = JSON.parse(raw) as Partial<ProfileGamification>;
    const totalExp = typeof data.totalExp === "number" && Number.isFinite(data.totalExp) ? Math.max(0, Math.floor(data.totalExp)) : 340;
    return { totalExp };
  } catch {
    return { totalExp: 340 };
  }
};

const saveProfileGamification = (value: ProfileGamification) => {
  setUserStorageItem(PROFILE_GAMIFICATION_KEY, JSON.stringify(value));
};

const PROFILE_MAX_LEVEL = 100;
const PROFILE_EXP_PER_LEVEL = 500;
const PROFILE_MAX_TOTAL_EXP = PROFILE_MAX_LEVEL * PROFILE_EXP_PER_LEVEL - 1;

const profileLevelFromExp = (totalExp: number) =>
  Math.max(1, Math.min(PROFILE_MAX_LEVEL, Math.floor(totalExp / PROFILE_EXP_PER_LEVEL) + 1));

const profileLevelExpCurrent = (totalExp: number) => totalExp % PROFILE_EXP_PER_LEVEL;
const profileLevelExpNext = () => PROFILE_EXP_PER_LEVEL;
const profileExpPct = (totalExp: number) =>
  Math.min(100, Math.round((profileLevelExpCurrent(totalExp) / profileLevelExpNext()) * 100));

const levelBadgeStyle = (level: number) => {
  const cappedLevel = Math.max(1, Math.min(PROFILE_MAX_LEVEL, level));
  const tier = Math.max(1, Math.ceil(cappedLevel / 5));
  const progress = (tier - 1) / 19;
  const hue = 34 + progress * 250;
  const hue2 = (hue + 26) % 360;
  return `--level-bg-1:hsl(${hue.toFixed(1)} 90% 66%);--level-bg-2:hsl(${hue2.toFixed(1)} 88% 52%);--level-border:hsla(${hue.toFixed(1)},95%,72%,0.56);--level-glow:hsla(${hue.toFixed(1)},92%,60%,0.52);`;
};

const grantProfileExpForStatementImport = (expGain = 100) => {
  const current = loadProfileGamification();
  const safeGain = Math.max(0, Math.floor(expGain));
  const beforeExp = Math.max(0, Math.min(PROFILE_MAX_TOTAL_EXP, current.totalExp));
  const afterExp = Math.max(0, Math.min(PROFILE_MAX_TOTAL_EXP, beforeExp + safeGain));
  saveProfileGamification({ totalExp: afterExp });
  const beforeLevel = profileLevelFromExp(beforeExp);
  const afterLevel = profileLevelFromExp(afterExp);
  return {
    beforeExp,
    afterExp,
    beforeLevel,
    afterLevel,
    leveledUp: afterLevel > beforeLevel,
  };
};

const loadStatementHistory = (): StatementHistoryItem[] => {
  try {
    const raw = getUserStorageItem(STATEMENT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        const h = item as Partial<StatementHistoryItem>;
        if (
          typeof h.id !== "string" ||
          typeof h.name !== "string" ||
          (h.platform !== "mt4" && h.platform !== "mt5") ||
          typeof h.uploadedAt !== "string" ||
          typeof h.positionsCount !== "number" ||
          typeof h.net !== "number" ||
          typeof h.winRate !== "number"
        ) {
          return null;
        }
        return {
          id: h.id,
          name: h.name,
          platform: h.platform,
          uploadedAt: h.uploadedAt,
          positionsCount: h.positionsCount,
          net: h.net,
          winRate: h.winRate,
        } satisfies StatementHistoryItem;
      })
      .filter((item): item is StatementHistoryItem => item !== null)
      .slice(0, 200);
  } catch {
    return [];
  }
};

const saveStatementHistory = (items: StatementHistoryItem[]) => {
  setUserStorageItem(STATEMENT_HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 200)));
};

const clearStatementHistory = () => {
  removeUserStorageItem(STATEMENT_HISTORY_STORAGE_KEY);
};

const removeStatementFromHistory = (docId: string) => {
  const next = loadStatementHistory().filter((item) => item.id !== docId);
  saveStatementHistory(next);
  return next;
};

const pushStatementToHistory = (doc: StatementDocument) => {
  const beUsd = loadOverviewBreakEvenUsd();
  const overview = computeOverviewStats(
    doc.positions.map((r) => ({
      profit: r.profit,
      openTime: r.openTime,
      closeTime: r.closeTime,
      volume: r.volume,
    })),
    beUsd,
  );
  const history = loadStatementHistory();
  history.unshift({
    id: doc.id,
    name: doc.name,
    platform: doc.platform,
    uploadedAt: doc.uploadedAt.toISOString(),
    positionsCount: doc.positions.length,
    net: overview.totalNet,
    winRate: overview.tradeWinPct,
  });
  const deduped = history.filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx);
  saveStatementHistory(deduped);
};

const serializeStatementDocument = (doc: StatementDocument): PersistedStatementDocument => ({
  ...doc,
  uploadedAt: doc.uploadedAt.toISOString(),
  positions: doc.positions.map((p) => ({
    ...p,
    openTime: p.openTime.toISOString(),
    closeTime: p.closeTime ? p.closeTime.toISOString() : null,
  })),
});

const deserializeStatementDocument = (doc: PersistedStatementDocument): StatementDocument => ({
  ...doc,
  uploadedAt: new Date(doc.uploadedAt),
  positions: doc.positions.map((p) => ({
    ...p,
    openTime: new Date(p.openTime),
    closeTime: p.closeTime ? new Date(p.closeTime) : null,
  })),
});

const loadPersistedStatementDocs = (): StatementDocument[] => {
  try {
    const raw = getUserStorageItem(STATEMENT_DOCS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const docs: StatementDocument[] = [];
    for (const item of parsed) {
      const doc = item as PersistedStatementDocument;
      if (!doc || typeof doc.id !== "string" || typeof doc.name !== "string") continue;
      if (doc.platform !== "mt4" && doc.platform !== "mt5") continue;
      if (!Array.isArray(doc.positions)) continue;
      docs.push(deserializeStatementDocument(doc));
    }
    return docs.slice(0, 25);
  } catch {
    return [];
  }
};

const savePersistedStatementDocs = (docs: StatementDocument[]) => {
  const payload = docs.slice(0, 25).map(serializeStatementDocument);
  setUserStorageItem(STATEMENT_DOCS_STORAGE_KEY, JSON.stringify(payload));
};

const serializeCandleBar = (bar: CandleBar): PersistedCandleBar => ({
  ...bar,
  time: bar.time.toISOString(),
});

const deserializeCandleBar = (bar: PersistedCandleBar): CandleBar | null => {
  const time = new Date(bar.time);
  if (Number.isNaN(time.getTime())) return null;
  if (![bar.open, bar.high, bar.low, bar.close].every((n) => Number.isFinite(n))) return null;
  return {
    time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
  };
};

const loadMaxProfitCandlesByMarket = (): Map<string, CandleBar[]> => {
  try {
    const raw = getUserStorageItem(MAX_PROFIT_CANDLES_STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw) as Record<string, PersistedCandleBar[]>;
    const out = new Map<string, CandleBar[]>();
    Object.entries(parsed).forEach(([marketRaw, barsRaw]) => {
      if (!Array.isArray(barsRaw)) return;
      const market = marketRaw.trim().toUpperCase();
      if (!market) return;
      const bars = barsRaw
        .map((bar) => deserializeCandleBar(bar))
        .filter((bar): bar is CandleBar => bar !== null)
        .sort((a, b) => a.time.getTime() - b.time.getTime())
        .slice(-30_000);
      if (bars.length) out.set(market, bars);
    });
    return out;
  } catch {
    return new Map();
  }
};

const saveMaxProfitCandlesByMarket = (candlesByMarket: Map<string, CandleBar[]>) => {
  const payload: Record<string, PersistedCandleBar[]> = {};
  candlesByMarket.forEach((bars, market) => {
    if (!bars.length) return;
    payload[market] = bars.slice(-30_000).map(serializeCandleBar);
  });
  setUserStorageItem(MAX_PROFIT_CANDLES_STORAGE_KEY, JSON.stringify(payload));
};

/**
 * Podgląd profilu w stopce sidebara: karta z wyśrodkowanym avatarem, nickiem i levelem.
 * @returns Fragment HTML bez roota aplikacji.
 */
const renderSidebarProfile = () => {
  const gamification = loadProfileGamification();
  const level = profileLevelFromExp(gamification.totalExp);
  const p = loadUserProfile();
  const nameLabel = escapeHtml(profileShortLabel());
  const initials = escapeHtml(profileInitialsForAvatar());
  const avatarContent = p.avatarDataUrl
    ? `<img class="sidebar-profile-avatar-img" src="${p.avatarDataUrl}" alt="" />`
    : `<span class="sidebar-profile-avatar-fallback">${initials}</span>`;
  return `
    <a href="#profile" class="sidebar-profile sidebar-profile--link" title="Ustawienia profilu">
      <div class="sidebar-profile-card">
        <div class="sidebar-profile-avatar" aria-hidden="true">${avatarContent}</div>
        <div class="sidebar-profile-meta">
          <span class="sidebar-profile-name">${nameLabel}</span>
          <span class="sidebar-profile-level${Date.now() < levelUpGlowUntil ? " sidebar-profile-level--levelup" : ""}" style="${levelBadgeStyle(level)}" title="Account level">LVL ${level}</span>
        </div>
      </div>
    </a>`;
};

type Platform = "mt4" | "mt5";

type PositionRecord = {
  index: number;
  ticket: string;
  symbol: string;
  side: "buy" | "sell";
  volume: number;
  openTime: Date;
  closeTime: Date | null;
  profit: number;
  /** Z MT4/MT5 (kolumna ceny otwarcia), jeśli dostępna w HTML. */
  openPrice?: number;
  /** Z MT4/MT5 (kolumna ceny zamknięcia), jeśli dostępna w HTML. */
  closePrice?: number;
  /** Z MT4/MT5 (S/L); brak lub 0 = nie ustawiono w eksporcie. */
  stopLossPrice?: number | null;
  /** Z MT4/MT5 (T/P); brak lub 0 = nie ustawiono w eksporcie. */
  takeProfitPrice?: number | null;
};

type StatementDocument = {
  id: string;
  name: string;
  platform: Platform;
  uploadedAt: Date;
  positions: PositionRecord[];
  /** Saldo z HTML (np. Summary → Balance w MT4), używane gdy brak ręcznego „Saldo początkowe”. */
  statementCapitalUsd?: number | null;
};

type Filters = {
  indexFrom: number | null;
  indexTo: number | null;
  dateFrom: string;
  dateTo: string;
  hourFrom: number | null;
  hourTo: number | null;
  days: Set<string>;
  markets: Set<string>;
};

const statementDocs: StatementDocument[] = [];
let activeDocId: string | null = null;
let currentFilters: Filters = {
  indexFrom: null,
  indexTo: null,
  dateFrom: "",
  dateTo: "",
  hourFrom: null,
  hourTo: null,
  days: new Set(WEEK_DAYS),
  markets: new Set(),
};

/** Kopiuje filtry (Sets) — draft edytowany w panelu bez natychmiastowego render(). */
const cloneFilters = (f: Filters): Filters => ({
  indexFrom: f.indexFrom,
  indexTo: f.indexTo,
  dateFrom: f.dateFrom,
  dateTo: f.dateTo,
  hourFrom: f.hourFrom,
  hourTo: f.hourTo,
  days: new Set(f.days),
  markets: new Set(f.markets),
});

let draftFilters: Filters = cloneFilters(currentFilters);
/** Gdy panel filtrów jest otwarty, zmiany idą tylko do draftFilters do momentu Apply. */
let filtersPanelOpen = false;
let positionsRevealUntil = 0;
let myTradesExpAnimateFromPct: number | null = null;
let myTradesExpAnimateToPct: number | null = null;
let levelUpGlowUntil = 0;
let myTradesHistoryCalendarOpen = false;
let myTradesHistoryCalendarMonthOffset = 0;
let myTradesHistoryCalendarSelectedDay: string | null = null;

/** Krótki efekt wejścia tabeli pozycji po imporcie statementu/sample. */
const triggerPositionsRevealAnimation = () => {
  positionsRevealUntil = Date.now() + 1200;
};

/**
 * Zamykanie panelu po kliknięciu poza nim — zawsze świeży `#filters-panel` z DOM (po `render()` stare referencje są nieaktualne).
 * @see bindEvents — nasłuch usuwany i dodawany na nowo, bez wielokrotnych handlerów.
 */
const onDocumentClickCloseFiltersPanel = (event: MouseEvent) => {
  if (!filtersPanelOpen) return;
  const t = event.target;
  if (!(t instanceof Node)) return;
  const panel = document.getElementById("filters-panel");
  const toggle = document.getElementById("filters-panel-toggle");
  if (!panel || !toggle) return;
  if (panel.contains(t) || toggle.contains(t)) return;
  filtersPanelOpen = false;
  draftFilters = cloneFilters(currentFilters);
  render();
};

const onDocumentClickCloseStatementSwitcher = (event: MouseEvent) => {
  const t = event.target;
  if (!(t instanceof Node)) return;
  const switcher = document.getElementById("statement-switcher");
  if (!switcher) return;
  if (switcher.contains(t)) return;
  switcher.classList.remove("open");
};

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("Missing #app container.");
}

const isAuthenticated = () => authIsAuthenticated();

const render = () => {
  if (!isAuthenticated()) {
    app.innerHTML = loginTemplate();
    applyStoredTheme();
    bindEvents();
    return;
  }
  app.innerHTML = isProfileRoute() ? profilePageTemplate() : dashboardTemplate();
  applyStoredTheme();
  bindEvents();
};

/** Krótkie przejście UI przed wyczyszczeniem sesji, żeby wylogowanie nie było nagłym przeskokiem ekranu. */
const animateLogoutAndRenderLogin = (button: HTMLButtonElement) => {
  const activeShell = button.closest<HTMLElement>(".dashboard-shell, .profile-shell");
  button.disabled = true;
  button.textContent = "Logging out...";
  activeShell?.classList.add("is-logging-out");

  window.setTimeout(() => {
    clearSession();
    reloadUserWorkspace();
    location.hash = "";
    render();
  }, LOGOUT_ANIMATION_MS);
};

const loginTemplate = () => `
  <main class="auth-shell">
    <section class="auth-card glass">
      <div class="brand-row">
        <div class="brand-dot"></div>
        <span class="brand-name">Tiphos</span>
      </div>
      <h1>Panel logowania</h1>
      <p class="auth-subtitle">Zaloguj się, aby przejść do swojego konta. Statementy i ustawienia są prywatne — inni użytkownicy ich nie widzą.</p>
      <form id="login-form" class="auth-form">
        <label>
          Login
          <input id="login-input" name="login" autocomplete="username" placeholder="login lub e-mail" required />
        </label>
        <label>
          Hasło
          <input id="password-input" name="password" type="password" autocomplete="current-password" required />
        </label>
        <button type="submit" class="btn-primary">Zaloguj się</button>
      </form>
      <p id="auth-feedback" class="auth-feedback" aria-live="polite"></p>
    </section>
  </main>
`;

/**
 * Strona ustawień profilu (avatar, dane osobowe, nick); persystencja w localStorage.
 */
const profilePageTemplate = () => {
  const p = loadUserProfile();
  const nick = escapeHtml(p.nickname);
  const fn = escapeHtml(p.firstName);
  const ln = escapeHtml(p.lastName);
  const em = escapeHtml(p.email);
  const initials = escapeHtml(profileInitialsForAvatar());
  const avatarPreview = p.avatarDataUrl
    ? `<img id="profile-avatar-preview-img" class="profile-avatar-img" src="${p.avatarDataUrl}" alt="" />`
    : `<span id="profile-avatar-fallback" class="profile-avatar-fallback">${initials}</span>`;
  return `
  <main class="profile-shell">
    <header class="utilitybar glass">
      <div class="utility-left-brand utility-left-brand--profile">
        <button type="button" id="profile-back" class="btn-ghost profile-back-btn">← Dashboard</button>
        <div class="brand-row">
          <div class="brand-dot"></div>
          <span class="brand-name">Tiphos</span>
        </div>
      </div>
      <div class="utility-right">
        <span class="account-nick account-nick--static">${escapeHtml(profileShortLabel())}</span>
        <button id="theme-toggle" type="button" class="icon-btn theme-toggle" aria-label="Toggle theme">
          <span id="theme-icon">☀</span>
        </button>
        <button id="logout-btn" class="btn-ghost utility-logout-btn" type="button">Log out</button>
      </div>
    </header>
    <section class="profile-main">
      <article class="profile-card glass">
        <header class="profile-card-header">
          <h1>Your profile</h1>
          <p class="muted">Twoje dane i avatar są zapisywane lokalnie na tym koncie — tylko Ty je widzisz po zalogowaniu.</p>
        </header>
        <div class="profile-avatar-block">
          <div class="profile-avatar-preview" id="profile-avatar-preview-wrap" aria-hidden="true">${avatarPreview}</div>
          <div class="profile-avatar-actions">
            <label class="btn-secondary profile-upload-label">
              Select photo
              <input id="profile-avatar-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden />
            </label>
            <button type="button" id="profile-avatar-remove" class="btn-ghost"${p.avatarDataUrl ? "" : " disabled"}>
              Remove photo
            </button>
          </div>
        </div>
        <form id="profile-form" class="profile-form">
          <label>
            First name
            <input id="profile-first-name" name="firstName" type="text" autocomplete="given-name" maxlength="80" value="${fn}" />
          </label>
          <label>
            Last name
            <input id="profile-last-name" name="lastName" type="text" autocomplete="family-name" maxlength="80" value="${ln}" />
          </label>
          <label>
            App nickname
            <input id="profile-nickname" name="nickname" type="text" autocomplete="nickname" maxlength="64" value="${nick}" required />
          </label>
          <label>
            E-mail (optional)
            <input id="profile-email" name="email" type="email" autocomplete="email" maxlength="120" value="${em}" placeholder="you@email.com" />
          </label>
          <div class="profile-form-actions">
            <button type="submit" class="btn-primary" id="profile-save">Save profile</button>
          </div>
        </form>
        <p id="profile-feedback" class="profile-feedback" aria-live="polite"></p>
      </article>
    </section>
  </main>`;
};

const dashboardTemplate = () => `
  <main class="dashboard-shell ${isSidebarCollapsed() ? "sidebar-collapsed" : ""}">
    <header class="utilitybar glass">
      <div class="utility-left-brand">
        <div class="brand-row">
          <div class="brand-dot"></div>
          <span class="brand-name">Tiphos</span>
        </div>
      </div>
      <div class="utility-right">
        <a href="#profile" class="account-nick account-nick--link" title="Profile settings">${escapeHtml(profileShortLabel())}</a>
        <button id="theme-toggle" type="button" class="icon-btn theme-toggle" aria-label="Toggle theme">
          <span id="theme-icon">☀</span>
        </button>
      </div>
    </header>
    <aside class="sidebar glass ${isSidebarCollapsed() ? "collapsed" : ""}">
      <div class="sidebar-top">
        <label class="simple-mode">
          <input id="simple-mode-toggle" type="checkbox" ${isSidebarCollapsed() ? "" : "checked"} />
          <span class="simple-track"></span>
          <span>Simple Mode</span>
        </label>
        ${renderTradingStyleFiltersHtml(getTradingStyleFilter())}
      </div>
      <nav class="sidebar-nav">
        ${renderSidebarNavItem("trades", isTradesRoute(), "Import Trades", "▦")}
        ${renderSidebarNavItem("overview", isOverviewMainRoute(), "Overview", "◷")}
        ${renderSidebarNavItem("markets", isMarketsRoute(), "Markets", "◉")}
        ${renderSidebarNavItem("calendar", isCalendarRoute(), "Calendar", "◫")}
        ${renderSidebarNavItem("time", isTimeRoute(), "Time", "◔")}
        ${renderSidebarNavItem("psychology", isPsychologyRoute(), "Psychological Insights", "◎")}
        ${renderSidebarNavItem("journal", isJournalRoute(), "Trading Journal", "✎")}
        ${renderSidebarNavItem("max-profit-simulator", isMaxProfitSimulatorRoute(), "Max Profit Simulator", "▵")}
        ${renderSidebarNavItem("tradingview", isTradingViewRoute(), "TradingView", "TV", " nav-item--tradingview")}
      </nav>
      <div class="sidebar-footer">
        ${renderSidebarProfile()}
        <button id="logout-btn" class="btn-ghost sidebar-logout-btn" type="button">Log out</button>
      </div>
    </aside>
    <section class="dashboard-content">
      ${renderDashboardMainContent()}
    </section>
  </main>
`;

const SAMPLE_SYMBOLS = ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "US30", "NAS100", "BTCUSD"] as const;
const SAMPLE_TRADES_COUNT = 36;
const SAMPLE_TRADES_PRESETS = [5, 25, 50, 100] as const;

/** Przykładowe saldo (USD) dla presetów demo — zakres ok. 1000–2000 jak małe konto. */
const SAMPLE_STATEMENT_CAPITAL_USD: Partial<Record<number, number>> = {
  5: 1420,
  25: 1583,
  50: 1765,
  100: 1910,
};

/**
 * Kapitał/saldo przypisywane do dokumentu sample (deterministycznie w 1000–2000 USD).
 */
const sampleStatementCapitalUsdForCount = (count: number): number => {
  const preset = SAMPLE_STATEMENT_CAPITAL_USD[count];
  if (preset != null) return preset;
  return 1000 + ((count * 7919) % 1001);
};
const OVERVIEW_V2_WINDOW_SIZE = 50;
let overviewV2RangeStart = 0;
let timeSessionPinnedKey: string | null = null;
type CalendarViewState = {
  monthOffset: number;
  outcome: CalendarOutcomeFilter;
  minTrades: number;
  hideWeekends: boolean;
  dateFrom: string;
  dateTo: string;
  selectedWeekdays: number[] | null;
  selectedDayKey: string | null;
};
type CalendarDetailsState =
  | { mode: "default" }
  | { mode: "weekday"; weekdays: number[] }
  | { mode: "day"; dayKey: string };
type CalendarDetailsSortKey = "day" | "ticket" | "market" | "side" | "volume" | "close" | "pnl";
type CalendarDetailsSortState = { key: CalendarDetailsSortKey; direction: "asc" | "desc" };
type PositionsSortKey = "index" | "ticket" | "market" | "side" | "volume" | "open" | "close" | "pnl";
type PositionsSortState = { key: PositionsSortKey; direction: "asc" | "desc" };
const DEFAULT_CALENDAR_VIEW_STATE: CalendarViewState = {
  monthOffset: 0,
  outcome: "all",
  minTrades: 1,
  hideWeekends: false,
  dateFrom: "",
  dateTo: "",
  selectedWeekdays: null,
  selectedDayKey: null,
};
let calendarViewState: CalendarViewState = { ...DEFAULT_CALENDAR_VIEW_STATE };
let calendarDetailsState: CalendarDetailsState = { mode: "default" };
let calendarDetailsSortState: CalendarDetailsSortState = { key: "close", direction: "desc" };
let positionsSortState: PositionsSortState = { key: "index", direction: "asc" };
let calendarZellaWeekday = 0;
let marketsSelectedSymbol: string | null = null;
let maxProfitSimulatorMarket: string = "ALL";
const maxProfitCandlesByMarket = new Map<string, CandleBar[]>();
/** Na Markets: wybrane symbole z donut/tabeli — Statement Positions pokazuje tylko te rynki (puste = wszystkie). */
let marketsPieSelection = new Set<string>();

const resetInMemoryWorkspaceState = () => {
  currentFilters = {
    indexFrom: null,
    indexTo: null,
    dateFrom: "",
    dateTo: "",
    hourFrom: null,
    hourTo: null,
    days: new Set(WEEK_DAYS),
    markets: new Set(),
  };
  draftFilters = cloneFilters(currentFilters);
  filtersPanelOpen = false;
  overviewV2RangeStart = 0;
  timeSessionPinnedKey = null;
  calendarViewState = { ...DEFAULT_CALENDAR_VIEW_STATE };
  calendarDetailsState = { mode: "default" };
  calendarDetailsSortState = { key: "close", direction: "desc" };
  positionsSortState = { key: "index", direction: "asc" };
  calendarZellaWeekday = 0;
  marketsSelectedSymbol = null;
  maxProfitSimulatorMarket = "ALL";
  marketsPieSelection = new Set();
};

/** Ładuje statementy, świece i ustawienia widoku dla bieżącego użytkownika sesji. */
const ensureUserProfileSeeded = () => {
  const user = getCurrentUser();
  if (!user) return;
  if (getUserStorageItem(PROFILE_STORAGE_KEY)) return;
  saveUserProfile(defaultUserProfile());
};

const reloadUserWorkspace = () => {
  const user = getCurrentUser();
  statementDocs.length = 0;
  activeDocId = null;
  maxProfitCandlesByMarket.clear();
  resetInMemoryWorkspaceState();
  if (!user) return;
  tradingStyleFilter = null;
  migrateLegacyGlobalStorageIfNeeded(user.id);
  ensureUserProfileSeeded();
  statementDocs.push(...loadPersistedStatementDocs());
  activeDocId = statementDocs.length ? statementDocs[statementDocs.length - 1]!.id : null;
  loadMaxProfitCandlesByMarket().forEach((bars, market) => {
    maxProfitCandlesByMarket.set(market, bars);
  });
};

/**
 * Losowe pozycje demonstracyjne (nie są danymi rynkowymi).
 * Sortowanie: najnowsze otwarcie na górze; kolumna `#` = 1..n po sortowaniu.
 *
 * @param count liczba pozycji
 */
const generateSamplePositions = (count: number): PositionRecord[] => {
  const rows: PositionRecord[] = [];
  const now = Date.now();
  for (let i = 0; i < count; i += 1) {
    const symbol = SAMPLE_SYMBOLS[Math.floor(Math.random() * SAMPLE_SYMBOLS.length)];
    const side: "buy" | "sell" = Math.random() < 0.5 ? "buy" : "sell";
    const volume = Math.round((0.08 + Math.random() * 2.2) * 100) / 100;
    const offsetMs = Math.floor(Math.random() * 50 * 24 * 60 * 60 * 1000);
    const openTime = new Date(now - offsetMs + Math.floor(Math.random() * 4 * 3600000));
    const holdMs = Math.floor((0.5 + Math.random() * 48) * 3600000);
    const closeTime = Math.random() > 0.07 ? new Date(openTime.getTime() + holdMs) : null;
    const profit = Math.round((Math.random() * 220 - 105) * 100) / 100;
    const openPrice = Math.round((1.05 + Math.random() * 150) * 100000) / 100000;
    const closeDelta = (0.0002 + Math.random() * 0.015) * openPrice;
    const closePrice =
      side === "buy"
        ? Math.max(0.00001, openPrice + (profit >= 0 ? closeDelta : -closeDelta))
        : Math.max(0.00001, openPrice + (profit >= 0 ? -closeDelta : closeDelta));
    const slOffset = (0.0008 + Math.random() * 0.04) * openPrice;
    const stopLossPrice =
      Math.random() > 0.15 ? (side === "buy" ? openPrice - slOffset : openPrice + slOffset) : null;
    const tpOffset = (0.0012 + Math.random() * 0.06) * openPrice;
    const takeProfitPrice =
      Math.random() > 0.2 ? (side === "buy" ? openPrice + tpOffset : openPrice - tpOffset) : null;
    rows.push({
      index: i + 1,
      ticket: String(890000 + Math.floor(Math.random() * 99999)),
      symbol,
      side,
      volume,
      openTime,
      closeTime,
      profit,
      openPrice,
      closePrice,
      stopLossPrice,
      takeProfitPrice,
    });
  }
  rows.sort((a, b) => b.openTime.getTime() - a.openTime.getTime());
  rows.forEach((row, idx) => {
    row.index = idx + 1;
  });
  return rows;
};

const parseLooseNumber = (value: string): number | null => {
  const normalized = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

const detectDelimiter = (line: string): string => {
  if (line.includes(";")) return ";";
  if (line.includes("\t")) return "\t";
  return ",";
};

const parseCandleBarsFromText = (rawText: string): CandleBar[] => {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (!lines.length) return [];
  const delimiter = detectDelimiter(lines[0]!);
  const normalizeHeader = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[<>]/g, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ");
  const header = lines[0]!.split(delimiter).map((h) => normalizeHeader(h));
  // "time" alone should be paired with a separate date column, not treated as a full datetime field.
  const idxDateTime = header.findIndex((h) => ["datetime", "date time", "czas", "timestamp"].includes(h));
  const idxDate = header.findIndex((h) => ["date", "data"].includes(h));
  const idxTime = idxDate >= 0 ? header.findIndex((h) => h === "time") : -1;
  const idxOpen = header.findIndex((h) => ["open", "otwarcie"].includes(h));
  const idxHigh = header.findIndex((h) => ["high", "max", "high price"].includes(h));
  const idxLow = header.findIndex((h) => ["low", "min", "low price"].includes(h));
  const idxClose = header.findIndex((h) => ["close", "zamkniecie", "close price"].includes(h));
  if (idxOpen < 0 || idxHigh < 0 || idxLow < 0 || idxClose < 0 || (idxDateTime < 0 && idxDate < 0)) return [];

  const out: CandleBar[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(delimiter).map((c) => c.trim());
    const dateRaw =
      idxDateTime >= 0
        ? (cols[idxDateTime] ?? "")
        : idxDate >= 0
          ? `${cols[idxDate] ?? ""}${idxTime >= 0 ? ` ${cols[idxTime] ?? ""}` : ""}`
          : "";
    const time = parseDate(dateRaw);
    if (!time) continue;
    const open = parseLooseNumber(cols[idxOpen] ?? "");
    const high = parseLooseNumber(cols[idxHigh] ?? "");
    const low = parseLooseNumber(cols[idxLow] ?? "");
    const close = parseLooseNumber(cols[idxClose] ?? "");
    if (open === null || high === null || low === null || close === null) continue;
    if (high < low) continue;
    out.push({ time, open, high, low, close });
  }
  return out.sort((a, b) => a.time.getTime() - b.time.getTime());
};

const bindEvents = () => {
  document.removeEventListener("click", onDocumentClickCloseFiltersPanel);
  document.removeEventListener("click", onDocumentClickCloseStatementSwitcher);

  const loginForm = document.querySelector<HTMLFormElement>("#login-form");
  const logoutButton = document.querySelector<HTMLButtonElement>("#logout-btn");
  const themeToggle = document.querySelector<HTMLButtonElement>("#theme-toggle");
  const themeIcon = document.querySelector<HTMLSpanElement>("#theme-icon");
  const simpleModeToggle = document.querySelector<HTMLInputElement>("#simple-mode-toggle");
  const filtersPanelToggle = document.querySelector<HTMLButtonElement>("#filters-panel-toggle");
  const filtersPanel = document.querySelector<HTMLDivElement>("#filters-panel");
  const statementSwitcherToggle = document.querySelector<HTMLButtonElement>("#statement-switcher-toggle");
  const statementSwitcher = document.querySelector<HTMLDivElement>("#statement-switcher");
  const statementForm = document.querySelector<HTMLFormElement>("#statement-form");
  const platformSelect = document.querySelector<HTMLInputElement>("#platform-select");
  const dropzoneCaption = document.querySelector<HTMLParagraphElement>("#dropzone-caption");
  const importButton = document.querySelector<HTMLButtonElement>(".import-btn");
  const importProgress = document.querySelector<HTMLDivElement>(".import-progress");
  const importProgressBar = document.querySelector<HTMLDivElement>("#import-progress-bar");
  document.querySelectorAll<HTMLButtonElement>(".platform-option").forEach((button) => {
    button.addEventListener("click", () => {
      const platform = button.dataset.platform as Platform | undefined;
      if (!platform || !platformSelect) return;
      platformSelect.value = platform;
      document.querySelectorAll<HTMLButtonElement>(".platform-option").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
    });
  });

  const statementFileInput = document.querySelector<HTMLInputElement>("#statement-file");
  const uploadDropzone = document.querySelector<HTMLDivElement>("#upload-dropzone");

  if (loginForm) {
    loginForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const login = document.querySelector<HTMLInputElement>("#login-input")?.value ?? "";
      const password = document.querySelector<HTMLInputElement>("#password-input")?.value ?? "";
      const feedback = document.querySelector<HTMLParagraphElement>("#auth-feedback");
      const user = verifyCredentials(login, password);

      if (user) {
        setSession(user);
        reloadUserWorkspace();
        render();
        return;
      }

      if (feedback) {
        feedback.textContent = "Nieprawidłowy login lub hasło.";
      }
    });
  }

  if (logoutButton) {
    logoutButton.addEventListener("click", () => {
      animateLogoutAndRenderLogin(logoutButton);
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-main-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = btn.dataset.mainView;
      if (v === "overview") {
        location.hash = "#overview";
        return;
      }
      if (v === "psychology") {
        location.hash = "#psychology";
        return;
      }
      if (v === "time") {
        location.hash = "#time";
        return;
      }
      if (v === "calendar") {
        location.hash = "#calendar";
        return;
      }
      if (v === "journal") {
        location.hash = "#journal";
        return;
      }
      if (v === "max-profit-simulator") {
        location.hash = "#max-profit-simulator";
        return;
      }
      if (v === "markets") {
        location.hash = "#markets";
        return;
      }
      if (v === "tradingview") {
        location.hash = "#tradingview";
        return;
      }
      location.hash = "";
    });
  });
  const maxProfitMarketSelect = document.querySelector<HTMLSelectElement>("#max-profit-market-select");
  if (maxProfitMarketSelect) {
    maxProfitMarketSelect.addEventListener("change", () => {
      maxProfitSimulatorMarket = maxProfitMarketSelect.value || "ALL";
      render();
    });
  }
  const maxProfitCandlesFile = document.querySelector<HTMLInputElement>("#max-profit-candles-file");
  const maxProfitCandlesImportBtn = document.querySelector<HTMLButtonElement>("#max-profit-candles-import");
  const maxProfitCandlesClearBtn = document.querySelector<HTMLButtonElement>("#max-profit-candles-clear");
  const maxProfitCandlesFeedback = document.querySelector<HTMLElement>("#max-profit-candles-feedback");
  if (maxProfitCandlesImportBtn && maxProfitCandlesFile) {
    maxProfitCandlesImportBtn.addEventListener("click", async () => {
      if (maxProfitSimulatorMarket === "ALL") {
        if (maxProfitCandlesFeedback) maxProfitCandlesFeedback.textContent = "Select a specific market before importing candles.";
        return;
      }
      const file = maxProfitCandlesFile.files?.[0];
      if (!file) {
        if (maxProfitCandlesFeedback) maxProfitCandlesFeedback.textContent = "Choose a candle history file first.";
        return;
      }
      const text = await file.text();
      const bars = parseCandleBarsFromText(text);
      if (!bars.length) {
        if (maxProfitCandlesFeedback) maxProfitCandlesFeedback.textContent = "No valid candle rows found in file.";
        return;
      }
      maxProfitCandlesByMarket.set(maxProfitSimulatorMarket, bars);
      saveMaxProfitCandlesByMarket(maxProfitCandlesByMarket);
      if (maxProfitCandlesFeedback) {
        maxProfitCandlesFeedback.textContent = `Loaded ${bars.length} candles for ${maxProfitSimulatorMarket}.`;
      }
      render();
    });
  }
  if (maxProfitCandlesClearBtn) {
    maxProfitCandlesClearBtn.addEventListener("click", () => {
      if (maxProfitSimulatorMarket === "ALL") return;
      maxProfitCandlesByMarket.delete(maxProfitSimulatorMarket);
      saveMaxProfitCandlesByMarket(maxProfitCandlesByMarket);
      if (maxProfitCandlesFeedback) {
        maxProfitCandlesFeedback.textContent = `Removed candles for ${maxProfitSimulatorMarket}.`;
      }
      render();
    });
  }
  document.querySelectorAll<HTMLElement>("[data-markets-symbol]").forEach((el) => {
    el.addEventListener("click", () => {
      const symbol = el.dataset.marketsSymbol ?? "";
      if (!symbol) return;
      marketsSelectedSymbol = symbol;
      render();
    });
  });

  document.querySelectorAll<HTMLElement>("[data-markets-pie-symbol]").forEach((el) => {
    const onToggle = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      const symbol = el.dataset.marketsPieSymbol ?? "";
      if (!symbol) return;
      if (marketsPieSelection.has(symbol)) marketsPieSelection.delete(symbol);
      else marketsPieSelection.add(symbol);
      render();
    };
    el.addEventListener("click", onToggle);
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      onToggle(e);
    });
  });

  /** Wspólne podświetlenie segmentu wykresu i wiersza tabeli przy hover (bez migotania przy przejściu między nimi). */
  const MARKETS_PIE_HOVER_CLASS = "markets-pie-symbol-hover";
  const pieLayoutRoot = document.querySelector<HTMLElement>(".markets-pie-layout");
  if (pieLayoutRoot) {
    const symFromEl = (node: Element) => node.getAttribute("data-markets-pie-symbol") ?? "";
    const relatedHoverTarget = (related: EventTarget | null): Element | null => {
      if (related instanceof Element) return related.closest("[data-markets-pie-symbol]");
      const p = related && "parentElement" in related ? (related as Node).parentElement : null;
      return p?.closest("[data-markets-pie-symbol]") ?? null;
    };
    const nodesForSymbol = (sym: string) =>
      pieLayoutRoot.querySelectorAll(`[data-markets-pie-symbol="${CSS.escape(sym)}"]`);
    const setHover = (sym: string, on: boolean) => {
      nodesForSymbol(sym).forEach((node) => {
        node.classList.toggle(MARKETS_PIE_HOVER_CLASS, on);
      });
    };
    pieLayoutRoot.querySelectorAll<SVGElement | HTMLElement>("[data-markets-pie-symbol]").forEach((el) => {
      el.addEventListener("mouseenter", () => {
        const sym = symFromEl(el);
        if (!sym) return;
        setHover(sym, true);
      });
      el.addEventListener("mouseleave", (e) => {
        const sym = symFromEl(el);
        if (!sym) return;
        const next = (e as MouseEvent).relatedTarget;
        if (next instanceof Node && pieLayoutRoot.contains(next)) {
          const hop = relatedHoverTarget(next);
          if (hop && symFromEl(hop) === sym) return;
        }
        setHover(sym, false);
      });
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-markets-pie-clear]").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      marketsPieSelection.clear();
      render();
    });
  });

  const profileBack = document.querySelector<HTMLButtonElement>("#profile-back");
  if (profileBack) {
    profileBack.addEventListener("click", () => {
      location.hash = "";
      render();
    });
  }

  const profileForm = document.querySelector<HTMLFormElement>("#profile-form");
  const profileFeedback = document.querySelector<HTMLParagraphElement>("#profile-feedback");
  const avatarInput = document.querySelector<HTMLInputElement>("#profile-avatar-input");
  const avatarRemoveBtn = document.querySelector<HTMLButtonElement>("#profile-avatar-remove");
  const avatarPreviewWrap = document.querySelector<HTMLDivElement>("#profile-avatar-preview-wrap");

  let profileClearAvatarOnSave = false;

  const previewInitialsFromForm = (): string => {
    const fn = document.querySelector<HTMLInputElement>("#profile-first-name")?.value.trim() ?? "";
    const ln = document.querySelector<HTMLInputElement>("#profile-last-name")?.value.trim() ?? "";
    const nn = document.querySelector<HTMLInputElement>("#profile-nickname")?.value.trim() ?? "";
    const a = fn.charAt(0);
    const b = ln.charAt(0);
    if (a && b) return `${a}${b}`.toUpperCase();
    if (nn.length >= 2) return nn.slice(0, 2).toUpperCase();
    if (nn.length === 1) return `${nn}${nn}`.toUpperCase();
    const label = getCurrentUser()?.displayName ?? "TR";
    return label.slice(0, 2).toUpperCase();
  };

  const syncAvatarPreviewToInitials = () => {
    if (!avatarPreviewWrap) return;
    const initials = escapeHtml(previewInitialsFromForm());
    avatarPreviewWrap.innerHTML = `<span id="profile-avatar-fallback" class="profile-avatar-fallback">${initials}</span>`;
  };

  avatarRemoveBtn?.addEventListener("click", () => {
    profileClearAvatarOnSave = true;
    if (avatarInput) avatarInput.value = "";
    syncAvatarPreviewToInitials();
    avatarRemoveBtn.disabled = true;
  });

  avatarInput?.addEventListener("change", () => {
    const file = avatarInput.files?.[0];
    if (!file || !avatarPreviewWrap) return;
    profileClearAvatarOnSave = false;
    if (file.size > PROFILE_AVATAR_MAX_BYTES) {
      if (profileFeedback) profileFeedback.textContent = `File is too large (max ${Math.round(PROFILE_AVATAR_MAX_BYTES / 1024)} KB).`;
      avatarInput.value = "";
      return;
    }
    if (profileFeedback) profileFeedback.textContent = "";
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      avatarPreviewWrap.innerHTML = `<img id="profile-avatar-preview-img" class="profile-avatar-img" src="${url}" alt="" />`;
      if (avatarRemoveBtn) avatarRemoveBtn.disabled = false;
    };
    reader.readAsDataURL(file);
  });

  if (profileForm) {
    profileForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const firstName = document.querySelector<HTMLInputElement>("#profile-first-name")?.value.trim() ?? "";
      const lastName = document.querySelector<HTMLInputElement>("#profile-last-name")?.value.trim() ?? "";
      const nickname = document.querySelector<HTMLInputElement>("#profile-nickname")?.value.trim() ?? "";
      const email = document.querySelector<HTMLInputElement>("#profile-email")?.value.trim() ?? "";

      if (!nickname) {
        if (profileFeedback) profileFeedback.textContent = "App nickname is required.";
        return;
      }

      const finishSave = (avatarDataUrl: string | null) => {
        saveUserProfile({
          firstName,
          lastName,
          nickname,
          email,
          avatarDataUrl,
        });
        if (profileFeedback) profileFeedback.textContent = "Profile saved.";
        profileClearAvatarOnSave = false;
        if (avatarInput) avatarInput.value = "";
      };

      const prior = loadUserProfile().avatarDataUrl;
      if (profileClearAvatarOnSave) {
        finishSave(null);
        return;
      }

      const file = avatarInput?.files?.[0];
      if (file) {
        if (file.size > PROFILE_AVATAR_MAX_BYTES) {
          if (profileFeedback) profileFeedback.textContent = `File is too large (max ${Math.round(PROFILE_AVATAR_MAX_BYTES / 1024)} KB).`;
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const url = reader.result as string;
          if (url.length > 1_200_000) {
            if (profileFeedback) profileFeedback.textContent = "Avatar is too large after encoding - choose a smaller file.";
            return;
          }
          finishSave(url);
        };
        reader.onerror = () => {
          if (profileFeedback) profileFeedback.textContent = "Failed to read file.";
        };
        reader.readAsDataURL(file);
        return;
      }

      finishSave(prior);
    });
  }

  document.querySelectorAll<HTMLButtonElement>('[data-action="import-sample-trades"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const raw = btn.dataset.sampleCount;
      const parsed = raw ? Number.parseInt(raw, 10) : NaN;
      const count = Number.isFinite(parsed) && parsed > 0 ? parsed : SAMPLE_TRADES_COUNT;
      importSampleTrades(count);
    });
  });

  if (themeToggle && themeIcon) {
    const currentTheme = getTheme();
    themeIcon.textContent = currentTheme === "light" ? "🌙" : "☀";
    themeToggle.addEventListener("click", () => {
      const nextTheme: ThemeMode = getTheme() === "dark" ? "light" : "dark";
      setTheme(nextTheme);
      themeIcon.textContent = nextTheme === "light" ? "🌙" : "☀";
      const tvSlot = document.querySelector<HTMLElement>("#overview-v2-market-chart-slot");
      if (tvSlot) {
        mountTradingViewAdvancedChart(tvSlot);
      }
    });
  }

  if (simpleModeToggle) {
    simpleModeToggle.addEventListener("change", () => {
      const shouldCollapse = !simpleModeToggle.checked;
      setSidebarCollapsed(shouldCollapse);
      applySidebarCollapsedState(shouldCollapse);
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-trading-style]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const style = btn.dataset.tradingStyle;
      if (style !== "scalping" && style !== "intraday" && style !== "general") return;
      if (style === getTradingStyleFilter()) return;
      setTradingStyleFilter(style);
      ensureRouteVisibleForStyleFilter(style);
      render();
    });
  });

  const filtersApply = document.querySelector<HTMLButtonElement>("#filters-apply");
  const filtersCancel = document.querySelector<HTMLButtonElement>("#filters-cancel");
  const syncOverviewBe = (rawValue: string) => {
    const v = parseFloat(rawValue);
    if (Number.isFinite(v) && v >= 0) {
      setUserStorageItem(OVERVIEW_BE_STORAGE_KEY, String(v));
      render();
    }
  };

  if (filtersPanel && filtersPanelToggle) {
    filtersPanelToggle.addEventListener("click", (event) => {
      event.stopPropagation();
      filtersPanelOpen = !filtersPanelOpen;
      draftFilters = cloneFilters(currentFilters);
      render();
    });
    document.addEventListener("click", onDocumentClickCloseFiltersPanel);
  }

  if (filtersApply) {
    filtersApply.addEventListener("click", (event) => {
      event.stopPropagation();
      currentFilters = cloneFilters(draftFilters);
      filtersPanelOpen = false;
      render();
    });
  }

  if (filtersCancel) {
    filtersCancel.addEventListener("click", (event) => {
      event.stopPropagation();
      draftFilters = cloneFilters(currentFilters);
      filtersPanelOpen = false;
      render();
    });
  }

  const statementBeInput = document.querySelector<HTMLInputElement>("#statement-be-input");
  const statementBeApply = document.querySelector<HTMLButtonElement>("#statement-be-apply");
  if (statementBeInput) {
    statementBeInput.addEventListener("change", () => {
      syncOverviewBe(statementBeInput.value);
    });
  }
  if (statementBeInput && statementBeApply) {
    statementBeApply.addEventListener("click", () => {
      syncOverviewBe(statementBeInput.value);
    });
  }

  const overviewCapitalInput = document.querySelector<HTMLInputElement>("#overview-capital-input");
  if (overviewCapitalInput) {
    overviewCapitalInput.addEventListener("change", () => {
      const raw = overviewCapitalInput.value.trim();
      if (raw === "") {
        removeUserStorageItem(OVERVIEW_CAPITAL_STORAGE_KEY);
        render();
        return;
      }
      const v = parseFloat(raw);
      if (Number.isFinite(v) && v > 0) {
        setUserStorageItem(OVERVIEW_CAPITAL_STORAGE_KEY, String(v));
        render();
      }
    });
  }

  const overviewV2RangeInput = document.querySelector<HTMLInputElement>("#overview-v2-range-input");
  if (overviewV2RangeInput) {
    overviewV2RangeInput.addEventListener("input", () => {
      const parsed = Number.parseInt(overviewV2RangeInput.value, 10);
      overviewV2RangeStart = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
      render();
    });
  }

  const calendarOutcomeButtons = document.querySelectorAll<HTMLButtonElement>("[data-calendar-outcome]");
  calendarOutcomeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.calendarOutcome as CalendarOutcomeFilter | undefined;
      if (!mode) return;
      calendarViewState.outcome = mode;
      render();
    });
  });
  const calendarMinTradesInput = document.querySelector<HTMLInputElement>("#calendar-min-trades");
  if (calendarMinTradesInput) {
    calendarMinTradesInput.addEventListener("input", () => {
      const v = Number.parseInt(calendarMinTradesInput.value, 10);
      calendarViewState.minTrades = Number.isFinite(v) ? Math.max(1, v) : 1;
      render();
    });
  }
  const calendarHideWeekendsInput = document.querySelector<HTMLInputElement>("#calendar-hide-weekends");
  if (calendarHideWeekendsInput) {
    calendarHideWeekendsInput.addEventListener("change", () => {
      calendarViewState.hideWeekends = calendarHideWeekendsInput.checked;
      calendarViewState.monthOffset = 0;
      render();
    });
  }
  const calendarDateFromInput = document.querySelector<HTMLInputElement>("#calendar-date-from");
  if (calendarDateFromInput) {
    calendarDateFromInput.addEventListener("change", () => {
      calendarViewState.dateFrom = calendarDateFromInput.value;
      calendarViewState.monthOffset = 0;
      render();
    });
  }
  const calendarDateToInput = document.querySelector<HTMLInputElement>("#calendar-date-to");
  if (calendarDateToInput) {
    calendarDateToInput.addEventListener("change", () => {
      calendarViewState.dateTo = calendarDateToInput.value;
      calendarViewState.monthOffset = 0;
      render();
    });
  }
  const calendarDateResetBtn = document.querySelector<HTMLButtonElement>("#calendar-date-reset");
  if (calendarDateResetBtn) {
    calendarDateResetBtn.addEventListener("click", () => {
      calendarViewState.dateFrom = "";
      calendarViewState.dateTo = "";
      calendarViewState.monthOffset = 0;
      render();
    });
  }
  const calendarPrevMonthBtn = document.querySelector<HTMLButtonElement>("#calendar-prev-month");
  if (calendarPrevMonthBtn) {
    calendarPrevMonthBtn.addEventListener("click", () => {
      calendarViewState.monthOffset -= 1;
      render();
    });
  }
  const calendarNextMonthBtn = document.querySelector<HTMLButtonElement>("#calendar-next-month");
  if (calendarNextMonthBtn) {
    calendarNextMonthBtn.addEventListener("click", () => {
      calendarViewState.monthOffset += 1;
      render();
    });
  }
  const calendarDayDetails = document.querySelector<HTMLDivElement>("#calendar-day-details");
  if (calendarDayDetails) {
    const defaultDetails = calendarDayDetails.innerHTML;
    let detailsTimer: number | null = null;
    document.querySelectorAll<HTMLElement>("[data-calendar-day]").forEach((dayEl) => {
      dayEl.addEventListener("click", () => {
        const raw = dayEl.dataset.calendarDayDetails;
        if (!raw) return;
        if (detailsTimer !== null) {
          window.clearTimeout(detailsTimer);
          detailsTimer = null;
        }
        document
          .querySelectorAll<HTMLElement>("[data-calendar-day].calendar-day--selected, [data-calendar-day].calendar-highlight-card--selected")
          .forEach((el) => el.classList.remove("calendar-day--selected"));
        if (dayEl.classList.contains("calendar-day")) dayEl.classList.add("calendar-day--selected");
        else dayEl.classList.add("calendar-highlight-card--selected");
        const dayKey = dayEl.dataset.calendarDay;
        if (dayKey) {
          calendarDetailsState = { mode: "day", dayKey };
          if (dayEl.classList.contains("calendar-highlight-card")) {
            calendarViewState.selectedDayKey = calendarViewState.selectedDayKey === dayKey ? null : dayKey;
            render();
            return;
          }
        }
        calendarDayDetails.classList.add("calendar-day-details--loading");
        calendarDayDetails.innerHTML = `<div class="calendar-day-details-loading">
  <span></span><span></span><span></span>
</div>`;
        detailsTimer = window.setTimeout(() => {
          calendarDayDetails.classList.remove("calendar-day-details--loading");
          calendarDayDetails.innerHTML = decodeURIComponent(raw);
          detailsTimer = null;
        }, 280);
      });
    });
    const calendarDayDetailsResetBtn = document.querySelector<HTMLButtonElement>("#calendar-day-details-reset");
    if (calendarDayDetailsResetBtn) {
      calendarDayDetailsResetBtn.addEventListener("click", () => {
        if (detailsTimer !== null) {
          window.clearTimeout(detailsTimer);
          detailsTimer = null;
        }
        document
          .querySelectorAll<HTMLElement>("[data-calendar-day].calendar-day--selected, [data-calendar-day].calendar-highlight-card--selected")
          .forEach((el) => {
            el.classList.remove("calendar-day--selected");
            el.classList.remove("calendar-highlight-card--selected");
          });
        calendarDayDetails.classList.remove("calendar-day-details--loading");
        calendarViewState.selectedDayKey = null;
        calendarDetailsState = { mode: "default" };
        calendarDayDetails.innerHTML = defaultDetails;
      });
    }
  }
  const currentWeekdaySelectionKey = calendarViewState.selectedWeekdays
    ? [...calendarViewState.selectedWeekdays].sort((a, b) => a - b).join(",")
    : "";
  document.querySelectorAll<HTMLElement>("[data-calendar-weekdays]").forEach((el) => {
    el.addEventListener("click", () => {
      const raw = el.dataset.calendarWeekdays ?? "";
      const nextKey = raw
        .split(",")
        .map((v) => Number.parseInt(v, 10))
        .filter((v) => Number.isFinite(v) && v >= 0 && v <= 6)
        .sort((a, b) => a - b)
        .join(",");
      if (!nextKey) return;
      if (nextKey === currentWeekdaySelectionKey) {
        calendarViewState.selectedWeekdays = null;
        calendarViewState.selectedDayKey = null;
        calendarDetailsState = { mode: "default" };
      } else {
        const picked = nextKey.split(",").map((v) => Number.parseInt(v, 10));
        calendarViewState.selectedWeekdays = picked;
        calendarViewState.selectedDayKey = null;
        calendarDetailsState = { mode: "weekday", weekdays: picked };
      }
      render();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-calendar-weekday]").forEach((el) => {
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      const raw = el.dataset.calendarWeekday ?? "";
      const day = Number.parseInt(raw, 10);
      if (!Number.isFinite(day) || day < 0 || day > 6) return;
      const nextKey = String(day);
      if (nextKey === currentWeekdaySelectionKey) {
        calendarViewState.selectedWeekdays = null;
        calendarViewState.selectedDayKey = null;
        calendarDetailsState = { mode: "default" };
      } else {
        calendarViewState.selectedWeekdays = [day];
        calendarViewState.selectedDayKey = null;
        calendarDetailsState = { mode: "weekday", weekdays: [day] };
      }
      render();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-calendar-sort-key]").forEach((el) => {
    el.addEventListener("click", () => {
      const key = (el.dataset.calendarSortKey ?? "") as CalendarDetailsSortKey;
      if (!key) return;
      if (calendarDetailsSortState.key === key) {
        calendarDetailsSortState.direction = calendarDetailsSortState.direction === "asc" ? "desc" : "asc";
      } else {
        calendarDetailsSortState = { key, direction: "desc" };
      }
      render();
    });
  });
  document.querySelectorAll<HTMLElement>("[data-zella-weekday]").forEach((el) => {
    el.addEventListener("click", () => {
      const raw = el.dataset.zellaWeekday ?? "";
      const day = Number.parseInt(raw, 10);
      if (!Number.isFinite(day) || day < 0 || day > 6) return;
      calendarZellaWeekday = day;
      render();
    });
  });
  const zellaTooltip = document.querySelector<HTMLDivElement>("#calendar-zella-tooltip");
  const zellaChart = document.querySelector<SVGElement>(".calendar-zella-chart");
  const zellaChartWrap = document.querySelector<HTMLElement>(".calendar-zella-chart-wrap");
  if (zellaTooltip && zellaChart && zellaChartWrap) {
    const zellaScoreRows = Array.from(
      document.querySelectorAll<HTMLElement>(".calendar-zella-score-row[data-zella-weekday]"),
    );
    const zellaRadarCircles = () =>
      Array.from(zellaChart.querySelectorAll<SVGElement>("circle[data-zella-weekday]"));
    const setZellaHoverDay = (weekday: number | null) => {
      zellaScoreRows.forEach((row) => {
        const rowWeekday = Number.parseInt(row.dataset.zellaWeekday ?? "", 10);
        const isTarget = weekday !== null && rowWeekday === weekday;
        row.classList.toggle("calendar-zella-score-row--hovered", isTarget);
        row.classList.toggle("calendar-zella-score-row--muted", weekday !== null && !isTarget);
      });
      zellaRadarCircles().forEach((node) => {
        const wd = Number.parseInt(node.dataset.zellaWeekday ?? "", 10);
        const isTarget = weekday !== null && wd === weekday;
        node.classList.toggle("calendar-zella-node--hovered", isTarget);
        node.classList.toggle("calendar-zella-node--muted", weekday !== null && !isTarget);
      });
    };
    const hideZellaTooltip = () => {
      zellaTooltip.hidden = true;
      zellaTooltip.innerHTML = "";
      setZellaHoverDay(null);
    };
    const showZellaTooltip = (day: string, score: string, weekday: number) => {
      const scoreValue = Number.parseFloat(score);
      if (!day || !Number.isFinite(scoreValue)) {
        hideZellaTooltip();
        return;
      }
      zellaTooltip.innerHTML = `<strong>${escapeHtml(day)}</strong><span>Score: ${scoreValue.toFixed(1)}</span>`;
      zellaTooltip.hidden = false;
      if (Number.isFinite(weekday)) setZellaHoverDay(weekday);
    };
    const moveZellaTooltip = (event: MouseEvent) => {
      if (zellaTooltip.hidden) return;
      const chartRect = zellaChartWrap.getBoundingClientRect();
      const ttRect = zellaTooltip.getBoundingClientRect();
      const left = Math.min(chartRect.width - ttRect.width - 8, Math.max(8, event.clientX - chartRect.left + 14));
      const top = Math.min(chartRect.height - ttRect.height - 8, Math.max(8, event.clientY - chartRect.top - ttRect.height - 10));
      zellaTooltip.style.left = `${left}px`;
      zellaTooltip.style.top = `${top}px`;
    };
    document.querySelectorAll<SVGCircleElement>(".calendar-zella-hit[data-zella-weekday]").forEach((node) => {
      node.addEventListener("mouseenter", (event) => {
        const target = event.currentTarget as SVGCircleElement;
        const day = target.dataset.zellaDay ?? "";
        const score = target.dataset.zellaScore ?? "";
        const weekday = Number.parseInt(target.dataset.zellaWeekday ?? "", 10);
        showZellaTooltip(day, score, weekday);
      });
      node.addEventListener("mousemove", moveZellaTooltip);
      node.addEventListener("mouseleave", hideZellaTooltip);
    });
    zellaChart.addEventListener("mouseleave", hideZellaTooltip);
  }
  const marketsTooltip = document.querySelector<HTMLDivElement>("#markets-radar-tooltip");
  const marketsChart = document.querySelector<SVGElement>(".markets-radar");
  const marketsChartWrap = document.querySelector<HTMLElement>(".markets-chart-wrap");
  if (marketsTooltip && marketsChart && marketsChartWrap) {
    const marketScoreRows = Array.from(document.querySelectorAll<HTMLElement>(".markets-score-row[data-markets-symbol]"));
    const radarNodes = Array.from(document.querySelectorAll<SVGElement>("[data-markets-radar-symbol]"));
    const setMarketsHoverSymbol = (symbol: string | null) => {
      marketScoreRows.forEach((row) => {
        const rowSymbol = row.dataset.marketsSymbol ?? "";
        const isTarget = symbol !== null && rowSymbol === symbol;
        row.classList.toggle("markets-score-row--hovered", isTarget);
        row.classList.toggle("markets-score-row--muted", symbol !== null && !isTarget);
      });
      radarNodes.forEach((node) => {
        const nodeSymbol = node.dataset.marketsRadarSymbol ?? "";
        const isTarget = symbol !== null && nodeSymbol === symbol;
        node.classList.toggle("markets-radar-node--hovered", isTarget);
        node.classList.toggle("markets-radar-node--muted", symbol !== null && !isTarget);
      });
    };
    const hideMarketsTooltip = () => {
      marketsTooltip.hidden = true;
      marketsTooltip.innerHTML = "";
      setMarketsHoverSymbol(null);
    };
    const showMarketsTooltip = (symbol: string, score: string) => {
      const scoreValue = Number.parseFloat(score);
      if (!symbol || !Number.isFinite(scoreValue)) {
        hideMarketsTooltip();
        return;
      }
      marketsTooltip.innerHTML = `<strong>${escapeHtml(symbol)}</strong><span>Score: ${scoreValue.toFixed(1)}</span>`;
      marketsTooltip.hidden = false;
      setMarketsHoverSymbol(symbol);
    };
    const moveMarketsTooltip = (event: MouseEvent) => {
      if (marketsTooltip.hidden) return;
      const chartRect = marketsChartWrap.getBoundingClientRect();
      const ttRect = marketsTooltip.getBoundingClientRect();
      const left = Math.min(chartRect.width - ttRect.width - 8, Math.max(8, event.clientX - chartRect.left + 14));
      const top = Math.min(chartRect.height - ttRect.height - 8, Math.max(8, event.clientY - chartRect.top - ttRect.height - 10));
      marketsTooltip.style.left = `${left}px`;
      marketsTooltip.style.top = `${top}px`;
    };
    document.querySelectorAll<SVGCircleElement>(".markets-radar-hit[data-markets-radar-symbol]").forEach((node) => {
      node.addEventListener("mouseenter", (event) => {
        const target = event.currentTarget as SVGElement;
        const symbol = target.dataset.marketsRadarSymbol ?? "";
        const score = target.dataset.marketsRadarScore ?? "";
        showMarketsTooltip(symbol, score);
      });
      node.addEventListener("mousemove", moveMarketsTooltip);
      node.addEventListener("mouseleave", hideMarketsTooltip);
    });
    marketsChart.addEventListener("mouseleave", hideMarketsTooltip);
  }
  document.querySelectorAll<HTMLElement>("[data-positions-sort-key]").forEach((el) => {
    el.addEventListener("click", () => {
      const key = (el.dataset.positionsSortKey ?? "") as PositionsSortKey;
      if (!key) return;
      if (positionsSortState.key === key) {
        positionsSortState.direction = positionsSortState.direction === "asc" ? "desc" : "asc";
      } else {
        positionsSortState = { key, direction: "desc" };
      }
      render();
    });
  });

  if (statementSwitcher && statementSwitcherToggle) {
    statementSwitcherToggle.addEventListener("click", (event) => {
      event.stopPropagation();
      statementSwitcher.classList.toggle("open");
    });
    document.addEventListener("click", onDocumentClickCloseStatementSwitcher);
  }

  if (statementFileInput && dropzoneCaption) {
    statementFileInput.addEventListener("change", () => {
      const selectedFile = statementFileInput.files?.[0];
      if (selectedFile) {
        dropzoneCaption.textContent = `Selected file: ${selectedFile.name}`;
      }
    });
  }

  if (uploadDropzone && statementFileInput && dropzoneCaption) {
    uploadDropzone.addEventListener("click", () => statementFileInput.click());
    uploadDropzone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        statementFileInput.click();
      }
    });

    const preventDefaults = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    ["dragenter", "dragover", "dragleave", "drop"].forEach((eventName) => {
      uploadDropzone.addEventListener(eventName, preventDefaults);
    });
    ["dragenter", "dragover"].forEach((eventName) => {
      uploadDropzone.addEventListener(eventName, () => uploadDropzone.classList.add("dragover"));
    });
    ["dragleave", "drop"].forEach((eventName) => {
      uploadDropzone.addEventListener(eventName, () => uploadDropzone.classList.remove("dragover"));
    });
    uploadDropzone.addEventListener("drop", (event) => {
      const dropEvent = event as DragEvent;
      if (!dropEvent.dataTransfer?.files?.length) return;
      const file = dropEvent.dataTransfer.files[0];
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);
      statementFileInput.files = dataTransfer.files;
      dropzoneCaption.textContent = `Selected file: ${file.name}`;
    });
  }

  if (statementForm && platformSelect) {
    statementForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const selectedFile = statementFileInput?.files?.[0];
      const platform = (platformSelect.value || "mt4") as Platform;

      if (!selectedFile) {
        if (dropzoneCaption) dropzoneCaption.textContent = "Choose a statement file before importing.";
        if (importButton) flashImportError(importButton);
        return;
      }

      const fileName = selectedFile.name.toLowerCase();
      const isHtml = fileName.endsWith(".html") || fileName.endsWith(".htm");

      if (!isHtml) {
        if (dropzoneCaption) dropzoneCaption.textContent = "Import requires a .html or .htm statement file.";
        if (importButton) flashImportError(importButton);
        return;
      }

      try {
        if (importButton && importProgress && importProgressBar) {
          importButton.disabled = true;
          importButton.textContent = "Importing...";
          importProgress.classList.add("active");
          importProgressBar.style.width = "0%";
          await animateProgress(importProgressBar, 92, 900);
        }

        const content = await selectedFile.text();
        const positions = parseHtmlPositions(content, platform);
        const statementCapitalUsd = parseStatementCapitalFromHtml(content, platform);
        if (!positions.length) {
          if (dropzoneCaption) dropzoneCaption.textContent = "File parsed, but no positions were found.";
          if (importButton) flashImportError(importButton);
          if (importProgress) importProgress.classList.remove("active");
          if (importProgressBar) importProgressBar.style.width = "0%";
          if (importButton) {
            importButton.disabled = false;
            importButton.textContent = "Import";
          }
          return;
        }
        const doc: StatementDocument = {
          id: `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
          name: selectedFile.name,
          platform,
          uploadedAt: new Date(),
          positions,
          ...(statementCapitalUsd != null ? { statementCapitalUsd } : {}),
        };
        statementDocs.push(doc);
        savePersistedStatementDocs(statementDocs);
        activeDocId = doc.id;
        pushStatementToHistory(doc);
        const expResult = grantProfileExpForStatementImport(100);
        myTradesExpAnimateFromPct = profileExpPct(expResult.beforeExp);
        myTradesExpAnimateToPct = profileExpPct(expResult.afterExp);
        if (expResult.leveledUp) levelUpGlowUntil = Date.now() + 1800;
        triggerPositionsRevealAnimation();
        currentFilters.markets = new Set(getActiveMarkets());
        draftFilters = cloneFilters(currentFilters);
        filtersPanelOpen = false;
        if (dropzoneCaption) dropzoneCaption.textContent = `Imported ${positions.length} positions from ${selectedFile.name}.`;
        if (importProgressBar) await animateProgress(importProgressBar, 100, 300);
        if (importButton) {
          importButton.disabled = false;
          importButton.textContent = "Import";
        }
        persistGoalEvaluationAfterImport(() => getActivePositions(), loadOverviewBreakEvenUsd());
        render();
      } catch (error) {
        if (dropzoneCaption) dropzoneCaption.textContent = error instanceof Error ? error.message : "Could not parse statement file.";
        if (importButton) {
          flashImportError(importButton);
          importButton.disabled = false;
          importButton.textContent = "Import";
        }
        if (importProgress) importProgress.classList.remove("active");
        if (importProgressBar) importProgressBar.style.width = "0%";
      }
    });
  }

  document.querySelectorAll<HTMLElement>("[data-doc-id]").forEach((el) => {
    el.addEventListener("click", () => {
      const docId = el.dataset.docId || null;
      if (!docId) return;
      if (!hasStatementDocument(docId)) {
        window.alert(
          "This statement is no longer stored in the browser (only the 25 most recent imports are kept). Re-import the file to use it as the active source.",
        );
        return;
      }
      activeDocId = docId;
      document.getElementById("statement-switcher")?.classList.remove("open");
      currentFilters.markets = new Set(getActiveMarkets());
      draftFilters = cloneFilters(currentFilters);
      filtersPanelOpen = false;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-history-card-remove-id]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const docId = button.dataset.historyCardRemoveId;
      if (!docId) return;
      const item = loadStatementHistory().find((entry) => entry.id === docId);
      if (!item) return;
      const accepted = window.confirm(`Czy na pewno chcesz usunac "${item.name}" z historii importow?`);
      if (!accepted) return;
      removeStatementFromHistory(docId);
      render();
    });
  });

  const myTradesHistoryToggle = document.querySelector<HTMLButtonElement>("[data-my-trades-history-toggle]");
  if (myTradesHistoryToggle) {
    myTradesHistoryToggle.addEventListener("click", () => {
      myTradesHistoryCalendarOpen = true;
      myTradesHistoryCalendarMonthOffset = 0;
      const latestDay = loadStatementHistory()
        .map((h) => h.uploadedAt.slice(0, 10))
        .sort((a, b) => b.localeCompare(a))[0];
      myTradesHistoryCalendarSelectedDay = latestDay ?? null;
      render();
    });
  }

  document.querySelectorAll<HTMLElement>("[data-history-calendar-close]").forEach((node) => {
    node.addEventListener("click", (event) => {
      if (node.classList.contains("my-trades-calendar-modal-backdrop") && event.target !== node) return;
      myTradesHistoryCalendarOpen = false;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-history-calendar-clear]").forEach((button) => {
    button.addEventListener("click", () => {
      const hasAnyHistory = loadStatementHistory().length > 0;
      if (!hasAnyHistory) return;
      const accepted = window.confirm("Czy na pewno chcesz usunac cala historie importow?");
      if (!accepted) return;
      clearStatementHistory();
      myTradesHistoryCalendarOpen = false;
      myTradesHistoryCalendarSelectedDay = null;
      myTradesHistoryCalendarMonthOffset = 0;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-history-item-remove-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const docId = button.dataset.historyItemRemoveId;
      if (!docId) return;
      const item = loadStatementHistory().find((entry) => entry.id === docId);
      if (!item) return;
      const accepted = window.confirm(`Czy na pewno chcesz usunac import "${item.name}" z historii?`);
      if (!accepted) return;
      const next = removeStatementFromHistory(docId);
      if (!next.length) {
        myTradesHistoryCalendarOpen = false;
        myTradesHistoryCalendarSelectedDay = null;
        myTradesHistoryCalendarMonthOffset = 0;
        render();
        return;
      }
      if (myTradesHistoryCalendarSelectedDay) {
        const hasItemsOnSelectedDay = next.some((entry) => entry.uploadedAt.slice(0, 10) === myTradesHistoryCalendarSelectedDay);
        if (!hasItemsOnSelectedDay) {
          myTradesHistoryCalendarSelectedDay = next
            .map((entry) => entry.uploadedAt.slice(0, 10))
            .sort((a, b) => b.localeCompare(a))[0];
        }
      }
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-history-calendar-nav]").forEach((button) => {
    button.addEventListener("click", () => {
      const delta = Number.parseInt(button.dataset.historyCalendarNav || "0", 10);
      if (!Number.isFinite(delta)) return;
      myTradesHistoryCalendarMonthOffset += delta;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-history-calendar-day]").forEach((button) => {
    button.addEventListener("click", () => {
      const day = button.dataset.historyCalendarDay;
      if (!day) return;
      myTradesHistoryCalendarSelectedDay = day;
      render();
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-copy-tv-line]").forEach((button) => {
    button.addEventListener("click", async () => {
      const raw = button.dataset.copyTvLine;
      if (!raw) return;
      const line = decodeURIComponent(raw);
      const copied = await copyTradingViewTaskLine(line);
      if (copied) {
        button.classList.add("positions-tv-btn--copied");
        setTimeout(() => button.classList.remove("positions-tv-btn--copied"), 850);
        showTradingViewCopiedToast();
      }
    });
  });

  const expFillNode = document.querySelector<HTMLElement>(".my-trades-profile-exp-fill[data-exp-animate-to]");
  if (expFillNode) {
    const target = Number.parseFloat(expFillNode.dataset.expAnimateTo || "");
    if (Number.isFinite(target)) {
      requestAnimationFrame(() => {
        expFillNode.style.width = `${target}%`;
      });
    }
  }
  myTradesExpAnimateFromPct = null;
  myTradesExpAnimateToPct = null;

  attachTradingJournalListeners({
    render,
    getActivePositions,
    getBreakEvenUsd: loadOverviewBreakEvenUsd,
  });

  const kpiStripNav = document.querySelector<HTMLElement>(".filter-strip-journal-kpi--nav");
  const goJournalKpiSection = () => {
    sessionStorage.setItem(JOURNAL_SCROLL_TO_KPI_KEY, "1");
    if (getAppHashRoute() === "journal") {
      render();
    } else {
      location.hash = "#journal";
    }
  };
  kpiStripNav?.addEventListener("click", (e) => {
    e.preventDefault();
    goJournalKpiSection();
  });
  kpiStripNav?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      goJournalKpiSection();
    }
  });

  if (sessionStorage.getItem(JOURNAL_SCROLL_TO_KPI_KEY) === "1" && getAppHashRoute() === "journal") {
    sessionStorage.removeItem(JOURNAL_SCROLL_TO_KPI_KEY);
    requestAnimationFrame(() => {
      document.getElementById("journal-kpi-panel-anchor")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  bindOverviewV2ChartInteractions();
  bindPsychologyTimelineInteractions();
  bindMaxProfitChartInteractions();
  bindTimeSessionInteractions();
  const tvMarketSlot = document.querySelector<HTMLElement>("#overview-v2-market-chart-slot");
  if (tvMarketSlot) {
    mountTradingViewAdvancedChart(tvMarketSlot);
  }
  bindFilterInputs();
};

const bindFilterInputs = () => {
  const assignNumberFilter = (id: string, key: "indexFrom" | "indexTo" | "hourFrom" | "hourTo") => {
    const input = document.querySelector<HTMLInputElement>(`#${id}`);
    if (!input) return;
    input.addEventListener("input", () => {
      const value = input.value.trim();
      draftFilters[key] = value === "" ? null : Number(value);
    });
  };
  assignNumberFilter("index-from", "indexFrom");
  assignNumberFilter("index-to", "indexTo");
  assignNumberFilter("hour-from", "hourFrom");
  assignNumberFilter("hour-to", "hourTo");

  const dateFrom = document.querySelector<HTMLInputElement>("#date-from");
  const dateTo = document.querySelector<HTMLInputElement>("#date-to");
  if (dateFrom) {
    dateFrom.addEventListener("input", () => {
      draftFilters.dateFrom = dateFrom.value;
    });
  }
  if (dateTo) {
    dateTo.addEventListener("input", () => {
      draftFilters.dateTo = dateTo.value;
    });
  }

  document.querySelectorAll<HTMLInputElement>("[data-day]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const day = checkbox.dataset.day as string;
      if (checkbox.checked) draftFilters.days.add(day);
      else draftFilters.days.delete(day);
    });
  });

  document.querySelectorAll<HTMLInputElement>("[data-market]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const market = checkbox.dataset.market as string;
      if (checkbox.checked) draftFilters.markets.add(market);
      else draftFilters.markets.delete(market);
    });
  });
};

/**
 * Interakcje hover/focus dla punktów wykresu Overview v2.
 */
const bindOverviewV2ChartInteractions = () => {
  const tooltip = document.querySelector<HTMLDivElement>("#overview-v2-tooltip");
  const chartWrap = document.querySelector<HTMLDivElement>(".overview-v2-chart-wrap");
  const svg = chartWrap?.querySelector<SVGSVGElement>("svg.overview-equity-svg");
  const crosshair = chartWrap?.querySelector<SVGLineElement>("#overview-v2-crosshair");
  if (!tooltip || !chartWrap || !svg || !crosshair) return;

  const resetTooltip = () => {
    crosshair.setAttribute("visibility", "hidden");
    const defaultGlow = chartWrap.dataset.defaultGlow ?? "overview-v2-chart-wrap--neutral";
    chartWrap.classList.remove("overview-v2-chart-wrap--pos", "overview-v2-chart-wrap--neg", "overview-v2-chart-wrap--neutral");
    chartWrap.classList.add(defaultGlow);
    tooltip.hidden = true;
    tooltip.innerHTML = "";
  };

  const points = Array.from(chartWrap.querySelectorAll<SVGRectElement>(".overview-v2-point")).map((el) => {
    const x = Number(el.dataset.chartX ?? "0");
    const y = Number(el.getAttribute("y") ?? "0");
    return { el, x, y };
  });
  if (!points.length) return;

  const clearActivePoint = () => {
    points.forEach((p) => p.el.classList.remove("overview-v2-point--active"));
  };

  const setTooltipFromPoint = (el: SVGRectElement, x: number, clientX?: number, clientY?: number) => {
    const idx = el.dataset.index ?? "-";
    const symbol = el.dataset.symbol ?? "-";
    const profit = Number.parseFloat(el.dataset.profit ?? "0");
    const balance = Number.parseFloat(el.dataset.balance ?? "0");
    const startingBalance = Number.parseFloat(chartWrap.dataset.startBalance ?? "0");
    const date = formatOverviewV2DateTime(el.dataset.time ?? "");
    const label = el.classList.contains("overview-v2-point--win")
      ? "Profit"
      : el.classList.contains("overview-v2-point--loss")
        ? "Loss"
        : "Break-even";

    clearActivePoint();
    el.classList.add("overview-v2-point--active");
    chartWrap.classList.remove("overview-v2-chart-wrap--pos", "overview-v2-chart-wrap--neg", "overview-v2-chart-wrap--neutral");
    if (balance > startingBalance) chartWrap.classList.add("overview-v2-chart-wrap--pos");
    else if (balance < startingBalance) chartWrap.classList.add("overview-v2-chart-wrap--neg");
    else chartWrap.classList.add("overview-v2-chart-wrap--neutral");
    crosshair.setAttribute("visibility", "visible");
    crosshair.setAttribute("x1", String(x));
    crosshair.setAttribute("x2", String(x));
    tooltip.innerHTML = `<div class="overview-v2-tooltip-head">
  <span class="overview-v2-detail-badge ${
    label === "Profit" ? "overview-v2-detail-badge--win" : label === "Loss" ? "overview-v2-detail-badge--loss" : "overview-v2-detail-badge--be"
  }">${label}</span>
  <strong>#${idx} • ${escapeHtml(symbol)}</strong>
</div>
<div class="overview-v2-tooltip-row"><span>Data:</span><strong>${date}</strong></div>
<div class="overview-v2-tooltip-row"><span>PnL:</span><strong class="${profit >= 0 ? "overview-v2-val-pos" : "overview-v2-val-neg"}">${moneySigned(profit)} USD</strong></div>
<div class="overview-v2-tooltip-row"><span>Saldo po pozycji:</span><strong>${money(balance)} USD</strong></div>`;
    tooltip.hidden = false;

    const wrapRect = chartWrap.getBoundingClientRect();
    const ttRect = tooltip.getBoundingClientRect();
    const anchorX = clientX ?? wrapRect.left + ((x / 1600) * wrapRect.width);
    const anchorY = clientY ?? wrapRect.top + 12;
    const left = Math.min(
      Math.max(8, anchorX - wrapRect.left + 14),
      Math.max(8, wrapRect.width - ttRect.width - 8),
    );
    const top = Math.min(
      Math.max(8, anchorY - wrapRect.top - ttRect.height - 10),
      Math.max(8, wrapRect.height - ttRect.height - 8),
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  const nearestPointFromClientX = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const xViewBox = ((clientX - rect.left) / rect.width) * 1600;
    let nearest = points[0];
    let minDist = Math.abs(nearest.x - xViewBox);
    for (let i = 1; i < points.length; i += 1) {
      const dist = Math.abs(points[i].x - xViewBox);
      if (dist < minDist) {
        minDist = dist;
        nearest = points[i];
      }
    }
    return nearest;
  };

  const updateFromClientX = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    const nearest = nearestPointFromClientX(clientX);
    if (!nearest || rect.width <= 0) return;
    setTooltipFromPoint(nearest.el, nearest.x, clientX, rect.top + 24);
  };

  svg.addEventListener("mousemove", (event) => {
    const mouse = event as MouseEvent;
    updateFromClientX(mouse.clientX);
  });
  svg.addEventListener("mouseleave", resetTooltip);

  const copyPointTradingViewLine = async (el: SVGRectElement) => {
    const raw = el.dataset.copyTvLine;
    if (!raw) return;
    const copied = await copyTradingViewTaskLine(decodeURIComponent(raw));
    if (!copied) return;
    el.classList.add("overview-v2-point--copied");
    setTimeout(() => el.classList.remove("overview-v2-point--copied"), 850);
    showTradingViewCopiedToast();
  };

  svg.addEventListener("click", async (event) => {
    const mouse = event as MouseEvent;
    const nearest = nearestPointFromClientX(mouse.clientX);
    if (!nearest) return;
    await copyPointTradingViewLine(nearest.el);
    setTooltipFromPoint(nearest.el, nearest.x, mouse.clientX, mouse.clientY);
  });

  chartWrap.querySelectorAll<SVGRectElement>(".overview-v2-point").forEach((point) => {
    point.addEventListener("mouseenter", () => {
      const x = Number(point.dataset.chartX ?? "0");
      const r = point.getBoundingClientRect();
      setTooltipFromPoint(point, x, r.left + r.width / 2, r.top);
    });
    point.addEventListener("focus", () => {
      const x = Number(point.dataset.chartX ?? "0");
      const r = point.getBoundingClientRect();
      setTooltipFromPoint(point, x, r.left + r.width / 2, r.top);
    });
    point.addEventListener("blur", resetTooltip);
    point.addEventListener("click", async (e) => {
      e.preventDefault();
      await copyPointTradingViewLine(point);
    });
    point.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      await copyPointTradingViewLine(point);
    });
  });

  resetTooltip();
};

/** Hover/crosshair na wykresie Psychological insight (jak w Overview). */
const bindPsychologyTimelineInteractions = () => {
  const chartWrap = document.querySelector<HTMLDivElement>(".psych-stage-chart-wrap");
  const svg = chartWrap?.querySelector<SVGSVGElement>("svg.overview-equity-svg");
  const tooltip = chartWrap?.querySelector<HTMLDivElement>("#psych-timeline-tooltip");
  const crosshair = chartWrap?.querySelector<SVGLineElement>("#psych-timeline-crosshair");
  if (!chartWrap || !svg || !tooltip || !crosshair) return;
  const points = Array.from(chartWrap.querySelectorAll<SVGRectElement>(".psych-timeline-point")).map((el) => ({
    el,
    x: Number(el.dataset.chartX ?? "0"),
  }));
  if (!points.length) return;

  const resetTooltip = () => {
    crosshair.setAttribute("visibility", "hidden");
    const defaultGlow = chartWrap.dataset.defaultGlow ?? "overview-v2-chart-wrap--neutral";
    chartWrap.classList.remove("overview-v2-chart-wrap--pos", "overview-v2-chart-wrap--neg", "overview-v2-chart-wrap--neutral");
    chartWrap.classList.add(defaultGlow);
    tooltip.hidden = true;
    tooltip.innerHTML = "";
    points.forEach((p) => p.el.classList.remove("psych-timeline-point--active"));
  };

  const nearestPointFromClientX = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const xViewBox = ((clientX - rect.left) / rect.width) * 1600;
    let nearest = points[0];
    let minDist = Math.abs(nearest.x - xViewBox);
    for (let i = 1; i < points.length; i += 1) {
      const dist = Math.abs(points[i].x - xViewBox);
      if (dist < minDist) {
        minDist = dist;
        nearest = points[i];
      }
    }
    return nearest;
  };

  const setTooltipFromPoint = (el: SVGRectElement, x: number, clientX?: number, clientY?: number) => {
    const idx = el.dataset.index ?? "-";
    const symbol = el.dataset.symbol ?? "-";
    const profit = Number.parseFloat(el.dataset.profit ?? "0");
    const balance = Number.parseFloat(el.dataset.balance ?? "0");
    const startingBalance = Number.parseFloat(chartWrap.dataset.startBalance ?? "0");
    const date = formatOverviewV2DateTime(el.dataset.time ?? "");
    const label = profit > 0 ? "Profit" : profit < 0 ? "Loss" : "Break-even";
    const toneCls =
      label === "Profit" ? "overview-v2-detail-badge--win" : label === "Loss" ? "overview-v2-detail-badge--loss" : "overview-v2-detail-badge--be";
    points.forEach((p) => p.el.classList.remove("psych-timeline-point--active"));
    el.classList.add("psych-timeline-point--active");
    chartWrap.classList.remove("overview-v2-chart-wrap--pos", "overview-v2-chart-wrap--neg", "overview-v2-chart-wrap--neutral");
    if (balance > startingBalance) chartWrap.classList.add("overview-v2-chart-wrap--pos");
    else if (balance < startingBalance) chartWrap.classList.add("overview-v2-chart-wrap--neg");
    else chartWrap.classList.add("overview-v2-chart-wrap--neutral");
    crosshair.setAttribute("visibility", "visible");
    crosshair.setAttribute("x1", String(x));
    crosshair.setAttribute("x2", String(x));
    tooltip.innerHTML = `<div class="overview-v2-tooltip-head">
  <span class="overview-v2-detail-badge ${toneCls}">${label}</span>
  <strong>#${idx} • ${escapeHtml(symbol)}</strong>
</div>
<div class="overview-v2-tooltip-row"><span>Data:</span><strong>${date}</strong></div>
<div class="overview-v2-tooltip-row"><span>PnL:</span><strong class="${profit >= 0 ? "overview-v2-val-pos" : "overview-v2-val-neg"}">${moneySigned(profit)} USD</strong></div>
<div class="overview-v2-tooltip-row"><span>Saldo po pozycji:</span><strong>${money(balance)} USD</strong></div>`;
    tooltip.hidden = false;
    const wrapRect = chartWrap.getBoundingClientRect();
    const ttRect = tooltip.getBoundingClientRect();
    const anchorX = clientX ?? wrapRect.left + ((x / 1600) * wrapRect.width);
    const anchorY = clientY ?? wrapRect.top + 12;
    const left = Math.min(Math.max(8, anchorX - wrapRect.left + 14), Math.max(8, wrapRect.width - ttRect.width - 8));
    const top = Math.min(Math.max(8, anchorY - wrapRect.top - ttRect.height - 10), Math.max(8, wrapRect.height - ttRect.height - 8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  svg.addEventListener("mousemove", (event) => {
    const mouse = event as MouseEvent;
    const nearest = nearestPointFromClientX(mouse.clientX);
    if (!nearest) return;
    setTooltipFromPoint(nearest.el, nearest.x, mouse.clientX, mouse.clientY);
  });
  svg.addEventListener("mouseleave", resetTooltip);

  const copyPointTradingViewLine = async (el: SVGRectElement) => {
    const raw = el.dataset.copyTvLine;
    if (!raw) return;
    const copied = await copyTradingViewTaskLine(decodeURIComponent(raw));
    if (!copied) return;
    el.classList.add("psych-timeline-point--copied");
    setTimeout(() => el.classList.remove("psych-timeline-point--copied"), 850);
    showTradingViewCopiedToast();
  };

  svg.addEventListener("click", async (event) => {
    const mouse = event as MouseEvent;
    const nearest = nearestPointFromClientX(mouse.clientX);
    if (!nearest) return;
    await copyPointTradingViewLine(nearest.el);
    setTooltipFromPoint(nearest.el, nearest.x, mouse.clientX, mouse.clientY);
  });

  chartWrap.querySelectorAll<SVGRectElement>(".psych-timeline-point").forEach((point) => {
    point.addEventListener("mouseenter", () => {
      const x = Number(point.dataset.chartX ?? "0");
      const r = point.getBoundingClientRect();
      setTooltipFromPoint(point, x, r.left + r.width / 2, r.top);
    });
    point.addEventListener("focus", () => {
      const x = Number(point.dataset.chartX ?? "0");
      const r = point.getBoundingClientRect();
      setTooltipFromPoint(point, x, r.left + r.width / 2, r.top);
    });
    point.addEventListener("blur", resetTooltip);
    point.addEventListener("click", async (e) => {
      e.preventDefault();
      await copyPointTradingViewLine(point);
    });
    point.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      await copyPointTradingViewLine(point);
    });
  });
  resetTooltip();
};

/**
 * Hover/focus interakcje dla wykresu Max Profit Simulator.
 * Pokazuje szczegoly pojedynczej pozycji: entry/exit, booked/potential oraz capture.
 */
const bindMaxProfitChartInteractions = () => {
  const chartWrap = document.querySelector<HTMLDivElement>(".max-profit-chart-wrap");
  const svg = chartWrap?.querySelector<SVGSVGElement>("svg.overview-equity-svg");
  const tooltip = chartWrap?.querySelector<HTMLDivElement>("#max-profit-tooltip");
  const crosshair = chartWrap?.querySelector<SVGLineElement>("#max-profit-crosshair");
  if (!chartWrap || !svg || !tooltip || !crosshair) return;

  const points = Array.from(chartWrap.querySelectorAll<SVGRectElement>(".max-profit-point")).map((el) => ({
    el,
    x: Number(el.dataset.chartX ?? el.getAttribute("x") ?? "0"),
  }));
  if (!points.length) return;

  const resetTooltip = () => {
    crosshair.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
    tooltip.innerHTML = "";
    points.forEach((p) => p.el.classList.remove("max-profit-point--active"));
  };

  const nearestPointFromClientX = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const xViewBox = ((clientX - rect.left) / rect.width) * 1600;
    let nearest = points[0];
    let minDist = Math.abs(nearest.x - xViewBox);
    for (let i = 1; i < points.length; i += 1) {
      const dist = Math.abs(points[i].x - xViewBox);
      if (dist < minDist) {
        minDist = dist;
        nearest = points[i];
      }
    }
    return nearest;
  };

  const setTooltipFromPoint = (el: SVGRectElement, x: number, clientX?: number, clientY?: number) => {
    points.forEach((p) => p.el.classList.remove("max-profit-point--active"));
    el.classList.add("max-profit-point--active");
    crosshair.setAttribute("visibility", "visible");
    crosshair.setAttribute("x1", String(x));
    crosshair.setAttribute("x2", String(x));

    const ticket = escapeHtml(el.dataset.ticket ?? "-");
    const symbol = escapeHtml(el.dataset.symbol ?? "-");
    const side = (el.dataset.side ?? "").toLowerCase() === "sell" ? "SELL" : "BUY";
    const openTime = formatOverviewV2DateTime(el.dataset.openTime ?? "");
    const closeTime = formatOverviewV2DateTime(el.dataset.closeTime ?? "");
    const openPrice = Number.parseFloat(el.dataset.openPrice ?? "");
    const closePrice = Number.parseFloat(el.dataset.closePrice ?? "");
    const bookedProfit = Number.parseFloat(el.dataset.bookedProfit ?? "0");
    const potentialProfit = Number.parseFloat(el.dataset.potentialProfit ?? "0");
    const capturePct = Number.parseFloat(el.dataset.capturePct ?? "");
    const barsUsed = Number.parseInt(el.dataset.barsUsed ?? "0", 10);
    const captureLabel = Number.isFinite(capturePct) ? `${capturePct.toFixed(1)}%` : "n/a";
    const captureBandLabel = escapeHtml(el.dataset.captureBandLabel ?? "-");

    tooltip.innerHTML = `<div class="overview-v2-tooltip-head">
  <span class="overview-v2-detail-badge overview-v2-detail-badge--be">${side}</span>
  <strong>#${ticket} • ${symbol}</strong>
</div>
<div class="overview-v2-tooltip-row"><span>Entry time:</span><strong>${openTime}</strong></div>
<div class="overview-v2-tooltip-row"><span>Exit time:</span><strong>${closeTime}</strong></div>
<div class="overview-v2-tooltip-row"><span>Entry price:</span><strong>${Number.isFinite(openPrice) ? openPrice.toFixed(2) : "-"}</strong></div>
<div class="overview-v2-tooltip-row"><span>Exit price:</span><strong>${Number.isFinite(closePrice) ? closePrice.toFixed(2) : "-"}</strong></div>
<div class="overview-v2-tooltip-row"><span>Booked:</span><strong class="${bookedProfit >= 0 ? "overview-v2-val-pos" : "overview-v2-val-neg"}">${moneySigned(bookedProfit)} USD</strong></div>
<div class="overview-v2-tooltip-row"><span>Potential:</span><strong class="${potentialProfit >= 0 ? "overview-v2-val-pos" : "overview-v2-val-neg"}">${moneySigned(potentialProfit)} USD</strong></div>
<div class="overview-v2-tooltip-row"><span>Capture:</span><strong>${captureLabel}</strong></div>
<div class="overview-v2-tooltip-row"><span>Capture band:</span><strong>${captureBandLabel}</strong></div>
<div class="overview-v2-tooltip-row"><span>Candles:</span><strong>${Number.isFinite(barsUsed) ? barsUsed : 0}</strong></div>`;
    tooltip.hidden = false;

    const wrapRect = chartWrap.getBoundingClientRect();
    const ttRect = tooltip.getBoundingClientRect();
    const anchorX = clientX ?? wrapRect.left + ((x / 1600) * wrapRect.width);
    const anchorY = clientY ?? wrapRect.top + 14;
    const left = Math.min(
      Math.max(8, anchorX - wrapRect.left + 14),
      Math.max(8, wrapRect.width - ttRect.width - 8),
    );
    const top = Math.min(
      Math.max(8, anchorY - wrapRect.top - ttRect.height - 10),
      Math.max(8, wrapRect.height - ttRect.height - 8),
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  const updateFromClientX = (clientX: number) => {
    const rect = svg.getBoundingClientRect();
    const nearest = nearestPointFromClientX(clientX);
    if (!nearest || rect.width <= 0) return;
    setTooltipFromPoint(nearest.el, nearest.x, clientX, rect.top + 24);
  };

  svg.addEventListener("mousemove", (event) => {
    const mouse = event as MouseEvent;
    updateFromClientX(mouse.clientX);
  });
  svg.addEventListener("mouseleave", resetTooltip);

  points.forEach(({ el, x }) => {
    el.addEventListener("mouseenter", () => {
      const r = el.getBoundingClientRect();
      setTooltipFromPoint(el, x, r.left + r.width / 2, r.top);
    });
    el.addEventListener("focus", () => {
      const r = el.getBoundingClientRect();
      setTooltipFromPoint(el, x, r.left + r.width / 2, r.top);
    });
    el.addEventListener("blur", resetTooltip);
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setTooltipFromPoint(el, x, r.left + r.width / 2, r.top);
    });
  });

  resetTooltip();
};

/** Interakcje hover/click dla wykresu czasu i podświetlania sekcji sesji. */
const bindTimeSessionInteractions = () => {
  const chartWrap = document.querySelector<HTMLDivElement>(".time-session-chart-wrap");
  const tooltip = chartWrap?.querySelector<HTMLDivElement>("#time-session-tooltip");
  if (!chartWrap || !tooltip) return;

  const bands = Array.from(chartWrap.querySelectorAll<SVGRectElement>("[data-time-session-band]"));
  const bars = Array.from(chartWrap.querySelectorAll<SVGRectElement>(".time-hour-bar"));
  const linked = Array.from(document.querySelectorAll<HTMLElement>("[data-time-session-key]"));

  const setLinkedState = (key: string | null) => {
    linked.forEach((el) => {
      const isMatch = key && el.dataset.timeSessionKey === key;
      el.classList.toggle("time-session-linked--active", Boolean(isMatch));
      el.classList.toggle("time-session-linked--dim", Boolean(key) && !isMatch);
    });
    bands.forEach((band) => {
      const isMatch = key && band.dataset.timeSessionKey === key;
      band.classList.toggle("time-session-band--active", Boolean(isMatch));
      band.classList.toggle("time-session-band--dim", Boolean(key) && !isMatch);
    });
  };

  const scoreRows = Array.from(document.querySelectorAll<HTMLElement>(".time-session-score-row[data-time-session-key]"));
  const scoreHits = Array.from(document.querySelectorAll<SVGCircleElement>(".time-session-score-hit[data-time-session-key]"));
  const scorePanel = document.querySelector<HTMLElement>(".time-session-score-best-panel[data-time-session-key]");
  const scorePanelName = scorePanel?.querySelector<HTMLElement>("[data-time-session-panel='name']");
  const scorePanelScore = scorePanel?.querySelector<HTMLElement>("[data-time-session-panel='score']");
  const scorePanelTrades = scorePanel?.querySelector<HTMLElement>("[data-time-session-panel='trades']");
  const scorePanelWinRate = scorePanel?.querySelector<HTMLElement>("[data-time-session-panel='winRate']");
  const scorePanelNet = scorePanel?.querySelector<HTMLElement>("[data-time-session-panel='net']");
  const scorePanelBe = scorePanel?.querySelector<HTMLElement>("[data-time-session-panel='be']");
  let scorePinnedKey = scorePanel?.dataset.timeSessionKey ?? null;

  const updateScorePanel = (key: string | null) => {
    if (!scorePanel || !scorePanelName || !scorePanelScore || !scorePanelTrades || !scorePanelWinRate || !scorePanelNet || !scorePanelBe) return;
    if (!key) return;
    const source =
      scoreRows.find((row) => row.dataset.timeSessionKey === key) ??
      scoreHits.find((hit) => hit.dataset.timeSessionKey === key);
    if (!source) return;
    const sessionLabel = source.dataset.sessionLabel ?? key;
    const sessionScore = source.dataset.sessionScore ?? "0.0";
    const sessionTrades = source.dataset.sessionTrades ?? "0";
    const sessionWinRate = source.dataset.sessionWinRate ?? "0.0";
    const sessionNet = source.dataset.sessionNet ?? "0.00";
    const sessionBe = source.dataset.sessionBreakeven ?? "0";
    scorePanel.dataset.timeSessionKey = key;
    scorePanelName.textContent = sessionLabel;
    scorePanelScore.textContent = sessionScore;
    scorePanelTrades.textContent = sessionTrades;
    scorePanelWinRate.textContent = `${sessionWinRate}%`;
    scorePanelNet.textContent = `${sessionNet} USD`;
    scorePanelBe.textContent = sessionBe;
  };

  const setScoreSelectedState = (key: string | null) => {
    scoreRows.forEach((row) => {
      const isTarget = key !== null && row.dataset.timeSessionKey === key;
      row.classList.toggle("time-session-score-row--selected", isTarget);
    });
  };

  const commitSessionSelection = (key: string | null) => {
    timeSessionPinnedKey = key;
    scorePinnedKey = key;
    setLinkedState(key);
    setScoreSelectedState(key);
    updateScorePanel(key);
  };

  const previewSessionSelection = (key: string | null) => {
    setLinkedState(key);
    updateScorePanel(key);
  };

  const showTooltip = (html: string, clientX: number, clientY: number) => {
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    const wrapRect = chartWrap.getBoundingClientRect();
    const ttRect = tooltip.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, clientX - wrapRect.left + 12),
      Math.max(8, wrapRect.width - ttRect.width - 8),
    );
    const top = Math.min(
      Math.max(8, clientY - wrapRect.top - ttRect.height - 10),
      Math.max(8, wrapRect.height - ttRect.height - 8),
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  const hideTooltip = () => {
    tooltip.hidden = true;
    tooltip.innerHTML = "";
  };

  bars.forEach((bar) => {
    const onMove = (event: Event) => {
      const mouse = event as MouseEvent;
      const label = bar.dataset.hourLabel ?? "--:00";
      const net = bar.dataset.net ?? "0";
      const trades = bar.dataset.trades ?? "0";
      const winRate = bar.dataset.winRate ?? "0";
      const session = bar.dataset.sessionLabel ?? "-";
      showTooltip(
        `<div class="overview-v2-tooltip-head"><strong>${escapeHtml(label)}</strong></div>
<div class="overview-v2-tooltip-row"><span>Net:</span><strong>${escapeHtml(net)} USD</strong></div>
<div class="overview-v2-tooltip-row"><span>Trades:</span><strong>${escapeHtml(trades)}</strong></div>
<div class="overview-v2-tooltip-row"><span>Win rate:</span><strong>${escapeHtml(winRate)}%</strong></div>
<div class="overview-v2-tooltip-row"><span>Dominant session:</span><strong>${escapeHtml(session)}</strong></div>`,
        mouse.clientX,
        mouse.clientY,
      );
    };
    bar.addEventListener("mouseenter", onMove);
    bar.addEventListener("mousemove", onMove);
    bar.addEventListener("mouseleave", () => hideTooltip());
  });

  bands.forEach((band) => {
    const key = band.dataset.timeSessionKey ?? "";
    const onMove = (event: Event) => {
      const mouse = event as MouseEvent;
      const trades = band.dataset.trades ?? "0";
      const net = band.dataset.net ?? "0";
      const winRate = band.dataset.winRate ?? "0";
      const avgVol = band.dataset.avgVol ?? "0";
      const avgHold = band.dataset.avgHold ?? "0";
      const sessionLabel = band.dataset.sessionLabel ?? key;
      showTooltip(
        `<div class="overview-v2-tooltip-head"><strong>${escapeHtml(sessionLabel)}</strong></div>
<div class="overview-v2-tooltip-row"><span>Trades:</span><strong>${escapeHtml(trades)}</strong></div>
<div class="overview-v2-tooltip-row"><span>Win rate:</span><strong>${escapeHtml(winRate)}%</strong></div>
<div class="overview-v2-tooltip-row"><span>Net:</span><strong>${escapeHtml(net)} USD</strong></div>
<div class="overview-v2-tooltip-row"><span>Avg vol:</span><strong>${escapeHtml(avgVol)}</strong></div>
<div class="overview-v2-tooltip-row"><span>Avg hold:</span><strong>${escapeHtml(avgHold)} h</strong></div>`,
        mouse.clientX,
        mouse.clientY,
      );
    };
    band.addEventListener("mouseenter", (event) => {
      setLinkedState(key);
      onMove(event);
    });
    band.addEventListener("mousemove", onMove);
    band.addEventListener("mouseleave", () => {
      hideTooltip();
      previewSessionSelection(timeSessionPinnedKey ?? scorePinnedKey);
    });
    band.addEventListener("click", () => {
      commitSessionSelection(timeSessionPinnedKey === key ? null : key);
    });
    band.addEventListener("keydown", (event) => {
      const keyName = event.key;
      if (keyName !== "Enter" && keyName !== " ") return;
      event.preventDefault();
      commitSessionSelection(timeSessionPinnedKey === key ? null : key);
    });
  });

  scoreRows.forEach((row) => {
    const key = row.dataset.timeSessionKey ?? "";
    if (!key) return;
    row.addEventListener("mouseenter", () => previewSessionSelection(key));
    row.addEventListener("mouseleave", () => previewSessionSelection(timeSessionPinnedKey ?? scorePinnedKey));
    row.addEventListener("click", () => commitSessionSelection(key));
    row.addEventListener("keydown", (event) => {
      const keyName = event.key;
      if (keyName !== "Enter" && keyName !== " ") return;
      event.preventDefault();
      commitSessionSelection(key);
    });
  });

  scoreHits.forEach((hit) => {
    const key = hit.dataset.timeSessionKey ?? "";
    if (!key) return;
    hit.addEventListener("mouseenter", () => previewSessionSelection(key));
    hit.addEventListener("mouseleave", () => previewSessionSelection(timeSessionPinnedKey ?? scorePinnedKey));
    hit.addEventListener("click", () => commitSessionSelection(key));
  });

  const initialKey = timeSessionPinnedKey ?? scorePinnedKey;
  setScoreSelectedState(initialKey);
  updateScorePanel(initialKey);
  setLinkedState(initialKey);
};

const hasStatementDocument = (docId: string) => statementDocs.some((doc) => doc.id === docId);
const getActiveDocument = () => statementDocs.find((doc) => doc.id === activeDocId) || null;
const getActivePositions = () => getActiveDocument()?.positions || [];
const getActiveMarkets = () => Array.from(new Set(getActivePositions().map((item) => item.symbol))).sort();

/**
 * Tworzy dokument z losowymi pozycjami i ustawia go jako aktywny (używa wybranej platformy z formularza).
 */
const importSampleTrades = (count = SAMPLE_TRADES_COUNT) => {
  const platformSelectNode = document.querySelector<HTMLInputElement>("#platform-select");
  const platform = (platformSelectNode?.value || "mt4") as Platform;
  const safeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : SAMPLE_TRADES_COUNT;
  const positions = generateSamplePositions(safeCount);
  const doc: StatementDocument = {
    id: `sample_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
    name: "Sample traders (synthetic)",
    platform,
    uploadedAt: new Date(),
    positions,
    statementCapitalUsd: sampleStatementCapitalUsdForCount(safeCount),
  };
  statementDocs.push(doc);
  savePersistedStatementDocs(statementDocs);
  activeDocId = doc.id;
  pushStatementToHistory(doc);
  const expResult = grantProfileExpForStatementImport(100);
  myTradesExpAnimateFromPct = profileExpPct(expResult.beforeExp);
  myTradesExpAnimateToPct = profileExpPct(expResult.afterExp);
  if (expResult.leveledUp) levelUpGlowUntil = Date.now() + 1800;
  triggerPositionsRevealAnimation();
  currentFilters.markets = new Set(getActiveMarkets());
  draftFilters = cloneFilters(currentFilters);
  filtersPanelOpen = false;
  persistGoalEvaluationAfterImport(() => getActivePositions(), loadOverviewBreakEvenUsd());
  render();
};

const renderDocumentsList = () => {
  if (!statementDocs.length) return `<p class="muted">No statements uploaded in this session.</p>`;
  return statementDocs
    .map((doc) => {
      const isActive = doc.id === activeDocId ? "active" : "";
      return `<button class="doc-item ${isActive}" data-doc-id="${doc.id}" type="button">
        <strong>${doc.name}</strong>
        <span>${doc.platform.toUpperCase()} • ${doc.positions.length} positions</span>
      </button>`;
    })
    .join("");
};

const renderStatementSwitcher = () => {
  const activeDoc = getActiveDocument();
  const label = activeDoc ? activeDoc.name : `Statements (${statementDocs.length})`;
  return `<div id="statement-switcher" class="statement-switcher">
    <button id="statement-switcher-toggle" type="button" class="statement-switcher-toggle" aria-label="Select uploaded statement">
      <span class="switcher-label">${label}</span>
      <span class="switcher-caret">⌄</span>
    </button>
    <div class="statement-switcher-panel">
      ${renderDocumentsList()}
    </div>
  </div>`;
};

const renderFilterSummary = () => {
  const range =
    currentFilters.dateFrom || currentFilters.dateTo
      ? `${currentFilters.dateFrom || "Any"} -> ${currentFilters.dateTo || "Any"}`
      : "Any date";
  return `${range} • Days ${currentFilters.days.size}/7 • Markets ${currentFilters.markets.size}`;
};

const renderDayFilters = (source: Filters) =>
  WEEK_DAYS.map(
    (day) => `<label class="chip"><input type="checkbox" data-day="${day}" ${source.days.has(day) ? "checked" : ""} />${day}</label>`,
  ).join("");

const renderMarketFilters = (source: Filters) => {
  const markets = getActiveMarkets();
  if (!markets.length) return `<p class="muted">Markets will appear after importing a statement.</p>`;
  return markets
    .map(
      (market) =>
        `<label class="chip"><input type="checkbox" data-market="${market}" ${source.markets.has(market) ? "checked" : ""} />${market}</label>`,
    )
    .join("");
};

/**
 * Buduje jednowierszowy payload pozycji dla skryptu/indikatora TradingView.
 * Format jest zgodny z kopiowaniem z kolumny „TV” w tabeli pozycji.
 */
const buildTradingViewTaskLine = (row: PositionRecord) => {
  const openMs = row.openTime.getTime();
  const closeMs = (row.closeTime ?? row.openTime).getTime();
  const openPrice = row.openPrice ?? 0;
  const closePrice = row.closePrice ?? row.openPrice ?? 0;
  const stopLoss = row.stopLossPrice != null && row.stopLossPrice > 0 ? row.stopLossPrice : "-";
  return [
    row.ticket,
    row.symbol,
    row.side.toUpperCase(),
    String(openMs),
    String(closeMs),
    String(openPrice),
    String(closePrice),
    String(stopLoss),
    String(openPrice),
    String(closePrice),
    row.profit.toFixed(2),
    row.volume.toFixed(2),
    Math.abs(row.profit).toFixed(2),
  ].join("|");
};

const showTradingViewCopiedToast = () => {
  const existing = document.querySelector<HTMLElement>(".positions-tv-toast");
  if (existing) existing.remove();
  const toast = document.createElement("div");
  toast.className = "positions-tv-toast";
  toast.textContent = "Position line copied";
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("positions-tv-toast--visible"));
  setTimeout(() => {
    toast.classList.remove("positions-tv-toast--visible");
    setTimeout(() => toast.remove(), 260);
  }, 1200);
};

/**
 * Kopiuje payload TradingView do schowka (Clipboard API + fallback dla starszych środowisk).
 */
const copyTradingViewTaskLine = async (line: string) => {
  try {
    await navigator.clipboard.writeText(line);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = line;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(ta);
    return copied;
  }
};

const renderPositionsTable = () => {
  let rows = getFilteredPositions();
  if (isMarketsRoute() && marketsPieSelection.size > 0) {
    rows = rows.filter((r) => marketsPieSelection.has(r.symbol));
  }
  const beUsd = loadOverviewBreakEvenUsd();
  if (!rows.length) {
    const msg =
      isMarketsRoute() && marketsPieSelection.size > 0
        ? "No positions for selected markets."
        : "No positions match the current filters.";
    return `<p class="muted">${msg}</p>`;
  }
  const sortedRows = [...rows].sort((a, b) => {
    const key = positionsSortState.key;
    const aClose = a.closeTime?.getTime() ?? Number.POSITIVE_INFINITY;
    const bClose = b.closeTime?.getTime() ?? Number.POSITIVE_INFINITY;
    let cmp = 0;
    if (key === "index") cmp = a.index - b.index;
    else if (key === "ticket") cmp = a.ticket.localeCompare(b.ticket);
    else if (key === "market") cmp = a.symbol.localeCompare(b.symbol);
    else if (key === "side") cmp = a.side.localeCompare(b.side);
    else if (key === "volume") cmp = a.volume - b.volume;
    else if (key === "open") cmp = a.openTime.getTime() - b.openTime.getTime();
    else if (key === "close") cmp = aClose - bClose;
    else if (key === "pnl") cmp = a.profit - b.profit;
    if (cmp === 0) cmp = a.openTime.getTime() - b.openTime.getTime();
    return positionsSortState.direction === "asc" ? cmp : -cmp;
  });
  const renderSortHeader = (label: string, key: PositionsSortKey) => {
    const isActive = positionsSortState.key === key;
    const arrow = isActive ? (positionsSortState.direction === "asc" ? "↑" : "↓") : "↕";
    return `<th><button type="button" class="positions-sort-btn${isActive ? " positions-sort-btn--active" : ""}" data-positions-sort-key="${key}">${label}<span>${arrow}</span></button></th>`;
  };
  const body = sortedRows
    .slice(0, 500)
    .map((row) => {
      const pnlClass =
        classifyNet(row.profit, beUsd) === "be"
          ? "breakeven"
          : row.profit >= 0
            ? "profit"
            : "loss";
      return `<tr>
        <td>${row.index}</td>
        <td>${row.ticket}</td>
        <td>${row.symbol}</td>
        <td>${row.side.toUpperCase()}</td>
        <td>${row.volume.toFixed(2)}</td>
        <td>${formatDateTimeCell(row.openTime)}</td>
        <td>${row.closeTime ? formatDateTimeCell(row.closeTime) : "-"}</td>
        <td><span class="pnl-pill ${pnlClass}">${row.profit.toFixed(2)} USD</span></td>
        <td class="positions-tv-cell">
          <button type="button" class="positions-tv-btn" data-copy-tv-line="${encodeURIComponent(buildTradingViewTaskLine(row))}" aria-label="Copy position format to TradingView">
            <span class="positions-tv-label" aria-hidden="true">TV</span>
          </button>
        </td>
      </tr>`;
    })
    .join("");
  return `<table class="positions-table">
    <thead><tr>${renderSortHeader("#", "index")}${renderSortHeader("Ticket", "ticket")}${renderSortHeader("Market", "market")}${renderSortHeader("Side", "side")}${renderSortHeader("Volume", "volume")}${renderSortHeader("Open", "open")}${renderSortHeader("Close", "close")}${renderSortHeader("PnL", "pnl")}<th class="positions-tv-head">TV</th></tr></thead>
    <tbody>${body}</tbody>
  </table>`;
};

const getFilteredPositions = () => {
  let rows = getActivePositions();
  if (!rows.length) return [];

  if (currentFilters.indexFrom !== null) rows = rows.filter((r) => r.index >= currentFilters.indexFrom!);
  if (currentFilters.indexTo !== null) rows = rows.filter((r) => r.index <= currentFilters.indexTo!);

  if (currentFilters.dateFrom) {
    const from = new Date(`${currentFilters.dateFrom}T00:00:00`);
    rows = rows.filter((r) => r.openTime >= from);
  }
  if (currentFilters.dateTo) {
    const to = new Date(`${currentFilters.dateTo}T23:59:59`);
    rows = rows.filter((r) => r.openTime <= to);
  }
  if (currentFilters.hourFrom !== null) rows = rows.filter((r) => r.openTime.getHours() >= currentFilters.hourFrom!);
  if (currentFilters.hourTo !== null) rows = rows.filter((r) => r.openTime.getHours() <= currentFilters.hourTo!);

  rows = rows.filter((r) => currentFilters.days.has(dayName(r.openTime)));
  if (currentFilters.markets.size) rows = rows.filter((r) => currentFilters.markets.has(r.symbol));

  return rows;
};

/** Pasek filtrów wspólny dla My Trades i Overview (te same pozycje po Apply). */
const renderFiltersPanelSection = (): string => {
  const journalKpiStrip = renderJournalKpiFilterStripHtml(getActivePositions, loadOverviewBreakEvenUsd());
  return `
      <section class="filter-strip glass filter-strip--bar">
        <div class="filter-strip-inner">
          <div class="filter-strip-brand">
            <span class="filter-strip-brand-label">Custom Dashboard</span>
          </div>
          <div class="filter-strip-toolbar">
            ${renderStatementSwitcher()}
            <span class="filter-strip-summary-inline" aria-live="polite">${renderFilterSummary()}</span>
            ${journalKpiStrip}
            <button id="filters-panel-toggle" type="button" class="filter-strip-filters-btn" title="Date &amp; Position Filters">
              Filters
            </button>
          </div>
        </div>
        <div id="filters-panel" class="filters-panel${filtersPanelOpen ? " open" : ""}">
          <div class="filters-grid">
            <label>Positions from<input id="index-from" type="number" min="1" value="${draftFilters.indexFrom ?? ""}" /></label>
            <label>Positions to<input id="index-to" type="number" min="1" value="${draftFilters.indexTo ?? ""}" /></label>
            <label>Date from<input id="date-from" type="date" value="${draftFilters.dateFrom}" /></label>
            <label>Date to<input id="date-to" type="date" value="${draftFilters.dateTo}" /></label>
            <label>Hour from<input id="hour-from" type="number" min="0" max="23" value="${draftFilters.hourFrom ?? ""}" /></label>
            <label>Hour to<input id="hour-to" type="number" min="0" max="23" value="${draftFilters.hourTo ?? ""}" /></label>
          </div>
          <div class="chip-row" id="day-filters">${renderDayFilters(draftFilters)}</div>
          <div class="chip-row" id="market-filters">${renderMarketFilters(draftFilters)}</div>
          <div class="filters-panel-actions">
            <button type="button" id="filters-cancel" class="filters-cancel-btn">Cancel</button>
            <button type="button" id="filters-apply" class="btn-primary filters-apply-btn">Apply</button>
          </div>
        </div>
      </section>`;
};

function renderDashboardMainContent(): string {
  if (isPsychologyRoute()) return renderPsychologyView();
  if (isTimeRoute()) return renderTimeView();
  if (isMaxProfitSimulatorRoute()) return renderMaxProfitSimulatorView();
  if (isTradingViewRoute()) return renderTradingViewHubView();
  if (isOverviewLegacyRoute()) return renderOverviewView();
  if (isOverviewRoute()) return renderOverviewV2View();
  if (isMarketsRoute()) return renderMarketsView();
  if (isCalendarRoute()) return renderCalendarView();
  if (isJournalRoute()) return renderJournalView();
  return renderTradesView();
}

function renderMaxProfitSimulatorView(): string {
  const rows = getFilteredPositions().filter(
    (row) => row.closeTime && row.openPrice && row.closePrice && Number.isFinite(row.profit),
  );
  const markets = [...new Set(rows.map((row) => row.symbol))].sort((a, b) => a.localeCompare(b));
  if (maxProfitSimulatorMarket !== "ALL" && !markets.includes(maxProfitSimulatorMarket)) {
    maxProfitSimulatorMarket = "ALL";
  }
  const selectedMarketRows =
    maxProfitSimulatorMarket === "ALL" ? rows : rows.filter((row) => row.symbol === maxProfitSimulatorMarket);
  const modeled = selectedMarketRows
    .map((row) => {
      const bars = (maxProfitCandlesByMarket.get(row.symbol) ?? []).filter((bar) => {
        const t = bar.time.getTime();
        return t >= row.openTime.getTime() && t <= (row.closeTime?.getTime() ?? row.openTime.getTime());
      });
      const openPrice = row.openPrice!;
      const closePrice = row.closePrice!;
      const realizedMoveAbs = Math.abs(closePrice - openPrice);
      if (!bars.length || realizedMoveAbs <= 1e-9) {
        return {
          row,
          bookedProfit: row.profit,
          potentialProfit: null as number | null,
          capturePct: null as number | null,
          barsUsed: bars.length,
        };
      }
      const maxFavorablePrice =
        row.side === "buy"
          ? Math.max(...bars.map((bar) => bar.high))
          : Math.min(...bars.map((bar) => bar.low));
      const favorableMove =
        row.side === "buy"
          ? Math.max(0, maxFavorablePrice - openPrice)
          : Math.max(0, openPrice - maxFavorablePrice);
      const moneyPerPriceUnit = Math.abs(row.profit) / realizedMoveAbs;
      const potentialProfit = favorableMove * moneyPerPriceUnit;
      const capturePct = potentialProfit > 0 ? (row.profit / potentialProfit) * 100 : null;
      return {
        row,
        bookedProfit: row.profit,
        potentialProfit,
        capturePct,
        barsUsed: bars.length,
      };
    })
    .sort((a, b) => (a.row.closeTime?.getTime() ?? 0) - (b.row.closeTime?.getTime() ?? 0));

  const modeledWithCoverage = modeled.filter((item) => item.potentialProfit !== null);
  const totalBooked = modeled.reduce((sum, item) => sum + item.bookedProfit, 0);
  const totalPotential = modeledWithCoverage.reduce((sum, item) => sum + (item.potentialProfit ?? 0), 0);
  const avgCapture =
    modeledWithCoverage.length > 0
      ? modeledWithCoverage.reduce((sum, item) => sum + (item.capturePct ?? 0), 0) /
        Math.max(1, modeledWithCoverage.filter((i) => i.capturePct !== null).length)
      : 0;

  const chartRows = modeledWithCoverage.slice(-60);
  const L = 78;
  const R = 1542;
  const chartTop = 30;
  const chartBottom = 286;
  const chartHeight = chartBottom - chartTop;
  const chartWidth = R - L;
  const maxY = Math.max(0, ...chartRows.map((item) => Math.max(item.bookedProfit, item.potentialProfit ?? 0)));
  const minY = Math.min(0, ...chartRows.map((item) => Math.min(item.bookedProfit, item.potentialProfit ?? 0)));
  const span = Math.max(1e-6, maxY - minY);
  const yFor = (value: number) => chartTop + ((maxY - value) / span) * chartHeight;
  const xForIndex = (idx: number) =>
    L + (chartRows.length <= 1 ? chartWidth / 2 : (idx / (chartRows.length - 1)) * chartWidth);
  const zeroY = yFor(0);

  const potentialPoints = chartRows
    .map((item, idx) => `${xForIndex(idx).toFixed(2)},${yFor(item.potentialProfit ?? 0).toFixed(2)}`)
    .join(" ");
  const bookedPoints = chartRows.map((item, idx) => `${xForIndex(idx).toFixed(2)},${yFor(item.bookedProfit).toFixed(2)}`).join(" ");
  const markerStripTop = Math.min(chartBottom + 10, 300);
  const markerY = Math.min(markerStripTop + 8, 309);
  const captureBandClass = (capturePct: number | null) => {
    if (capturePct === null) return "max-profit-point--capture-na";
    if (capturePct >= 75) return "max-profit-point--capture-high";
    if (capturePct >= 35) return "max-profit-point--capture-mid";
    return "max-profit-point--capture-low";
  };
  const captureBandLabel = (capturePct: number | null) => {
    if (capturePct === null) return "No candle coverage";
    if (capturePct >= 75) return "High capture (>=75%)";
    if (capturePct >= 35) return "Medium capture (35-75%)";
    return "Low capture (<35%)";
  };
  const pointHits = chartRows
    .map((item, idx) => {
      const x = xForIndex(idx);
      const y = markerY;
      const markerX = x - 13;
      const ticket = escapeHtml(item.row.ticket);
      const symbol = escapeHtml(item.row.symbol);
      const side = escapeHtml(item.row.side);
      const openTimeIso = item.row.openTime.toISOString();
      const closeTimeIso = item.row.closeTime?.toISOString() ?? "";
      const openPrice = item.row.openPrice ?? null;
      const closePrice = item.row.closePrice ?? null;
      const time = item.row.closeTime ? escapeHtml(formatDateTimeText(item.row.closeTime)) : "-";
      const captureText = item.capturePct === null ? "n/a" : `${item.capturePct.toFixed(1)}%`;
      const captureClass = captureBandClass(item.capturePct);
      const captureLabel = captureBandLabel(item.capturePct);
      return `<rect
  x="${markerX.toFixed(2)}"
  y="${y.toFixed(2)}"
  width="26"
  height="7"
  rx="4"
  ry="4"
  class="max-profit-hit max-profit-point ${captureClass}"
  data-chart-x="${x.toFixed(2)}"
  data-ticket="${ticket}"
  data-symbol="${symbol}"
  data-side="${side}"
  data-open-time="${escapeHtml(openTimeIso)}"
  data-close-time="${escapeHtml(closeTimeIso)}"
  data-open-price="${openPrice !== null ? openPrice.toString() : ""}"
  data-close-price="${closePrice !== null ? closePrice.toString() : ""}"
  data-booked-profit="${item.bookedProfit.toString()}"
  data-potential-profit="${(item.potentialProfit ?? 0).toString()}"
  data-capture-pct="${item.capturePct !== null ? item.capturePct.toString() : ""}"
  data-capture-band-label="${escapeHtml(captureLabel)}"
  data-bars-used="${item.barsUsed.toString()}"
  tabindex="0"
  role="button"
  aria-label="Trade #${ticket} ${symbol} ${side.toUpperCase()} booked ${moneySigned(item.bookedProfit)} USD, potential ${moneySigned(item.potentialProfit ?? 0)} USD, capture ${captureText}, ${captureLabel}"
>
  <title>#${ticket} • ${symbol} • booked ${moneySigned(item.bookedProfit)} USD • potential ${moneySigned(item.potentialProfit ?? 0)} USD • capture ${captureText} • ${captureLabel} • close ${time} • candles ${item.barsUsed}</title>
</rect>`;
    })
    .join("");

  const marketOptions = [`<option value="ALL"${maxProfitSimulatorMarket === "ALL" ? " selected" : ""}>All markets</option>`]
    .concat(
      markets.map(
        (market) => `<option value="${escapeHtml(market)}"${maxProfitSimulatorMarket === market ? " selected" : ""}>${escapeHtml(market)}</option>`,
      ),
    )
    .join("");

  const tableRows = [...modeled]
    .sort((a, b) => (b.potentialProfit ?? Number.NEGATIVE_INFINITY) - (a.potentialProfit ?? Number.NEGATIVE_INFINITY))
    .slice(0, 24)
    .map((item) => {
      const capture = item.capturePct === null ? "n/a" : `${item.capturePct.toFixed(1)}%`;
      const potentialText = item.potentialProfit === null ? "n/a" : `${moneySigned(item.potentialProfit)} USD`;
      return `<tr>
  <td>${escapeHtml(item.row.ticket)}</td>
  <td>${escapeHtml(item.row.symbol)}</td>
  <td>${item.row.side.toUpperCase()}</td>
  <td>${moneySigned(item.bookedProfit)} USD</td>
  <td>${potentialText}</td>
  <td>${capture}</td>
</tr>`;
    })
    .join("");

  const selectedMarketCandleCount =
    maxProfitSimulatorMarket !== "ALL"
      ? (maxProfitCandlesByMarket.get(maxProfitSimulatorMarket)?.length ?? 0)
      : 0;
  const noCoverageCount = modeled.length - modeledWithCoverage.length;
  const oldestOpenTime =
    selectedMarketRows.length > 0
      ? selectedMarketRows.reduce((min, row) => (row.openTime.getTime() < min.getTime() ? row.openTime : min), selectedMarketRows[0]!.openTime)
      : null;
  const oldestOpenText = oldestOpenTime ? formatDateTimeText(oldestOpenTime) : "-";
  const avgCaptureText = Number.isFinite(avgCapture) ? `${avgCapture.toFixed(1)}%` : "0.0%";

  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Max Profit Simulator</h2>
          <p>Compares booked trade result with real max favorable move during trade lifetime (from uploaded candles).</p>
        </div>
      </header>
      <div class="overview-page overview-page-v2">
        <article class="overview-stat-card glass">
          <div class="overview-v2-stat-head">
            <span class="overview-stat-title">Simulation scope</span>
          </div>
          <div class="max-profit-toolbar">
            <label class="max-profit-filter-label">Market
              <select id="max-profit-market-select">${marketOptions}</select>
            </label>
          </div>
          <div class="max-profit-upload-row">
            <label class="max-profit-file-label">Candles file (CSV/TXT)
              <input id="max-profit-candles-file" type="file" accept=".csv,.txt" />
            </label>
            <button id="max-profit-candles-import" type="button" class="btn-primary">Import candles for selected market</button>
            <button id="max-profit-candles-clear" type="button" class="btn-ghost"${maxProfitSimulatorMarket === "ALL" ? " disabled" : ""}>Clear selected market candles</button>
          </div>
          <div class="max-profit-stats-grid" aria-label="Simulation key metrics">
            <article class="max-profit-stat-box">
              <span class="max-profit-stat-label">Trades</span>
              <strong class="max-profit-stat-value">${modeled.length}</strong>
            </article>
            <article class="max-profit-stat-box">
              <span class="max-profit-stat-label">Oldest trade open</span>
              <strong class="max-profit-stat-value">${oldestOpenText}</strong>
            </article>
            <article class="max-profit-stat-box">
              <span class="max-profit-stat-label">Booked</span>
              <strong class="max-profit-stat-value">${moneySigned(totalBooked)} USD</strong>
            </article>
            <article class="max-profit-stat-box">
              <span class="max-profit-stat-label">Potential</span>
              <strong class="max-profit-stat-value">${moneySigned(totalPotential)} USD</strong>
            </article>
            <article class="max-profit-stat-box">
              <span class="max-profit-stat-label">Avg capture</span>
              <strong class="max-profit-stat-value">${avgCaptureText}</strong>
            </article>
          </div>
          <p id="max-profit-candles-feedback" class="muted max-profit-note">
            ${
              maxProfitSimulatorMarket === "ALL"
                ? "Select one market to import candle history and compute real MFE-based potential."
                : selectedMarketCandleCount > 0
                  ? `Loaded candles for ${escapeHtml(maxProfitSimulatorMarket)}: ${selectedMarketCandleCount}`
                  : `No candles loaded for ${escapeHtml(maxProfitSimulatorMarket)}`
            }
          </p>
          <p class="muted max-profit-note">
            Real logic: for each trade we scan candles between open and close, take max favorable high/low, convert that move to potential USD, and calculate capture. ${noCoverageCount > 0 ? `${noCoverageCount} trades have no candle coverage.` : ""}
          </p>
          ${
            chartRows.length
              ? `<div class="max-profit-chart-wrap overview-v2-chart-wrap overview-v2-chart-wrap--neutral">
            <svg class="overview-equity-svg" viewBox="0 0 1600 320" width="100%" height="320" preserveAspectRatio="none" aria-hidden="true">
              <line x1="${L}" y1="${zeroY}" x2="${R}" y2="${zeroY}" class="overview-v2-axis-line" />
              <line x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-axis-line" />
              <line x1="${L}" y1="${chartBottom}" x2="${R}" y2="${chartBottom}" class="overview-v2-axis-line" />
              <line x1="${L}" y1="${markerStripTop}" x2="${R}" y2="${markerStripTop}" class="overview-v2-grid-line" />
              <polyline class="max-profit-line max-profit-line--potential" points="${potentialPoints}" />
              <polyline class="max-profit-line max-profit-line--booked" points="${bookedPoints}" />
              <line id="max-profit-crosshair" x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-crosshair" hidden />
              ${pointHits}
            </svg>
            <div id="max-profit-tooltip" class="overview-v2-tooltip" hidden></div>
          </div>`
              : `<div class="overview-empty glass"><p>No trades with required price data for simulation in this scope.</p></div>`
          }
          <div class="overview-v2-legend" role="note" aria-label="Max profit simulator legend">
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--win" aria-hidden="true"></i>Potential max profit</span>
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--loss" aria-hidden="true"></i>Booked final profit</span>
          </div>
          <p class="muted max-profit-note">Capture marker colors: green >=75%, blue 35-75%, red &lt;35%.</p>
        </article>
        <article class="overview-stat-card glass">
          <div class="upload-card-header">
            <h3>Top opportunities by real intratrade move</h3>
          </div>
          <div class="positions-table-wrapper">
            <table class="positions-table">
              <thead>
                <tr><th>Ticket</th><th>Market</th><th>Side</th><th>Booked</th><th>Potential</th><th>Capture</th></tr>
              </thead>
              <tbody>${tableRows || `<tr><td colspan="6">No rows for current market filter.</td></tr>`}</tbody>
            </table>
          </div>
        </article>
      </div>`;
}

function renderTradingViewHubView(): string {
  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>TradingView</h2>
          <p>Quick guide: move position data from TRADESIS into TradingView visualization.</p>
        </div>
      </header>
      <div class="overview-page">
        <section class="tradingview-guide-grid">
          <article class="overview-stat-card glass calendar-card tradingview-guide-card">
            <div class="tradingview-hub-title">
              <span class="tradingview-hub-logo" aria-hidden="true">1</span>
              <h3>How to use our indicator</h3>
            </div>
            <p class="tradingview-hub-note">
              In TradingView, add the TRADESIS indicator and open its settings. The indicator reads single position lines
              copied from the "My Trades" table.
            </p>
          </article>

          <article class="overview-stat-card glass calendar-card tradingview-guide-card">
            <div class="tradingview-hub-title">
              <span class="tradingview-hub-logo" aria-hidden="true">2</span>
              <h3>How to paste position data</h3>
            </div>
            <p class="tradingview-hub-note">
              In the positions table, click the <strong>TV</strong> button on the selected trade. Then paste the copied line
              into the indicator input field in TradingView and confirm to draw the position on the chart.
            </p>
          </article>

          <article class="overview-stat-card glass calendar-card tradingview-guide-card">
            <div class="tradingview-hub-title">
              <span class="tradingview-hub-logo" aria-hidden="true">3</span>
              <h3>Visualization and next positions</h3>
            </div>
            <p class="tradingview-hub-note">
              Repeat the same step for next trades. Each new data line updates the visualization and lets you compare
              entry/exit and position result directly on the chart.
            </p>
          </article>
        </section>
        <div class="tradingview-hub-actions">
          <a class="btn-primary tradingview-hub-open-btn" href="https://www.tradingview.com/chart/" target="_blank" rel="noopener noreferrer">Open TradingView in a new tab</a>
        </div>
      </div>`;
}

function renderTimeView(): string {
  const rows = getFilteredPositions();
  if (!rows.length) {
    return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Time</h2>
          <p>Session visualization requires positions from the current filters.</p>
        </div>
      </header>
      <div class="overview-page">
        <div class="overview-empty glass">
          <p>No positions for current filters or document.</p>
          <p class="muted">Go to <strong>My Trades</strong>, import a statement, or load a sample.</p>
        </div>
      </div>`;
  }

  type TimeSessionRange = { key: string; label: string; startMinute: number; endMinute: number; toneClass: string };
  type TimeRangeSegment = { startMinute: number; endMinute: number };
  const MINUTES_PER_DAY = 24 * 60;
  const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth();
  const currentDay = today.getDate();
  const formatMinuteLabel = (minuteOfDay: number) => {
    const normalized = ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(currentYear, currentMonth, currentDay, 0, normalized));
  };
  const formatMinuteRange = (session: TimeSessionRange) =>
    `${formatMinuteLabel(session.startMinute)}-${formatMinuteLabel(session.endMinute)}`;
  const minuteInRange = (minute: number, startMinute: number, endMinute: number) =>
    startMinute < endMinute
      ? minute >= startMinute && minute < endMinute
      : minute >= startMinute || minute < endMinute;
  const splitMinuteRange = (startMinute: number, endMinute: number): TimeRangeSegment[] =>
    startMinute < endMinute
      ? [{ startMinute, endMinute }]
      : [
          { startMinute, endMinute: MINUTES_PER_DAY },
          { startMinute: 0, endMinute },
        ];
  const intersectMinuteRanges = (a: TimeSessionRange, b: TimeSessionRange): TimeRangeSegment[] =>
    splitMinuteRange(a.startMinute, a.endMinute)
      .flatMap((left) =>
        splitMinuteRange(b.startMinute, b.endMinute).map((right) => ({
          startMinute: Math.max(left.startMinute, right.startMinute),
          endMinute: Math.min(left.endMinute, right.endMinute),
        })),
      )
      .filter((segment) => segment.endMinute > segment.startMinute);

  /**
   * Przelicza godzinę lokalną giełdy na lokalny zegar przeglądarki użytkownika.
   * Dzięki temu trader z innej strefy widzi London/NY/Tokyo w swoim czasie, nie w czasie autora aplikacji.
   */
  const zonedWallTimeToLocalMinute = (timeZone: string, hour: number, minute: number) => {
    const targetWallTimeUtc = Date.UTC(currentYear, currentMonth, currentDay, hour, minute);
    const probeDate = new Date(targetWallTimeUtc);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(probeDate);
    const partValue = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const zonedProbeAsUtc = Date.UTC(
      partValue("year"),
      partValue("month") - 1,
      partValue("day"),
      partValue("hour") % 24,
      partValue("minute"),
    );
    const zoneOffsetMs = zonedProbeAsUtc - targetWallTimeUtc;
    const actualInstant = new Date(targetWallTimeUtc - zoneOffsetMs);
    return actualInstant.getHours() * 60 + actualInstant.getMinutes();
  };
  const exchangeSession = (
    key: string,
    label: string,
    timeZone: string,
    startHour: number,
    startMinute: number,
    endHour: number,
    endMinute: number,
    toneClass: string,
  ): TimeSessionRange => {
    const start = zonedWallTimeToLocalMinute(timeZone, startHour, startMinute);
    const duration = endHour * 60 + endMinute - (startHour * 60 + startMinute);
    const end = (start + duration + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    return { key, label, startMinute: start, endMinute: end, toneClass };
  };
  const tokyoSession = exchangeSession("tokyo", "Tokyo", "Asia/Tokyo", 9, 0, 15, 30, "time-session-band--asia");
  const londonSession = exchangeSession(
    "london",
    "London",
    "Europe/London",
    8,
    0,
    16,
    30,
    "time-session-band--london",
  );
  const newYorkSession = exchangeSession(
    "newyork",
    "New York",
    "America/New_York",
    9,
    30,
    16,
    0,
    "time-session-band--newyork",
  );
  const overlapSegment = intersectMinuteRanges(londonSession, newYorkSession)[0] ?? {
    startMinute: newYorkSession.startMinute,
    endMinute: londonSession.endMinute,
  };
  const overlapSession: TimeSessionRange = {
    key: "overlap",
    label: "Overlap LDN/NY",
    startMinute: overlapSegment.startMinute,
    endMinute: overlapSegment.endMinute,
    toneClass: "time-session-band--overlap",
  };
  const nightSession: TimeSessionRange = {
    key: "postny",
    label: "Night NY -> Tokyo",
    startMinute: newYorkSession.endMinute,
    endMinute: tokyoSession.startMinute,
    toneClass: "time-session-band--postny",
  };
  const sessions: TimeSessionRange[] = [tokyoSession, londonSession, overlapSession, newYorkSession, nightSession];
  const bandSessions: TimeSessionRange[] = [tokyoSession, londonSession, newYorkSession, nightSession, overlapSession];

  const perHour = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    net: 0,
    trades: 0,
    wins: 0,
  }));
  rows.forEach((row) => {
    const hour = row.openTime.getHours();
    const bucket = perHour[hour];
    bucket.net += row.profit;
    bucket.trades += 1;
    if (row.profit > 0) bucket.wins += 1;
  });

  const timeSessionForMinute = (minute: number) =>
    [overlapSession, tokyoSession, londonSession, newYorkSession, nightSession].find((session) =>
      minuteInRange(minute, session.startMinute, session.endMinute),
    ) ?? { key: "off", label: "Off session" };

  const sessionStats = sessions.map((session) => {
    const rowsInSession = rows.filter((row) => {
      const minute = row.openTime.getHours() * 60 + row.openTime.getMinutes();
      return minuteInRange(minute, session.startMinute, session.endMinute);
    });
    const trades = rowsInSession.length;
    const net = rowsInSession.reduce((sum, row) => sum + row.profit, 0);
    const wins = rowsInSession.filter((row) => row.profit > 0).length;
    const losses = rowsInSession.filter((row) => row.profit < 0).length;
    const breakeven = trades - wins - losses;
    const winRate = trades ? (wins / trades) * 100 : 0;
    const avgVol = trades ? rowsInSession.reduce((sum, row) => sum + row.volume, 0) / trades : 0;
    const avgHoldHours = trades
      ? rowsInSession.reduce((sum, row) => sum + ((row.closeTime ?? row.openTime).getTime() - row.openTime.getTime()), 0) / trades / 3600000
      : 0;
    const avgWin = wins ? rowsInSession.filter((row) => row.profit > 0).reduce((sum, row) => sum + row.profit, 0) / wins : 0;
    const avgLossAbs = losses ? Math.abs(rowsInSession.filter((row) => row.profit < 0).reduce((sum, row) => sum + row.profit, 0)) / losses : 0;
    const avgRr = avgLossAbs > 0 ? avgWin / avgLossAbs : avgWin > 0 ? Number.POSITIVE_INFINITY : 0;
    const avgConcurrent = trades
      ? rowsInSession.reduce((sum, row) => {
          const at = row.openTime.getTime();
          const overlapping = rowsInSession.filter((candidate) => {
            const start = candidate.openTime.getTime();
            const end = (candidate.closeTime ?? candidate.openTime).getTime();
            return start <= at && end >= at;
          }).length;
          return sum + overlapping;
        }, 0) / trades
      : 0;
    const marketCounts = new Map<string, number>();
    rowsInSession.forEach((row) => {
      marketCounts.set(row.symbol, (marketCounts.get(row.symbol) ?? 0) + 1);
    });
    const topMarketsMix = trades
      ? [...marketCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([symbol, count]) => `${symbol} ${((count / trades) * 100).toFixed(0)}%`)
          .join(" · ")
      : "No data";
    return {
      session,
      trades,
      net,
      winRate,
      avgVol,
      avgHoldHours,
      avgRr,
      avgConcurrent,
      topMarketsMix,
      wins,
      losses,
      breakeven,
    };
  });

  const sessionScoreCtx = {
    maxTrades: Math.max(1, ...sessionStats.map((item) => item.trades)),
    maxAbsNet: Math.max(1, ...sessionStats.map((item) => Math.abs(item.net))),
  };
  const sessionScoreItems = sessionStats.map((item) => ({
    ...item,
    score: daySuccessScore(
      {
        trades: item.trades,
        net: item.net,
        wins: item.wins,
        losses: item.losses,
        breakeven: item.breakeven,
      },
      sessionScoreCtx,
    ),
  }));
  const SESSION_RISK_SCORE_THRESHOLD = 49;
  const sessionScoreByKey = new Map(sessionScoreItems.map((item) => [item.session.key, item.score]));
  const bestSessionByScore = sessionScoreItems.reduce((best, current) => (current.score > best.score ? current : best), sessionScoreItems[0]);

  const minNet = Math.min(0, ...perHour.map((h) => h.net));
  const maxNet = Math.max(0, ...perHour.map((h) => h.net));
  const span = Math.max(1e-6, maxNet - minNet);
  const L = 78;
  const R = 1542;
  const chartTop = 34;
  const chartBottom = 288;
  const chartHeight = chartBottom - chartTop;
  const chartWidth = R - L;
  const hourSlot = chartWidth / 24;
  const barWidth = Math.max(9, hourSlot * 0.62);
  const barOffset = (hourSlot - barWidth) / 2;
  const yForValue = (value: number) => chartTop + ((maxNet - value) / span) * chartHeight;
  const zeroY = yForValue(0);

  const sessionBands = bandSessions
    .map((session) => {
      const stats = sessionStats.find((item) => item.session.key === session.key);
      const trades = stats?.trades ?? 0;
      const net = stats?.net ?? 0;
      const winRate = stats?.winRate ?? 0;
      const avgVol = stats?.avgVol ?? 0;
      const avgHoldHours = stats?.avgHoldHours ?? 0;
      const segments = splitMinuteRange(session.startMinute, session.endMinute);
      return segments
        .map((segment, index) => {
          const x = L + (segment.startMinute / MINUTES_PER_DAY) * chartWidth;
          const width = ((segment.endMinute - segment.startMinute) / MINUTES_PER_DAY) * chartWidth;
          const labelX = x + width / 2;
          const label = index === 0 ? `<text x="${labelX}" y="${chartTop + 14}" text-anchor="middle" class="time-session-label">${escapeHtml(session.label)}</text>` : "";
          return `<rect x="${x}" y="${chartTop}" width="${width}" height="${chartHeight}" class="time-session-band ${session.toneClass}" data-time-session-band="1" data-time-session-key="${session.key}" data-session-label="${escapeHtml(session.label)}" data-trades="${trades}" data-net="${moneySigned(net)}" data-win-rate="${winRate.toFixed(1)}" data-avg-vol="${avgVol.toFixed(2)}" data-avg-hold="${avgHoldHours.toFixed(2)}" tabindex="0" role="button" aria-label="Session ${escapeHtml(session.label)} - click to pin highlight" />
${label}`;
        })
        .join("");
    })
    .join("");

  const hourBars = perHour
    .map((entry) => {
      const valueY = yForValue(entry.net);
      const y = Math.min(valueY, zeroY);
      const height = Math.max(2, Math.abs(valueY - zeroY));
      const x = L + entry.hour * hourSlot + barOffset;
      const toneClass =
        entry.trades === 0
          ? "time-hour-bar--empty"
          : entry.net > 0
            ? "time-hour-bar--pos"
            : entry.net < 0
              ? "time-hour-bar--neg"
              : "time-hour-bar--flat";
      const winRate = entry.trades ? (entry.wins / entry.trades) * 100 : 0;
      const hourLabel = formatMinuteLabel(entry.hour * 60);
      const session = timeSessionForMinute(entry.hour * 60 + 30);
      return `<rect x="${x}" y="${y}" width="${barWidth}" height="${height}" rx="4" ry="4" class="time-hour-bar ${toneClass}" data-hour-label="${hourLabel}" data-net="${moneySigned(entry.net)}" data-trades="${entry.trades}" data-win-rate="${winRate.toFixed(1)}" data-session-label="${escapeHtml(session.label)}" data-time-session-key="${session.key}">
  <title>${hourLabel} • net ${moneySigned(entry.net)} USD • trades ${entry.trades} • WR ${percentStr(winRate)}</title>
</rect>`;
    })
    .join("");

  const hourTicks = Array.from({ length: 13 }, (_, i) => i * 2)
    .map((hour) => {
      const x = L + (hour / 24) * chartWidth;
      return `<text x="${x}" y="${chartBottom + 18}" text-anchor="middle" class="time-hour-tick">${formatMinuteLabel(hour * 60)}</text>`;
    })
    .join("");

  const sessionCards = sessionStats
    .map(({ session, trades, net, winRate }) => {
      const sessionScore = sessionScoreByKey.get(session.key) ?? 0;
      const riskClass = sessionScore < SESSION_RISK_SCORE_THRESHOLD ? " time-session-card--risk" : "";
      return `<article class="overview-stat-card glass time-session-card${riskClass}" data-time-session-key="${session.key}" data-session-score="${sessionScore.toFixed(1)}">
        <div class="time-session-card-head">
          <span class="pill">${escapeHtml(session.label)}</span>
          <span class="time-session-hours">${formatMinuteRange(session)}</span>
        </div>
        <div class="time-session-card-kpis">
          <div><span>Trades</span><strong>${trades}</strong></div>
          <div><span>Win rate</span><strong>${percentStr(winRate)}</strong></div>
          <div><span>Net</span><strong class="${net >= 0 ? "overview-v2-val-pos" : "overview-v2-val-neg"}">${moneySigned(net)} USD</strong></div>
        </div>
      </article>`;
    })
    .join("");

  const renderSessionMetricRows = (selector: (item: (typeof sessionStats)[number]) => string) =>
    sessionStats
      .map(
        (item) =>
          `<div data-time-session-key="${item.session.key}"><span>${escapeHtml(item.session.label)}</span><strong>${selector(item)}</strong></div>`,
      )
      .join("");
  const sessionMetricCards = `
    <article class="overview-stat-card glass time-metric-card">
      <div class="overview-v2-stat-head"><span class="overview-stat-title">Average volume</span></div>
      <div class="time-metric-rows">${renderSessionMetricRows((item) => item.avgVol.toFixed(2))}</div>
    </article>
    <article class="overview-stat-card glass time-metric-card">
      <div class="overview-v2-stat-head"><span class="overview-stat-title">Avg position duration</span></div>
      <div class="time-metric-rows">${renderSessionMetricRows((item) => `${item.avgHoldHours.toFixed(2)} h`)}</div>
    </article>
    <article class="overview-stat-card glass time-metric-card">
      <div class="overview-v2-stat-head"><span class="overview-stat-title">Average R:R</span></div>
      <div class="time-metric-rows">${renderSessionMetricRows((item) => (Number.isFinite(item.avgRr) ? item.avgRr.toFixed(2) : "INF"))}</div>
    </article>
    <article class="overview-stat-card glass time-metric-card">
      <div class="overview-v2-stat-head"><span class="overview-stat-title">Avg concurrent positions</span></div>
      <div class="time-metric-rows">${renderSessionMetricRows((item) => item.avgConcurrent.toFixed(2))}</div>
    </article>`;
  const sessionMarketMixCards = sessionStats
    .map(
      (item) => `<article class="overview-stat-card glass time-marketmix-card" data-time-session-key="${item.session.key}">
        <div class="time-session-card-head">
          <span class="pill">${escapeHtml(item.session.label)}</span>
          <span class="time-session-hours">${formatMinuteRange(item.session)}</span>
        </div>
        <div class="time-marketmix-content">
          <span class="time-marketmix-label">Market mix (TOP3)</span>
          <strong>${escapeHtml(item.topMarketsMix)}</strong>
        </div>
      </article>`,
    )
    .join("");

  const sessionScoreInfo: OverviewInfoSpec = {
    formula: "score = daySuccessScore(trades, net, WR, BE), range 0-100",
    comment: "Higher score means a more stable and efficient session.",
  };
  const sessionRadarCenter = 180;
  const sessionRadarRadius = 112;
  const sessionRadarLevels = 5;
  const sessionAxisPoint = (axisIndex: number, ratio: number) => {
    const angle = (Math.PI * 2 * axisIndex) / Math.max(1, sessionScoreItems.length) - Math.PI / 2;
    return {
      x: sessionRadarCenter + Math.cos(angle) * sessionRadarRadius * ratio,
      y: sessionRadarCenter + Math.sin(angle) * sessionRadarRadius * ratio,
    };
  };
  const sessionRadarGrid = Array.from({ length: sessionRadarLevels }, (_, idx) => {
    const levelRatio = (idx + 1) / sessionRadarLevels;
    const polygon = sessionScoreItems
      .map((_, axisIndex) => {
        const p = sessionAxisPoint(axisIndex, levelRatio);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(" ");
    return `<polygon class="time-session-score-grid-level" points="${polygon}" />`;
  }).join("");
  const sessionRadarAxes = sessionScoreItems
    .map((_, axisIndex) => {
      const p = sessionAxisPoint(axisIndex, 1);
      return `<line class="time-session-score-axis" x1="${sessionRadarCenter}" y1="${sessionRadarCenter}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" />`;
    })
    .join("");
  const sessionRadarDataPoints = sessionScoreItems
    .map((item, axisIndex) => {
      const p = sessionAxisPoint(axisIndex, item.score / 100);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
  const sessionRadarDots = sessionScoreItems
    .map((item, axisIndex) => {
      const p = sessionAxisPoint(axisIndex, item.score / 100);
      return `<circle class="time-session-score-hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" data-time-session-key="${item.session.key}" data-session-label="${escapeHtml(item.session.label)}" data-session-score="${item.score.toFixed(1)}" data-session-trades="${item.trades}" data-session-win-rate="${item.winRate.toFixed(1)}" data-session-net="${moneySigned(item.net)}" data-session-breakeven="${item.breakeven}" />
<circle class="time-session-score-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" data-time-session-key="${item.session.key}" data-session-label="${escapeHtml(item.session.label)}" data-session-score="${item.score.toFixed(1)}" data-session-trades="${item.trades}" data-session-win-rate="${item.winRate.toFixed(1)}" data-session-net="${moneySigned(item.net)}" data-session-breakeven="${item.breakeven}"><title>${item.session.label} • score ${item.score.toFixed(1)}</title></circle>`;
    })
    .join("");
  const sessionRadarLabels = sessionScoreItems
    .map((item, axisIndex) => {
      const p = sessionAxisPoint(axisIndex, 1.14);
      return `<text class="time-session-score-label" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${escapeHtml(item.session.label)}</text>`;
    })
    .join("");
  const sessionScoreRows = sessionScoreItems
    .map((item) => {
      const isBest = item.session.key === bestSessionByScore.session.key;
      const riskClass = item.score < SESSION_RISK_SCORE_THRESHOLD ? " time-session-score-row--risk" : "";
      return `<div class="time-session-score-row ${isBest ? "time-session-score-row--best" : ""}${riskClass}" data-time-session-key="${item.session.key}" data-session-label="${escapeHtml(item.session.label)}" data-session-score="${item.score.toFixed(1)}" data-session-trades="${item.trades}" data-session-win-rate="${item.winRate.toFixed(1)}" data-session-net="${moneySigned(item.net)}" data-session-breakeven="${item.breakeven}" tabindex="0" role="button" aria-label="Session ${escapeHtml(item.session.label)} - click to view details">
        <span>${escapeHtml(item.session.label)}</span>
        <strong>${item.score.toFixed(1)}</strong>
      </div>`;
    })
    .join("");

  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Time</h2>
          <p>Preview: hourly result with trading sessions converted to your local time (${escapeHtml(localTimeZone)}) and shown in AM/PM.</p>
        </div>
      </header>
      <div class="overview-page overview-page-v2">
        <article class="overview-stat-card glass overview-v2-hero time-session-hero">
          <div class="overview-stat-head">
            <span class="overview-stat-title">Net result per hour (open time)</span>
          </div>
          <div class="time-session-chart-wrap overview-v2-chart-wrap overview-v2-chart-wrap--neutral">
            <svg class="overview-equity-svg" viewBox="0 0 1600 320" width="100%" height="320" preserveAspectRatio="none" aria-hidden="true">
              ${sessionBands}
              <line x1="${L}" y1="${zeroY}" x2="${R}" y2="${zeroY}" class="overview-v2-axis-line" />
              ${hourBars}
              <line x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-axis-line" />
              <line x1="${L}" y1="${chartBottom}" x2="${R}" y2="${chartBottom}" class="overview-v2-axis-line" />
              ${hourTicks}
            </svg>
            <div id="time-session-tooltip" class="overview-v2-tooltip" hidden></div>
          </div>
          <div class="overview-v2-legend" role="note" aria-label="Session chart legend">
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--win" aria-hidden="true"></i>Positive hourly result</span>
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--loss" aria-hidden="true"></i>Negative hourly result</span>
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--be" aria-hidden="true"></i>No/neutral result</span>
          </div>
        </article>
        <section class="time-session-grid" aria-label="Trading session summary">
          ${sessionCards}
        </section>
        <section class="time-metrics-grid" aria-label="Additional session metrics">
          ${sessionMetricCards}
        </section>
        <section class="time-marketmix-grid" aria-label="Market mix per session">
          ${sessionMarketMixCards}
        </section>
        <article class="overview-stat-card glass time-session-score-card">
          ${overviewV2StatHead("Session quality score (0-100)", sessionScoreInfo)}
          <div class="time-session-score-wrap">
            <div class="time-session-score-list" aria-label="Session score list">
              ${sessionScoreRows}
            </div>
            <div class="time-session-score-chart-wrap">
              <svg class="time-session-score-chart" viewBox="0 0 360 360" role="img" aria-label="Trading session score radar">
                ${sessionRadarGrid}
                ${sessionRadarAxes}
                <polygon class="time-session-score-shape" points="${sessionRadarDataPoints}" />
                ${sessionRadarDots}
                ${sessionRadarLabels}
              </svg>
            </div>
            <article class="time-session-score-best-panel" data-time-session-key="${bestSessionByScore.session.key}">
              <div class="time-session-score-best-title">Active session</div>
              <div class="time-session-score-best-name" data-time-session-panel="name">${escapeHtml(bestSessionByScore.session.label)}</div>
              <div class="time-session-score-best-value" data-time-session-panel="score">${bestSessionByScore.score.toFixed(1)}</div>
              <div class="time-session-score-best-grid">
                <div><span>Trades</span><strong data-time-session-panel="trades">${bestSessionByScore.trades}</strong></div>
                <div><span>Win rate</span><strong data-time-session-panel="winRate">${percentStr(bestSessionByScore.winRate)}</strong></div>
                <div><span>Net</span><strong data-time-session-panel="net">${moneySigned(bestSessionByScore.net)} USD</strong></div>
                <div><span>BE</span><strong data-time-session-panel="be">${bestSessionByScore.breakeven}</strong></div>
              </div>
            </article>
          </div>
        </article>
        <div class="overview-v2-ai-grid" aria-label="AI insights premium preview for time">
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Time - Keep doing</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Strong session patterns to reinforce:</p>
              <ul class="overview-v2-ai-list">
                <li>Best decision quality appears in higher-score sessions with stable entry pacing.</li>
                <li>Consistent volume and shorter holding times reduce result volatility.</li>
                <li>Highest effectiveness appears after selecting setups aligned with dominant session volatility.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Unlock full AI session recommendations and automated optimization actions.</span>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Time - Eliminate</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Session behaviors reducing performance:</p>
              <ul class="overview-v2-ai-list">
                <li>Entries outside the best session window more often create losing deviations.</li>
                <li>Increasing exposure after losing streaks raises drawdown and lowers session quality score.</li>
                <li>Dragging positions between sessions increases decision risk and worsens result consistency.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Unlock full AI session recommendations and automated optimization actions.</span>
            </div>
          </article>
        </div>
      </div>`;
}

/** Widok Trading Journal — notatki per profil + cele KPI vs statement w wybranym zakresie dat. */
function renderJournalView(): string {
  const pickDay = sessionStorage.getItem("journal_editor_day");
  if (pickDay) sessionStorage.removeItem("journal_editor_day");
  const vm = prepareJournalViewModel(getActivePositions(), loadOverviewBreakEvenUsd(), pickDay);
  saveJournalState(journalProfileKeyFromStorage(), vm.evaluated);
  const inner = renderJournalInnerHtml(vm);
  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--journal">
        <div class="topbar-intro">
          <h2>Trading Journal</h2>
          <p>Profile-linked notes stay after switching documents; goals are calculated from the active statement within the selected period.</p>
        </div>
      </header>
      <div class="journal-page">${inner}</div>`;
}

const renderStatementHistoryBoxes = () => {
  const history = loadStatementHistory();
  if (!history.length) return `<p class="muted">Statement history will appear after the first import.</p>`;
  const visible = history.slice(0, 2);
  return visible
    .map((item) => {
      const uploadedAtText = formatDateTimeText(new Date(item.uploadedAt));
      const isAvailable = hasStatementDocument(item.id);
      const isActive = item.id === activeDocId;
      return `<div class="my-trades-history-box${isAvailable ? "" : " my-trades-history-box--archived"}${isActive ? " my-trades-history-box--active" : ""}" title="Open statement: ${escapeHtml(item.name)}">
        <button type="button" class="my-trades-history-box-open" data-doc-id="${item.id}"${isActive ? ` aria-current="true"` : ""}>
        <div class="my-trades-history-box-head">
          <span class="overview-stat-title">${escapeHtml(item.name)}</span>
          <span class="pill">${isAvailable ? item.platform.toUpperCase() : "ARCHIVE"}</span>
        </div>
        <div class="my-trades-history-box-kpis">
          <div class="my-trades-history-kpi">
            <span>Net result</span>
            <strong>${moneySigned(item.net)}</strong>
          </div>
          <div class="my-trades-history-kpi">
            <span>Win rate</span>
            <strong>${percentStr(item.winRate)}</strong>
          </div>
          <div class="my-trades-history-kpi">
            <span>Positions</span>
            <strong>${item.positionsCount}</strong>
          </div>
          <div class="my-trades-history-kpi">
            <span>Upload date</span>
            <strong>${uploadedAtText}</strong>
          </div>
        </div>
        </button>
        <button type="button" class="btn-ghost my-trades-history-box-remove" data-history-card-remove-id="${item.id}" aria-label="Remove statement from history">Remove</button>
      </div>`;
    })
    .join("");
};

const renderMyTradesHistoryCalendarModal = () => {
  if (!myTradesHistoryCalendarOpen) return "";
  const history = loadStatementHistory();
  if (!history.length) return "";
  const byDay = new Map<string, StatementHistoryItem[]>();
  for (const item of history) {
    const day = item.uploadedAt.slice(0, 10);
    const bucket = byDay.get(day) ?? [];
    bucket.push(item);
    byDay.set(day, bucket);
  }
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  monthStart.setMonth(monthStart.getMonth() + myTradesHistoryCalendarMonthOffset);
  const monthLabel = monthStart.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const year = monthStart.getFullYear();
  const month = monthStart.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadingEmpty = (monthStart.getDay() + 6) % 7;
  const latestDayWithImports = Array.from(byDay.keys()).sort((a, b) => b.localeCompare(a))[0] ?? null;
  const selectedDay = myTradesHistoryCalendarSelectedDay ?? latestDayWithImports;
  const cells: string[] = [];
  for (let i = 0; i < leadingEmpty; i += 1) {
    cells.push(`<div class="calendar-day calendar-day--empty" aria-hidden="true"></div>`);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const dayKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const imports = byDay.get(dayKey) ?? [];
    const hasImports = imports.length > 0;
    const selectedCls = selectedDay === dayKey ? " calendar-day--selected" : "";
    cells.push(`<button type="button" class="calendar-day my-trades-calendar-day${selectedCls}${hasImports ? " my-trades-calendar-day--has-imports" : ""}" data-history-calendar-day="${dayKey}">
      <span class="calendar-day-num">${d}</span>
      ${hasImports ? `<span class="calendar-day-badge">${imports.length}</span>` : `<span class="calendar-day-meta">-</span>`}
    </button>`);
  }
  const dayItems = selectedDay ? byDay.get(selectedDay) ?? [] : [];
  const dayItemsHtml = dayItems.length
    ? dayItems
        .map(
          (item) => `<div class="my-trades-compare-item-row">
      <button type="button" class="my-trades-compare-item my-trades-compare-item-open" data-doc-id="${item.id}">
        <span>${escapeHtml(item.name)}</span>
        <strong>${moneySigned(item.net)} • WR ${percentStr(item.winRate)} • ${item.positionsCount} pos.</strong>
      </button>
      <button type="button" class="btn-ghost my-trades-compare-item-remove" data-history-item-remove-id="${item.id}" aria-label="Usun import z historii">Usun</button>
    </div>`,
        )
        .join("")
    : `<p class="muted my-trades-compare-hint">No imports for the selected day.</p>`;

  return `<div class="my-trades-calendar-modal-backdrop" data-history-calendar-close="1">
    <div class="my-trades-calendar-modal" role="dialog" aria-modal="true" aria-label="Import calendar">
      <article class="overview-stat-card glass calendar-card my-trades-calendar-card">
        <div class="calendar-header">
          <button type="button" class="calendar-nav-btn" data-history-calendar-nav="-1">← Previous</button>
          <h3>${escapeHtml(monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1))}</h3>
          <button type="button" class="calendar-nav-btn" data-history-calendar-nav="1">Next →</button>
        </div>
        <div class="calendar-weekdays">
          <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
        </div>
        <div class="calendar-grid my-trades-history-calendar-grid">${cells.join("")}</div>
        <div class="my-trades-compare-calendar-wrap">
          <div class="upload-card-header">
            <h3>Imports from ${selectedDay ?? "-"}</h3>
            <div class="my-trades-history-modal-actions">
              <button type="button" class="btn-ghost my-trades-history-modal-clear" data-history-calendar-clear="1">Clear full history</button>
              <button type="button" class="btn-ghost my-trades-history-modal-close" data-history-calendar-close="1">Close</button>
            </div>
          </div>
          <div class="my-trades-compare-items my-trades-compare-items--full">${dayItemsHtml}</div>
        </div>
      </article>
    </div>
  </div>`;
};

const renderMyTradesProfilePanel = () => {
  const p = loadUserProfile();
  const gamification = loadProfileGamification();
  const totalExp = gamification.totalExp;
  const level = profileLevelFromExp(totalExp);
  const expCurrent = profileLevelExpCurrent(totalExp);
  const expNext = profileLevelExpNext();
  const expPctValue = profileExpPct(totalExp);
  const isExpAnimating =
    myTradesExpAnimateFromPct !== null &&
    myTradesExpAnimateToPct !== null &&
    myTradesExpAnimateFromPct !== myTradesExpAnimateToPct;
  const expInitialWidth = isExpAnimating ? myTradesExpAnimateFromPct! : expPctValue;
  const initials = escapeHtml(profileInitialsForAvatar());
  const avatarContent = p.avatarDataUrl
    ? `<img class="sidebar-profile-avatar-img" src="${p.avatarDataUrl}" alt="" />`
    : `<span class="sidebar-profile-avatar-fallback">${initials}</span>`;
  return `<section class="card-grid">
    <article class="metric-card glass my-trades-profile-panel">
      <div class="my-trades-profile-card">
        <a href="#profile" class="sidebar-profile sidebar-profile--link my-trades-profile-link" title="Profile settings">
          <div class="sidebar-profile-card">
            <div class="sidebar-profile-avatar" aria-hidden="true">${avatarContent}</div>
            <div class="sidebar-profile-meta">
              <div class="my-trades-profile-row">
                <span class="sidebar-profile-name my-trades-profile-name">${escapeHtml(profileShortLabel())}</span>
                <span class="sidebar-profile-level${Date.now() < levelUpGlowUntil ? " sidebar-profile-level--levelup" : ""}" style="${levelBadgeStyle(level)}">LVL ${level}</span>
              </div>
              <div class="my-trades-profile-exp" aria-label="Experience progress">
                <div class="my-trades-profile-exp-head">
                  <span>EXP</span>
                  <span class="my-trades-profile-exp-numbers">${expCurrent} / ${expNext}</span>
                </div>
                <div class="my-trades-profile-exp-track" role="presentation">
                  <span class="my-trades-profile-exp-fill${isExpAnimating ? " my-trades-profile-exp-fill--animating" : ""}" style="--exp-target:${expPctValue}%; width:${expInitialWidth}%;" ${isExpAnimating ? `data-exp-animate-to="${myTradesExpAnimateToPct}"` : ""}></span>
                </div>
              </div>
            </div>
          </div>
        </a>
      </div>
      <div class="my-trades-history-wrap">
        <div class="upload-card-header">
          <h3>Statement history</h3>
          <span class="pill">${loadStatementHistory().length}</span>
        </div>
        <div class="my-trades-history-grid">${renderStatementHistoryBoxes()}</div>
        ${
          loadStatementHistory().length > 2
            ? `<button type="button" class="btn-ghost my-trades-history-toggle" data-my-trades-history-toggle="1">
          ${`Show full import history (${loadStatementHistory().length - 2})`}
        </button>`
            : ""
        }
      </div>
    </article>
  </section>`;
};

/** Widok My Trades (import + tabela) — ten sam układ co wcześniej w dashboardzie. */
function renderTradesView(): string {
  const beUsd = loadOverviewBreakEvenUsd();
  const hasImportedPositions = getActivePositions().length > 0;
  const shouldAnimatePositionsReveal = Date.now() < positionsRevealUntil;
  const samplePresetButtons = SAMPLE_TRADES_PRESETS.map(
    (count) =>
      `<button type="button" class="btn-primary topbar-sample-btn topbar-sample-btn--preset" data-action="import-sample-trades" data-sample-count="${count}" title="Load ${count} synthetic demo positions">Sample ${count}</button>`,
  ).join("");
  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--my-trades">
        <div class="topbar-intro">
          <h2>My Trades</h2>
          <p>Upload statements, switch documents, and inspect positions — or load synthetic demo rows.</p>
        </div>
        <div class="topbar-sample-group" role="group" aria-label="Import sample preset count">
          ${samplePresetButtons}
        </div>
      </header>
      ${renderMyTradesProfilePanel()}
      <section class="card-grid">
        <article class="metric-card glass upload-card glow">
          <div class="upload-card-header">
            <h3>Platform Selection</h3>
            <span class="pill">For Database Import</span>
          </div>
          <p class="muted">Upload a statement file and import it into the current session.</p>
          <div class="import-steps" aria-label="Import workflow steps">
            <span class="step active">1. Select platform</span>
            <span class="step">2. Upload statement</span>
            <span class="step">3. Import & validate</span>
          </div>
          <form id="statement-form" class="statement-form">
            <label class="full-width">
              Platform
              <input id="platform-select" name="platform" value="mt4" type="hidden" />
              <div id="platform-picker" class="platform-picker">
                <button class="platform-option active" type="button" data-platform="mt4">
                  <img class="platform-logo" src="/logo-mt4.png" alt="MT4 logo" />
                  <span>MetaTrader 4 (MT4)</span>
                </button>
                <button class="platform-option" type="button" data-platform="mt5">
                  <img class="platform-logo" src="/logo-mt5.png" alt="MT5 logo" />
                  <span>MetaTrader 5 (MT5)</span>
                </button>
              </div>
            </label>
            <div class="upload-tabs full-width" role="tablist" aria-label="Import mode">
              <span class="upload-mode-tag">File Upload</span>
            </div>
            <label class="date-format">
              Date Format
              <select id="date-format" name="date-format">
                <option value="yyyy-mm-dd">YYYY.MM.DD</option>
                <option value="mm-dd-yyyy">MM/DD/YYYY</option>
                <option value="dd-mm-yyyy">DD/MM/YYYY</option>
              </select>
            </label>
            <label class="date-format be-setting-blue">
              BE threshold (USD)
              <div class="be-setting-actions">
                <input id="statement-be-input" type="number" min="0" step="0.01" value="${beUsd}" />
                <button id="statement-be-apply" type="button" class="btn-primary be-apply-btn">Apply</button>
              </div>
            </label>
            <div id="upload-dropzone" class="upload-dropzone full-width${statementDocs.length === 0 ? " upload-dropzone--awaiting" : ""}" role="button" tabindex="0" aria-label="Upload dropzone">
              <h4>Upload File</h4>
              <div class="drop-icon"><span>+</span></div>
              <p id="dropzone-caption">Drag and drop a file or pick one from your computer</p>
              <input id="statement-file" type="file" accept=".html,.htm" hidden />
            </div>
            <button type="submit" class="btn-primary import-btn full-width">Import</button>
            <div class="import-progress full-width" aria-hidden="true">
              <div id="import-progress-bar" class="import-progress-bar"></div>
            </div>
          </form>
        </article>
      </section>
      ${
        hasImportedPositions
          ? `<section class="card-grid overview-v2-positions-grid">
        <article class="metric-card glass positions-card">
          <div class="upload-card-header">
            <h3>Statement Positions</h3>
            <span class="pill">${getFilteredPositions().length}</span>
          </div>
          <div class="positions-table-wrapper${shouldAnimatePositionsReveal ? " positions-table-wrapper--reveal" : ""}">
            ${renderPositionsTable()}
          </div>
        </article>
      </section>`
          : ""
      }
      ${renderMyTradesHistoryCalendarModal()}`;
}

/**
 * Pierścień SVG (donut): udział liczby pozycji między kątami [a0, a1], rad, start od godz. 12:00.
 */
const svgDonutSlicePath = (
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  a0: number,
  a1: number,
): string => {
  const x0o = cx + rOuter * Math.cos(a0);
  const y0o = cy + rOuter * Math.sin(a0);
  const x1o = cx + rOuter * Math.cos(a1);
  const y1o = cy + rOuter * Math.sin(a1);
  const x1i = cx + rInner * Math.cos(a1);
  const y1i = cy + rInner * Math.sin(a1);
  const x0i = cx + rInner * Math.cos(a0);
  const y0i = cy + rInner * Math.sin(a0);
  const largeArc = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${x0o} ${y0o} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x1o} ${y1o} L ${x1i} ${y1i} A ${rInner} ${rInner} 0 ${largeArc} 0 ${x0i} ${y0i} Z`;
};

/**
 * Markets: udział rynków w aktualnie przefiltrowanych pozycjach.
 * Wykres radarowy na górze (score); na dole strony — donut (udział liczby pozycji) + tabela wg rynku.
 */
function renderMarketsView(): string {
  const rows = getFilteredPositions();
  const beUsd = loadOverviewBreakEvenUsd();
  const shouldAnimatePositionsReveal = Date.now() < positionsRevealUntil;
  const total = rows.length;
  if (total === 0) {
    return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Markets</h2>
          <p>Market mix based on positions after global filters.</p>
        </div>
      </header>
      <div class="overview-page markets-page">
        <article class="overview-stat-card glass markets-card">
          <p class="muted">No positions for current filters.</p>
        </article>
      </div>`;
  }

  const marketMap = new Map<string, { market: string; count: number; net: number; wins: number; losses: number }>();
  for (const row of rows) {
    const prev = marketMap.get(row.symbol) ?? { market: row.symbol, count: 0, net: 0, wins: 0, losses: 0 };
    prev.count += 1;
    prev.net += row.profit;
    const cls = classifyNet(row.profit, beUsd);
    if (cls === "win") prev.wins += 1;
    else if (cls === "loss") prev.losses += 1;
    marketMap.set(row.symbol, prev);
  }
  const baseMarkets = [...marketMap.values()];
  const maxTrades = baseMarkets.reduce((m, d) => Math.max(m, d.count), 0);
  const maxAbsNet = baseMarkets.reduce((m, d) => Math.max(m, Math.abs(d.net)), 0);
  const markets = baseMarkets
    .map((m) => {
      const breakeven = Math.max(0, m.count - m.wins - m.losses);
      const winRate = m.wins + m.losses > 0 ? (m.wins / (m.wins + m.losses)) * 100 : 0;
      const avgNet = m.count > 0 ? m.net / m.count : 0;
      const rawScore = daySuccessScore(
        { trades: m.count, net: m.net, wins: m.wins, losses: m.losses, breakeven },
        { maxTrades, maxAbsNet },
      );
      const confidence = Math.min(1, m.count / 20);
      const confidenceFactor = 0.6 + 0.4 * confidence;
      const negativeNetPenalty = m.net < 0 ? 0.8 : 1;
      const score = Math.max(0, Math.min(100, rawScore * confidenceFactor * negativeNetPenalty));
      return { ...m, breakeven, winRate, avgNet, score };
    })
    .sort((a, b) => b.count - a.count);
  const marketsByScore = [...markets].sort((a, b) => b.score - a.score);
  const topMarketsByScore = marketsByScore.slice(0, 7);
  const avgScore = marketsByScore.reduce((sum, m) => sum + m.score, 0) / marketsByScore.length;
  if (!marketsSelectedSymbol || !topMarketsByScore.some((m) => m.market === marketsSelectedSymbol)) {
    marketsSelectedSymbol = topMarketsByScore[0]?.market ?? null;
  }
  const selectedMarket =
    topMarketsByScore.find((m) => m.market === marketsSelectedSymbol) ??
    topMarketsByScore[0] ??
    { market: "-", count: 0, net: 0, wins: 0, losses: 0, breakeven: 0, winRate: 0, avgNet: 0, score: 0 };
  const radarSize = 360;
  const radarCenter = radarSize / 2;
  const radarRadius = 122;
  const radarLevels = 5;
  const radarAxesCount = topMarketsByScore.length;
  const toRadarPoint = (axisIndex: number, ratio: number) => {
    const angle = (Math.PI * 2 * axisIndex) / Math.max(1, radarAxesCount) - Math.PI / 2;
    return {
      x: radarCenter + Math.cos(angle) * radarRadius * ratio,
      y: radarCenter + Math.sin(angle) * radarRadius * ratio,
    };
  };
  const radarGrid = Array.from({ length: radarLevels }, (_, idx) => {
    const levelRatio = (idx + 1) / radarLevels;
    const polygon = topMarketsByScore
      .map((_, axisIndex) => {
        const p = toRadarPoint(axisIndex, levelRatio);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(" ");
    return `<polygon class="markets-radar-grid-level" points="${polygon}" />`;
  }).join("");
  const radarAxes = topMarketsByScore
    .map((_, axisIndex) => {
      const p = toRadarPoint(axisIndex, 1);
      return `<line class="markets-radar-axis" x1="${radarCenter}" y1="${radarCenter}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" />`;
    })
    .join("");
  const radarDataPoints = topMarketsByScore
    .map((m, axisIndex) => {
      const p = toRadarPoint(axisIndex, m.score / 100);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
  const radarDots = topMarketsByScore
    .map((m, axisIndex) => {
      const p = toRadarPoint(axisIndex, m.score / 100);
      return `<circle class="markets-radar-hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" data-markets-radar-symbol="${escapeHtml(m.market)}" data-markets-radar-score="${m.score.toFixed(1)}" />
<circle class="markets-radar-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" data-markets-radar-symbol="${escapeHtml(m.market)}" data-markets-radar-score="${m.score.toFixed(1)}"><title>${m.market} • score ${m.score.toFixed(1)}</title></circle>`;
    })
    .join("");
  const radarLabels = topMarketsByScore
    .map((m, axisIndex) => {
      const p = toRadarPoint(axisIndex, 1.15);
      return `<text class="markets-radar-label" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${m.market}</text>`;
    })
    .join("");
  const scoreRows = topMarketsByScore
    .map((m, idx) => {
      const toneCls = `markets-pie-tone-${idx % 8}`;
      const active = m.market === selectedMarket.market ? " markets-score-row--selected" : "";
      const tone =
        m.score > avgScore + 0.05 ? " markets-score-row--good" : m.score < avgScore - 0.05 ? " markets-score-row--bad" : "";
      const extremeTone = m.score > 75 ? " markets-score-row--extreme-good" : m.score < 49 ? " markets-score-row--extreme-bad" : "";
      return `<button type="button" class="markets-score-row${tone}${extremeTone}${active}" data-markets-symbol="${m.market}">
  <span class="markets-score-rank">${idx + 1}</span>
  <span class="markets-score-market"><i class="markets-legend-dot ${toneCls}"></i>${m.market}</span>
  <span class="markets-score-value">${m.score.toFixed(1)}</span>
</button>`;
    })
    .join("");
  const confidenceReturnCandidates = markets.map((m) => {
    const tradesFactor = maxTrades > 0 ? m.count / maxTrades : 0;
    const profitFactor = m.net > 0 ? 1 : 0.6;
    const confidenceReturn = m.score * tradesFactor * profitFactor;
    return { ...m, confidenceReturn };
  });
  const bestConfidenceReturn = confidenceReturnCandidates.reduce((best, m) =>
    m.confidenceReturn > best.confidenceReturn ? m : best,
  confidenceReturnCandidates[0]);
  const bestTotalReturn = markets.reduce((best, m) => (m.net > best.net ? m : best), markets[0]);
  const worstMarket = markets.reduce((worst, m) => {
    if (m.score === worst.score) return m.net < worst.net ? m : worst;
    return m.score < worst.score ? m : worst;
  }, markets[0]);

  const pieCx = 120;
  const pieCy = 120;
  const pieROut = 92;
  const pieRIn = 54;
  const pieRingMidR = (pieROut + pieRIn) / 2;
  let pieAngle = -Math.PI / 2;
  const donutPaths =
    markets.length === 1
      ? `<circle class="markets-pie-ring markets-pie-hit markets-pie-tone-0${marketsPieSelection.has(markets[0].market) ? " markets-pie-ring--active" : ""}" cx="${pieCx}" cy="${pieCy}" r="${pieRingMidR}" data-markets-pie-symbol="${escapeHtml(markets[0].market)}" tabindex="0" role="button" aria-pressed="${marketsPieSelection.has(markets[0].market) ? "true" : "false"}"><title>${escapeHtml(markets[0].market)}: ${markets[0].count} (100%) - click to filter positions</title></circle>`
      : markets
          .map((m, idx) => {
            const sweep = (m.count / total) * Math.PI * 2;
            const a0 = pieAngle;
            const a1 = pieAngle + sweep;
            pieAngle = a1;
            const pct = (m.count / total) * 100;
            const d = svgDonutSlicePath(pieCx, pieCy, pieROut, pieRIn, a0, a1);
            const toneCls = `markets-pie-tone-${idx % 8}`;
            const active = marketsPieSelection.has(m.market);
            return `<path class="markets-pie-slice markets-pie-hit ${toneCls}${active ? " markets-pie-slice--active" : ""}" d="${d}" data-markets-pie-symbol="${escapeHtml(m.market)}" tabindex="0" role="button" aria-pressed="${active ? "true" : "false"}"><title>${escapeHtml(m.market)}: ${m.count} (${pct.toFixed(1)}%) - click to filter positions</title></path>`;
          })
          .join("");
  const piePlateR = pieROut + 2;
  const pieHoleR = pieRIn - 2;
  const piePlate = `<circle class="markets-pie-chart-plate" cx="${pieCx}" cy="${pieCy}" r="${piePlateR}" pointer-events="none" aria-hidden="true" />`;
  const pieHoleDisc = `<circle class="markets-pie-hole-disc" cx="${pieCx}" cy="${pieCy}" r="${pieHoleR}" pointer-events="none" aria-hidden="true" />`;
  const pieCenterLabel = `<text class="markets-pie-center-num" x="${pieCx}" y="${pieCy - 4}" text-anchor="middle" dominant-baseline="middle">${total}</text><text class="markets-pie-center-cap" x="${pieCx}" y="${pieCy + 16}" text-anchor="middle" dominant-baseline="middle">positions</text>`;
  const marketsPieTableRows = markets
    .map((m, idx) => {
      const pct = (m.count / total) * 100;
      const toneCls = `markets-pie-tone-${idx % 8}`;
      const rowActive = marketsPieSelection.has(m.market);
      return `<tr class="markets-pie-table-row markets-pie-hit${rowActive ? " markets-pie-table-row--active" : ""}" data-markets-pie-symbol="${escapeHtml(m.market)}" tabindex="0" role="button" aria-pressed="${rowActive ? "true" : "false"}">
  <td class="markets-pie-td-num">${idx + 1}</td>
  <td><span class="markets-pie-ticker"><i class="markets-legend-dot ${toneCls}"></i>${escapeHtml(m.market)}</span></td>
  <td>${m.count}</td>
  <td>${pct.toFixed(1)}%</td>
  <td>${moneySigned(m.net)} USD</td>
  <td>${percentStr(m.winRate)}</td>
</tr>`;
    })
    .join("");

  /** Ten sam podzbiór co Statement Positions przy aktywnym wyborze segmentów donut / wierszy tabeli. */
  const rowsForPieMetrics =
    marketsPieSelection.size > 0 ? rows.filter((r) => marketsPieSelection.has(r.symbol)) : rows;
  const rowInputsOv = rowsForPieMetrics.map((r) => ({
    profit: r.profit,
    openTime: r.openTime,
    closeTime: r.closeTime,
    volume: r.volume,
  }));
  const ovStats = computeOverviewStats(rowInputsOv, beUsd);
  const rrDisplayMarkets =
    ovStats.avgLoss > 0 ? ovStats.avgWinLossRatio.toFixed(2) : ovStats.avgWin > 0 ? "INF" : "0.00";
  const marketsVolInfo: OverviewInfoSpec = {
    formula: "avg volume = volume sum / number of positions with volume",
    comment: "Shows average volume and Win/BE/Loss breakdown.",
  };
  const marketsRrInfo: OverviewInfoSpec = {
    formula: "avg Risk:Reward = average win / average loss",
    comment:
      "Ratio excludes BE positions from denominator; below are average Win / BE / Loss values for context (BE = average profit on break-even positions).",
  };
  const capitalBaseForRisk = loadOverviewCapitalBase();
  const capOk = capitalBaseForRisk !== null && capitalBaseForRisk > 0;
  const pctOfCapitalLine = (avgUsd: number, count: number) =>
    capOk && count > 0 && capitalBaseForRisk !== null
      ? `${((avgUsd / capitalBaseForRisk) * 100).toFixed(2)}% · ${money(avgUsd)} USD`
      : "—";
  const avgWinVsCapStr = pctOfCapitalLine(ovStats.avgWin, ovStats.wins);
  const avgBeVsCapStr = pctOfCapitalLine(Math.abs(ovStats.avgBreakevenNet), ovStats.breakeven);
  const avgLossVsCapStr = pctOfCapitalLine(ovStats.avgLoss, ovStats.losses);
  const marketsAvgVsCapInfo: OverviewInfoSpec = {
    formula:
      "average win / average BE net / average loss per position (by BE threshold) divided by target capital x 100%",
    comment:
      "Target capital = manual balance in the filters panel or, if empty, Balance from imported statement Summary. Averages follow Overview logic.",
  };
  const marketsPositionsPillCount = rowsForPieMetrics.length;

  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Markets</h2>
          <p>Summary of all markets and their share in the current data range.</p>
        </div>
      </header>
      <div class="overview-page markets-page">
        <article class="overview-stat-card glass markets-card">
          <div class="markets-layout">
            <div class="markets-score-list">
              <div class="markets-section-title">Market scores</div>
              ${scoreRows}
            </div>
            <div class="markets-chart-wrap">
              <svg class="markets-radar" viewBox="0 0 ${radarSize} ${radarSize}" role="img" aria-label="Market score radar chart">
                ${radarGrid}
                ${radarAxes}
                <polygon class="markets-radar-shape" points="${radarDataPoints}" />
                ${radarDots}
                ${radarLabels}
              </svg>
              <div id="markets-radar-tooltip" class="markets-radar-tooltip" hidden></div>
            </div>
            <div class="markets-right-panel">
              <article class="markets-factors-card">
                <div class="markets-section-title">${selectedMarket.market}</div>
                <div class="markets-selected-score">${selectedMarket.score.toFixed(1)}</div>
                <div class="markets-factors-grid">
                  <div class="markets-factor-row"><span>Positions</span><strong>${selectedMarket.count}</strong></div>
                  <div class="markets-factor-row"><span>Win rate</span><strong>${percentStr(selectedMarket.winRate)}</strong></div>
                  <div class="markets-factor-row"><span>Net</span><strong>${moneySigned(selectedMarket.net)} USD</strong></div>
                  <div class="markets-factor-row"><span>AVG net</span><strong>${moneySigned(selectedMarket.avgNet)} USD</strong></div>
                  <div class="markets-factor-row"><span>Win / Loss</span><strong>${selectedMarket.wins} / ${selectedMarket.losses}</strong></div>
                  <div class="markets-factor-row"><span>BE</span><strong>${selectedMarket.breakeven}</strong></div>
                </div>
              </article>
              <article class="markets-avg-card">
                <span>Average market score</span>
                <strong>${avgScore.toFixed(2)}</strong>
              </article>
            </div>
          </div>
        </article>
        <section class="markets-empty-grid" aria-label="Space for additional Markets modules">
          <article class="overview-stat-card glass markets-empty-card">
            <div class="overview-stat-title">Best confidence return</div>
            <div class="markets-empty-value">${bestConfidenceReturn.market}</div>
            <p class="muted markets-empty-meta">
              score ${bestConfidenceReturn.score.toFixed(1)} • ${bestConfidenceReturn.count} positions • net ${moneySigned(bestConfidenceReturn.net)} USD
            </p>
          </article>
          <article class="overview-stat-card glass markets-empty-card">
            <div class="overview-stat-title">Largest total return</div>
            <div class="markets-empty-value markets-empty-value--pos">${bestTotalReturn.market}</div>
            <p class="muted markets-empty-meta">
              net ${moneySigned(bestTotalReturn.net)} USD • score ${bestTotalReturn.score.toFixed(1)} • ${bestTotalReturn.count} positions
            </p>
          </article>
          <article class="overview-stat-card glass markets-empty-card">
            <div class="overview-stat-title">Market to reduce</div>
            <div class="markets-empty-value markets-empty-value--neg">${worstMarket.market}</div>
            <p class="muted markets-empty-meta">
              score ${worstMarket.score.toFixed(1)} • net ${moneySigned(worstMarket.net)} USD • WR ${percentStr(worstMarket.winRate)}
            </p>
          </article>
        </section>
        <div class="markets-ai-preview-grid overview-v2-ai-grid" aria-label="AI Markets - Premium preview">
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Markets - Instrument priorities</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Suggested attention order based on score and liquidity:</p>
              <ul class="overview-v2-ai-list">
                <li>Instruments with the highest result consistency vs volatility in the selected window.</li>
                <li>Pairs and indices where expectancy stays positive under realistic transaction costs.</li>
                <li>Warnings before overloading a single ticker when diversification is weaker.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Full priority analysis and AI alerts for markets.</span>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Markets - Concentration risk</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Assessment of single-instrument share in portfolio:</p>
              <ul class="overview-v2-ai-list">
                <li>Net share and position count vs the whole portfolio - overload signals on one market.</li>
                <li>Impact of losing streaks on one symbol on overall drawdown.</li>
                <li>Exposure reduction recommendations when correlation between positions rises.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Detailed concentration metrics and risk reduction scenarios.</span>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Markets - Sessions and correlations</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Preview of relationships between asset classes:</p>
              <ul class="overview-v2-ai-list">
                <li>FX vs indices vs metals - where results reinforce and where they blur.</li>
                <li>Session windows with the strongest contrast between average win and loss.</li>
                <li>Guidance to match trading style to the volatility profile of selected tickers.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Correlation maps and session recommendations for your markets.</span>
            </div>
          </article>
        </div>
        <article class="overview-stat-card glass markets-pie-card" aria-label="Positions by market - position count share per instrument">
          <div class="markets-section-title">Position share by instrument</div>
          <p class="muted markets-pie-filter-hint">Click a chart segment or table row - the Statement Positions list below shows only selected markets (multi-select). ${marketsPieSelection.size > 0 ? `<button type="button" class="markets-pie-clear-inline" data-markets-pie-clear="1">Clear selection</button>` : ""}</p>
          <div class="markets-pie-layout">
            <div class="markets-pie-chart-wrap">
              <svg class="markets-pie-chart" viewBox="0 0 240 240" role="img" aria-label="Ring chart: position count share; center shows total positions">
                ${piePlate}
                ${donutPaths}
                ${pieHoleDisc}
                ${pieCenterLabel}
              </svg>
            </div>
            <div class="markets-pie-table-wrap">
              <table class="markets-pie-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Market</th>
                    <th scope="col">Positions</th>
                    <th scope="col">Share</th>
                    <th scope="col">Net</th>
                    <th scope="col">WR</th>
                  </tr>
                </thead>
                <tbody>
                  ${marketsPieTableRows}
                </tbody>
              </table>
            </div>
          </div>
        </article>
        <section class="markets-extra-grid" aria-label="Volume, Risk:Reward, averages vs target capital">
          ${
            marketsPieSelection.size > 0
              ? `<p class="muted markets-extra-scope-hint">Metrics below: <strong>${rowsForPieMetrics.length}</strong> positions from selected markets (same as Statement Positions list).</p>`
              : ""
          }
          <article class="overview-stat-card glass overview-v2-empty-card">
            ${overviewV2StatHead("Average vol", marketsVolInfo)}
            <div class="overview-primary-value">${ovStats.avgVolume.toFixed(2)}</div>
            <div class="overview-v2-breakdown">
              <div class="overview-v2-break-row overview-v2-break-row--win"><span>Win</span><strong>${ovStats.avgVolumeWin.toFixed(2)}</strong></div>
              <div class="overview-v2-break-row overview-v2-break-row--be"><span>BE</span><strong>${ovStats.avgVolumeBreakeven.toFixed(2)}</strong></div>
              <div class="overview-v2-break-row overview-v2-break-row--loss"><span>Loss</span><strong>${ovStats.avgVolumeLoss.toFixed(2)}</strong></div>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-empty-card">
            ${overviewV2StatHead("Average Risk:Reward", marketsRrInfo)}
            <div class="overview-primary-value">${rrDisplayMarkets}</div>
            <div class="overview-v2-mini-cards">
              <div class="overview-v2-mini overview-v2-mini--win"><span>avg win</span><strong>${money(ovStats.avgWin)}</strong></div>
              <div class="overview-v2-mini overview-v2-mini--be"><span>avg BE</span><strong>${money(Math.abs(ovStats.avgBreakevenNet))}</strong></div>
              <div class="overview-v2-mini overview-v2-mini--loss"><span>avg loss</span><strong>${money(ovStats.avgLoss)}</strong></div>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-empty-card">
            ${overviewV2StatHead("Averages vs target capital", marketsAvgVsCapInfo)}
            ${
              capOk
                ? `<p class="muted overview-v2-empty-meta markets-extra-cap-ref">Target capital (filters): ${money(capitalBaseForRisk!)} USD</p>`
                : `<p class="muted overview-v2-empty-meta">Fill account balance in the filters panel to calculate %.</p>`
            }
            <div class="overview-v2-breakdown">
              <div class="overview-v2-break-row overview-v2-break-row--win"><span>Avg win</span><strong>${avgWinVsCapStr}</strong></div>
              <div class="overview-v2-break-row overview-v2-break-row--be"><span>Avg BE</span><strong>${avgBeVsCapStr}</strong></div>
              <div class="overview-v2-break-row overview-v2-break-row--loss"><span>Avg loss</span><strong>${avgLossVsCapStr}</strong></div>
            </div>
          </article>
        </section>
        <div class="markets-ai-bottom-grid" aria-label="Statement Positions and AI Markets - expanded Premium previews">
          <section class="card-grid overview-v2-positions-grid markets-ai-bottom-positions-full">
            <article class="metric-card glass positions-card">
              <div class="upload-card-header">
                <h3>Statement Positions</h3>
                <div class="markets-positions-header-actions">
                  ${marketsPieSelection.size > 0 ? `<button type="button" class="markets-pie-clear-filter" data-markets-pie-clear="1">Clear market filter</button>` : ""}
                  <span class="pill">${marketsPositionsPillCount}</span>
                </div>
              </div>
              <div id="positions-table-wrapper" class="positions-table-wrapper${shouldAnimatePositionsReveal ? " positions-table-wrapper--reveal" : ""}">
                ${renderPositionsTable()}
              </div>
            </article>
          </section>
          <article class="overview-stat-card glass overview-v2-ai-card markets-ai-bottom-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Markets - Portfolio heatmap</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Visualization of strategy load across instruments:</p>
              <ul class="overview-v2-ai-list">
                <li>Score x position share x volatility layer - where risk is actually heating up.</li>
                <li>Suggestions for shifting exposure between asset classes while keeping DD limits.</li>
                <li>Alerts for sudden jumps of one symbol share above your tolerance threshold.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Full heatmap and rebalance scenarios between markets.</span>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card markets-ai-bottom-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Markets - Cross-market alerts</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Alerts based on correlation and regime:</p>
              <ul class="overview-v2-ai-list">
                <li>When FX and indices diverge - signals to adjust bias or reduce correlated positions.</li>
                <li>Comparison of your per-market results with session volatility profile (Asia / London / NY).</li>
                <li>Watchlist tickers based on loss history and highest impact on equity.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Alert rules and cross-market feed tailored to your filters.</span>
            </div>
          </article>
        </div>
      </div>`;
}

const calendarFilteredRows = (rows: PositionRecord[]): PositionRecord[] => {
  const from = calendarViewState.dateFrom ? new Date(`${calendarViewState.dateFrom}T00:00:00`) : null;
  const to = calendarViewState.dateTo ? new Date(`${calendarViewState.dateTo}T23:59:59`) : null;
  return rows.filter((r) => {
    const dt = r.closeTime ?? r.openTime;
    if (from && dt < from) return false;
    if (to && dt > to) return false;
    return true;
  });
};

/** Calendar view inspirowany Manticore, osadzony w standardzie UI TRADESIS. */
function renderCalendarView(): string {
  const beUsd = loadOverviewBreakEvenUsd();
  const rows = calendarFilteredRows(getFilteredPositions());
  const weekdayLabelsFull = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ] as const;
  const dayPositionsMap = new Map<string, PositionRecord[]>();
  for (const row of rows) {
    const dt = row.closeTime ?? row.openTime;
    const key = dt.toISOString().slice(0, 10);
    const bucket = dayPositionsMap.get(key) ?? [];
    bucket.push(row);
    dayPositionsMap.set(key, bucket);
  }
  for (const [k, bucket] of dayPositionsMap.entries()) {
    bucket.sort((a, b) => (b.closeTime ?? b.openTime).getTime() - (a.closeTime ?? a.openTime).getTime());
    dayPositionsMap.set(k, bucket);
  }
  const dayStats = buildCalendarDayStats(
    rows.map((r) => ({
      profit: r.profit,
      volume: r.volume,
      openTime: r.openTime,
      closeTime: r.closeTime,
    })),
    beUsd,
  );
  const months = buildCalendarMonths(dayStats, calendarViewState.hideWeekends);
  const activeDayMap = buildCalendarActiveDayMap(dayStats, calendarViewState.outcome, calendarViewState.minTrades);
  const monthCount = months.length;
  const minOffset = -(monthCount - 1);
  const clampedOffset = Math.max(minOffset, Math.min(0, calendarViewState.monthOffset));
  if (calendarViewState.monthOffset !== clampedOffset) calendarViewState.monthOffset = clampedOffset;
  const monthIndex = monthCount > 0 ? monthCount - 1 + clampedOffset : -1;
  const activeMonth = monthIndex >= 0 ? months[monthIndex] : null;
  const weekLabels = calendarViewState.hideWeekends
    ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const monthDays =
    activeMonth?.weeks.flatMap((week) => week.map((c) => c.day).filter((d): d is NonNullable<typeof d> => !!d)) ?? [];
  const bestDay = monthDays.length ? monthDays.reduce((best, day) => (day.net > best.net ? day : best), monthDays[0]) : null;
  const worstDay = monthDays.length
    ? monthDays.reduce((worst, day) => (day.net < worst.net ? day : worst), monthDays[0])
    : null;
  const bestOverallDay =
    dayStats.length > 0 ? dayStats.reduce((best, day) => (day.net > best.net ? day : best), dayStats[0]) : null;
  const worstOverallDay =
    dayStats.length > 0 ? dayStats.reduce((worst, day) => (day.net < worst.net ? day : worst), dayStats[0]) : null;
  const weekdayMap = new Map<
    number,
    { weekdayIndex: number; label: string; totalNet: number; trades: number; wins: number; losses: number }
  >();
  for (const row of rows) {
    const dt = row.closeTime ?? row.openTime;
    const wd = (dt.getDay() + 6) % 7;
    const prev = weekdayMap.get(wd) ?? {
      weekdayIndex: wd,
      label: weekdayLabelsFull[wd],
      totalNet: 0,
      trades: 0,
      wins: 0,
      losses: 0,
    };
    prev.totalNet += row.profit;
    prev.trades += 1;
    const cls = classifyNet(row.profit, beUsd);
    if (cls === "win") prev.wins += 1;
    if (cls === "loss") prev.losses += 1;
    weekdayMap.set(wd, prev);
  }
  const weekdayStats = [...weekdayMap.values()].map((w) => ({
    ...w,
    avgNet: w.trades > 0 ? w.totalNet / w.trades : 0,
    winRate: w.wins + w.losses > 0 ? (w.wins / (w.wins + w.losses)) * 100 : 0,
  }));
  const maxDayTrades = dayStats.reduce((m, d) => Math.max(m, d.trades), 0);
  const maxAbsDayNet = dayStats.reduce((m, d) => Math.max(m, Math.abs(d.net)), 0);
  const weekdayStatsWithScore = weekdayStats.map((w) => ({
    ...w,
    successScore: daySuccessScore(
      {
        trades: w.trades,
        net: w.totalNet,
        wins: w.wins,
        losses: w.losses,
        breakeven: Math.max(0, w.trades - w.wins - w.losses),
      },
      { maxTrades: maxDayTrades, maxAbsNet: maxAbsDayNet },
    ),
  }));
  const topWeekdays = [...weekdayStatsWithScore].sort((a, b) => b.successScore - a.successScore).slice(0, 3);
  const worstWeekdays = [...weekdayStatsWithScore].sort((a, b) => a.successScore - b.successScore).slice(0, 3);
  const weekdayScoreMap = new Map<number, number>(weekdayStatsWithScore.map((w) => [w.weekdayIndex, w.successScore]));
  const weekdayScores = Array.from({ length: 7 }, (_, idx) => Math.max(0, Math.min(100, weekdayScoreMap.get(idx) ?? 0)));
  const weekdayShortLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
  const zellaScore = weekdayScores.reduce((sum, score) => sum + score, 0) / weekdayScores.length;
  const dailyScoreInfo: OverviewInfoSpec = {
    formula: "score = daySuccessScore(trades, net, WR, BE), range 0-100",
    comment:
      "For each weekday we aggregate positions, then score grows with better WR, higher net, and meaningful trade count. Final value is the average across 7 days.",
  };
  const radarCenter = 180;
  const radarRadius = 112;
  const radarLevels = 5;
  const toRadarPoint = (axisIndex: number, ratio: number) => {
    const angle = (Math.PI * 2 * axisIndex) / weekdayScores.length - Math.PI / 2;
    return {
      x: radarCenter + Math.cos(angle) * radarRadius * ratio,
      y: radarCenter + Math.sin(angle) * radarRadius * ratio,
    };
  };
  const radarGrid = Array.from({ length: radarLevels }, (_, idx) => {
    const levelRatio = (idx + 1) / radarLevels;
    const polygon = weekdayScores
      .map((_, axisIndex) => {
        const p = toRadarPoint(axisIndex, levelRatio);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(" ");
    return `<polygon class="calendar-zella-grid-level" points="${polygon}" />`;
  }).join("");
  const radarAxes = weekdayScores
    .map((_, axisIndex) => {
      const p = toRadarPoint(axisIndex, 1);
      return `<line class="calendar-zella-axis" x1="${radarCenter}" y1="${radarCenter}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" />`;
    })
    .join("");
  const radarDataPoints = weekdayScores
    .map((score, axisIndex) => {
      const p = toRadarPoint(axisIndex, score / 100);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");
  const radarDots = weekdayScores
    .map((score, axisIndex) => {
      const p = toRadarPoint(axisIndex, score / 100);
      const dayAttr = escapeHtml(weekdayLabelsFull[axisIndex]);
      return `<circle class="calendar-zella-hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" data-zella-weekday="${axisIndex}" data-zella-day="${dayAttr}" data-zella-score="${score.toFixed(1)}" />
<circle class="calendar-zella-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" data-zella-weekday="${axisIndex}" data-zella-day="${dayAttr}" data-zella-score="${score.toFixed(1)}"><title>${dayAttr} • score ${score.toFixed(1)}</title></circle>`;
    })
    .join("");
  const radarLabels = weekdayShortLabels
    .map((label, axisIndex) => {
      const p = toRadarPoint(axisIndex, 1.18);
      return `<text class="calendar-zella-label" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${label}</text>`;
    })
    .join("");
  const weekdayStatsByIndex = new Map(weekdayStatsWithScore.map((d) => [d.weekdayIndex, d]));
  const zellaActiveWeekday = Math.max(0, Math.min(6, calendarZellaWeekday));
  const zellaActiveDayData = weekdayStatsByIndex.get(zellaActiveWeekday) ?? {
    weekdayIndex: zellaActiveWeekday,
    label: weekdayLabelsFull[zellaActiveWeekday],
    totalNet: 0,
    trades: 0,
    wins: 0,
    losses: 0,
    avgNet: 0,
    winRate: 0,
    successScore: 0,
  };
  const zellaActiveBreakeven = Math.max(0, zellaActiveDayData.trades - zellaActiveDayData.wins - zellaActiveDayData.losses);
  const selectedWeekdayKey = calendarViewState.selectedWeekdays
    ? [...calendarViewState.selectedWeekdays].sort((a, b) => a - b).join(",")
    : "";
  const weekdayScoreListColoredHtml = weekdayLabelsFull
    .map((label, idx) => {
      const score = weekdayScores[idx];
      const tone =
        score > zellaScore + 0.05 ? "calendar-zella-score-row--good" : score < zellaScore - 0.05 ? "calendar-zella-score-row--bad" : "";
      const extremeTone = score > 75 ? " calendar-zella-score-row--extreme-good" : score < 49 ? " calendar-zella-score-row--extreme-bad" : "";
      const isSelected = zellaActiveWeekday === idx;
      return `<div class="calendar-zella-score-row ${tone}${extremeTone}${isSelected ? " calendar-zella-score-row--selected" : ""}" data-zella-weekday="${idx}">
  <span>${label}</span>
  <strong>${score.toFixed(1)}</strong>
</div>`;
    })
    .join("");
  const topWeekdaysKey = topWeekdays.map((d) => d.weekdayIndex).sort((a, b) => a - b).join(",");
  const worstWeekdaysKey = worstWeekdays.map((d) => d.weekdayIndex).sort((a, b) => a - b).join(",");

  const renderWeekdayRankingRows = (rowsToRender: typeof weekdayStatsWithScore) =>
    rowsToRender
      .map(
        (day, idx) => `<div class="calendar-summary-rank-row${selectedWeekdayKey === String(day.weekdayIndex) ? " calendar-summary-rank-row--selected" : ""}" data-calendar-weekday="${day.weekdayIndex}">
  <span class="calendar-summary-rank-index">${idx + 1}</span>
  <span class="calendar-summary-rank-label">${day.label}</span>
  <span class="calendar-summary-rank-meta">${day.trades} positions • WR ${percentStr(day.winRate)} • net ${moneySigned(day.totalNet)}</span>
</div>`,
      )
      .join("");
  const compareCalendarDetailRows = (a: PositionRecord, b: PositionRecord, includeDayColumn: boolean) => {
    const aClose = a.closeTime ?? a.openTime;
    const bClose = b.closeTime ?? b.openTime;
    const key = calendarDetailsSortState.key;
    let cmp = 0;
    if (key === "ticket") cmp = a.ticket.localeCompare(b.ticket);
    else if (key === "market") cmp = a.symbol.localeCompare(b.symbol);
    else if (key === "side") cmp = a.side.localeCompare(b.side);
    else if (key === "volume") cmp = a.volume - b.volume;
    else if (key === "pnl") cmp = a.profit - b.profit;
    else if (key === "close") cmp = aClose.getTime() - bClose.getTime();
    else if (key === "day") cmp = includeDayColumn ? aClose.toISOString().slice(0, 10).localeCompare(bClose.toISOString().slice(0, 10)) : 0;
    if (cmp === 0) cmp = aClose.getTime() - bClose.getTime();
    return calendarDetailsSortState.direction === "asc" ? cmp : -cmp;
  };
  const renderCalendarSortHeader = (label: string, key: CalendarDetailsSortKey) => {
    const isActive = calendarDetailsSortState.key === key;
    const arrow = isActive ? (calendarDetailsSortState.direction === "asc" ? "↑" : "↓") : "↕";
    return `<th><button type="button" class="calendar-sort-btn${isActive ? " calendar-sort-btn--active" : ""}" data-calendar-sort-key="${key}">${label}<span>${arrow}</span></button></th>`;
  };
  const renderCalendarDayDetailsHtml = (dayKey: string, dayNet: number) => {
    const rowsForDay = [...(dayPositionsMap.get(dayKey) ?? [])].sort((a, b) => compareCalendarDetailRows(a, b, false));
    const dayRowsHtml = rowsForDay
      .slice(0, 20)
      .map(
        (r, idx) => {
          const pnlClass =
            classifyNet(r.profit, beUsd) === "be"
              ? "breakeven"
              : r.profit >= 0
                ? "profit"
                : "loss";
          return `<tr class="calendar-day-details-row" style="animation-delay:${idx * 28}ms">
  <td>${r.ticket}</td>
  <td>${r.symbol}</td>
  <td>${r.side.toUpperCase()}</td>
  <td>${r.volume.toFixed(2)}</td>
  <td>${formatDateTimeText(r.closeTime ?? r.openTime)}</td>
  <td><span class="pnl-pill ${pnlClass}">${moneySigned(r.profit)} USD</span></td>
</tr>`;
        },
      )
      .join("");
    return `<div class="calendar-day-details-head">
  <strong>${dayKey}</strong>
  <span>${rowsForDay.length} positions • Net ${moneySigned(dayNet)} USD</span>
</div>
<div class="calendar-day-details-table-wrap">
  <table class="calendar-day-details-table">
    <thead><tr>${renderCalendarSortHeader("Ticket", "ticket")}${renderCalendarSortHeader("Market", "market")}${renderCalendarSortHeader("Side", "side")}${renderCalendarSortHeader("Vol", "volume")}${renderCalendarSortHeader("Close", "close")}${renderCalendarSortHeader("PnL", "pnl")}</tr></thead>
    <tbody>${dayRowsHtml || `<tr><td colspan="6">No positions for this day.</td></tr>`}</tbody>
  </table>
</div>`;
  };
  const renderCalendarWeekdayDetailsHtml = (weekdays: number[]) => {
    const rowsForSelection = rows
      .filter((r) => weekdays.includes(((r.closeTime ?? r.openTime).getDay() + 6) % 7))
      .sort((a, b) => compareCalendarDetailRows(a, b, true));
    const totalNet = rowsForSelection.reduce((sum, r) => sum + r.profit, 0);
    const weekdayNames = weekdays
      .slice()
      .sort((a, b) => a - b)
      .map((i) => weekdayLabelsFull[i])
      .join(", ");
    const dayRowsHtml = rowsForSelection
      .slice(0, 500)
      .map(
        (r, idx) => {
          const pnlClass =
            classifyNet(r.profit, beUsd) === "be"
              ? "breakeven"
              : r.profit >= 0
                ? "profit"
                : "loss";
          return `<tr class="calendar-day-details-row" style="animation-delay:${idx * 10}ms">
  <td>${formatDateTimeText(r.closeTime ?? r.openTime).slice(0, 10)}</td>
  <td>${r.ticket}</td>
  <td>${r.symbol}</td>
  <td>${r.side.toUpperCase()}</td>
  <td>${r.volume.toFixed(2)}</td>
  <td>${formatDateTimeText(r.closeTime ?? r.openTime)}</td>
  <td><span class="pnl-pill ${pnlClass}">${moneySigned(r.profit)} USD</span></td>
</tr>`;
        },
      )
      .join("");
    return `<div class="calendar-day-details-head">
  <strong>Weekdays: ${weekdayNames || "-"}</strong>
  <span>${rowsForSelection.length} positions • Net ${moneySigned(totalNet)} USD</span>
</div>
<div class="calendar-day-details-table-wrap">
  <table class="calendar-day-details-table">
    <thead><tr>${renderCalendarSortHeader("Day", "day")}${renderCalendarSortHeader("Ticket", "ticket")}${renderCalendarSortHeader("Market", "market")}${renderCalendarSortHeader("Side", "side")}${renderCalendarSortHeader("Vol", "volume")}${renderCalendarSortHeader("Close", "close")}${renderCalendarSortHeader("PnL", "pnl")}</tr></thead>
    <tbody>${dayRowsHtml || `<tr><td colspan="7">No positions for the selected weekday range.</td></tr>`}</tbody>
  </table>
</div>`;
  };
  const calendarDetailsDefaultHtml = `<div class="calendar-day-details-head">
  <strong>Click a day</strong>
  <span>See position breakdown after clicking a day or a weekday ranking row.</span>
</div>`;
  let calendarDetailsInitialHtml = calendarDetailsDefaultHtml;
  if (calendarDetailsState.mode === "weekday") {
    calendarDetailsInitialHtml = renderCalendarWeekdayDetailsHtml(calendarDetailsState.weekdays);
  } else if (calendarDetailsState.mode === "day") {
    const dayKey = calendarDetailsState.dayKey;
    const dayData = dayStats.find((d) => d.dayKey === dayKey);
    calendarDetailsInitialHtml = dayData
      ? renderCalendarDayDetailsHtml(dayData.dayKey, dayData.net)
      : calendarDetailsDefaultHtml;
  }
  const daysHtml = activeMonth
    ? activeMonth.weeks
        .flatMap((week) =>
          week.map((cell) => {
            if (cell.kind === "empty" || !cell.day) return `<div class="calendar-day calendar-day--empty"></div>`;
            const day = cell.day;
            const isActive = activeDayMap.get(day.dayKey) ?? false;
            const statusClass =
              day.outcome === "win" ? "calendar-day--win" : day.outcome === "loss" ? "calendar-day--loss" : "calendar-day--be";
            const badge =
              bestDay && day.dayKey === bestDay.dayKey
                ? `<span class="calendar-day-badge calendar-day-badge--best" title="Best day">${CALENDAR_ICON_BEST_BADGE}</span>`
                : worstDay && day.dayKey === worstDay.dayKey
                  ? `<span class="calendar-day-badge calendar-day-badge--worst" title="Worst day">${CALENDAR_ICON_WORST_BADGE}</span>`
                  : "";
            const rankClass =
              bestDay && day.dayKey === bestDay.dayKey
                ? " calendar-day--best"
                : worstDay && day.dayKey === worstDay.dayKey
                  ? " calendar-day--worst"
                  : "";
            const weekdayIndex = (day.date.getDay() + 6) % 7;
            const weekdayMatched =
              !calendarViewState.selectedWeekdays || calendarViewState.selectedWeekdays.includes(weekdayIndex);
            const dayMatched = !calendarViewState.selectedDayKey || calendarViewState.selectedDayKey === day.dayKey;
            const dayDetailsHtml = renderCalendarDayDetailsHtml(day.dayKey, day.net);
            return `<div class="calendar-day ${statusClass}${rankClass}${isActive ? "" : " calendar-day--dim"}${weekdayMatched ? "" : " calendar-day--weekday-off"}${dayMatched ? "" : " calendar-day--weekday-off"}" data-calendar-day="${day.dayKey}" data-calendar-day-details="${encodeURIComponent(dayDetailsHtml)}" title="${day.dayKey} • Net ${moneySigned(day.net)} USD • Trades ${day.trades} • WR ${percentStr(day.winRate)} • AVG vol ${day.avgVolume.toFixed(2)}">
  <div class="calendar-day-top"><div class="calendar-day-num">${day.date.getDate()}</div>${badge}</div>
  <div class="calendar-day-net">${moneySigned(day.net)}</div>
  <div class="calendar-day-meta">WR ${percentStr(day.winRate)}</div>
</div>`;
          }),
        )
        .join("")
    : `<div class="calendar-empty muted">No calendar data in the current range.</div>`;

  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Calendar</h2>
          <p>Daily strategy results view based on positions after global filters.</p>
        </div>
      </header>
      <div class="overview-page calendar-page">
        <article class="overview-stat-card glass calendar-card">
          <div class="calendar-header">
            <button id="calendar-prev-month" type="button" class="calendar-nav-btn" ${monthIndex <= 0 ? "disabled" : ""}>← Previous</button>
            <h3>${activeMonth ? activeMonth.monthLabel : "No data"}</h3>
            <button id="calendar-next-month" type="button" class="calendar-nav-btn" ${monthIndex >= monthCount - 1 ? "disabled" : ""}>Next →</button>
          </div>
          <div class="calendar-weekdays ${calendarViewState.hideWeekends ? "calendar-weekdays--workweek" : ""}">
            ${weekLabels.map((w) => `<span>${w}</span>`).join("")}
          </div>
          <div class="calendar-grid ${calendarViewState.hideWeekends ? "calendar-grid--workweek" : ""}">
            ${daysHtml}
          </div>
          <section id="calendar-day-details" class="calendar-day-details glass">
            ${calendarDetailsInitialHtml}
            <button id="calendar-day-details-reset" class="calendar-day-details-reset-btn" type="button">Clear preview</button>
          </section>
        </article>
        <section class="calendar-highlight-grid">
          <article class="overview-stat-card glass calendar-highlight-card calendar-highlight-card--best${
            calendarViewState.selectedDayKey && bestOverallDay && calendarViewState.selectedDayKey === bestOverallDay.dayKey
              ? " calendar-highlight-card--selected"
              : ""
          }" ${
            bestOverallDay
              ? `data-calendar-day="${bestOverallDay.dayKey}" data-calendar-day-details="${encodeURIComponent(renderCalendarDayDetailsHtml(bestOverallDay.dayKey, bestOverallDay.net))}"`
              : ""
          }>
            <span class="calendar-highlight-icon" aria-hidden="true">${CALENDAR_ICON_BEST_PANEL}</span>
            <div class="overview-stat-title">Best day</div>
            <div class="overview-primary-value">${bestOverallDay ? bestOverallDay.dayKey : "-"}</div>
            <p class="muted calendar-summary-meta">${bestOverallDay ? `${moneySigned(bestOverallDay.net)} • WR ${percentStr(bestOverallDay.winRate)} • ${bestOverallDay.trades} positions` : "No data"}</p>
          </article>
          <article class="overview-stat-card glass calendar-highlight-card calendar-highlight-card--worst${
            calendarViewState.selectedDayKey && worstOverallDay && calendarViewState.selectedDayKey === worstOverallDay.dayKey
              ? " calendar-highlight-card--selected"
              : ""
          }" ${
            worstOverallDay
              ? `data-calendar-day="${worstOverallDay.dayKey}" data-calendar-day-details="${encodeURIComponent(renderCalendarDayDetailsHtml(worstOverallDay.dayKey, worstOverallDay.net))}"`
              : ""
          }>
            <span class="calendar-highlight-icon" aria-hidden="true">${CALENDAR_ICON_WORST_PANEL}</span>
            <div class="overview-stat-title">Worst day</div>
            <div class="overview-primary-value">${worstOverallDay ? worstOverallDay.dayKey : "-"}</div>
            <p class="muted calendar-summary-meta">${worstOverallDay ? `${moneySigned(worstOverallDay.net)} • WR ${percentStr(worstOverallDay.winRate)} • ${worstOverallDay.trades} positions` : "No data"}</p>
          </article>
        </section>
        <section class="calendar-summary-grid">
          <article class="overview-stat-card glass calendar-summary-card calendar-summary-card--best calendar-summary-card--left${selectedWeekdayKey === topWeekdaysKey ? " calendar-summary-card--selected" : ""}" data-calendar-weekdays="${topWeekdaysKey}">
            <div class="calendar-summary-ranking">
              <div class="calendar-summary-ranking-title">Top 3 weekdays (successful day score)</div>
              ${renderWeekdayRankingRows(topWeekdays)}
            </div>
          </article>
          <article class="overview-stat-card glass calendar-summary-card calendar-summary-card--worst calendar-summary-card--right${selectedWeekdayKey === worstWeekdaysKey ? " calendar-summary-card--selected" : ""}" data-calendar-weekdays="${worstWeekdaysKey}">
            <div class="calendar-summary-ranking">
              <div class="calendar-summary-ranking-title">Bottom 3 weekdays (successful day score)</div>
              ${renderWeekdayRankingRows(worstWeekdays)}
            </div>
          </article>
        </section>
        <section class="calendar-extra-grid">
          <article class="overview-stat-card glass calendar-extra-card">
            ${overviewV2StatHead("Daily score (7 weekdays)", dailyScoreInfo)}
            <div class="calendar-zella-wrap">
              <div class="calendar-zella-main">
                <div class="calendar-zella-score-list">
                  ${weekdayScoreListColoredHtml}
                </div>
                <div class="calendar-zella-chart-wrap">
                  <svg class="calendar-zella-chart" viewBox="0 0 360 360" role="img" aria-label="Weekday score radar">
                    ${radarGrid}
                    ${radarAxes}
                    <polygon class="calendar-zella-shape" points="${radarDataPoints}" />
                    ${radarDots}
                    ${radarLabels}
                  </svg>
                  <div id="calendar-zella-tooltip" class="calendar-zella-tooltip" hidden></div>
                </div>
                <article class="calendar-zella-day-panel">
                  <div class="calendar-zella-day-title">${zellaActiveDayData.label}</div>
                  <div class="calendar-zella-day-score">${zellaActiveDayData.successScore.toFixed(1)}</div>
                  <div class="calendar-zella-day-grid">
                    <div class="calendar-zella-day-item"><span>Positions</span><strong>${zellaActiveDayData.trades}</strong></div>
                    <div class="calendar-zella-day-item"><span>Win rate</span><strong>${percentStr(zellaActiveDayData.winRate)}</strong></div>
                    <div class="calendar-zella-day-item"><span>Net</span><strong>${moneySigned(zellaActiveDayData.totalNet)} USD</strong></div>
                    <div class="calendar-zella-day-item"><span>AVG net</span><strong>${moneySigned(zellaActiveDayData.avgNet)} USD</strong></div>
                    <div class="calendar-zella-day-item"><span>Win / Loss</span><strong>${zellaActiveDayData.wins} / ${zellaActiveDayData.losses}</strong></div>
                    <div class="calendar-zella-day-item"><span>BE</span><strong>${zellaActiveBreakeven}</strong></div>
                  </div>
                </article>
              </div>
              <div class="calendar-zella-footer">
                <div>
                  <div class="muted">Average weekly score</div>
                  <strong>${zellaScore.toFixed(2)}</strong>
                </div>
              </div>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card calendar-ai-placeholder-card" aria-label="AI tips premium placeholder">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Tips - Weekly calendar</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Preview of AI recommendations for weekdays:</p>
              <ul class="overview-v2-ai-list">
                <li>Strongest days by score and result stability.</li>
                <li>Days requiring lower volume or tighter entry plans.</li>
                <li>Alerts when day quality falls below recent-week average.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Not available yet</strong>
              <span>Unlock Premium to get full AI tips for the calendar.</span>
            </div>
          </article>
        </section>
      </div>`;
}

const formatOverviewV2DateTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${d.toISOString().slice(0, 10)} ${d.toTimeString().slice(0, 5)}`;
};

const moneySigned = (n: number): string => `${n >= 0 ? "+" : "−"}${money(Math.abs(n))}`;

function renderPsychologyView(): string {
  const beUsd = loadOverviewBreakEvenUsd();
  const startingBalanceForChart = loadOverviewCapitalBase() ?? 0;
  const rows = getFilteredPositions();
  const orderedRows = [...rows].sort((a, b) => {
    const aClose = a.closeTime?.getTime();
    const bClose = b.closeTime?.getTime();
    const aKey = aClose != null && !Number.isNaN(aClose) ? [0, aClose] : [1, a.openTime.getTime()];
    const bKey = bClose != null && !Number.isNaN(bClose) ? [0, bClose] : [1, b.openTime.getTime()];
    if (aKey[0] !== bKey[0]) return aKey[0] - bKey[0];
    return aKey[1] - bKey[1];
  });
  if (!orderedRows.length) {
    return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Psychological insight</h2>
          <p>Analysis of result behavior depending on account state before entry.</p>
        </div>
      </header>
      <div class="overview-page overview-page-v2">
        <div class="overview-empty glass">
          <p>No positions for current filters or document.</p>
          <p class="muted">Go to <strong>My Trades</strong>, import a statement, or load a sample.</p>
        </div>
      </div>`;
  }
  const plusRows: PositionRecord[] = [];
  const minusRows: PositionRecord[] = [];
  {
    let running = startingBalanceForChart;
    for (const row of orderedRows) {
      const before = running;
      if (before > startingBalanceForChart) plusRows.push(row);
      else if (before < startingBalanceForChart) minusRows.push(row);
      running += row.profit;
    }
  }
  const toInputs = (src: PositionRecord[]) =>
    src.map((r) => ({
      profit: r.profit,
      openTime: r.openTime,
      closeTime: r.closeTime,
      volume: r.volume,
    }));
  const plusStats = computeOverviewStats(toInputs(plusRows), beUsd);
  const minusStats = computeOverviewStats(toInputs(minusRows), beUsd);
  const minSample = Math.min(plusStats.tradeCount, minusStats.tradeCount);
  const sampleConfidence = Math.min(1, Math.sqrt(Math.max(0, minSample) / 20));
  const rrValue = (s: ReturnType<typeof computeOverviewStats>) =>
    s.avgLoss > 0 ? s.avgWinLossRatio.toFixed(2) : s.avgWin > 0 ? "INF" : "0.00";
  /**
   * Uniwersalna istotność odchylenia:
   * - normalizacja do skali metryki (delta / max(|a|, |b|)),
   * - korekta o liczebność mniejszej próby (+/-), aby małe sample nie dawały "istotne".
   */
  const deviationAssessment = (a: number, b: number): { label: string; level: "low" | "mid" | "high" } => {
    const scale = Math.max(Math.abs(a), Math.abs(b), 1e-6);
    const normalized = Math.abs(a - b) / scale;
    const score = normalized * sampleConfidence;
    if (score < 0.08) return { label: "Odchylenie: niskie", level: "low" };
    if (score < 0.2) return { label: "Odchylenie: umiarkowane", level: "mid" };
    return { label: "Odchylenie: istotne", level: "high" };
  };
  const avgConcurrentAtEntry = (subset: PositionRecord[]): number => {
    if (!subset.length) return 0;
    const countAt = (t: number) =>
      subset.filter((r) => {
        const start = r.openTime.getTime();
        const end = (r.closeTime ?? r.openTime).getTime();
        return start <= t && end >= t;
      }).length;
    const total = subset.reduce((sum, r) => sum + countAt(r.openTime.getTime()), 0);
    return total / subset.length;
  };
  const avgHoldingHours = (subset: PositionRecord[]): number => {
    if (!subset.length) return 0;
    const totalMs = subset.reduce((sum, r) => {
      const end = (r.closeTime ?? r.openTime).getTime();
      const start = r.openTime.getTime();
      return sum + Math.max(0, end - start);
    }, 0);
    return totalMs / subset.length / 3600000;
  };
  const marketMixTop = (subset: PositionRecord[]): string => {
    if (!subset.length) return "No data";
    const m = new Map<string, number>();
    for (const r of subset) m.set(r.symbol, (m.get(r.symbol) ?? 0) + 1);
    const total = subset.length;
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([sym, n]) => `${sym} ${((n / total) * 100).toFixed(0)}%`)
      .join(" · ");
  };
  const marketDiversityIndex = (subset: PositionRecord[]): number => {
    if (!subset.length) return 0;
    const m = new Map<string, number>();
    for (const r of subset) m.set(r.symbol, (m.get(r.symbol) ?? 0) + 1);
    const total = subset.length;
    let hhi = 0;
    m.forEach((n) => {
      const p = n / total;
      hhi += p * p;
    });
    return hhi;
  };
  const plusConcurrent = avgConcurrentAtEntry(plusRows);
  const minusConcurrent = avgConcurrentAtEntry(minusRows);
  const plusHoldH = avgHoldingHours(plusRows);
  const minusHoldH = avgHoldingHours(minusRows);
  const plusRr = plusStats.avgLoss > 0 ? plusStats.avgWinLossRatio : plusStats.avgWin > 0 ? Number.POSITIVE_INFINITY : 0;
  const minusRr = minusStats.avgLoss > 0 ? minusStats.avgWinLossRatio : minusStats.avgWin > 0 ? Number.POSITIVE_INFINITY : 0;
  const plusMix = marketMixTop(plusRows);
  const minusMix = marketMixTop(minusRows);
  const plusHhi = marketDiversityIndex(plusRows);
  const minusHhi = marketDiversityIndex(minusRows);
  const cmpTone = (delta: number) => (delta > 0 ? "+" : delta < 0 ? "−" : "±");
  const finite = (v: number) => Number.isFinite(v) ? v : 0;
  const devVol = deviationAssessment(plusStats.avgVolume, minusStats.avgVolume);
  const devConcurrent = deviationAssessment(plusConcurrent, minusConcurrent);
  const devHold = deviationAssessment(plusHoldH, minusHoldH);
  const devRr = deviationAssessment(finite(plusRr), finite(minusRr));
  const devMix = deviationAssessment(plusHhi, minusHhi);
  const psychGridRows = [
    {
      label: "Average volume",
      plusVal: plusStats.avgVolume.toFixed(2),
      minusVal: minusStats.avgVolume.toFixed(2),
      neutralVal: `${cmpTone(plusStats.avgVolume - minusStats.avgVolume)}${Math.abs(plusStats.avgVolume - minusStats.avgVolume).toFixed(2)}`,
      neutralSub: devVol.label,
      neutralTone: devVol.level,
    },
    {
      label: "Avg concurrent positions",
      plusVal: plusConcurrent.toFixed(2),
      minusVal: minusConcurrent.toFixed(2),
      neutralVal: `${cmpTone(plusConcurrent - minusConcurrent)}${Math.abs(plusConcurrent - minusConcurrent).toFixed(2)}`,
      neutralSub: devConcurrent.label,
      neutralTone: devConcurrent.level,
    },
    {
      label: "Avg position duration",
      plusVal: `${plusHoldH.toFixed(2)} h`,
      minusVal: `${minusHoldH.toFixed(2)} h`,
      neutralVal: `${cmpTone(plusHoldH - minusHoldH)}${Math.abs(plusHoldH - minusHoldH).toFixed(2)} h`,
      neutralSub: devHold.label,
      neutralTone: devHold.level,
    },
    {
      label: "Average Risk : Reward",
      plusVal: rrValue(plusStats),
      minusVal: rrValue(minusStats),
      neutralVal: `${cmpTone(finite(plusRr) - finite(minusRr))}${Math.abs(finite(plusRr) - finite(minusRr)).toFixed(2)}`,
      neutralSub: devRr.label,
      neutralTone: devRr.level,
    },
    {
      label: "Market mix (TOP3)",
      plusVal: plusMix,
      minusVal: minusMix,
      neutralVal: `${cmpTone(minusHhi - plusHhi)}${Math.abs(minusHhi - plusHhi).toFixed(3)}`,
      neutralSub: devMix.label,
      neutralTone: devMix.level,
    },
  ];
  const psychGridBoxes = psychGridRows
    .map(
      (r) => `<article class="overview-stat-card glass psych-grid-box psych-grid-box--plus">
  <div class="psych-grid-box-title">${escapeHtml(r.label)}</div>
  <div class="psych-grid-box-value">${escapeHtml(r.plusVal)}</div>
</article>
<article class="overview-stat-card glass psych-grid-box psych-grid-box--neutral psych-grid-box--neutral-${r.neutralTone}">
  <div class="psych-grid-box-title">${escapeHtml(r.label)}</div>
  <div class="psych-grid-box-value">${escapeHtml(r.neutralVal)}</div>
</article>
<article class="overview-stat-card glass psych-grid-box psych-grid-box--minus">
  <div class="psych-grid-box-title">${escapeHtml(r.label)}</div>
  <div class="psych-grid-box-value">${escapeHtml(r.minusVal)}</div>
</article>`,
    )
    .join("");
  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Psychological insight</h2>
          <p>Do better decisions appear when the account is above baseline or under pressure.</p>
        </div>
      </header>
      <div class="overview-page overview-page-v2">
        <article class="overview-stat-card glass psych-stage-card">
          ${renderPsychologyTimelineChartHtml(orderedRows, startingBalanceForChart)}
          <div class="psych-legend psych-legend--chart" role="note" aria-label="Psychological chart color legend">
            <span class="psych-legend-item"><i class="psych-legend-dot psych-legend-dot--plus" aria-hidden="true"></i>Green zone/line: balance above starting point (account in profit)</span>
            <span class="psych-legend-item"><i class="psych-legend-dot psych-legend-dot--minus" aria-hidden="true"></i>Red zone/line: balance below starting point (account under water)</span>
          </div>
        </article>
        <div class="psych-grid-head" aria-hidden="true">
          <span>Account in profit</span>
          <span>Comparison</span>
          <span>Account in loss</span>
        </div>
        <section class="psych-grid-3x5" aria-label="Psychology grid 3 columns x 5 rows">
          ${psychGridBoxes}
        </section>
        <div class="psych-legend psych-legend--grid" role="note" aria-label="Psychological box color legend">
          <span class="psych-legend-item"><i class="psych-legend-dot psych-legend-dot--plus" aria-hidden="true"></i>Left column (green): metrics from periods when account was in profit</span>
          <span class="psych-legend-item"><i class="psych-legend-dot psych-legend-dot--neutral" aria-hidden="true"></i>Middle column (neutral): plus vs minus delta; green glow = smaller deviation</span>
          <span class="psych-legend-item"><i class="psych-legend-dot psych-legend-dot--minus" aria-hidden="true"></i>Right column (red): metrics from periods when account was in loss; red pulse = significant deviation</span>
        </div>
        <div class="overview-v2-ai-grid" aria-label="AI insights premium preview for psychology">
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Insights - Keep doing</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Strong psychological behaviors detected in data:</p>
              <ul class="overview-v2-ai-list">
                <li>More stable results appear after streaks with lower simultaneous position exposure.</li>
                <li>Better decision quality appears with more consistent RR discipline.</li>
                <li>Positive periods show a more repeatable market-selection profile.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Unlock full AI recommendations for trading psychology.</span>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Insights - Eliminate</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Potential sources of decision quality degradation:</p>
              <ul class="overview-v2-ai-list">
                <li>Volume swings after losing streaks increase instability and deepen deviations.</li>
                <li>Under pressure, losing positions are more often closed too late.</li>
                <li>Largest drawdowns appear when moving away from repeatable entry rules.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Unlock full AI recommendations for trading psychology.</span>
            </div>
          </article>
        </div>
      </div>`;
}

/**
 * Overview v2: osobny widok inspirowany FACEIT (interaktywny wykres z hover + okno 50 pozycji).
 */
function renderOverviewV2View(): string {
  const beUsd = loadOverviewBreakEvenUsd();
  const capitalBase = loadOverviewCapitalBase();
  const startingBalanceForChart = capitalBase ?? 0;
  const rows = getFilteredPositions();
  const rowInputs = rows.map((r) => ({
    profit: r.profit,
    openTime: r.openTime,
    closeTime: r.closeTime,
    volume: r.volume,
  }));
  const s = computeOverviewStats(rowInputs, beUsd);
  if (s.tradeCount === 0) {
    return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Overview</h2>
          <p>New interactive statistics view inspired by FACEIT style.</p>
        </div>
      </header>
      <div class="overview-page">
        <div class="overview-empty glass">
          <p>No positions for current filters or document.</p>
          <p class="muted">Go to <strong>My Trades</strong>, import a statement, or load a sample.</p>
        </div>
      </div>`;
  }

  const orderedRows = [...rows].sort((a, b) => {
    const aClose = a.closeTime?.getTime();
    const bClose = b.closeTime?.getTime();
    const aKey = aClose != null && !Number.isNaN(aClose) ? [0, aClose] : [1, a.openTime.getTime()];
    const bKey = bClose != null && !Number.isNaN(bClose) ? [0, bClose] : [1, b.openTime.getTime()];
    if (aKey[0] !== bKey[0]) return aKey[0] - bKey[0];
    return aKey[1] - bKey[1];
  });

  const maxRangeStart = Math.max(0, orderedRows.length - OVERVIEW_V2_WINDOW_SIZE);
  overviewV2RangeStart = Math.max(0, Math.min(overviewV2RangeStart, maxRangeStart));
  const visibleRows = orderedRows.slice(overviewV2RangeStart, overviewV2RangeStart + OVERVIEW_V2_WINDOW_SIZE);
  const visibleRowsByIndex = new Map(visibleRows.map((row) => [row.index, row]));
  const visibleFrom = overviewV2RangeStart + 1;
  const visibleTo = overviewV2RangeStart + visibleRows.length;
  const visibleInputs = visibleRows.map((r) => ({
    index: r.index,
    symbol: r.symbol,
    profit: r.profit,
    openTime: r.openTime,
    closeTime: r.closeTime,
    volume: r.volume,
  }));

  const chart = buildInteractiveBalanceChartModel(visibleInputs, startingBalanceForChart, beUsd);
  const endBalance = chart?.points.length
    ? chart.points[chart.points.length - 1].balanceAfter
    : startingBalanceForChart;
  const initialGlowClass =
    endBalance > startingBalanceForChart
      ? "overview-v2-chart-wrap--pos"
      : endBalance < startingBalanceForChart
        ? "overview-v2-chart-wrap--neg"
        : "overview-v2-chart-wrap--neutral";
  const L = chart ? chart.chartLeft : 86;
  const R = chart ? chart.chartRight : 1550;
  const chartBottom = chart ? chart.chartBottom : 248;
  const chartTop = chart ? chart.chartTop : 24;
  const ticks =
    chart?.yTicks
      .map(
        (tk) => `<g>
  <line x1="${L}" y1="${tk.y}" x2="${R}" y2="${tk.y}" class="overview-v2-grid-line" />
  <text x="${L - 12}" y="${tk.y + 4}" text-anchor="end" class="overview-v2-grid-label">${money(tk.value)}</text>
</g>`,
      )
      .join("") ?? "";
  const points =
    chart?.points
      .map((p) => {
        const pointRow = visibleRowsByIndex.get(p.index);
        const copyTvLine = pointRow ? encodeURIComponent(buildTradingViewTaskLine(pointRow)) : "";
        const markerWidth = 26;
        const markerHeight = 7;
        const markerX = p.x - markerWidth / 2;
        const markerStripTop = Math.min(chartBottom + 30, 300);
        const markerY = Math.min(markerStripTop + 8, 309);
        return `<rect
  x="${markerX}"
  y="${markerY}"
  width="${markerWidth}"
  height="${markerHeight}"
  rx="4"
  ry="4"
  class="overview-v2-point overview-v2-point--${p.classification}"
  tabindex="0"
  role="button"
  aria-label="Position ${p.index}, ${p.symbol}, result ${moneySigned(p.profit)} USD - click to copy position format to TradingView"
  data-chart-x="${p.x}"
  data-index="${p.index}"
  data-symbol="${escapeHtml(p.symbol)}"
  data-profit="${p.profit}"
  data-balance="${p.balanceAfter}"
  data-time="${escapeHtml(p.timeLabel)}"
  data-copy-tv-line="${copyTvLine}"
></rect>`;
      })
      .join("") ?? "";

  const rangeControl =
    orderedRows.length > OVERVIEW_V2_WINDOW_SIZE
      ? `<div class="overview-v2-range">
  <label for="overview-v2-range-input">Range (max 50 positions): <strong class="overview-v2-range-active">${visibleFrom}-${visibleTo}</strong> / ${orderedRows.length}</label>
  <input id="overview-v2-range-input" type="range" min="0" max="${maxRangeStart}" step="1" value="${overviewV2RangeStart}" aria-label="Move Overview chart position window" />
</div>`
      : `<div class="overview-v2-range overview-v2-range--static">Range: ${visibleFrom}-${visibleTo} / ${orderedRows.length}</div>`;
  const pfDisplay = s.profitFactor >= 999 ? "INF" : s.profitFactor.toFixed(2);
  const rfDisplay = s.recoveryFactor >= 999 ? "INF" : s.recoveryFactor.toFixed(2);
  const avgWinLossDisplay = s.avgLoss > 0 ? s.avgWinLossRatio.toFixed(2) : s.avgWin > 0 ? "INF" : "0.00";
  const netInfo: OverviewInfoSpec = {
    formula: "total net = sum of all position profits after filters",
    comment: "Final net result for the current range (after filters and selected statement).",
  };
  const wrInfo: OverviewInfoSpec = {
    formula: "wins / (wins + losses) * 100",
    comment: "Win rate calculated without break-even; BE is excluded from denominator.",
  };
  const expInfo: OverviewInfoSpec = {
    formula: "expectancy = net profit / number of positions",
    comment: "Average result per 1 position in the current filter range.",
  };
  const pfInfo: OverviewInfoSpec = {
    formula: "profit factor = sum of profits / absolute sum of losses",
    comment: "How many units of profit fall on 1 unit of loss.",
  };
  const avgInfo: OverviewInfoSpec = {
    formula: "avg win/loss = average win / average loss",
    comment: "Relation between average win size and average loss size (+ avg BE for context).",
  };
  const recInfo: OverviewInfoSpec = {
    formula: "recovery factor = net profit / max drawdown",
    comment: "Evaluation of ability to recover drawdown.",
  };

  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Overview</h2>
          <p>Interactive balance/net history chart - hover shows single-position details.</p>
        </div>
      </header>
      <div class="overview-page overview-page-v2">
        <div class="overview-v2-kpis">
          <article class="overview-stat-card glass">${overviewV2StatHead("Net result", netInfo)}<div class="overview-primary-value">${moneySigned(s.totalNet)}</div></article>
          <article class="overview-stat-card glass">${overviewV2StatHead("Win rate", wrInfo)}<div class="overview-primary-value">${percentStr(s.tradeWinPct)}</div></article>
          <article class="overview-stat-card glass">${overviewV2StatHead("Expectancy", expInfo)}<div class="overview-primary-value">${moneySigned(s.expectancy)}</div></article>
        </div>
        <article class="overview-stat-card glass overview-v2-hero">
          <div class="overview-stat-head">
            <span class="overview-stat-title">Net result - interactive chart</span>
          </div>
          <div class="overview-v2-chart-wrap ${initialGlowClass}" data-start-balance="${startingBalanceForChart}" data-default-glow="${initialGlowClass}">
            <svg class="overview-equity-svg" viewBox="0 0 1600 320" width="100%" height="320" preserveAspectRatio="none" aria-hidden="true">
              ${ticks}
              <line x1="${L}" y1="${chartBottom}" x2="${R}" y2="${chartBottom}" class="overview-v2-axis-line" />
              <line x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-axis-line" />
              ${
                chart
                  ? `<polyline class="overview-balance-polyline overview-v2-polyline" fill="none" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" points="${chart.polylinePoints}" />
<line x1="${L}" y1="${Math.min(chartBottom + 30, 300)}" x2="${R}" y2="${Math.min(chartBottom + 30, 300)}" class="overview-v2-grid-line" />
<line id="overview-v2-crosshair" x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" class="overview-v2-crosshair" hidden />
${points}`
                  : ""
              }
            </svg>
            <div id="overview-v2-tooltip" class="overview-v2-tooltip" hidden></div>
          </div>
          ${rangeControl}
          <div class="overview-v2-legend" role="note" aria-label="Position status legend">
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--win" aria-hidden="true"></i>Profit</span>
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--be" aria-hidden="true"></i>Break-even</span>
            <span class="overview-v2-legend-item"><i class="overview-v2-legend-dot overview-v2-legend-dot--loss" aria-hidden="true"></i>Loss</span>
          </div>
        </article>
        <div class="overview-v2-empty-grid" aria-label="Space for additional statistics">
          <article class="overview-stat-card glass overview-v2-empty-card">
            ${overviewV2StatHead("Profit Factor", pfInfo)}
            <div class="overview-primary-value">${pfDisplay}</div>
            <div class="overview-v2-breakdown">
              <div class="overview-v2-break-row overview-v2-break-row--win"><span>Win</span><strong>${s.wins} • ${money(s.avgWin)}</strong></div>
              <div class="overview-v2-break-row overview-v2-break-row--loss"><span>Loss</span><strong>${s.losses} • ${money(s.avgLoss)}</strong></div>
              <div class="overview-v2-break-row overview-v2-break-row--be"><span>BE</span><strong>${s.breakeven} • ${money(Math.abs(s.avgBreakevenNet))}</strong></div>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-empty-card">
            ${overviewV2StatHead("Average win/loss", avgInfo)}
            <div class="overview-primary-value">${avgWinLossDisplay}</div>
            <div class="overview-v2-mini-cards">
              <div class="overview-v2-mini overview-v2-mini--win"><span>avg win</span><strong>${money(s.avgWin)}</strong></div>
              <div class="overview-v2-mini overview-v2-mini--be"><span>avg be</span><strong>${money(Math.abs(s.avgBreakevenNet))}</strong></div>
              <div class="overview-v2-mini overview-v2-mini--loss"><span>avg loss</span><strong>${money(s.avgLoss)}</strong></div>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-empty-card">
            ${overviewV2StatHead("Recovery Factor", recInfo)}
            <div class="overview-primary-value">${rfDisplay}</div>
            <div class="overview-v2-mini-cards">
              <div class="overview-v2-mini overview-v2-mini--win"><span>Net</span><strong>${moneySigned(s.totalNet)}</strong></div>
              <div class="overview-v2-mini overview-v2-mini--loss"><span>Max DD</span><strong>${money(s.maxDrawdown)}</strong></div>
            </div>
          </article>
        </div>
        <div class="overview-v2-ai-grid" aria-label="AI insights premium preview">
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Insights - Keep doing</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Strong strategy elements in this range:</p>
              <ul class="overview-v2-ai-list">
                <li>Best result stability appears on positions opened in the first half of the day.</li>
                <li>Average win-to-loss relation keeps a positive edge and supports positive expectancy.</li>
                <li>Best streaks appear on lower-volatility pairs with lower slippage.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Unlock full AI recommendations and optimization actions.</span>
            </div>
          </article>
          <article class="overview-stat-card glass overview-v2-ai-card">
            <div class="overview-v2-stat-head">
              <span class="overview-stat-title">AI Insights - Eliminate</span>
              <span class="overview-v2-ai-pill">AI+</span>
            </div>
            <div class="overview-v2-ai-content overview-v2-ai-content--blur">
              <p class="overview-v2-ai-intro">Areas reducing result quality:</p>
              <ul class="overview-v2-ai-list">
                <li>Part of losses concentrates after longer entry streaks without risk reset (overtrading).</li>
                <li>Higher-volume trades show a clearly weaker recovery profile after drawdown.</li>
                <li>Deepest DD appears when entering against dominant session direction.</li>
              </ul>
            </div>
            <div class="overview-v2-ai-overlay" aria-hidden="true">
              <strong>Available in Premium</strong>
              <span>Unlock full AI recommendations and optimization actions.</span>
            </div>
          </article>
        </div>
      </div>`;
}

/**
 * Widok Overview (inspirowany Manticore „Przegląd” / StatsCards mode=overview): KPI z pozycji po filtrach.
 */
function renderOverviewView(): string {
  const beUsd = loadOverviewBreakEvenUsd();
  const capitalBase = loadOverviewCapitalBase();
  const rows = getFilteredPositions();
  const rowInputs = rows.map((r) => ({
    profit: r.profit,
    openTime: r.openTime,
    closeTime: r.closeTime,
    volume: r.volume,
  }));
  const s = computeOverviewStats(rowInputs, beUsd);

  const pfDisplay = s.profitFactor >= 999 ? "INF" : s.profitFactor.toFixed(2);
  const rfDisplay = s.recoveryFactor >= 999 ? "INF" : s.recoveryFactor.toFixed(2);
  const netCls = s.totalNet > 0 ? "overview-hero-net--gain" : s.totalNet < 0 ? "overview-hero-net--loss" : "";
  const netPct =
    capitalBase !== null && capitalBase > 0 ? (s.totalNet / capitalBase) * 100 : null;
  const netPctStr =
    netPct !== null ? `${netPct >= 0 ? "+" : ""}${netPct.toFixed(2)}% vs starting balance` : "";
  const startingBalanceForChart = capitalBase ?? 0;
  const hasStartingBalance = capitalBase !== null && capitalBase > 0;
  const eq = buildBalanceChartModel(rowInputs, startingBalanceForChart);
  const balanceAtEnd = startingBalanceForChart + s.totalNet;
  const L = eq ? eq.chartLeft : 86;
  const R = eq ? eq.chartRight : 1550;
  const chartBottom = eq ? eq.chartBottom : 248;
  const chartTop = eq ? eq.chartTop : 24;
  const refLineY =
    eq && startingBalanceForChart > 0 && eq.maxY > eq.minY
      ? chartBottom -
        ((startingBalanceForChart - eq.minY) / (eq.maxY - eq.minY)) * (chartBottom - chartTop)
      : null;
  const eqTicksSvg =
    eq?.yTicks
      .map(
        (tk) =>
          `<g>
  <line x1="${L}" y1="${tk.y}" x2="${R}" y2="${tk.y}" stroke="rgba(148,163,184,0.18)" stroke-width="1" stroke-dasharray="4 6" />
  <text x="${L - 12}" y="${tk.y + 4}" text-anchor="end" fill="currentColor" style="font-size:12px;font-weight:700;opacity:0.78">${money(tk.value)}</text>
</g>`,
      )
      .join("") ?? "";
  const balanceRefLineSvg =
    refLineY !== null && Number.isFinite(refLineY)
      ? `<line x1="${L}" y1="${refLineY}" x2="${R}" y2="${refLineY}" stroke="rgba(43,103,249,0.38)" stroke-width="1" stroke-dasharray="8 8" aria-hidden="true" />`
      : "";
  const chartTitle = hasStartingBalance ? "Account balance (USD)" : "Cumulative net positions (USD)";
  const equitySvg =
    eq && rowInputs.length
      ? `<div class="overview-equity-wrap${hasStartingBalance ? " overview-equity-wrap--saldo" : " overview-equity-wrap--pnl-only"}">
  <svg class="overview-equity-svg" viewBox="0 0 1600 320" width="100%" height="320" preserveAspectRatio="none" aria-hidden="true">
    <text x="${L}" y="19" fill="currentColor" font-size="13" font-weight="700" opacity="0.88">${chartTitle}</text>
    ${eqTicksSvg}
    <line x1="${L}" y1="${chartBottom}" x2="${R}" y2="${chartBottom}" stroke="rgba(148,163,184,0.24)" stroke-width="1" />
    <line x1="${L}" y1="${chartTop}" x2="${L}" y2="${chartBottom}" stroke="rgba(148,163,184,0.18)" stroke-width="1" />
    ${balanceRefLineSvg}
    <polyline class="overview-balance-polyline" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" points="${eq.polylinePoints}" />
  </svg>
  <p class="overview-equity-kpi">
    ${
      hasStartingBalance
        ? `<strong>Ending balance (model):</strong> <span class="overview-equity-kpi-value">$${money(balanceAtEnd)}</span> <span class="muted">= starting balance + total net positions</span>`
        : `<strong>Y-axis = cumulative result only</strong> <span class="muted">(from 0 USD).</span> <strong>Enter starting balance</strong> above - then the curve and values represent <strong>account level</strong>, like in Manticore.`
    }
  </p>
  <p class="overview-equity-legend muted">
    Curve follows <strong>position closes</strong> (like account balance changes); no deposits/withdrawals from HTML.
    ${hasStartingBalance ? ` Blue line: starting level ${money(startingBalanceForChart)} USD.` : ""}
  </p>
</div>`
      : "";

  const winInfo: OverviewInfoSpec = {
    formula: "wins / (wins + losses) * 100",
    comment: `Main % shows classic WR without break-even. Breakdown below: Win / BE / Loss. BE range: +- ${money(beUsd)} USD.`,
  };
  const pfInfo: OverviewInfoSpec = {
    formula: "sum of profits / absolute sum of losses",
    comment: "Shows how many dollars of profit you generate per 1 dollar of loss.",
  };
  const avgWlInfo: OverviewInfoSpec = {
    formula: "average win / average loss",
    comment: "Bars and cards show the relation between average win and average loss.",
  };
  const volInfo: OverviewInfoSpec = {
    formula: "average lot in category = volume sum / number of positions with volume in category",
    comment:
      "Bar chart scales to max(avg Win, avg BE, avg Loss): each bar height is proportional to its average in that scale (it does not show trade volume share).",
  };
  const expInfo: OverviewInfoSpec = {
    formula: "net profit / number of positions",
    comment: "Average result per trade in the current filter range.",
  };
  const recInfo: OverviewInfoSpec = {
    formula: "net profit / max drawdown",
    comment: "How much net result the strategy generates relative to max drawdown (peak-trough on cumulative PnL).",
  };
  const netInfo: OverviewInfoSpec = {
    formula: "balance ~= starting balance + Σ net (ordered by close time)",
    comment:
      "Chart follows close order (like account balance), not open order. Enter starting balance and Y-axis shows account level; without it you see cumulative net from 0 USD. No deposits/withdrawals from HTML.",
  };

  const winRow = `${overviewStatHead("Win Rate", winInfo)}
        <div class="overview-card-body overview-winrate-body">
          <div class="overview-winrate-col">
            <div class="overview-primary-value">${percentStr(s.tradeWinPct)}</div>
            <div class="overview-slot-list">
              <div class="overview-slot-row overview-slot-row--win"><span class="overview-slot-label">Win</span><span>${percentStr(s.tradeWinPct)}</span></div>
              <div class="overview-slot-row overview-slot-row--be"><span class="overview-slot-label">BE</span><span>${percentStr(s.breakevenSharePct)}</span></div>
              <div class="overview-slot-row overview-slot-row--loss"><span class="overview-slot-label">Loss</span><span>${percentStr(s.lossSharePct)}</span></div>
            </div>
          </div>
          <div class="overview-winrate-gauge">${renderOverviewGaugeHtml(s.wins, s.breakeven, s.losses)}</div>
        </div>`;

  const avgWinLossBadge = s.avgWinLossRatio >= 1 ? "profit dominates" : "loss dominates";
  const avgWinLossBadgeCls =
    s.avgWinLossRatio >= 1 ? "overview-ratio-badge overview-ratio-badge--profit" : "overview-ratio-badge overview-ratio-badge--lossdom";
  const avgWinBar = s.avgWinBarWidth;
  const avgLossBar = s.avgLossBarWidth;
  /** Wysokość słupka = średni lot w kategorii / max(średnie Win, BE, Loss) — ta sama skala dla trzech słupków (jak Manticore). */
  const volumeBarPct = (avg: number) =>
    s.avgVolumeMax > 0 && avg > 0 ? Math.min(100, (avg / s.avgVolumeMax) * 100) : 0;
  const vhW = volumeBarPct(s.avgVolumeWin);
  const vhB = volumeBarPct(s.avgVolumeBreakeven);
  const vhL = volumeBarPct(s.avgVolumeLoss);
  const beAvgSign = s.avgBreakevenNet >= 0 ? money(s.avgBreakevenNet) : `-${money(Math.abs(s.avgBreakevenNet))}`;

  if (s.tradeCount === 0) {
    return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Overview</h2>
          <p>KPIs for positions after filters - layout like Manticore's "Overview" section.</p>
        </div>
      </header>
      <div class="overview-page">
        <header class="overview-intro glass">
          <p class="overview-eyebrow">Trade Analytics</p>
          <h1 class="overview-title">Overview</h1>
          <p class="muted overview-lead">Core strategy KPIs and a quick view of profit, efficiency, and result quality.</p>
        </header>
        <div class="overview-toolbar glass">
          <label class="overview-toolbar-field">Starting balance - balance chart + net % (optional)
            <input id="overview-capital-input" type="number" min="0" step="1" value="${capitalBase ?? ""}" placeholder="np. 10000" />
          </label>
        </div>
        <div class="overview-empty glass">
          <p>No positions for current filters or document.</p>
          <p class="muted">Go to <strong>My Trades</strong>, import a statement, or load a sample.</p>
        </div>
      </div>`;
  }

  return `
      ${renderFiltersPanelSection()}
      <header class="topbar glass topbar--overview">
        <div class="topbar-intro">
          <h2>Overview</h2>
          <p>KPIs for filtered positions - layout and metrics aligned with Manticore Overview.</p>
        </div>
      </header>
      <div class="overview-page">
        <header class="overview-intro glass">
          <p class="overview-eyebrow">Trade Analytics</p>
          <h1 class="overview-title">Overview</h1>
          <p class="muted overview-lead">Core strategy KPIs and a quick view of profit, efficiency, and result quality.</p>
        </header>

        <div class="overview-toolbar glass">
          <label class="overview-toolbar-field">Starting balance - balance chart + net % (optional)
            <input id="overview-capital-input" type="number" min="0" step="1" value="${capitalBase ?? ""}" placeholder="e.g. 10000" />
          </label>
        </div>

        <article class="overview-stat-card glass overview-hero-stat ${netCls}">
          ${overviewStatHead("Net result", netInfo)}
          <div class="overview-hero-inner">
            <div class="overview-hero-metric">
              <div class="overview-hero-chip">Net result</div>
              <div class="overview-hero-value-row">
                <span class="overview-currency">$</span>
                <span class="overview-hero-net-value">${money(s.totalNet)}</span>
              </div>
              ${
                netPctStr
                  ? `<div class="overview-hero-percent">${escapeHtml(netPctStr)}</div>`
                  : `<div class="overview-hero-percent muted">Set starting balance (field above) to see % and balance axis.</div>`
              }
              <p class="overview-hero-hint muted">${s.tradeCount} positions (after filters) • set starting balance in the bar above</p>
            </div>
            <div class="overview-hero-chart">${equitySvg}</div>
          </div>
        </article>

        <div class="overview-manticore-grid">
          <article class="overview-stat-card glass">${winRow}</article>

          <article class="overview-stat-card glass">
            ${overviewStatHead("Profit Factor", pfInfo)}
            <div class="overview-card-body">
              <div class="overview-primary-value">${pfDisplay}</div>
              <div class="overview-pf-grid">
                <div class="overview-pf-cell overview-pf-cell--win">
                  <div class="overview-pf-label">Winning positions</div>
                  <div class="overview-pf-num">${s.wins}</div>
                  <div class="overview-pf-meta">AVG profit ${money(s.avgWin)}</div>
                </div>
                <div class="overview-pf-cell overview-pf-cell--loss">
                  <div class="overview-pf-label">Losing positions</div>
                  <div class="overview-pf-num">${s.losses}</div>
                  <div class="overview-pf-meta">AVG loss -${money(s.avgLoss)}</div>
                </div>
              </div>
              <div class="overview-pf-be">
                <div class="overview-pf-be-top"><span>BE positions</span><span>${s.breakeven}</span></div>
                <div class="overview-pf-be-meta">AVG profit / loss ${beAvgSign}</div>
              </div>
            </div>
          </article>

          <article class="overview-stat-card glass">
            ${overviewStatHead("Average win / loss", avgWlInfo)}
            <div class="overview-card-body">
              <div class="overview-avgwl-head">
                <div class="overview-primary-value">${s.avgWinLossRatio.toFixed(2)}</div>
                <span class="${avgWinLossBadgeCls}">${avgWinLossBadge}</span>
              </div>
              <div class="overview-avgwl-scale">
                <div class="overview-avgwl-track">
                  ${avgWinBar > 0 ? `<span class="overview-avgwl-fill overview-avgwl-fill--win" style="width:${avgWinBar.toFixed(1)}%"></span>` : ""}
                  ${avgLossBar > 0 ? `<span class="overview-avgwl-fill overview-avgwl-fill--loss" style="width:${avgLossBar.toFixed(1)}%"></span>` : ""}
                </div>
                <div class="overview-avgwl-labels"><span>avg win</span><span>avg loss</span></div>
              </div>
              <div class="overview-avgwl-cards">
                <div class="overview-avgwl-stack">
                  <div class="overview-mini-card overview-mini-card--win">
                    <div class="overview-mini-label">Average win</div>
                    <div class="overview-mini-value">${money(s.avgWin)}</div>
                  </div>
                  <div class="overview-mini-card overview-mini-card--be">
                    <div class="overview-mini-label">Average BE</div>
                    <div class="overview-mini-value">${beAvgSign}</div>
                  </div>
                </div>
                <div class="overview-mini-card overview-mini-card--loss">
                  <div class="overview-mini-label">Average loss</div>
                  <div class="overview-mini-value">−${money(s.avgLoss)}</div>
                </div>
              </div>
            </div>
          </article>
        </div>

        <div class="overview-manticore-grid">
          <article class="overview-stat-card glass">
            ${overviewStatHead("Average volume", volInfo)}
            <div class="overview-card-body overview-volume-body">
              <div class="overview-volume-left">
                <div class="overview-primary-value">${s.avgVolume.toFixed(2)}</div>
                <p class="muted overview-vol-meta">${s.tradesWithVolume} positions with volume included</p>
                <div class="overview-slot-list">
                  <div class="overview-slot-row overview-slot-row--win"><span class="overview-slot-label">Win</span><span>${s.avgVolumeWin.toFixed(2)}</span></div>
                  <div class="overview-slot-row overview-slot-row--be"><span class="overview-slot-label">BE</span><span>${s.avgVolumeBreakeven.toFixed(2)}</span></div>
                  <div class="overview-slot-row overview-slot-row--loss"><span class="overview-slot-label">Loss</span><span>${s.avgVolumeLoss.toFixed(2)}</span></div>
                </div>
              </div>
              <div class="overview-vol-chart" role="presentation" aria-label="Average volume Win, BE, Loss">
                <div class="overview-vol-bars">
                  <div class="overview-vol-col">
                    <div class="overview-vol-bar-wrap">
                      <div class="overview-vol-bar overview-vol-bar--win" style="height:${vhW.toFixed(1)}%;"></div>
                    </div>
                    <span class="overview-vol-bar-label overview-vol-bar-label--win">Win</span>
                  </div>
                  <div class="overview-vol-col">
                    <div class="overview-vol-bar-wrap">
                      <div class="overview-vol-bar overview-vol-bar--be" style="height:${vhB.toFixed(1)}%;"></div>
                    </div>
                    <span class="overview-vol-bar-label overview-vol-bar-label--be">BE</span>
                  </div>
                  <div class="overview-vol-col">
                    <div class="overview-vol-bar-wrap">
                      <div class="overview-vol-bar overview-vol-bar--loss" style="height:${vhL.toFixed(1)}%;"></div>
                    </div>
                    <span class="overview-vol-bar-label overview-vol-bar-label--loss">Loss</span>
                  </div>
                </div>
              </div>
            </div>
          </article>

          <article class="overview-stat-card glass">
            ${overviewStatHead("Expectancy per trade", expInfo)}
            <div class="overview-card-body">
              <div class="overview-primary-value">${s.expectancy >= 0 ? "+" : ""}${money(s.expectancy)}</div>
              <p class="muted overview-exp-hint">Average result per 1 position in the current range.</p>
              <div class="overview-slot-list">
                <div class="overview-slot-row overview-slot-row--win"><span class="overview-slot-label">Net profit</span><span>${money(s.totalNet)}</span></div>
                <div class="overview-slot-row overview-slot-row--be"><span class="overview-slot-label">Positions</span><span>${s.tradeCount}</span></div>
              </div>
            </div>
          </article>

          <article class="overview-stat-card glass">
            ${overviewStatHead("Recovery Factor", recInfo)}
            <div class="overview-card-body">
              <div class="overview-primary-value">${rfDisplay}</div>
              <div class="overview-recovery-hint">${recoveryFactorHint(s.recoveryFactor)}</div>
              <div class="overview-recovery-grid">
                <div class="overview-mini-card overview-mini-card--win">
                  <div class="overview-mini-label">Net profit</div>
                  <div class="overview-mini-value">${money(s.totalNet)}</div>
                </div>
                <div class="overview-mini-card overview-mini-card--loss">
                  <div class="overview-mini-label">Max drawdown</div>
                  <div class="overview-mini-value">${s.maxDrawdown > 0 ? money(s.maxDrawdown) : "0.00"}</div>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>`;
}

const dayName = (date: Date) => WEEK_DAYS[(date.getDay() + 6) % 7];

const formatDateTimeCell = (date: Date) => {
  const datePart = date.toISOString().slice(0, 10);
  const timePart = date.toTimeString().slice(0, 5);
  return `<span class="date-cell">${datePart}<small>${timePart}</small></span>`;
};

const formatDateTimeText = (date: Date | null) => {
  if (!date || Number.isNaN(date.getTime())) return "-";
  return `${date.toISOString().slice(0, 10)} ${date.toTimeString().slice(0, 5)}`;
};

/**
 * Współczynnik "udanego dnia" (0-100), łączący:
 * - intensywność (liczba pozycji),
 * - wynik netto dnia,
 * - WR (wins vs losses),
 * - udział BE (im mniej BE, tym większa decyzyjność dnia).
 */
const daySuccessScore = (
  day: { trades: number; net: number; wins: number; losses: number; breakeven: number },
  ctx: { maxTrades: number; maxAbsNet: number },
): number => {
  const intensity = ctx.maxTrades > 0 ? Math.min(1, day.trades / ctx.maxTrades) : 0;
  const netNormRaw = ctx.maxAbsNet > 0 ? day.net / ctx.maxAbsNet : 0;
  const netNorm = Math.max(-1, Math.min(1, netNormRaw));
  const netScore = (netNorm + 1) / 2;
  const classified = day.wins + day.losses;
  const wr = classified > 0 ? day.wins / classified : 0.5;
  const beShare = day.trades > 0 ? day.breakeven / day.trades : 0;
  const beQuality = 1 - Math.max(0, Math.min(1, beShare));
  const score = 100 * (0.25 * intensity + 0.4 * netScore + 0.25 * wr + 0.1 * beQuality);
  return Math.max(0, Math.min(100, score));
};

const parseHtmlPositions = (html: string, platform: Platform): PositionRecord[] => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows = Array.from(doc.querySelectorAll("tr")).map((tr) =>
    Array.from(tr.querySelectorAll("th,td")).map((td) => td.textContent?.trim() || ""),
  );
  if (!rows.length) return [];

  if (platform === "mt5") return parseMt5Rows(rows);
  return parseMt4Rows(rows);
};

const parseMt4Rows = (rows: string[][]): PositionRecord[] => {
  const headerIndex = rows.findIndex(
    (r) => r[0] === "Ticket" && r[1] === "Open Time" && r[2] === "Type" && r[4] === "Item" && r[8] === "Close Time",
  );
  if (headerIndex < 0) return [];
  const results: PositionRecord[] = [];
  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r.length || r[0].includes(":") || r[0].toLowerCase() === "balance") break;
    const openTime = parseDate(r[1]);
    if (!openTime) continue;
    const openPx = parseStatementNumber(r[5]);
    const slPx = parseStatementNumber(r[6]);
    const tpPx = parseStatementNumber(r[7]);
    const closePx = parseStatementNumber(r[9]);
    results.push({
      index: results.length + 1,
      ticket: r[0] || String(results.length + 1),
      symbol: (r[4] || "UNKNOWN").toUpperCase(),
      side: normalizeSide(r[2]),
      volume: Number((r[3] || "0").replace(",", ".")) || 0,
      openTime,
      closeTime: parseDate(r[8]),
      profit: Number((r[13] || "0").replace(",", "")) || 0,
      ...(openPx !== null && openPx > 0 ? { openPrice: openPx } : {}),
      ...(closePx !== null && closePx > 0 ? { closePrice: closePx } : {}),
      ...(slPx !== null && slPx > 0 ? { stopLossPrice: slPx } : {}),
      ...(tpPx !== null && tpPx > 0 ? { takeProfitPrice: tpPx } : {}),
    });
  }
  return results;
};

const parseMt5Rows = (rows: string[][]): PositionRecord[] => {
  const headerIndex = rows.findIndex((r) => r[0] === "Czas" && r[1] === "Pozycja" && r[2] === "Instrument" && r[3] === "Typ");
  if (headerIndex < 0) return [];
  const results: PositionRecord[] = [];
  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (r[0] === "Zlecenia" || r[0] === "Transakcje" || !r.length) break;
    const side = normalizeSide(r[3] || "");
    const openTime = parseDate(r[0]);
    if (!openTime || !(side === "buy" || side === "sell")) continue;
    const openPx = parseStatementNumber(r[5]);
    const slPx = parseStatementNumber(r[6]);
    const tpPx = parseStatementNumber(r[7]);
    const closePx = parseStatementNumber(r[9]);
    results.push({
      index: results.length + 1,
      ticket: r[1] || String(results.length + 1),
      symbol: (r[2] || "UNKNOWN").toUpperCase(),
      side,
      volume: Number((r[4] || "0").replace(",", ".")) || 0,
      openTime,
      closeTime: parseDate(r[8]),
      profit: Number((r[12] || "0").replace(",", "")) || 0,
      ...(openPx !== null && openPx > 0 ? { openPrice: openPx } : {}),
      ...(closePx !== null && closePx > 0 ? { closePrice: closePx } : {}),
      ...(slPx !== null && slPx > 0 ? { stopLossPrice: slPx } : {}),
      ...(tpPx !== null && tpPx > 0 ? { takeProfitPrice: tpPx } : {}),
    });
  }
  return results;
};

const parseDate = (value: string | undefined) => {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  const normalized = v.includes(".") && v.includes(":") ? v.replace(/\./g, "-").replace(" ", "T") : v;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Liczba z komórek MT (przecinek dziesiętny, spacje). */
const parseStatementNumber = (value: string | undefined): number | null => {
  if (!value) return null;
  const v = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Saldo konta z sekcji Summary eksportu HTML (np. MT4 „Balance:” → „5 034.30”).
 * MT5 PL może używać wiersza „Saldo:”.
 *
 * @returns wartość > 0 lub `null`, gdy brak lub nieznany układ tabeli
 */
const parseStatementCapitalFromHtml = (html: string, platform: Platform): number | null => {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const rows = Array.from(parsed.querySelectorAll("tr")).map((tr) =>
    Array.from(tr.querySelectorAll("th,td")).map((td) => td.textContent?.trim() || ""),
  );
  const scanRow = (labelRe: RegExp): number | null => {
    for (const r of rows) {
      const idx = r.findIndex((cell) => labelRe.test(cell));
      if (idx < 0) continue;
      for (let j = idx + 1; j < r.length; j += 1) {
        const cell = r[j];
        if (labelRe.test(cell)) continue;
        const n = parseStatementNumber(cell);
        if (n !== null && n > 0) return n;
      }
    }
    return null;
  };

  const balance = scanRow(/^Balance:/i);
  if (balance !== null) return balance;
  if (platform === "mt5") {
    const saldo = scanRow(/^Saldo:/i);
    if (saldo !== null) return saldo;
  }
  return null;
};

const normalizeSide = (value: string): "buy" | "sell" => (value.toLowerCase().includes("sell") ? "sell" : "buy");

const animateProgress = (bar: HTMLDivElement, targetPercent: number, durationMs: number) =>
  new Promise<void>((resolve) => {
    const startWidth = Number(bar.style.width.replace("%", "")) || 0;
    const delta = targetPercent - startWidth;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const next = startWidth + delta * progress;
      bar.style.width = `${Math.max(0, Math.min(100, next)).toFixed(1)}%`;
      if (progress < 1) {
        requestAnimationFrame(tick);
        return;
      }
      resolve();
    };

    requestAnimationFrame(tick);
  });

const flashImportError = (button: HTMLButtonElement) => {
  button.classList.add("error");
  window.setTimeout(() => {
    button.classList.remove("error");
  }, 900);
};

type ThemeMode = "dark" | "light";

const getTheme = (): ThemeMode => (localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark");

const setTheme = (theme: ThemeMode) => {
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  document.body.classList.toggle("light-mode", theme === "light");
};

const applyStoredTheme = () => {
  setTheme(getTheme());
};

const isSidebarCollapsed = () => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";

const setSidebarCollapsed = (collapsed: boolean) => {
  if (collapsed) {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, "1");
    return;
  }
  localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
};

const applySidebarCollapsedState = (collapsed: boolean) => {
  const shell = document.querySelector<HTMLElement>(".dashboard-shell");
  const sidebar = document.querySelector<HTMLElement>(".sidebar");
  if (shell) shell.classList.toggle("sidebar-collapsed", collapsed);
  if (sidebar) sidebar.classList.toggle("collapsed", collapsed);
};

window.addEventListener("hashchange", () => {
  if (!isAuthenticated()) return;
  ensureRouteVisibleForStyleFilter(getTradingStyleFilter());
  render();
});

if (isAuthenticated()) {
  reloadUserWorkspace();
  ensureRouteVisibleForStyleFilter(getTradingStyleFilter());
}

render();
