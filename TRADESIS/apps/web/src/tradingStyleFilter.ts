/**
 * Filtr stylu handlu w sidebarze — określa, które zakładki nawigacji są widoczne.
 * Persystencja per użytkownik (`userStorage`).
 */

import { getUserStorageItem, setUserStorageItem } from "./userStorage";

export type TradingStyleFilter = "scalping" | "intraday" | "general";

export type MainViewId =
  | "trades"
  | "overview"
  | "markets"
  | "calendar"
  | "time"
  | "psychology"
  | "journal"
  | "max-profit-simulator"
  | "tradingview";

const STORAGE_KEY = "tradesis_trading_style_filter";

/** Zakładki widoczne dla danego stylu (Import Trades zawsze na początku listy). */
export const TRADING_STYLE_VISIBLE_VIEWS: Record<TradingStyleFilter, readonly MainViewId[]> = {
  scalping: ["trades", "overview", "time", "markets", "max-profit-simulator"],
  intraday: ["trades", "overview", "calendar", "time", "markets", "journal"],
  general: [
    "trades",
    "overview",
    "markets",
    "calendar",
    "time",
    "psychology",
    "journal",
    "max-profit-simulator",
    "tradingview",
  ],
};

export const TRADING_STYLE_LABELS: Record<TradingStyleFilter, string> = {
  scalping: "Scalping",
  intraday: "Intraday",
  general: "General",
};

const STYLE_FILTER_ORDER: TradingStyleFilter[] = ["scalping", "intraday", "general"];

const ICON_CROSSHAIR = `<svg class="style-filter-icon-svg" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.25" fill="none" stroke="currentColor" stroke-width="1.35"/><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" d="M10 2.25v2.75M10 15v2.75M2.25 10h2.75M15 10h2.75"/><circle cx="10" cy="10" r="1.35" fill="currentColor"/></svg>`;

const ICON_INTRADAY = `<svg class="style-filter-icon-svg" viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="11" width="2.5" height="5.5" rx="0.6" fill="currentColor" opacity="0.55"/><rect x="8.75" y="7.5" width="2.5" height="9" rx="0.6" fill="currentColor" opacity="0.75"/><rect x="14" y="4.5" width="2.5" height="12" rx="0.6" fill="currentColor"/><path fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" d="M3 3.5h14"/></svg>`;

const ICON_GLOBE = `<svg class="style-filter-icon-svg" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.75" fill="none" stroke="currentColor" stroke-width="1.35"/><ellipse cx="10" cy="10" rx="3.1" ry="6.75" fill="none" stroke="currentColor" stroke-width="1.15"/><path fill="none" stroke="currentColor" stroke-width="1.15" d="M3.25 10h13.5M4.6 6.35h10.8M4.6 13.65h10.8"/></svg>`;

const STYLE_ICONS: Record<TradingStyleFilter, string> = {
  scalping: ICON_CROSSHAIR,
  intraday: ICON_INTRADAY,
  general: ICON_GLOBE,
};

export function loadTradingStyleFilter(): TradingStyleFilter {
  const raw = getUserStorageItem(STORAGE_KEY);
  if (raw === "scalping" || raw === "intraday" || raw === "general") return raw;
  return "general";
}

export function saveTradingStyleFilter(filter: TradingStyleFilter): void {
  setUserStorageItem(STORAGE_KEY, filter);
}

export function isMainViewInStyleFilter(view: MainViewId, filter: TradingStyleFilter): boolean {
  return TRADING_STYLE_VISIBLE_VIEWS[filter].includes(view);
}

/** HTML przycisków filtra (tylko przy rozszerzonym sidebarze — ukrycie w CSS). */
export function renderTradingStyleFiltersHtml(active: TradingStyleFilter): string {
  const buttons = STYLE_FILTER_ORDER.map((style) => {
    const isActive = style === active;
    return `<button
      type="button"
      class="style-filter-btn${isActive ? " active" : ""}"
      data-trading-style="${style}"
      title="${TRADING_STYLE_LABELS[style]}"
      aria-pressed="${isActive ? "true" : "false"}"
    >
      <span class="style-filter-icon">${STYLE_ICONS[style]}</span>
      <span class="style-filter-label">${TRADING_STYLE_LABELS[style]}</span>
    </button>`;
  }).join("");
  return `<div class="sidebar-style-filters" role="group" aria-label="Filtr zakładek">${buttons}</div>`;
}
