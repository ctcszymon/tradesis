/**
 * Osadza oficjalny widget TradingView „Advanced Real-Time Chart” (external embedding).
 * @see https://www.tradingview.com/widget-docs/widgets/charts/advanced-chart/
 */

const EMBED_SCRIPT_SRC = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";

/** Ostatnio użyty symbol TV (np. po kliknięciu pozycji na wykresie salda) — domyślnie EURUSD. */
let preferredTvSymbol = "FX_IDC:EURUSD";

export type TradingViewAdvancedChartMountOptions = {
  /** Pełny symbol TradingView (np. FX_IDC:EURUSD). */
  symbol?: string;
};

/**
 * Heurystyka: symbol z MT4/5 (statement) → prefiks TradingView dla widgetu.
 * Nietypowe nazwy brokera można dopisać do mapy aliasów.
 */
export const statementSymbolToTradingView = (raw: string): string => {
  let s = raw.trim().toUpperCase();
  s = s.replace(/\.PRO$/i, "").replace(/\.STD$/i, "").replace(/\.MINI$/i, "");
  s = s.replace(/\.FS$/i, "").replace(/\.LM$/i, "").replace(/\s+/g, "");

  const compact = s.replace(/\./g, "");

  const aliases: Record<string, string> = {
    EURUSD: "FX_IDC:EURUSD",
    GBPUSD: "FX_IDC:GBPUSD",
    USDJPY: "FX_IDC:USDJPY",
    AUDUSD: "FX_IDC:AUDUSD",
    NZDUSD: "FX_IDC:NZDUSD",
    USDCAD: "FX_IDC:USDCAD",
    USDCHF: "FX_IDC:USDCHF",
    EURGBP: "FX_IDC:EURGBP",
    EURJPY: "FX_IDC:EURJPY",
    GBPJPY: "FX_IDC:GBPJPY",
    BTCUSD: "BINANCE:BTCUSDT",
    ETHUSD: "BINANCE:ETHUSDT",
  };

  if (aliases[compact]) return aliases[compact];

  if (compact === "XAUUSD" || /^XAU/.test(compact)) return "FX_IDC:XAUUSD";
  if (compact === "XAGUSD" || /^XAG/.test(compact)) return "FX_IDC:XAGUSD";

  if (/NAS|US100|USTEC|USTECH/.test(compact)) return "NASDAQ:NDX";
  if (/DJ30|US30|DJI|WALL/.test(compact)) return "DJ:DJI";
  if (/SP500|SPX|US500/.test(compact)) return "SP:SPX";
  if (/DAX|GER40|DEUIDX|DE40|DAX40/.test(compact)) return "FX_IDC:GER40EUR";

  if (/BTC/.test(compact)) return "BINANCE:BTCUSDT";
  if (/ETH/.test(compact)) return "BINANCE:ETHUSDT";

  const lettersOnly = compact.replace(/[^A-Z]/g, "");
  if (/^[A-Z]{6}$/.test(lettersOnly)) return `FX_IDC:${lettersOnly}`;

  return "FX_IDC:EURUSD";
};

/**
 * Ustawia symbol wg instrumentu z pozycji i przeładowuje widget (slot musi istnieć w DOM).
 */
export const syncTradingViewWidgetFromStatementSymbol = (
  slot: HTMLElement | null,
  statementSymbol: string,
): void => {
  preferredTvSymbol = statementSymbolToTradingView(statementSymbol);
  if (slot) {
    mountTradingViewAdvancedChart(slot, { symbol: preferredTvSymbol });
  }
};

/**
 * Buduje widget w kontenerze (np. `#overview-v2-market-chart-slot`).
 * Wywołanie czyści zawartość slotu — bezpieczne przy ponownym renderze widoku.
 */
export const mountTradingViewAdvancedChart = (
  slot: HTMLElement,
  options: TradingViewAdvancedChartMountOptions = {},
): void => {
  const symbol = options.symbol ?? preferredTvSymbol;
  preferredTvSymbol = symbol;
  const theme = document.body.classList.contains("light-mode") ? "light" : "dark";
  const utmSource =
    typeof location !== "undefined" && location.hostname ? location.hostname.replace(/\./g, "_") : "embed";

  slot.textContent = "";
  slot.classList.add("overview-v2-market-chart-slot--mounted");

  const outer = document.createElement("div");
  outer.className = "tradingview-widget-container";
  outer.style.height = "100%";
  outer.style.width = "100%";

  const widgetHost = document.createElement("div");
  widgetHost.className = "tradingview-widget-container__widget";
  widgetHost.style.height = "calc(100% - 32px)";
  widgetHost.style.width = "100%";

  const copyright = document.createElement("div");
  copyright.className = "tradingview-widget-copyright";
  const chartHref = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}&utm_source=${encodeURIComponent(utmSource)}&utm_medium=widget_new&utm_campaign=advanced-chart`;
  const creditLink = document.createElement("a");
  creditLink.href = chartHref;
  creditLink.rel = "noopener nofollow";
  creditLink.target = "_blank";
  const symSpan = document.createElement("span");
  symSpan.className = "blue-text";
  symSpan.textContent = symbol;
  creditLink.appendChild(symSpan);
  copyright.appendChild(creditLink);
  copyright.appendChild(document.createTextNode(" - chart by TradingView"));

  const script = document.createElement("script");
  script.src = EMBED_SCRIPT_SRC;
  script.type = "text/javascript";
  script.async = true;
  script.innerHTML = JSON.stringify({
    autosize: true,
    symbol,
    interval: "60",
    timezone: "Etc/UTC",
    theme,
    style: "1",
    locale: "en",
    allow_symbol_change: true,
    hide_side_toolbar: false,
    withdateranges: true,
    calendar: false,
    save_image: false,
    support_host: "https://www.tradingview.com",
  });

  outer.append(widgetHost, copyright, script);
  slot.appendChild(outer);
};
