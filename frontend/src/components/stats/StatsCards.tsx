import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { getBalanceOperations, type BalanceOperation, type StatementSummary, type Trade } from "../../api";
import { isTradeBreakEven, isTradeLoss, isTradeWin } from "../../utils/tradeOutcome";
import Gauge from "./Gauge";
import StatCard from "./StatCard";
import { getTradeStats } from "./tradeStats";

type Props = {
  projectId: number | null;
  trades: Trade[];
  analysisTrades?: Trade[];
  breakEvenThreshold: number;
  statementSummary: StatementSummary | null;
  selectedRange?: { start: number; end: number } | null;
  onRangeChange?: (range: { start: number; end: number } | null) => void;
  mode?: "overview" | "insights" | "all";
};

type RankingItem = {
  label: string;
  avgNet: number;
  totalNet: number;
  winRate: number;
  tradeCount: number;
  avgVolume: number;
};

type TradeRankingItem = {
  label: string;
  ticket: string;
  side: string;
  net: number;
  volume: number;
};

type NetProfitBasis = "start" | "after_deposits";
type CalendarFilterMode = "all" | "positive" | "negative" | "breakeven";
type InsightsTradingViewExportState = {
  title: string;
  market: string;
  rowsCount: number;
  mode: "market" | "trade";
  payload: string;
  script: string;
};
const GREEN = "#009883";
const RED = "#f33844";
const BLUE = "#2b67f9";
const WIN_BG = "rgba(0, 152, 131, 0.16)";
const WIN_BORDER = "rgba(0, 152, 131, 0.28)";
const BE_BG = "rgba(43, 103, 249, 0.16)";
const BE_BORDER = "rgba(43, 103, 249, 0.28)";
const LOSS_BG = "rgba(243, 56, 68, 0.16)";
const LOSS_BORDER = "rgba(243, 56, 68, 0.28)";

const money = (v: number) => v.toFixed(2);
const percent = (v: number) => `${v.toFixed(2)}%`;

function InfoContent({ formula, comment }: { formula: string; comment: string }) {
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div>
        <div style={infoLabelStyle}>Wzor</div>
        <div style={infoFormulaStyle}>{formula}</div>
      </div>
      <div>
        <div style={infoLabelStyle}>Komentarz</div>
        <div>{comment}</div>
      </div>
    </div>
  );
}

function StatsSection({
  title,
  description,
  children,
  framed = true,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  framed?: boolean;
}) {
  return (
    <section style={sectionWrapStyle}>
      <div style={sectionHeaderStyle}>
        <div style={sectionTitleStyle}>{title}</div>
        <div style={sectionDescriptionStyle}>{description}</div>
      </div>
      {framed ? <div style={sectionPanelStyle}>{children}</div> : <div style={sectionPlainContentStyle}>{children}</div>}
    </section>
  );
}

function GroupCard({
  title,
  label,
  avgNet,
  totalNet,
  winRate,
  tradeCount,
  ranking,
  accent,
  columnsLabel,
  info,
  wideList = false,
  avgVolume,
  actionLabel,
  onAction,
}: {
  title: string;
  label: string;
  avgNet: number;
  totalNet: number;
  winRate: number;
  tradeCount: number;
  ranking: RankingItem[];
  accent: string;
  columnsLabel: string;
  info?: React.ReactNode;
  wideList?: boolean;
  avgVolume: number;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <StatCard title={title} info={info}>
      <div style={weekdayCardLayoutStyle}>
        <div style={{ ...metricBodyStyle, paddingRight: 10 }}>
          <div style={cardHeadlineStyle}>{label}</div>
          <div style={{ ...cardMetricStyle, color: accent }}>{money(avgNet)}</div>
          <div style={leftSubmetricStyle}>
            Net profit: <span style={{ color: accent, fontWeight: 700 }}>{money(totalNet)}</span>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <span style={metaPillStyle}>{percent(winRate)} WR</span>
            <span style={metaPillStyle}>{tradeCount} trades</span>
            <span style={metaPillStyle}>vol {avgVolume.toFixed(2)}</span>
          </div>
          {actionLabel && onAction ? (
            <div style={{ marginTop: "auto", paddingTop: 14 }}>
              <button type="button" onClick={onAction} style={insightsActionButtonStyle}>
                {actionLabel}
              </button>
            </div>
          ) : null}
        </div>
        <div style={weekdayListWrapStyle}>
          <div style={{ ...weekdayListStyle, maxWidth: wideList ? 320 : 268 }}>
            <div
              style={{
                ...weekdayHeaderStyle,
                gridTemplateColumns: wideList ? "96px 44px 40px 50px 38px" : "80px 40px 40px 50px 34px",
              }}
            >
              <span>{columnsLabel}</span>
              <span>Avg</span>
              <span>WR</span>
              <span>Trades</span>
              <span>Vol</span>
            </div>
            {ranking.slice(0, 5).map((item) => (
              <div
                key={item.label}
                style={{
                  ...weekdayRowStyle,
                  gridTemplateColumns: wideList ? "96px 44px 40px 50px 38px" : "80px 40px 40px 50px 34px",
                }}
              >
                <span style={weekdayNameStyle}>{item.label}</span>
                <span style={{ ...weekdayMetaStyle, color: "#334155", fontWeight: 700 }}>{money(item.avgNet)}</span>
                <span style={weekdayMetaStyle}>{percent(item.winRate)}</span>
                <span style={weekdayMetaStyle}>{item.tradeCount}</span>
                <span style={weekdayMetaStyle}>{item.avgVolume.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </StatCard>
  );
}

function normalizeSymbolForTradingView(symbol?: string | null) {
  return (symbol ?? "")
    .split(".")[0]
    .replace(/[^A-Za-z0-9:_-]/g, "")
    .toUpperCase();
}

function formatPayloadTimestamp(value?: string | null) {
  if (!value) return "-";
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? String(Math.round(timestamp)) : "-";
}

function formatOptionalPayloadPrice(value?: number | null) {
  if (value === null || value === undefined || Number.isNaN(value) || Number(value) <= 0) {
    return "-";
  }
  return String(value);
}

function buildInsightsTradingViewPayload(rows: Trade[]) {
  return rows
    .map((trade) =>
      [
        trade.ticket ?? "-",
        normalizeSymbolForTradingView(trade.symbol) || "-",
        (trade.side ?? "-").toUpperCase(),
        formatPayloadTimestamp(trade.open_time),
        formatPayloadTimestamp(trade.close_time),
        trade.open_price ?? "-",
        formatOptionalPayloadPrice(trade.sl),
        formatOptionalPayloadPrice(trade.tp),
        trade.close_price ?? "-",
        "-",
        trade.net_result ?? "-",
        trade.net_result ?? "-",
        "-",
      ].join("|"),
    )
    .join("\n");
}

function buildInsightsTradingViewViewerScript() {
  return `//@version=5
indicator("Manticore Market Viewer", overlay=true, max_lines_count=500, max_boxes_count=200, max_labels_count=200)

string positionsPayload = input.text_area("", "Manticore positions payload")
bool showLabels = input.bool(true, "Show labels")
bool showSLTP = input.bool(true, "Show SL / TP")

var box[] tradeBoxes = array.new_box()
var line[] tradeLines = array.new_line()
var label[] tradeLabels = array.new_label()

cleanup() =>
    if array.size(tradeBoxes) > 0
        for i = 0 to array.size(tradeBoxes) - 1
            box.delete(array.get(tradeBoxes, i))
    if array.size(tradeLines) > 0
        for i = 0 to array.size(tradeLines) - 1
            line.delete(array.get(tradeLines, i))
    if array.size(tradeLabels) > 0
        for i = 0 to array.size(tradeLabels) - 1
            label.delete(array.get(tradeLabels, i))
    array.clear(tradeBoxes)
    array.clear(tradeLines)
    array.clear(tradeLabels)

parseFloat(string value) =>
    value == "-" ? na : str.tonumber(value)

parseTime(string value) =>
    value == "-" ? na : int(str.tonumber(value))

if barstate.islast
    cleanup()
    array<string> rows = str.split(positionsPayload, "\\n")
    for row in rows
        string cleanRow = str.trim(row)
        if str.length(cleanRow) == 0
            continue

        array<string> fields = str.split(cleanRow, "|")
        if array.size(fields) < 13
            continue

        string ticket = str.trim(array.get(fields, 0))
        string symbol = str.upper(str.trim(array.get(fields, 1)))
        string side = str.upper(str.trim(array.get(fields, 2)))
        int entryTime = parseTime(str.trim(array.get(fields, 3)))
        int exitTime = parseTime(str.trim(array.get(fields, 4)))
        float entryPrice = parseFloat(str.trim(array.get(fields, 5)))
        float stopLoss = parseFloat(str.trim(array.get(fields, 6)))
        float takeProfit = parseFloat(str.trim(array.get(fields, 7)))
        float exitPrice = parseFloat(str.trim(array.get(fields, 8)))
        float finalResult = parseFloat(str.trim(array.get(fields, 10)))

        bool symbolMatches = symbol == "" ? true : str.contains(str.upper(syminfo.tickerid), symbol) or str.upper(syminfo.ticker) == symbol
        if not symbolMatches or na(entryTime) or na(exitTime) or na(entryPrice)
            continue

        float boxTop = math.max(entryPrice, math.max(nz(stopLoss, entryPrice), nz(takeProfit, entryPrice)))
        float boxBottom = math.min(entryPrice, math.min(nz(stopLoss, entryPrice), nz(takeProfit, entryPrice)))
        color baseColor = side == "SELL" ? color.red : color.teal
        color boxColor = color.new(baseColor, 84)

        box b = box.new(entryTime, boxTop, exitTime, boxBottom, xloc=xloc.bar_time, bgcolor=boxColor, border_color=baseColor)
        array.push(tradeBoxes, b)

        line entryLine = line.new(entryTime, entryPrice, exitTime, entryPrice, xloc=xloc.bar_time, color=baseColor, width=2)
        array.push(tradeLines, entryLine)

        if not na(exitPrice)
            line exitLine = line.new(entryTime, exitPrice, exitTime, exitPrice, xloc=xloc.bar_time, color=color.orange, width=2)
            array.push(tradeLines, exitLine)

        if showSLTP and not na(stopLoss)
            line slLine = line.new(entryTime, stopLoss, exitTime, stopLoss, xloc=xloc.bar_time, color=color.red, style=line.style_dotted, width=2)
            array.push(tradeLines, slLine)

        if showSLTP and not na(takeProfit)
            line tpLine = line.new(entryTime, takeProfit, exitTime, takeProfit, xloc=xloc.bar_time, color=color.green, style=line.style_dotted, width=2)
            array.push(tradeLines, tpLine)

        if showLabels
            string labelText = ticket + " | " + side + "\\nFinal: " + str.tostring(finalResult)
            label tradeLabel = label.new(exitTime, boxTop, labelText, xloc=xloc.bar_time, style=label.style_label_left, textcolor=color.white, color=color.new(color.black, 0))
            array.push(tradeLabels, tradeLabel)
`;
}

function buildSingleTradeTradingViewPayload(trade: Trade) {
  const symbol = normalizeSymbolForTradingView(trade.symbol);
  return [
    `ticket=${trade.ticket}`,
    `symbol=${symbol || "-"}`,
    `side=${trade.side ?? "-"}`,
    `entry_time=${trade.open_time ?? "-"}`,
    `exit_time=${trade.close_time ?? "-"}`,
    `entry=${trade.open_price ?? "-"}`,
    `sl=${trade.sl ?? "-"}`,
    `tp=${trade.tp ?? "-"}`,
    `exit=${trade.close_price ?? "-"}`,
    `net=${trade.net_result ?? "-"}`,
    `comment=${trade.comment ?? "-"}`,
  ].join("\n");
}

function formatPineNumber(value?: number | null, digits = 5) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "na";
  }
  return Number(value).toFixed(digits);
}

function formatPineTimestamp(value?: string | null) {
  if (!value) return "na";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return "na";
  }
  return String(Math.round(timestamp));
}

function escapePineString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildSingleTradeTradingViewScript(trade: Trade) {
  const symbol = normalizeSymbolForTradingView(trade.symbol);
  const side = (trade.side ?? "").toUpperCase();
  const entryTime = formatPineTimestamp(trade.open_time);
  const exitTime = formatPineTimestamp(trade.close_time);
  const entryPrice = formatPineNumber(trade.open_price);
  const exitPrice = formatPineNumber(trade.close_price);
  const stopLoss = formatPineNumber(trade.sl);
  const takeProfit = formatPineNumber(trade.tp);
  const netResult = trade.net_result ?? 0;
  const closeReason = escapePineString(trade.close_reason ?? "");
  const ticket = escapePineString(trade.ticket);
  const directionColor = side === "SELL" ? "color.new(color.red, 78)" : "color.new(color.teal, 78)";

  return `//@version=5
indicator("Manticore Position ${ticket}", overlay=true, max_lines_count=50, max_boxes_count=10, max_labels_count=20)

string expectedSymbol = "${escapePineString(symbol)}"
string tradeSide = "${escapePineString(side)}"
string ticket = "${ticket}"
string tradeCloseReason = "${closeReason}"
float entryPrice = ${entryPrice}
float exitPrice = ${exitPrice}
float stopLoss = ${stopLoss}
float takeProfit = ${takeProfit}
float netResult = ${netResult.toFixed(2)}
int entryTime = ${entryTime}
int exitTime = ${exitTime}

bool symbolMatches = expectedSymbol == "" ? true : str.contains(str.upper(syminfo.tickerid), expectedSymbol) or str.upper(syminfo.ticker) == expectedSymbol
float boxTop = math.max(entryPrice, math.max(nz(stopLoss, entryPrice), nz(takeProfit, entryPrice)))
float boxBottom = math.min(entryPrice, math.min(nz(stopLoss, entryPrice), nz(takeProfit, entryPrice)))
color tradeColor = ${directionColor}
color lineColor = tradeSide == "SELL" ? color.red : color.teal

var box tradeBox = na
var line entryLine = na
var line exitLine = na
var line slLine = na
var line tpLine = na
var line connectorLine = na
var label tradeLabel = na

if barstate.islast and symbolMatches and not na(entryTime) and not na(exitTime) and not na(entryPrice)
    if na(tradeBox)
        tradeBox := box.new(entryTime, boxTop, exitTime, boxBottom, xloc=xloc.bar_time, bgcolor=tradeColor, border_color=lineColor)
        entryLine := line.new(entryTime, entryPrice, exitTime, entryPrice, xloc=xloc.bar_time, color=color.new(lineColor, 0), width=2)
        connectorLine := line.new(entryTime, entryPrice, exitTime, exitPrice, xloc=xloc.bar_time, color=color.new(color.silver, 10), style=line.style_dashed)
        if not na(exitPrice)
            exitLine := line.new(entryTime, exitPrice, exitTime, exitPrice, xloc=xloc.bar_time, color=color.new(color.orange, 0), width=2)
        if not na(stopLoss)
            slLine := line.new(entryTime, stopLoss, exitTime, stopLoss, xloc=xloc.bar_time, color=color.new(color.red, 0), style=line.style_dotted, width=2)
        if not na(takeProfit)
            tpLine := line.new(entryTime, takeProfit, exitTime, takeProfit, xloc=xloc.bar_time, color=color.new(color.green, 0), style=line.style_dotted, width=2)
        tradeLabel := label.new(exitTime, boxTop, "Manticore\\n" + ticket + "\\n" + tradeSide + "\\nNet: " + str.tostring(netResult) + "\\nReason: " + tradeCloseReason, xloc=xloc.bar_time, style=label.style_label_left, textcolor=color.white, color=color.new(color.black, 0))
`;
}

function TradeCard({
  title,
  label,
  ticket,
  side,
  value,
  ranking,
  accent,
  volume,
  actionLabel,
  onAction,
}: {
  title: string;
  label: string;
  ticket: string;
  side: string;
  value: number;
  ranking: TradeRankingItem[];
  accent: string;
  volume: number;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <StatCard title={title}>
      <div style={weekdayCardLayoutStyle}>
        <div style={{ ...metricBodyStyle, paddingRight: 10 }}>
          <div style={cardHeadlineStyle}>{label}</div>
          <div style={{ ...cardMetricStyle, color: accent }}>{money(value)}</div>
          <div style={leftSubmetricStyle}>Ticket: <span style={{ color: "#334155", fontWeight: 700 }}>{ticket}</span></div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <span style={metaPillStyle}>{side}</span>
            <span style={metaPillStyle}>vol {volume.toFixed(2)}</span>
          </div>
          {actionLabel && onAction ? (
            <div style={{ marginTop: "auto", paddingTop: 14 }}>
              <button type="button" onClick={onAction} style={insightsActionButtonStyle}>
                {actionLabel}
              </button>
            </div>
          ) : null}
        </div>
        <div style={weekdayListWrapStyle}>
          <div style={weekdayListStyle}>
            <div style={{ ...weekdayHeaderStyle, gridTemplateColumns: "84px 52px 42px 58px" }}>
              <span>Pozycja</span>
              <span>Side</span>
              <span>Vol</span>
              <span>Net</span>
            </div>
            {ranking.slice(0, 5).map((item) => (
              <div key={`${item.ticket}-${item.label}`} style={{ ...weekdayRowStyle, gridTemplateColumns: "84px 52px 42px 58px" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={weekdayNameStyle}>{item.label}</div>
                  <div style={tradeTicketStyle}>#{item.ticket}</div>
                </div>
                <span style={weekdayMetaStyle}>{item.side}</span>
                <span style={weekdayMetaStyle}>{item.volume.toFixed(2)}</span>
                <span style={{ ...weekdayMetaStyle, color: "#334155", fontWeight: 700 }}>{money(item.net)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </StatCard>
  );
}

function getNetProfitBases(summary: StatementSummary | null) {
  if (!summary) return { startBase: null as number | null, afterDepositsBase: null as number | null };
  const balance = summary.balance ?? null;
  const closedTradePl = summary.closed_trade_pl ?? summary.total_net_profit ?? null;
  const depositWithdrawal = summary.deposit_withdrawal ?? 0;
  if (balance === null || closedTradePl === null) return { startBase: null as number | null, afterDepositsBase: null as number | null };
  const startBase = balance - closedTradePl - depositWithdrawal;
  const afterDepositsBase = startBase + depositWithdrawal;
  return { startBase: startBase > 0 ? startBase : null, afterDepositsBase: afterDepositsBase > 0 ? afterDepositsBase : null };
}

function buildCapitalTimeline({
  trades,
  operations,
  startCapital,
}: {
  trades: Trade[];
  operations: BalanceOperation[];
  startCapital: number;
}) {
  const events: Array<{ time: Date; tradeNet: number; deposit: number; withdrawal: number; isTrade: boolean }> = [];

  for (const trade of trades) {
    if (!trade.close_time) continue;
    const time = new Date(trade.close_time);
    if (Number.isNaN(time.getTime())) continue;
    events.push({ time, tradeNet: trade.net_result ?? 0, deposit: 0, withdrawal: 0, isTrade: true });
  }

  for (const operation of operations) {
    if (!operation.time) continue;
    const time = new Date(operation.time);
    if (Number.isNaN(time.getTime())) continue;
    const amount = operation.amount ?? 0;
    events.push({
      time,
      tradeNet: 0,
      deposit: amount > 0 ? amount : 0,
      withdrawal: amount < 0 ? Math.abs(amount) : 0,
      isTrade: false,
    });
  }

  events.sort((a, b) => a.time.getTime() - b.time.getTime());

  if (events.length === 0) {
    return [
      {
        label: "Start",
        capital: startCapital,
        deposit: 0,
        withdrawal: 0,
        tradeCursor: 0,
      },
    ];
  }

  let capital = startCapital;
  let tradeCursor = 0;

  return events.map((event, index) => {
    capital += event.tradeNet + event.deposit - event.withdrawal;
    if (event.isTrade) tradeCursor += 1;
    return {
      label: `${index}`,
      capital,
      deposit: event.deposit,
      withdrawal: event.withdrawal,
      tradeCursor,
    };
  });
}

function getCalendarMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split("-");
  const monthIndex = Number(month) - 1;
  const monthNames = [
    "Styczen",
    "Luty",
    "Marzec",
    "Kwiecien",
    "Maj",
    "Czerwiec",
    "Lipiec",
    "Sierpien",
    "Wrzesien",
    "Pazdziernik",
    "Listopad",
    "Grudzien",
  ];
  return `${monthNames[monthIndex] ?? monthKey} ${year}`;
}

function getCalendarCellsForDisplay(
  cells: Array<
    | { kind: "empty"; key: string }
    | { kind: "day"; key: string; day: number; net: number; trades: number; winRate: number; avgVolume: number }
  >,
  hideWeekends: boolean,
) {
  if (!hideWeekends) return cells;

  const visible: typeof cells = [];
  for (let i = 0; i < cells.length; i += 7) {
    visible.push(...cells.slice(i, i + 5));
  }
  return visible;
}

function getSessionRange(label: string) {
  const normalized = label.toLowerCase();
  if (normalized.includes("europe")) return { startHour: 7, endHour: 15 };
  if (normalized.includes("ameryk")) return { startHour: 14, endHour: 22 };
  return { startHour: 0, endHour: 24 };
}

export default function StatsCards({ projectId, trades, analysisTrades, breakEvenThreshold, statementSummary, selectedRange, onRangeChange, mode = "all" }: Props) {
  const baseStatsTrades = analysisTrades ?? trades;
  const availableInsightDates = useMemo(
    () =>
      [...new Set(baseStatsTrades.map((trade) => (trade.close_time ?? trade.open_time ?? "").slice(0, 10)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b)),
    [baseStatsTrades],
  );
  const [insightsDateFrom, setInsightsDateFrom] = useState("");
  const [insightsDateTo, setInsightsDateTo] = useState("");
  const normalizedInsightsDateRange = useMemo(() => {
    const from = insightsDateFrom || availableInsightDates[0] || "";
    const to = insightsDateTo || availableInsightDates[availableInsightDates.length - 1] || "";
    if (!from || !to) return { from: "", to: "" };
    return from <= to ? { from, to } : { from: to, to: from };
  }, [availableInsightDates, insightsDateFrom, insightsDateTo]);
  const statsTrades =
    mode === "insights" && normalizedInsightsDateRange.from && normalizedInsightsDateRange.to
      ? baseStatsTrades.filter((trade) => {
          const tradeDate = (trade.close_time ?? trade.open_time ?? "").slice(0, 10);
          return Boolean(tradeDate) && tradeDate >= normalizedInsightsDateRange.from && tradeDate <= normalizedInsightsDateRange.to;
        })
      : baseStatsTrades;
  const s = getTradeStats(statsTrades, breakEvenThreshold);
  const [netProfitBasis, setNetProfitBasis] = useState<NetProfitBasis>("start");
  const [balanceOperations, setBalanceOperations] = useState<BalanceOperation[]>([]);
  const [selectedCalendarMonthIndex, setSelectedCalendarMonthIndex] = useState(0);
  const [calendarFilterMode, setCalendarFilterMode] = useState<CalendarFilterMode>("all");
  const [calendarMinTrades, setCalendarMinTrades] = useState(0);
  const [hideCalendarWeekends, setHideCalendarWeekends] = useState(false);
  const [insightsTradingViewExport, setInsightsTradingViewExport] = useState<InsightsTradingViewExportState | null>(null);
  const [insightsCopiedType, setInsightsCopiedType] = useState<"payload" | "script" | null>(null);
  const [dragState, setDragState] = useState<null | { mode: "move" | "start" | "end"; startClientX: number; initialStart: number; initialEnd: number }>(null);
  const rangeTrackRef = useRef<HTMLDivElement | null>(null);
  const profitColor = s.totalNetProfit > 0 ? GREEN : s.totalNetProfit < 0 ? RED : "#6b7280";
  const { startBase, afterDepositsBase } = useMemo(() => getNetProfitBases(statementSummary), [statementSummary]);
  const selectedBase = netProfitBasis === "start" ? startBase : afterDepositsBase;
  const netProfitPct = selectedBase && selectedBase > 0 ? (s.totalNetProfit / selectedBase) * 100 : null;
  const netProfitPercentText = netProfitPct === null ? "-" : `${netProfitPct >= 0 ? "+" : ""}${netProfitPct.toFixed(2)}%`;

  useEffect(() => {
    setInsightsDateFrom(availableInsightDates[0] ?? "");
    setInsightsDateTo(availableInsightDates[availableInsightDates.length - 1] ?? "");
  }, [availableInsightDates]);

  useEffect(() => {
    if (!projectId) {
      setBalanceOperations([]);
      return;
    }

    getBalanceOperations(projectId)
      .then(setBalanceOperations)
      .catch(() => setBalanceOperations([]));
  }, [projectId]);

  const depositNet = statementSummary?.deposit_withdrawal ?? 0;
  const startCapital = startBase ?? 0;
  const capitalAfterDeposits = afterDepositsBase ?? Math.max(startCapital + depositNet, 0);
  const endBalance = statementSummary?.balance ?? capitalAfterDeposits + s.totalNetProfit;
  const capitalTimeline = useMemo(
    () => buildCapitalTimeline({ trades, operations: balanceOperations, startCapital }),
    [balanceOperations, startCapital, trades],
  );
  const chartLeft = 86;
  const chartRight = 1550;
  const chartTop = 24;
  const chartBottom = 248;
  const capitalValues = [startCapital, capitalAfterDeposits, endBalance, ...capitalTimeline.map((item) => item.capital)].filter(
    (value) => Number.isFinite(value),
  ) as number[];
  const rawChartMax = Math.max(...capitalValues);
  const rawChartMin = Math.min(...capitalValues);
  const rawChartRange = Math.max(rawChartMax - rawChartMin, 1);
  const chartPadding = rawChartRange * 0.12;
  const chartMax = rawChartMax + chartPadding;
  const chartMin = rawChartMin - chartPadding;
  const chartRange = Math.max(chartMax - chartMin, 1);
  const capitalPlotPoints = capitalTimeline.map((item, index) => {
    const x = chartLeft + (index * (chartRight - chartLeft)) / Math.max(capitalTimeline.length - 1, 1);
    const y = chartBottom - ((item.capital - chartMin) / chartRange) * (chartBottom - chartTop);
    return { ...item, x, y };
  });
  const chartPoints = capitalPlotPoints.map((item) => `${item.x},${item.y}`).join(" ");
  const yTicks = Array.from({ length: 5 }, (_, index) => {
    const value = chartMax - (index * chartRange) / 4;
    const y = chartTop + (index * (chartBottom - chartTop)) / 4;
    return { value, y };
  });
  const xLabelIndexes = new Set(
    capitalPlotPoints.map((_, index) => index).filter((index, _, arr) => {
      const size = arr.length;
      if (size <= 6) return true;
      const step = Math.ceil(size / 6);
      return index === 0 || index === size - 1 || index % step === 0;
    }),
  );
  const selectedStartPoint = selectedRange
    ? capitalPlotPoints.find((item) => item.tradeCursor >= selectedRange.start + 1) ?? capitalPlotPoints[0]
    : null;
  const selectedEndPoint = selectedRange
    ? capitalPlotPoints.find((item) => item.tradeCursor >= selectedRange.end + 1) ?? capitalPlotPoints[capitalPlotPoints.length - 1]
    : null;

  function handleChartClick(event: MouseEvent<SVGSVGElement>) {
    if (!onRangeChange || trades.length === 0 || capitalPlotPoints.length === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const relativeX = ((event.clientX - bounds.left) / bounds.width) * 1600;
    const nearestPoint = capitalPlotPoints.reduce((best, point) =>
      Math.abs(point.x - relativeX) < Math.abs(best.x - relativeX) ? point : best,
    capitalPlotPoints[0]);
    const nearestTradeIndex = Math.max(0, Math.min(trades.length - 1, Math.max(nearestPoint.tradeCursor - 1, 0)));

    if (!selectedRange || selectedRange.start !== selectedRange.end) {
      onRangeChange({ start: nearestTradeIndex, end: nearestTradeIndex });
      return;
    }

    onRangeChange({
      start: Math.min(selectedRange.start, nearestTradeIndex),
      end: Math.max(selectedRange.start, nearestTradeIndex),
    });
  }

  const avgWinLossTotal = Math.max(s.avgWin + s.avgLoss, 0.0001);
  const avgWinShare = (s.avgWin / avgWinLossTotal) * 100;
  const hasAvgWinAndLoss = s.avgWin > 0 && s.avgLoss > 0;
  const avgWinBarWidth = hasAvgWinAndLoss ? Math.max(18, Math.min(82, avgWinShare)) : s.avgWin > 0 ? 100 : 0;
  const avgLossBarWidth = hasAvgWinAndLoss ? 100 - avgWinBarWidth : s.avgLoss > 0 ? 100 : 0;
  const tradesWithVolume = statsTrades.filter((trade) => typeof trade.size === "number" && Number.isFinite(trade.size));
  const avgVolume = tradesWithVolume.length > 0
    ? tradesWithVolume.reduce((sum, trade) => sum + (trade.size ?? 0), 0) / tradesWithVolume.length
    : 0;
  const winTradesWithVolume = tradesWithVolume.filter((trade) => isTradeWin(trade, breakEvenThreshold));
  const breakevenTradesWithVolume = tradesWithVolume.filter((trade) => isTradeBreakEven(trade, breakEvenThreshold));
  const lossTradesWithVolume = tradesWithVolume.filter((trade) => isTradeLoss(trade, breakEvenThreshold));
  const avgVolumeWin = winTradesWithVolume.length > 0
    ? winTradesWithVolume.reduce((sum, trade) => sum + (trade.size ?? 0), 0) / winTradesWithVolume.length
    : 0;
  const avgVolumeBreakeven = breakevenTradesWithVolume.length > 0
    ? breakevenTradesWithVolume.reduce((sum, trade) => sum + (trade.size ?? 0), 0) / breakevenTradesWithVolume.length
    : 0;
  const avgVolumeLoss = lossTradesWithVolume.length > 0
    ? lossTradesWithVolume.reduce((sum, trade) => sum + (trade.size ?? 0), 0) / lossTradesWithVolume.length
    : 0;
  const avgVolumeMax = Math.max(avgVolumeWin, avgVolumeBreakeven, avgVolumeLoss, 0.0001);
  const marketMaxAbsAvg = Math.max(...s.marketRanking.map((market) => Math.abs(market.avgNet)), 0.0001);
  const dailyCalendarMonths = useMemo(() => {
    const byDay = new Map<string, { net: number; trades: number; wins: number; losses: number; volumeSum: number; volumeCount: number }>();
    for (const trade of statsTrades) {
      const dayKey = (trade.close_time ?? trade.open_time ?? "").slice(0, 10);
      if (!dayKey) continue;
      const current = byDay.get(dayKey) ?? { net: 0, trades: 0, wins: 0, losses: 0, volumeSum: 0, volumeCount: 0 };
      current.net += trade.net_result ?? 0;
      current.trades += 1;
      if (isTradeWin(trade, breakEvenThreshold)) current.wins += 1;
      if (isTradeLoss(trade, breakEvenThreshold)) current.losses += 1;
      if (typeof trade.size === "number" && Number.isFinite(trade.size)) {
        current.volumeSum += trade.size;
        current.volumeCount += 1;
      }
      byDay.set(dayKey, current);
    }

    const byMonth = new Map<
      string,
      {
        label: string;
        cells: Array<
          | { kind: "empty"; key: string }
          | { kind: "day"; key: string; day: number; net: number; trades: number; winRate: number; avgVolume: number }
        >;
      }
    >();

    for (const [dayKey, value] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const monthKey = dayKey.slice(0, 7);
      if (!byMonth.has(monthKey)) {
        const [year, month] = monthKey.split("-");
        const firstDay = new Date(Number(year), Number(month) - 1, 1);
        const daysInMonth = new Date(Number(year), Number(month), 0).getDate();
        const firstWeekday = (firstDay.getDay() + 6) % 7;
        const cells: Array<
          | { kind: "empty"; key: string }
          | { kind: "day"; key: string; day: number; net: number; trades: number; winRate: number; avgVolume: number }
        > = [];
        for (let i = 0; i < firstWeekday; i += 1) {
          cells.push({ kind: "empty", key: `${monthKey}-empty-${i}` });
        }
        for (let day = 1; day <= daysInMonth; day += 1) {
          const fullKey = `${monthKey}-${String(day).padStart(2, "0")}`;
          cells.push({ kind: "day", key: fullKey, day, net: 0, trades: 0, winRate: 0, avgVolume: 0 });
        }
        while (cells.length % 7 !== 0) {
          cells.push({ kind: "empty", key: `${monthKey}-empty-tail-${cells.length}` });
        }
        byMonth.set(monthKey, {
          label: getCalendarMonthLabel(monthKey),
          cells,
        });
      }

      const month = byMonth.get(monthKey);
      if (!month) continue;
      const dayIndex = month.cells.findIndex((cell) => cell.kind === "day" && cell.key === dayKey);
      if (dayIndex >= 0) {
        month.cells[dayIndex] = {
          kind: "day",
          key: dayKey,
          day: Number(dayKey.slice(8, 10)),
          net: value.net,
          trades: value.trades,
          winRate: value.wins + value.losses > 0 ? (value.wins / (value.wins + value.losses)) * 100 : 0,
          avgVolume: value.volumeCount > 0 ? value.volumeSum / value.volumeCount : 0,
        };
      }
    }

    return [...byMonth.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, month]) => month);
  }, [breakEvenThreshold, statsTrades]);
  useEffect(() => {
    setSelectedCalendarMonthIndex(0);
  }, [dailyCalendarMonths.length]);
  useEffect(() => {
    setCalendarFilterMode("all");
    setCalendarMinTrades(0);
  }, [dailyCalendarMonths.length]);
  const selectedCalendarMonth =
    dailyCalendarMonths[Math.min(selectedCalendarMonthIndex, Math.max(0, dailyCalendarMonths.length - 1))] ?? null;
  let runningEquity = 0;
  let peakEquity = 0;
  let maxDrawdown = 0;
  for (const trade of statsTrades) {
    runningEquity += trade.net_result ?? 0;
    peakEquity = Math.max(peakEquity, runningEquity);
    maxDrawdown = Math.max(maxDrawdown, peakEquity - runningEquity);
  }
  const recoveryFactor = maxDrawdown > 0 ? s.totalNetProfit / maxDrawdown : s.totalNetProfit > 0 ? 999 : 0;

  async function handleInsightsTradingViewCopy(text: string, type: "payload" | "script") {
    try {
      await navigator.clipboard.writeText(text);
      setInsightsCopiedType(type);
      window.setTimeout(() => setInsightsCopiedType((current) => (current === type ? null : current)), 1600);
    } catch {
      setInsightsCopiedType(null);
    }
  }

  function openInsightsTradingViewExport(marketLabel: string) {
    const normalizedTarget = normalizeSymbolForTradingView(marketLabel);
    const rows = statsTrades.filter((trade) => {
      const exact = (trade.symbol ?? "").toLowerCase() === marketLabel.toLowerCase();
      const normalized = normalizeSymbolForTradingView(trade.symbol) === normalizedTarget;
      return exact || normalized;
    });
    if (rows.length === 0) return;
    setInsightsCopiedType(null);
    setInsightsTradingViewExport({
      title: marketLabel,
      market: normalizedTarget || marketLabel,
      rowsCount: rows.length,
      mode: "market",
      payload: buildInsightsTradingViewPayload(rows),
      script: buildInsightsTradingViewViewerScript(),
    });
  }

  function openTradeInsightsTradingViewExport(tradeLabel: string, ticket: string) {
    const trade = statsTrades.find((item) => item.ticket === ticket && (item.symbol ?? "") === tradeLabel)
      ?? statsTrades.find((item) => item.ticket === ticket);
    if (!trade) return;
    setInsightsCopiedType(null);
    setInsightsTradingViewExport({
      title: `${tradeLabel} #${ticket}`,
      market: normalizeSymbolForTradingView(trade.symbol) || tradeLabel,
      rowsCount: 1,
      mode: "trade",
      payload: buildSingleTradeTradingViewPayload(trade),
      script: buildSingleTradeTradingViewScript(trade),
    });
  }
  const showOverview = mode === "overview" || mode === "all";
  const showInsights = mode === "insights" || mode === "all";
  const effectiveRange = useMemo(
    () => selectedRange ?? { start: 0, end: Math.max(0, trades.length - 1) },
    [selectedRange, trades.length],
  );
  const sliderStartPct = selectedStartPoint ? (selectedStartPoint.x / 1600) * 100 : (chartLeft / 1600) * 100;
  const sliderEndPct = selectedEndPoint ? (selectedEndPoint.x / 1600) * 100 : (chartRight / 1600) * 100;

  function getNearestTradeIndexBySvgX(svgX: number) {
    if (capitalPlotPoints.length === 0 || trades.length === 0) return 0;
    const nearestPoint = capitalPlotPoints.reduce((best, point) =>
      Math.abs(point.x - svgX) < Math.abs(best.x - svgX) ? point : best,
    capitalPlotPoints[0]);
    return Math.max(0, Math.min(trades.length - 1, Math.max(nearestPoint.tradeCursor - 1, 0)));
  }

  useEffect(() => {
    if (!dragState || !onRangeChange || !rangeTrackRef.current || trades.length <= 1) return;

    const handleMove = (event: globalThis.MouseEvent) => {
      const rect = rangeTrackRef.current?.getBoundingClientRect();
      if (!rect) return;
      const deltaPx = event.clientX - dragState.startClientX;
      const svgDelta = (deltaPx / rect.width) * 1600;

      if (dragState.mode === "move") {
        const width = dragState.initialEnd - dragState.initialStart;
        const currentStartPoint = capitalPlotPoints.find((item) => item.tradeCursor >= dragState.initialStart + 1) ?? capitalPlotPoints[0];
        let nextStart = getNearestTradeIndexBySvgX(currentStartPoint.x + svgDelta);
        let nextEnd = nextStart + width;
        if (nextStart < 0) {
          nextStart = 0;
          nextEnd = width;
        }
        if (nextEnd > trades.length - 1) {
          nextEnd = trades.length - 1;
          nextStart = Math.max(0, nextEnd - width);
        }
        onRangeChange({ start: nextStart, end: nextEnd });
        return;
      }

      if (dragState.mode === "start") {
        const currentStartPoint = capitalPlotPoints.find((item) => item.tradeCursor >= dragState.initialStart + 1) ?? capitalPlotPoints[0];
        const nextStart = Math.max(0, Math.min(getNearestTradeIndexBySvgX(currentStartPoint.x + svgDelta), effectiveRange.end));
        onRangeChange({ start: nextStart, end: effectiveRange.end });
        return;
      }

      const currentEndPoint = capitalPlotPoints.find((item) => item.tradeCursor >= dragState.initialEnd + 1) ?? capitalPlotPoints[capitalPlotPoints.length - 1];
      const nextEnd = Math.min(trades.length - 1, Math.max(getNearestTradeIndexBySvgX(currentEndPoint.x + svgDelta), effectiveRange.start));
      onRangeChange({ start: effectiveRange.start, end: nextEnd });
    };

    const handleUp = () => setDragState(null);

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [dragState, effectiveRange.end, effectiveRange.start, onRangeChange, trades.length]);

  function startRangeDrag(mode: "move" | "start" | "end", clientX: number) {
    setDragState({
      mode,
      startClientX: clientX,
      initialStart: effectiveRange.start,
      initialEnd: effectiveRange.end,
    });
  }

  return (
    <div style={sectionsWrapStyle}>
      {showOverview ? <StatsSection title="Przeglad" description="Najwazniejsze KPI strategii i szybki obraz relacji zysku, skutecznosci i jakosci wynikow." framed={false}>
        <div style={overviewStackStyle}>
            <StatCard
              title="Wynik netto"
            info={<InfoContent formula="start capital -> po doplatach netto -> saldo koncowe" comment="Wykres pokazuje ogolny obraz statementu: kapital startowy, kapital po doplatach netto i saldo koncowe." />}
          >
            <div style={statementHeroStyle}>
              <div style={statementMetricPanelStyle}>
                <div style={statementHeroTopStyle}>
                  <div style={statementHeroMetricWrapStyle}>
                    <div style={statementHeroChipStyle}>Wynik netto</div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                      <div style={{ fontSize: 48, lineHeight: 1, color: profitColor, fontWeight: 300 }}>$</div>
                      <div style={{ ...statementHeroValueStyle, color: profitColor }}>{money(s.totalNetProfit)}</div>
                    </div>
                    <div style={{ ...statementHeroPercentStyle, color: profitColor }}>{netProfitPercentText}</div>
                    <div style={statementHeroHintStyle}>
                      {netProfitBasis === "start"
                        ? "Widok odtwarza klasyczne saldo statementu po kolejnych pozycjach i operacjach balance."
                        : "Widok odtwarza saldo statementu po kolejnych pozycjach i operacjach balance, a procent liczony jest od kapitalu startowego powiekszonego o doplaty netto."}
                    </div>
                  </div>
                  <div style={statementHeroToggleWrapStyle}>
                    <div style={statementHeroControlsStyle}>
                      <div style={netProfitToggleWrapStyle}>
                        <button type="button" onClick={() => setNetProfitBasis("start")} style={getNetProfitToggleStyle(netProfitBasis === "start")}>start</button>
                        <button type="button" onClick={() => setNetProfitBasis("after_deposits")} style={getNetProfitToggleStyle(netProfitBasis === "after_deposits")}>po doplatach</button>
                      </div>
                      {onRangeChange ? (
                        <div style={rangeControlsStyle}>
                          <span style={rangeHintStyle}>
                            {selectedRange ? `Zakres pozycji: ${selectedRange.start + 1} - ${selectedRange.end + 1}` : "Kliknij 2 razy na wykresie, aby ustawic zakres"}
                          </span>
                          {selectedRange ? (
                            <button type="button" onClick={() => onRangeChange(null)} style={rangeResetButtonStyle}>
                              reset
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
              <div style={statementChartPanelStyle}>
                <div style={statementChartWrapStyle}>
                  <svg viewBox="0 0 1600 320" style={{ width: "100%", height: 320, display: "block", cursor: onRangeChange ? "crosshair" : "default" }} onClick={handleChartClick}>
                  {yTicks.map((tick) => (
                    <g key={`tick-${tick.y}`}>
                      <line x1={chartLeft} y1={tick.y} x2={chartRight} y2={tick.y} stroke="rgba(148,163,184,0.18)" strokeWidth="1" strokeDasharray="4 6" />
                      <text x={chartLeft - 12} y={tick.y + 4} textAnchor="end" style={{ fontSize: 12, fill: "#94a3b8", fontWeight: 700 }}>
                        {money(tick.value)}
                      </text>
                    </g>
                  ))}
                  <line x1={chartLeft} y1={chartBottom} x2={chartRight} y2={chartBottom} stroke="rgba(148,163,184,0.24)" strokeWidth="1" />
                  <line x1={chartLeft} y1={chartTop} x2={chartLeft} y2={chartBottom} stroke="rgba(148,163,184,0.18)" strokeWidth="1" />
                  {selectedStartPoint && selectedEndPoint ? (
                    <>
                      <rect
                        x={Math.min(selectedStartPoint.x, selectedEndPoint.x)}
                        y={chartTop}
                        width={Math.max(2, Math.abs(selectedEndPoint.x - selectedStartPoint.x))}
                        height={chartBottom - chartTop}
                        fill="rgba(43, 103, 249, 0.12)"
                      />
                      <line x1={selectedStartPoint.x} y1={chartTop} x2={selectedStartPoint.x} y2={chartBottom} stroke={BLUE} strokeWidth="2" strokeDasharray="6 6" />
                      <line x1={selectedEndPoint.x} y1={chartTop} x2={selectedEndPoint.x} y2={chartBottom} stroke={BLUE} strokeWidth="2" strokeDasharray="6 6" />
                    </>
                  ) : null}
                  {capitalPlotPoints.length > 1 ? (
                    <polyline
                      points={chartPoints}
                      fill="none"
                      stroke="#0f172a"
                      strokeWidth="2.25"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ) : null}
                  {capitalPlotPoints.map((item, index) => {
                    if (index === 0 || (!item.deposit && !item.withdrawal)) return null;
                    const prev = capitalPlotPoints[index - 1];
                    const segmentColor = item.deposit > 0 ? GREEN : RED;
                    return (
                      <g key={`segment-${index}`}>
                        <line
                          x1={prev.x}
                          y1={prev.y}
                          x2={item.x}
                          y2={item.y}
                          stroke={segmentColor}
                          strokeWidth="3"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                        <circle cx={prev.x} cy={prev.y} r="4.5" fill={segmentColor} />
                        <circle cx={item.x} cy={item.y} r="4.5" fill={segmentColor} />
                      </g>
                    );
                  })}
                    {capitalPlotPoints.map((item, index) => (
                      <g key={`${item.x}-${item.label}`}>
                        {xLabelIndexes.has(index) ? (
                          <>
                            <line x1={item.x} y1={chartBottom + 2} x2={item.x} y2={chartBottom + 10} stroke="rgba(148,163,184,0.28)" strokeWidth="1" />
                            <text x={item.x} y={chartBottom + 28} textAnchor="middle" style={{ fontSize: 12, fill: "#94a3b8", fontWeight: 700 }}>
                              {item.label}
                            </text>
                          </>
                        ) : null}
                      </g>
                    ))}
                  </svg>
                </div>
                {onRangeChange && trades.length > 0 ? (
                  <div style={rangeSliderWrapStyle}>
                    <div ref={rangeTrackRef} style={rangeTrackStyle}>
                      <div style={rangeTrackBaseStyle} />
                      <div
                        style={{
                          ...rangeSelectionStyle,
                          left: `${sliderStartPct}%`,
                          width: `${Math.max(1, sliderEndPct - sliderStartPct)}%`,
                        }}
                        onMouseDown={(event) => startRangeDrag("move", event.clientX)}
                      />
                      <button
                        type="button"
                        style={{ ...rangeHandleStyle, left: `${sliderStartPct}%` }}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          startRangeDrag("start", event.clientX);
                        }}
                      />
                      <button
                        type="button"
                        style={{ ...rangeHandleStyle, left: `${sliderEndPct}%` }}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          startRangeDrag("end", event.clientX);
                        }}
                      />
                    </div>
                  </div>
                ) : null}
                <div style={statementLegendStyle}>
                  <span style={statementLegendItemStyle}><span style={{ ...statementLegendDotStyle, background: "#0f172a" }} /> kapital</span>
                  <span style={statementLegendItemStyle}><span style={{ ...statementLegendDotStyle, background: GREEN }} /> doplata</span>
                  <span style={statementLegendItemStyle}><span style={{ ...statementLegendDotStyle, background: RED }} /> wyplata</span>
                </div>
              </div>
            </div>
          </StatCard>

          <div style={overviewPrimaryGridStyle}>
            <StatCard
              title="Win Rate"
              info={<InfoContent formula="wins / (wins + losses) * 100" comment={`Glowne % pokazuje klasyczny WR bez break even. Pod spodem zostaje tylko rozbicie pomocnicze na BE i Lose. Zakres BE: +/- ${breakEvenThreshold.toFixed(2)} USD.`} />}
            >
              <div style={overviewKpiCardStyle}>
              <div style={tradeWinSplitStyle}>
                <div style={tradeWinMetricColumnStyle}>
                  <div style={{ ...primaryValueStyle, marginBottom: 0 }}>{percent(s.tradeWinPct)}</div>
                  <div style={overviewSupportingWrapStyle}>
                    <div style={slotBreakdownListStyle}>
                      <div style={{ ...slotBreakdownRowStyle, background: WIN_BG, borderColor: WIN_BORDER }}>
                        <span style={{ ...slotBreakdownLabelStyle, color: GREEN }}>Win</span>
                        <span style={slotBreakdownValueStyle}>{percent(s.tradeWinPct)}</span>
                      </div>
                      <div style={{ ...slotBreakdownRowStyle, background: BE_BG, borderColor: BE_BORDER }}>
                        <span style={{ ...slotBreakdownLabelStyle, color: BLUE }}>BE</span>
                        <span style={slotBreakdownValueStyle}>{percent(s.breakevenSharePct)}</span>
                      </div>
                      <div style={{ ...slotBreakdownRowStyle, background: LOSS_BG, borderColor: LOSS_BORDER }}>
                        <span style={{ ...slotBreakdownLabelStyle, color: RED }}>Loss</span>
                        <span style={slotBreakdownValueStyle}>{percent(s.lossSharePct)}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div style={tradeWinGaugePanelStyle}>
                  <div style={overviewGaugeWrapStyle}>
                    <Gauge value={s.tradeWinPct} greenCount={s.winsCount} blueCount={s.breakevenCount} redCount={s.lossesCount} scale={1.5} />
                  </div>
                </div>
              </div>
              </div>
            </StatCard>

            <StatCard
              title="Profit Factor"
              info={<InfoContent formula="suma zyskow / bezwzgledna suma strat" comment="Pokazuje, ile dolarow zysku generujesz na 1 dolar straty." />}
            >
              <div style={overviewKpiCardStyle}>
              <div style={overviewCardBodyStyle}>
                <div style={{ ...primaryValueStyle, marginBottom: 0 }}>{s.profitFactor >= 999 ? "INF" : s.profitFactor.toFixed(2)}</div>
                <div style={overviewSupportingWrapStyle}>
                  <div style={profitFactorStatsGridStyle}>
                    <div style={{ ...profitFactorStatCardStyle, background: WIN_BG, borderColor: WIN_BORDER }}>
                      <div style={profitFactorStatLabelStyle}>Pozycje na plusie</div>
                      <div style={{ ...profitFactorStatValueStyle, color: GREEN }}>{s.winsCount}</div>
                      <div style={profitFactorStatMetaStyle}>AVG zysk {money(s.avgWin)}</div>
                    </div>
                    <div style={{ ...profitFactorStatCardStyle, background: LOSS_BG, borderColor: LOSS_BORDER }}>
                      <div style={profitFactorStatLabelStyle}>Pozycje na minusie</div>
                      <div style={{ ...profitFactorStatValueStyle, color: RED }}>{s.lossesCount}</div>
                      <div style={profitFactorStatMetaStyle}>AVG strata -{money(s.avgLoss)}</div>
                    </div>
                  </div>
                  <div style={profitFactorBreakEvenStyle}>
                    <div style={profitFactorBreakEvenTopStyle}>
                      <span style={profitFactorBreakEvenLabelStyle}>Pozycje BE</span>
                      <span style={profitFactorBreakEvenCountStyle}>{s.breakevenCount}</span>
                    </div>
                    <div style={profitFactorBreakEvenMetaStyle}>
                      AVG zysk / strata {s.avgBreakevenNet >= 0 ? money(s.avgBreakevenNet) : `-${money(Math.abs(s.avgBreakevenNet))}`}
                    </div>
                  </div>
                </div>
              </div>
              </div>
            </StatCard>

            <StatCard
              title="Srednia wygrana / strata"
              info={<InfoContent formula="srednia wygrana / srednia strata" comment="Pasek i karty pod spodem pokazuja relacje miedzy srednia wygrana a srednia strata." />}
            >
              <div style={overviewKpiCardStyle}>
              <div style={overviewCardBodyStyle}>
                <div style={avgWinLossHeaderStyle}>
                  <div style={{ ...primaryValueStyle, marginBottom: 0 }}>{s.avgWinLossRatio.toFixed(2)}</div>
                  <div style={avgWinLossRatioBadgeStyle}>{s.avgWinLossRatio >= 1 ? "zysk dominuje" : "strata dominuje"}</div>
                </div>
                <div style={overviewSupportingWrapStyle}>
                  <div style={avgWinLossScaleWrapStyle}>
                    <div style={avgWinLossTrackStyle}>
                      {avgWinBarWidth > 0 ? <div style={{ ...avgWinLossFillStyle, width: `${avgWinBarWidth}%`, background: "linear-gradient(90deg, rgba(0,152,131,0.96), rgba(0,152,131,0.72))" }} /> : null}
                      {avgLossBarWidth > 0 ? <div style={{ ...avgWinLossFillStyle, width: `${avgLossBarWidth}%`, background: "linear-gradient(90deg, rgba(243,56,68,0.72), rgba(243,56,68,0.96))" }} /> : null}
                    </div>
                    <div style={avgWinLossScaleLabelsStyle}><span>avg win</span><span>avg loss</span></div>
                  </div>
                  <div style={avgWinLossCardsStyle}>
                    <div style={{ ...avgWinLossValueCardStyle, borderColor: WIN_BORDER, background: WIN_BG, boxShadow: "none" }}>
                      <div style={avgWinLossValueLabelStyle}>Srednia wygrana</div>
                      <div style={{ ...avgWinLossValueStyle, color: GREEN }}>{money(s.avgWin)}</div>
                    </div>
                    <div style={{ ...avgWinLossValueCardStyle, borderColor: LOSS_BORDER, background: LOSS_BG, boxShadow: "none" }}>
                      <div style={{ ...avgWinLossValueLabelStyle, color: "#b91c1c" }}>Srednia strata</div>
                      <div style={{ ...avgWinLossValueStyle, color: "#b91c1c" }}>-{money(s.avgLoss)}</div>
                    </div>
                    <div style={{ ...avgWinLossValueCardStyle, borderColor: BE_BORDER, background: BE_BG, boxShadow: "none" }}>
                      <div style={{ ...avgWinLossValueLabelStyle, color: BLUE }}>Srednie BE</div>
                      <div style={{ ...avgWinLossValueStyle, color: BLUE }}>
                        {s.avgBreakevenNet >= 0 ? money(s.avgBreakevenNet) : `-${money(Math.abs(s.avgBreakevenNet))}`}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              </div>
            </StatCard>
          </div>

          <div style={overviewPlaceholderGridStyle}>
            <StatCard
              title="Sredni wolumen"
              info={<InfoContent formula="suma volume / liczba pozycji z volume" comment="Pokazuje przecietny rozmiar pozycji w aktualnym zakresie statystyk." />}
            >
              <div style={overviewKpiCardStyle}>
              <div style={overviewCardBodyStyle}>
                <div style={volumeSplitStyle}>
                  <div style={volumeMetricColumnStyle}>
                    <div style={{ ...primaryValueStyle, marginBottom: 0 }}>{avgVolume.toFixed(2)}</div>
                    <div style={overviewSupportingWrapStyle}>
                      <div style={slotMetricMetaStyle}>{tradesWithVolume.length} pozycji z uwzglednionym volume</div>
                      <div style={slotBreakdownListStyle}>
                        <div style={{ ...slotBreakdownRowStyle, background: WIN_BG, borderColor: WIN_BORDER }}>
                          <span style={{ ...slotBreakdownLabelStyle, color: GREEN }}>Win</span>
                          <span style={slotBreakdownValueStyle}>{avgVolumeWin.toFixed(2)}</span>
                        </div>
                        <div style={{ ...slotBreakdownRowStyle, background: BE_BG, borderColor: BE_BORDER }}>
                          <span style={{ ...slotBreakdownLabelStyle, color: BLUE }}>BE</span>
                          <span style={slotBreakdownValueStyle}>{avgVolumeBreakeven.toFixed(2)}</span>
                        </div>
                        <div style={{ ...slotBreakdownRowStyle, background: LOSS_BG, borderColor: LOSS_BORDER }}>
                          <span style={{ ...slotBreakdownLabelStyle, color: RED }}>Loss</span>
                          <span style={slotBreakdownValueStyle}>{avgVolumeLoss.toFixed(2)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div style={volumeBarChartStyle}>
                    <div style={volumeBarColumnStyle}>
                      <div style={{ ...volumeBarLabelStyle, color: GREEN }}>Win</div>
                      <div style={{ ...volumeBarStyle, height: `${Math.max(18, (avgVolumeWin / avgVolumeMax) * 100)}%`, background: "linear-gradient(180deg, rgba(0,152,131,0.88), rgba(0,152,131,0.58))" }} />
                    </div>
                    <div style={volumeBarColumnStyle}>
                      <div style={{ ...volumeBarLabelStyle, color: BLUE }}>BE</div>
                      <div style={{ ...volumeBarStyle, height: `${Math.max(18, (avgVolumeBreakeven / avgVolumeMax) * 100)}%`, background: "linear-gradient(180deg, rgba(43,103,249,0.88), rgba(43,103,249,0.58))" }} />
                    </div>
                    <div style={volumeBarColumnStyle}>
                      <div style={{ ...volumeBarLabelStyle, color: RED }}>Loss</div>
                      <div style={{ ...volumeBarStyle, height: `${Math.max(18, (avgVolumeLoss / avgVolumeMax) * 100)}%`, background: "linear-gradient(180deg, rgba(243,56,68,0.88), rgba(243,56,68,0.58))" }} />
                    </div>
                  </div>
                </div>
              </div>
              </div>
            </StatCard>

            <StatCard
              title="Expectancy na trade"
              info={<InfoContent formula="net profit / liczba pozycji" comment="Sredni wynik przypadajacy na 1 trade w aktualnym zakresie statystyk." />}
            >
              <div style={overviewKpiCardStyle}>
              <div style={overviewCardBodyStyle}>
                <div style={{ ...primaryValueStyle, marginBottom: 0 }}>
                  {s.totalTrades > 0 ? `${s.expectancyPerTrade >= 0 ? "+" : ""}${money(s.expectancyPerTrade)}` : "-"}
                </div>
                <div style={overviewSupportingWrapStyle}>
                  <div style={slotMetricMetaStyle}>Sredni wynik na 1 pozycje w aktualnym zakresie.</div>
                  <div style={slotBreakdownListStyle}>
                    <div style={{ ...slotBreakdownRowStyle, background: WIN_BG, borderColor: WIN_BORDER }}>
                      <span style={{ ...slotBreakdownLabelStyle, color: GREEN }}>Net profit</span>
                      <span style={slotBreakdownValueStyle}>{money(s.totalNetProfit)}</span>
                    </div>
                    <div style={{ ...slotBreakdownRowStyle, background: BE_BG, borderColor: BE_BORDER }}>
                      <span style={{ ...slotBreakdownLabelStyle, color: BLUE }}>Pozycje</span>
                      <span style={slotBreakdownValueStyle}>{s.totalTrades}</span>
                    </div>
                  </div>
                </div>
              </div>
              </div>
            </StatCard>

            <StatCard
              title="Recovery Factor"
              info={<InfoContent formula="net profit / max drawdown" comment="Pokazuje, ile wyniku netto strategia generuje w relacji do najwiekszego obsuniecia w aktualnym zakresie." />}
            >
              <div style={overviewKpiCardStyle}>
              <div style={overviewCardBodyStyle}>
                <div style={{ ...primaryValueStyle, marginBottom: 0 }}>
                  {recoveryFactor >= 999 ? "INF" : recoveryFactor.toFixed(2)}
                </div>
                <div style={overviewSupportingWrapStyle}>
                  <div style={recoveryHintStyle}>
                    {recoveryFactor >= 1.5 ? "silne odrabianie drawdownu" : recoveryFactor >= 1 ? "stabilne odrabianie drawdownu" : recoveryFactor >= 0.5 ? "umiarkowane recovery" : "slabe recovery"}
                  </div>
                  <div style={recoveryStatsGridStyle}>
                    <div style={{ ...recoveryStatCardStyle, background: WIN_BG, borderColor: WIN_BORDER }}>
                      <div style={{ ...recoveryStatLabelStyle, color: GREEN }}>Net profit</div>
                      <div style={{ ...recoveryStatValueStyle, color: GREEN }}>{money(s.totalNetProfit)}</div>
                    </div>
                    <div style={{ ...recoveryStatCardStyle, background: LOSS_BG, borderColor: LOSS_BORDER }}>
                      <div style={{ ...recoveryStatLabelStyle, color: RED }}>Max drawdown</div>
                      <div style={{ ...recoveryStatValueStyle, color: RED }}>{maxDrawdown > 0 ? money(maxDrawdown) : "0.00"}</div>
                    </div>
                  </div>
                </div>
              </div>
              </div>
            </StatCard>
          </div>
        </div>
      </StatsSection> : null}

      {showInsights ? (
        <div style={insightsPairGridStyle}>
          <div style={insightsCalendarWrapStyle}>
            <StatCard
              title="Trading Calendar"
              info={<InfoContent formula="wynik dnia = suma net_result wszystkich pozycji zamknietych danego dnia" comment="Kalendarz daje pelniejszy obraz tego, jak rozkladal sie wynik dzien po dniu i dopelnia karty najmocniejszego i najslabszego dnia." />}
            >
              <div style={insightsCalendarSingleWrapStyle}>
                {selectedCalendarMonth ? (
                  <>
                    <div style={insightsCalendarToolbarStyle}>
                      <button
                        type="button"
                        style={{
                          ...calendarNavButtonStyle,
                          opacity: selectedCalendarMonthIndex === 0 ? 0.45 : 1,
                          cursor: selectedCalendarMonthIndex === 0 ? "default" : "pointer",
                        }}
                        onClick={() => setSelectedCalendarMonthIndex((current) => Math.max(0, current - 1))}
                        disabled={selectedCalendarMonthIndex === 0}
                      >
                        Poprzedni
                      </button>
                      <div style={insightsMonthTitleStyle}>{selectedCalendarMonth.label}</div>
                      <button
                        type="button"
                        style={{
                          ...calendarNavButtonStyle,
                          opacity: selectedCalendarMonthIndex >= dailyCalendarMonths.length - 1 ? 0.45 : 1,
                          cursor: selectedCalendarMonthIndex >= dailyCalendarMonths.length - 1 ? "default" : "pointer",
                        }}
                        onClick={() =>
                          setSelectedCalendarMonthIndex((current) => Math.min(dailyCalendarMonths.length - 1, current + 1))
                        }
                        disabled={selectedCalendarMonthIndex >= dailyCalendarMonths.length - 1}
                      >
                        Nastepny
                      </button>
                    </div>
                    <div style={insightsCalendarFiltersStyle}>
                      <label style={calendarDateWrapStyle}>
                        <span style={calendarDateLabelStyle}>Od</span>
                        <input
                          type="date"
                          value={normalizedInsightsDateRange.from}
                          min={availableInsightDates[0] ?? undefined}
                          max={availableInsightDates[availableInsightDates.length - 1] ?? undefined}
                          onChange={(event) => setInsightsDateFrom(event.target.value)}
                          style={calendarDateInputStyle}
                        />
                      </label>
                      <label style={calendarDateWrapStyle}>
                        <span style={calendarDateLabelStyle}>Do</span>
                        <input
                          type="date"
                          value={normalizedInsightsDateRange.to}
                          min={availableInsightDates[0] ?? undefined}
                          max={availableInsightDates[availableInsightDates.length - 1] ?? undefined}
                          onChange={(event) => setInsightsDateTo(event.target.value)}
                          style={calendarDateInputStyle}
                        />
                      </label>
                      <button
                        type="button"
                        style={getCalendarFilterChipStyle(
                          normalizedInsightsDateRange.from === (availableInsightDates[0] ?? "") &&
                            normalizedInsightsDateRange.to === (availableInsightDates[availableInsightDates.length - 1] ?? ""),
                        )}
                        onClick={() => {
                          setInsightsDateFrom(availableInsightDates[0] ?? "");
                          setInsightsDateTo(availableInsightDates[availableInsightDates.length - 1] ?? "");
                        }}
                      >
                        Reset dat
                      </button>
                      {[
                        { id: "all", label: "Wszystkie" },
                        { id: "positive", label: "Na plusie" },
                        { id: "negative", label: "Na minusie" },
                        { id: "breakeven", label: "BE" },
                      ].map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          style={getCalendarFilterChipStyle(calendarFilterMode === option.id)}
                          onClick={() => setCalendarFilterMode(option.id as CalendarFilterMode)}
                        >
                          {option.label}
                        </button>
                      ))}
                      <label style={calendarMinTradesWrapStyle}>
                        <span style={calendarMinTradesLabelStyle}>Min trades</span>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={calendarMinTrades}
                          onChange={(event) => setCalendarMinTrades(Math.max(0, Number(event.target.value) || 0))}
                          style={calendarMinTradesInputStyle}
                        />
                      </label>
                      <button
                        type="button"
                        style={getCalendarFilterChipStyle(hideCalendarWeekends)}
                        onClick={() => setHideCalendarWeekends((current) => !current)}
                      >
                        Ukryj weekendy
                      </button>
                    </div>
                    <div
                      style={{
                        ...insightsWeekdaysStyle,
                        gridTemplateColumns: hideCalendarWeekends ? "repeat(5, minmax(0, 1fr))" : "repeat(7, minmax(0, 1fr))",
                      }}
                    >
                      {(hideCalendarWeekends ? ["Pn", "Wt", "Sr", "Cz", "Pt"] : ["Pn", "Wt", "Sr", "Cz", "Pt", "Sb", "Nd"]).map((weekday) => (
                        <span key={weekday}>{weekday}</span>
                      ))}
                    </div>
                    <div
                      style={{
                        ...insightsMonthCellsStyle,
                        gridTemplateColumns: hideCalendarWeekends ? "repeat(5, minmax(0, 1fr))" : "repeat(7, minmax(0, 1fr))",
                      }}
                    >
                      {getCalendarCellsForDisplay(selectedCalendarMonth.cells, hideCalendarWeekends).map((cell) => {
                        if (cell.kind === "empty") {
                          return <div key={cell.key} style={insightsEmptyCellStyle} />;
                        }

                        const isPositive = cell.net > breakEvenThreshold;
                        const isNegative = cell.net < -breakEvenThreshold;
                        const isBreakEvenDay = !isPositive && !isNegative;
                        const matchesMode =
                          calendarFilterMode === "all" ||
                          (calendarFilterMode === "positive" && isPositive) ||
                          (calendarFilterMode === "negative" && isNegative) ||
                          (calendarFilterMode === "breakeven" && isBreakEvenDay);
                        const matchesTrades = cell.trades >= calendarMinTrades;
                        const isActiveCell = matchesMode && matchesTrades;

                        return (
                          <div
                            key={cell.key}
                            style={{
                              ...insightsDayCellStyle,
                              background: isPositive ? WIN_BG : isNegative ? LOSS_BG : BE_BG,
                              borderColor: isPositive ? WIN_BORDER : isNegative ? LOSS_BORDER : BE_BORDER,
                              opacity: isActiveCell ? 1 : 0.28,
                              filter: isActiveCell ? "none" : "grayscale(0.35)",
                            }}
                            title={`${cell.key} | net ${money(cell.net)} | ${cell.trades} trades | vol ${cell.avgVolume.toFixed(2)} | WR ${cell.winRate.toFixed(1)}%`}
                          >
                            <div style={insightsDayTopStyle}>
                              <div style={insightsDayNumberStyle}>{cell.day}</div>
                            </div>
                            <div style={insightsDayMetricsStyle}>
                              <div
                                style={{
                                  ...insightsDayValueStyle,
                                  color: isPositive ? GREEN : isNegative ? RED : BLUE,
                                }}
                              >
                                {cell.net >= 0 ? "+" : ""}
                                {money(cell.net)}
                              </div>
                              <div style={insightsDayTradesStyle}>trades: {cell.trades} | vol {cell.avgVolume.toFixed(2)}</div>
                              <div style={insightsDayWrStyle}>WR {cell.winRate.toFixed(0)}%</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div style={insightsCalendarEmptyStyle}>Brak danych dziennych do pokazania.</div>
                )}
              </div>
            </StatCard>
          </div>
          <GroupCard
            title="Najmocniejszy dzien"
            label={s.bestWeekday?.label ?? "Brak danych"}
            avgNet={s.bestWeekday?.avgNet ?? 0}
            totalNet={s.bestWeekday?.totalNet ?? 0}
            winRate={s.bestWeekday?.winRate ?? 0}
            tradeCount={s.bestWeekday?.tradeCount ?? 0}
            avgVolume={s.bestWeekday?.avgVolume ?? 0}
            ranking={s.weekdayRanking ?? []}
            accent={GREEN}
            columnsLabel="Dzien"
            wideList
            info={
              <InfoContent
                formula="najmocniejszy dzien = dzien tygodnia z najwyzszym avg net; avg net = suma net_result dla tego dnia tygodnia / liczba pozycji z tego dnia tygodnia"
                comment="Karta pokazuje, ktory dzien tygodnia daje najlepsza srednia jakosc wyniku. Obok widzisz ranking wszystkich dni tygodnia z avg, WR i liczba pozycji."
              />
            }
          />
          <GroupCard
            title="Najslabszy dzien"
            label={s.worstWeekday?.label ?? "Brak danych"}
            avgNet={s.worstWeekday?.avgNet ?? 0}
            totalNet={s.worstWeekday?.totalNet ?? 0}
            winRate={s.worstWeekday?.winRate ?? 0}
            tradeCount={s.worstWeekday?.tradeCount ?? 0}
            avgVolume={s.worstWeekday?.avgVolume ?? 0}
            ranking={s.worstWeekdayRanking ?? []}
            accent={RED}
            columnsLabel="Dzien"
            wideList
            info={
              <InfoContent
                formula="najslabszy dzien = dzien tygodnia z najnizszym avg net; avg net = suma net_result dla tego dnia tygodnia / liczba pozycji z tego dnia tygodnia"
                comment="Karta pokazuje, ktory dzien tygodnia ma najslabsza srednia jakosc wyniku. Ranking po prawej pozwala porownac wszystkie dni tygodnia na tych samych metrykach."
              />
            }
          />
          <div style={insightsSessionTimelineWrapStyle}>
            <StatCard
              title="Osi czasu sesji"
              info={<InfoContent formula="sesje sa nanoszone na os 24h wedlug zdefiniowanych przedzialow godzinowych" comment="Wspolna os czasu pokazuje, gdzie w ciagu dnia lezy najmocniejsza i najslabsza sesja oraz jak daleko sa od siebie czasowo." />}
            >
              <div style={insightsSessionTimelineStyle}>
                <div style={insightsSessionTrackStyle}>
                  {Array.from({ length: 25 }, (_, hour) => (
                    <div key={hour} style={{ ...insightsSessionTickStyle, left: `${(hour / 24) * 100}%` }}>
                      <span style={insightsSessionTickLabelStyle}>{hour}</span>
                    </div>
                  ))}
                  {s.bestSession ? (
                    <div
                      style={{
                        ...insightsSessionRangeStyle,
                        left: `${(getSessionRange(s.bestSession.label).startHour / 24) * 100}%`,
                        width: `${((getSessionRange(s.bestSession.label).endHour - getSessionRange(s.bestSession.label).startHour) / 24) * 100}%`,
                        background: "linear-gradient(90deg, rgba(0,152,131,0.18), rgba(0,152,131,0.32))",
                        borderColor: WIN_BORDER,
                        top: 14,
                      }}
                    >
                      <div style={insightsSessionRangeContentStyle}>
                        <span style={{ ...insightsSessionRangeLabelStyle, color: GREEN }}>{s.bestSession.label}</span>
                        <span style={insightsSessionRangeMetaStyle}>
                          avg {money(s.bestSession.avgNet)} | WR {percent(s.bestSession.winRate)} | {s.bestSession.tradeCount} t
                        </span>
                      </div>
                    </div>
                  ) : null}
                  {s.worstSession ? (
                    <div
                      style={{
                        ...insightsSessionRangeStyle,
                        left: `${(getSessionRange(s.worstSession.label).startHour / 24) * 100}%`,
                        width: `${((getSessionRange(s.worstSession.label).endHour - getSessionRange(s.worstSession.label).startHour) / 24) * 100}%`,
                        background: "linear-gradient(90deg, rgba(243,56,68,0.18), rgba(243,56,68,0.30))",
                        borderColor: LOSS_BORDER,
                        top: 68,
                      }}
                    >
                      <div style={insightsSessionRangeContentStyle}>
                        <span style={{ ...insightsSessionRangeLabelStyle, color: RED }}>{s.worstSession.label}</span>
                        <span style={insightsSessionRangeMetaStyle}>
                          avg {money(s.worstSession.avgNet)} | WR {percent(s.worstSession.winRate)} | {s.worstSession.tradeCount} t
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </StatCard>
          </div>
          <GroupCard title="Najmocniejsza sesja" label={s.bestSession?.label ?? "Brak danych"} avgNet={s.bestSession?.avgNet ?? 0} totalNet={s.bestSession?.totalNet ?? 0} winRate={s.bestSession?.winRate ?? 0} tradeCount={s.bestSession?.tradeCount ?? 0} avgVolume={s.bestSession?.avgVolume ?? 0} ranking={s.sessionRanking ?? []} accent={GREEN} columnsLabel="Sesja" />
          <GroupCard title="Najslabsza sesja" label={s.worstSession?.label ?? "Brak danych"} avgNet={s.worstSession?.avgNet ?? 0} totalNet={s.worstSession?.totalNet ?? 0} winRate={s.worstSession?.winRate ?? 0} tradeCount={s.worstSession?.tradeCount ?? 0} avgVolume={s.worstSession?.avgVolume ?? 0} ranking={s.worstSessionRanking ?? []} accent={RED} columnsLabel="Sesja" />
          <div style={insightsMarketStripWrapStyle}>
            <StatCard
              title="Market Leaderboard"
              info={<InfoContent formula="ranking rynkow wg avg net; dlugosc paska pokazuje skale przewagi lub slabosci, a obok widac WR i liczbe trade'ow" comment="To uzupelnia karty najmocniejszego i najslabszego rynku, bo pokazuje pelny rozklad instrumentow w jednym miejscu." />}
            >
              <div style={insightsMarketStripListStyle}>
                {([...s.marketRanking].sort((a, b) => b.avgNet - a.avgNet)).map((item) => {
                  const isPositive = item.avgNet >= 0;
                  const barWidth = `${Math.max(8, (Math.abs(item.avgNet) / marketMaxAbsAvg) * 100)}%`;
                  return (
                    <div key={item.label} style={insightsMarketStripRowStyle}>
                      <div style={insightsMarketStripNameStyle}>{item.label}</div>
                      <div style={insightsMarketStripTrackStyle}>
                        <div
                          style={{
                            ...insightsMarketStripBarStyle,
                            width: barWidth,
                            marginLeft: isPositive ? "50%" : `calc(50% - ${barWidth})`,
                            background: isPositive
                              ? "linear-gradient(90deg, rgba(0,152,131,0.75), rgba(0,152,131,0.95))"
                              : "linear-gradient(90deg, rgba(243,56,68,0.95), rgba(243,56,68,0.75))",
                          }}
                        />
                        <div style={insightsMarketStripCenterLineStyle} />
                      </div>
                      <div style={insightsMarketStripMetaStyle}>{money(item.avgNet)}</div>
                      <div style={insightsMarketStripMetaStyle}>{percent(item.winRate)}</div>
                      <div style={insightsMarketStripMetaStyle}>{item.tradeCount} trades</div>
                    </div>
                  );
                })}
              </div>
            </StatCard>
          </div>
          <GroupCard
            title="Najmocniejszy rynek"
            label={s.bestMarket?.label ?? "Brak danych"}
            avgNet={s.bestMarket?.avgNet ?? 0}
            totalNet={s.bestMarket?.totalNet ?? 0}
            winRate={s.bestMarket?.winRate ?? 0}
            tradeCount={s.bestMarket?.tradeCount ?? 0}
            avgVolume={s.bestMarket?.avgVolume ?? 0}
            ranking={s.marketRanking ?? []}
            accent={GREEN}
            columnsLabel="Rynek"
            actionLabel="Eksport do TradingView"
            onAction={s.bestMarket?.label ? () => openInsightsTradingViewExport(s.bestMarket!.label) : undefined}
          />
          <GroupCard
            title="Najslabszy rynek"
            label={s.worstMarket?.label ?? "Brak danych"}
            avgNet={s.worstMarket?.avgNet ?? 0}
            totalNet={s.worstMarket?.totalNet ?? 0}
            winRate={s.worstMarket?.winRate ?? 0}
            tradeCount={s.worstMarket?.tradeCount ?? 0}
            avgVolume={s.worstMarket?.avgVolume ?? 0}
            ranking={s.worstMarketRanking ?? []}
            accent={RED}
            columnsLabel="Rynek"
            actionLabel="Eksport do TradingView"
            onAction={s.worstMarket?.label ? () => openInsightsTradingViewExport(s.worstMarket!.label) : undefined}
          />
          <TradeCard
            title="Najlepsza pozycja"
            label={s.bestTrade?.label ?? "Brak danych"}
            ticket={s.bestTrade?.ticket ?? "-"}
            side={s.bestTrade?.side ?? "-"}
            value={s.bestTrade?.net ?? 0}
            volume={s.bestTrade?.volume ?? 0}
            ranking={s.tradeRanking ?? []}
            accent={GREEN}
            actionLabel="Eksport do TradingView"
            onAction={s.bestTrade?.ticket && s.bestTrade?.label ? () => openTradeInsightsTradingViewExport(s.bestTrade!.label, s.bestTrade!.ticket) : undefined}
          />
          <TradeCard
            title="Najgorsza pozycja"
            label={s.worstTrade?.label ?? "Brak danych"}
            ticket={s.worstTrade?.ticket ?? "-"}
            side={s.worstTrade?.side ?? "-"}
            value={s.worstTrade?.net ?? 0}
            volume={s.worstTrade?.volume ?? 0}
            ranking={s.worstTradeRanking ?? []}
            accent={RED}
            actionLabel="Eksport do TradingView"
            onAction={s.worstTrade?.ticket && s.worstTrade?.label ? () => openTradeInsightsTradingViewExport(s.worstTrade!.label, s.worstTrade!.ticket) : undefined}
          />
        </div>
      ) : null}
      {insightsTradingViewExport ? (
        <div style={overlayStyle} onClick={() => setInsightsTradingViewExport(null)}>
          <div style={modalCardStyle} onClick={(event) => event.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <div>
                <div style={modalTitleStyle}>TradingView dla rynku</div>
                <div style={modalSubtitleStyle}>
                  {insightsTradingViewExport.title} | {insightsTradingViewExport.rowsCount} {insightsTradingViewExport.rowsCount === 1 ? "pozycja" : "pozycji"} |{" "}
                  {insightsTradingViewExport.mode === "market" ? "viewer zgodny z eksportem z Max Profit." : "pojedynczy eksport pozycji do TradingView."}
                </div>
              </div>
              <button type="button" onClick={() => setInsightsTradingViewExport(null)} style={closeButtonStyle}>
                Zamknij
              </button>
            </div>
            <div style={modalInstructionStyle}>
              {insightsTradingViewExport.mode === "market"
                ? `1. Skopiuj \`Pine Script viewer\` do Pine Editor w TradingView.
2. Dodaj skrypt do wykresu rynku ${insightsTradingViewExport.market}.
3. Otworz ustawienia skryptu i wklej \`Payload pozycji\` do pola \`Manticore positions payload\`.`
                : `1. Otworz wykres rynku ${insightsTradingViewExport.market} w TradingView.
2. Skopiuj \`Pine Script viewer\` do Pine Editor.
3. Dodaj skrypt do wykresu. Payload jest dolaczony jako referencja dla tej pozycji.`}
            </div>
            <div style={exportSectionStyle}>
              <div style={exportSectionHeaderStyle}>
                <div style={exportSectionTitleStyle}>Payload pozycji</div>
                <button type="button" onClick={() => handleInsightsTradingViewCopy(insightsTradingViewExport.payload, "payload")} style={copyButtonStyle}>
                  {insightsCopiedType === "payload" ? "Skopiowano" : "Kopiuj payload"}
                </button>
              </div>
              <textarea readOnly value={insightsTradingViewExport.payload} style={exportTextareaStyle} />
            </div>
            <div style={exportSectionStyle}>
              <div style={exportSectionHeaderStyle}>
                <div style={exportSectionTitleStyle}>{insightsTradingViewExport.mode === "market" ? "Pine Script viewer" : "Pine Script pozycji"}</div>
                <button type="button" onClick={() => handleInsightsTradingViewCopy(insightsTradingViewExport.script, "script")} style={copyButtonStyle}>
                  {insightsCopiedType === "script" ? "Skopiowano" : "Kopiuj skrypt"}
                </button>
              </div>
              <textarea readOnly value={insightsTradingViewExport.script} style={exportTextareaStyle} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const sectionsWrapStyle = { display: "grid", gap: 18 };
const sectionWrapStyle = { display: "grid", gap: 14 };
const sectionPanelStyle = {
  display: "grid",
  gap: 16,
  padding: 16,
  borderRadius: 28,
  background: "linear-gradient(180deg, rgba(255,255,255,0.95), rgba(249,245,238,0.94))",
  border: "1px solid rgba(221, 210, 196, 0.96)",
  boxShadow: "0 14px 34px rgba(77, 63, 44, 0.06)",
};
const sectionPlainContentStyle = { display: "grid", gap: 16 };
const sectionHeaderStyle = { display: "grid", gap: 4, padding: "0 2px" };
const sectionTitleStyle = { fontSize: 12, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase" as const, color: "#9a8873" };
const sectionDescriptionStyle = { fontSize: 13, lineHeight: 1.5, color: "#64748b" };
const cardsGridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, alignItems: "stretch" };
const insightsPairGridStyle = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 18, alignItems: "stretch" };
const insightsCalendarWrapStyle = { gridColumn: "1 / -1" };
const insightsSessionTimelineWrapStyle = { gridColumn: "1 / -1" };
const insightsSessionTimelineStyle = { display: "grid", gap: 12 };
const insightsSessionTrackStyle = { position: "relative" as const, minHeight: 128, borderRadius: 20, background: "linear-gradient(180deg, rgba(255,255,255,0.86), rgba(248,245,240,0.94))", border: "1px solid rgba(221, 210, 196, 0.82)", overflow: "hidden" as const };
const insightsSessionTickStyle = { position: "absolute" as const, top: 0, bottom: 0, width: 1, background: "rgba(148, 163, 184, 0.16)" };
const insightsSessionTickLabelStyle = { position: "absolute" as const, top: 8, left: -10, fontSize: 10, fontWeight: 700, color: "#94a3b8" };
const insightsSessionRangeStyle = { position: "absolute" as const, height: 34, borderRadius: 999, border: "1px solid transparent", display: "flex", alignItems: "center", padding: "0 12px", boxSizing: "border-box" as const };
const insightsSessionRangeContentStyle = { display: "grid", gap: 1 };
const insightsSessionRangeLabelStyle = { fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" as const };
const insightsSessionRangeMetaStyle = { fontSize: 10, fontWeight: 700, color: "#64748b", whiteSpace: "nowrap" as const };
const insightsMarketStripWrapStyle = { gridColumn: "1 / -1" };
const insightsMarketStripListStyle = { display: "grid", gap: 10 };
const insightsMarketStripRowStyle = { display: "grid", gridTemplateColumns: "110px minmax(0, 1fr) 64px 64px 78px", gap: 12, alignItems: "center" };
const insightsMarketStripNameStyle = { fontSize: 13, fontWeight: 700, color: "#334155" };
const insightsMarketStripTrackStyle = { position: "relative" as const, height: 18, borderRadius: 999, background: "rgba(15, 23, 42, 0.05)", overflow: "hidden" as const };
const insightsMarketStripCenterLineStyle = { position: "absolute" as const, top: 0, bottom: 0, left: "50%", width: 1, background: "rgba(148, 163, 184, 0.36)" };
const insightsMarketStripBarStyle = { position: "absolute" as const, top: 0, bottom: 0, borderRadius: 999 };
const insightsMarketStripMetaStyle = { fontSize: 12, fontWeight: 700, color: "#475569", textAlign: "right" as const, whiteSpace: "nowrap" as const };
const insightsCalendarSingleWrapStyle = { display: "grid", gap: 14 };
const insightsCalendarToolbarStyle = { display: "grid", gridTemplateColumns: "120px 1fr 120px", alignItems: "center", gap: 14 };
const calendarNavButtonStyle = { border: "1px solid rgba(15, 23, 42, 0.10)", borderRadius: 999, padding: "8px 12px", background: "rgba(255,255,255,0.92)", color: "#334155", fontSize: 12, fontWeight: 700, cursor: "pointer" };
const insightsCalendarFiltersStyle = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const };
const calendarDateWrapStyle = { display: "inline-flex", alignItems: "center", gap: 8 };
const calendarDateLabelStyle = { fontSize: 12, fontWeight: 700, color: "#64748b" };
const calendarDateInputStyle = { border: "1px solid rgba(15, 23, 42, 0.10)", borderRadius: 10, padding: "6px 8px", fontSize: 12, fontWeight: 700, color: "#334155", background: "rgba(255,255,255,0.92)", boxSizing: "border-box" as const };
const insightsActionButtonStyle = { border: "1px solid rgba(43, 103, 249, 0.22)", borderRadius: 999, padding: "9px 14px", background: "rgba(43, 103, 249, 0.12)", color: BLUE, fontSize: 12, fontWeight: 700, cursor: "pointer" };
const overlayStyle = { position: "fixed" as const, inset: 0, background: "rgba(15, 23, 42, 0.42)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, zIndex: 50 };
const modalCardStyle = { width: "min(980px, 100%)", maxHeight: "86vh", overflow: "auto" as const, borderRadius: 24, background: "linear-gradient(180deg, rgba(255,255,255,0.98), rgba(249,245,238,0.98))", border: "1px solid rgba(221, 210, 196, 0.96)", boxShadow: "0 20px 48px rgba(15, 23, 42, 0.18)", padding: 20, display: "grid", gap: 16 };
const modalHeaderStyle = { display: "flex", alignItems: "flex-start", justifyContent: "space-between" as const, gap: 16 };
const modalTitleStyle = { fontSize: 18, fontWeight: 800, color: "#0f172a" };
const modalSubtitleStyle = { marginTop: 4, fontSize: 13, lineHeight: 1.5, color: "#64748b" };
const closeButtonStyle = { border: "1px solid rgba(15, 23, 42, 0.10)", borderRadius: 999, padding: "8px 14px", background: "rgba(255,255,255,0.92)", color: "#334155", fontSize: 12, fontWeight: 700, cursor: "pointer" };
const modalInstructionStyle = { whiteSpace: "pre-line" as const, fontSize: 13, lineHeight: 1.6, color: "#475569", padding: "12px 14px", borderRadius: 16, background: "rgba(77, 100, 115, 0.06)", border: "1px solid rgba(77, 100, 115, 0.12)" };
const exportSectionStyle = { display: "grid", gap: 8 };
const exportSectionHeaderStyle = { display: "flex", alignItems: "center", justifyContent: "space-between" as const, gap: 12 };
const exportSectionTitleStyle = { fontSize: 14, fontWeight: 800, color: "#334155" };
const copyButtonStyle = { border: "1px solid rgba(188, 20, 13, 0.18)", borderRadius: 999, padding: "8px 14px", background: "rgba(188, 20, 13, 0.08)", color: "#bc140d", fontSize: 12, fontWeight: 700, cursor: "pointer" };
const exportTextareaStyle = { width: "100%", minHeight: 176, resize: "vertical" as const, border: "1px solid rgba(15, 23, 42, 0.10)", borderRadius: 18, padding: 14, fontSize: 12, lineHeight: 1.5, fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", color: "#0f172a", background: "rgba(255,255,255,0.96)", boxSizing: "border-box" as const };
function getCalendarFilterChipStyle(active: boolean) {
  return {
    border: `1px solid ${active ? "rgba(43, 103, 249, 0.22)" : "rgba(15, 23, 42, 0.08)"}`,
    borderRadius: 999,
    padding: "7px 12px",
    background: active ? "rgba(43, 103, 249, 0.12)" : "rgba(255,255,255,0.9)",
    color: active ? BLUE : "#475569",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
  };
}
const calendarMinTradesWrapStyle = { display: "inline-flex", alignItems: "center", gap: 8, marginLeft: 4 };
const calendarMinTradesLabelStyle = { fontSize: 12, fontWeight: 700, color: "#64748b" };
const calendarMinTradesInputStyle = { width: 60, border: "1px solid rgba(15, 23, 42, 0.10)", borderRadius: 10, padding: "6px 8px", fontSize: 12, fontWeight: 700, color: "#334155", background: "rgba(255,255,255,0.92)", boxSizing: "border-box" as const };
const insightsMonthTitleStyle = { fontSize: 14, fontWeight: 700, color: "#334155" };
const insightsWeekdaysStyle = { display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, fontSize: 11, fontWeight: 700, color: "#94a3b8", textAlign: "center" as const, textTransform: "uppercase" as const };
const insightsMonthCellsStyle = { display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 };
const insightsEmptyCellStyle = { minHeight: 58 };
const insightsDayCellStyle = { minHeight: 72, borderRadius: 14, border: "1px solid transparent", padding: "6px 6px 5px", display: "grid", alignContent: "space-between", gap: 6 };
const insightsDayTopStyle = { display: "flex", alignItems: "center", justifyContent: "space-between" };
const insightsDayNumberStyle = { fontSize: 12, fontWeight: 700, color: "#475569" };
const insightsDayTradesStyle = { fontSize: 10, fontWeight: 700, color: "#64748b", letterSpacing: "0.03em" };
const insightsDayMetricsStyle = { display: "grid", gap: 2, alignContent: "end" };
const insightsDayValueStyle = { fontSize: 11, fontWeight: 700, lineHeight: 1.15 };
const insightsDayWrStyle = { fontSize: 10, fontWeight: 700, color: "#64748b", alignSelf: "end" as const, justifySelf: "start" as const };
const insightsCalendarEmptyStyle = { minHeight: 220, display: "grid", placeItems: "center" as const, color: "#94a3b8", fontSize: 14, fontWeight: 600 };
const overviewStackStyle = { display: "grid", gap: 16 };
const overviewPrimaryGridStyle = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 };
const overviewPlaceholderGridStyle = { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 };
const overviewKpiCardStyle = { display: "grid", alignContent: "start", minHeight: 238 };
const overviewCardBodyStyle = { display: "flex", flexDirection: "column" as const, gap: 18, height: "100%" };
const overviewGaugeWrapStyle = { display: "grid", alignItems: "center", justifyItems: "center" as const, minHeight: "100%" };
const overviewSupportingWrapStyle = { display: "grid", gap: 12, paddingTop: 14, borderTop: "1px solid rgba(15, 23, 42, 0.08)" };
const tradeWinSplitStyle = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 18, height: "100%" };
const tradeWinMetricColumnStyle = { display: "grid", alignContent: "start", gap: 18, paddingTop: 18 };
const tradeWinGaugePanelStyle = { display: "grid", alignItems: "center", minHeight: "100%", paddingTop: 34 };
const statementHeroStyle = { display: "grid", gap: 18, height: "100%" };
const statementMetricPanelStyle = { display: "grid", padding: 18, borderRadius: 24, background: "linear-gradient(180deg, rgba(255,255,255,0.97), rgba(247,243,236,0.96))", border: "1px solid rgba(218, 208, 195, 0.92)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.72)" };
const statementHeroTopStyle = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 18, alignItems: "start" };
const statementHeroMetricWrapStyle = { display: "grid", gap: 8 };
const statementHeroChipStyle = { display: "inline-flex", width: "fit-content", alignItems: "center", padding: "6px 10px", borderRadius: 999, background: "rgba(15, 23, 42, 0.06)", color: "#475569", fontSize: 11, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" as const };
const statementHeroValueStyle = { fontSize: 44, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.02, color: "#0f172a" };
const statementHeroPercentStyle = { fontSize: 24, fontWeight: 700, lineHeight: 1.1 };
const statementHeroHintStyle = { fontSize: 12, lineHeight: 1.5, color: "#64748b", maxWidth: 460 };
const statementHeroToggleWrapStyle = { display: "flex", justifyContent: "flex-end" };
const statementHeroControlsStyle = { display: "grid", gap: 8, justifyItems: "end" as const };
const rangeControlsStyle = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const, justifyContent: "flex-end" };
const rangeHintStyle = { fontSize: 12, color: "#64748b", fontWeight: 600 };
const rangeResetButtonStyle = { border: "1px solid rgba(43, 103, 249, 0.12)", borderRadius: 999, padding: "6px 10px", background: "white", color: BLUE, fontSize: 11, fontWeight: 700, cursor: "pointer" };
const statementChartPanelStyle = { display: "grid", gap: 12, padding: "12px 12px 14px", borderRadius: 24, background: "linear-gradient(180deg, rgba(252,251,248,0.98), rgba(255,255,255,0.98))", border: "1px solid rgba(218, 208, 195, 0.9)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.7)" };
const statementChartWrapStyle = { display: "grid", gap: 12 };
const rangeSliderWrapStyle = { padding: "4px 4px 2px" };
const rangeTrackStyle = { position: "relative" as const, height: 22 };
const rangeTrackBaseStyle = { position: "absolute" as const, left: 0, right: 0, top: 9, height: 4, borderRadius: 999, background: "rgba(120,134,158,0.42)" };
const rangeSelectionStyle = { position: "absolute" as const, top: 6, height: 10, borderRadius: 999, background: "rgba(71, 85, 105, 0.42)", cursor: "grab" };
const rangeHandleStyle = { position: "absolute" as const, top: 2, width: 14, height: 18, marginLeft: -7, borderRadius: 999, border: "1px solid rgba(43, 103, 249, 0.18)", background: "white", boxShadow: "0 4px 12px rgba(15, 23, 42, 0.10)", cursor: "ew-resize" };
const statementLegendStyle = { display: "flex", gap: 16, flexWrap: "wrap" as const, alignItems: "center" };
const statementLegendItemStyle = { display: "inline-flex", gap: 8, alignItems: "center", fontSize: 12, color: "#64748b", fontWeight: 600 };
const statementLegendDotStyle = { width: 10, height: 10, borderRadius: 999 };
const overviewPlaceholderStyle = { minHeight: 184, borderRadius: 18, border: "1px dashed rgba(148, 163, 184, 0.5)", background: "rgba(246, 248, 251, 0.96)", display: "grid", placeItems: "center" as const, color: "#8190a8", fontSize: 14, fontWeight: 600 };
const metricBodyStyle = { display: "flex", flexDirection: "column" as const, justifyContent: "center", flex: 1, minWidth: 0 };
const primaryValueStyle = { fontSize: 36, fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1.05, color: "#0f172a" };
const cardHeadlineStyle = { fontSize: 18, fontWeight: 700, lineHeight: 1.2, color: "#0f172a", marginBottom: 12 };
const cardMetricStyle = { fontSize: 28, fontWeight: 700, lineHeight: 1.05, marginBottom: 8 };
const metaPillStyle = { display: "inline-flex", alignItems: "center", padding: "5px 9px", borderRadius: 999, background: "rgba(15, 23, 42, 0.06)", color: "#475569", fontSize: 12, fontWeight: 600 };
const leftSubmetricStyle = { fontSize: 12, color: "#64748b", marginBottom: 12, lineHeight: 1.35 };
const weekdayCardLayoutStyle = { display: "grid", gridTemplateColumns: "minmax(0, 1.04fr) minmax(0, 0.96fr)", gap: 14, alignItems: "start", flex: 1 };
const weekdayListWrapStyle = { display: "flex", justifyContent: "flex-start", paddingLeft: 0, paddingRight: 8 };
const weekdayListStyle = { width: "100%", maxWidth: 268, display: "grid", gap: 8, paddingLeft: 14, borderLeft: "1px solid rgba(15, 23, 42, 0.12)", paddingTop: 4 };
const weekdayHeaderStyle = { display: "grid", gridTemplateColumns: "88px 42px 42px 28px", gap: 10, alignItems: "center", fontSize: 10, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" as const, color: "#94a3b8", paddingBottom: 2 };
const weekdayRowStyle = { display: "grid", gridTemplateColumns: "88px 42px 42px 28px", gap: 10, alignItems: "center", padding: "2px 0" };
const weekdayNameStyle = { fontSize: 13, fontWeight: 700, color: "#334155" };
const weekdayMetaStyle = { fontSize: 12, color: "#64748b", whiteSpace: "nowrap" as const };
const tradeTicketStyle = { fontSize: 11, color: "#94a3b8", marginTop: 2, whiteSpace: "nowrap" as const };
const infoLabelStyle = { fontSize: 10, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" as const, color: "rgba(255,255,255,0.65)", marginBottom: 2 };
const infoFormulaStyle = { color: "#93c5fd" };
const netProfitToggleWrapStyle = { display: "inline-flex", gap: 6, padding: 4, borderRadius: 999, background: "rgba(15, 23, 42, 0.05)", border: "1px solid rgba(15, 23, 42, 0.06)" };
function getNetProfitToggleStyle(active: boolean) { return { border: "none", borderRadius: 999, padding: "6px 10px", background: active ? "white" : "transparent", color: active ? "#17304f" : "#64748b", fontSize: 11, fontWeight: 700, cursor: "pointer", boxShadow: active ? "0 6px 14px rgba(15, 23, 42, 0.08)" : "none" }; }
const profitFactorStatsGridStyle = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 };
const profitFactorStatCardStyle = { display: "grid", gap: 6, padding: "12px 12px 10px", borderRadius: 16, background: "rgba(247, 248, 250, 0.98)", border: "1px solid rgba(15, 23, 42, 0.1)" };
const profitFactorStatLabelStyle = { fontSize: 12, fontWeight: 700, color: "#475569" };
const profitFactorStatValueStyle = { fontSize: 26, lineHeight: 1.05, fontWeight: 700 };
const profitFactorStatMetaStyle = { fontSize: 12, color: "#64748b", lineHeight: 1.4 };
const profitFactorBreakEvenStyle = { display: "grid", gap: 6, padding: "12px 14px", borderRadius: 16, background: BE_BG, border: `1px solid ${BE_BORDER}` };
const profitFactorBreakEvenTopStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 };
const profitFactorBreakEvenLabelStyle = { fontSize: 12, fontWeight: 700, color: "#334155" };
const profitFactorBreakEvenCountStyle = { fontSize: 22, lineHeight: 1, fontWeight: 700, color: BLUE };
const profitFactorBreakEvenMetaStyle = { fontSize: 12, color: "#64748b", lineHeight: 1.4 };
const avgWinLossHeaderStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 };
const avgWinLossRatioBadgeStyle = { display: "inline-flex", alignItems: "center", padding: "6px 10px", borderRadius: 999, background: "rgba(15, 23, 42, 0.08)", color: "#334155", fontSize: 11, fontWeight: 700, textTransform: "uppercase" as const, letterSpacing: "0.04em" };
const avgWinLossScaleWrapStyle = { display: "grid", gap: 8 };
const avgWinLossTrackStyle = { height: 12, borderRadius: 999, background: "rgba(236, 239, 243, 1)", overflow: "hidden", display: "flex", border: "1px solid rgba(15, 23, 42, 0.08)" };
const avgWinLossFillStyle = { height: "100%" };
const avgWinLossScaleLabelsStyle = { display: "flex", justifyContent: "space-between", fontSize: 11, fontWeight: 700, textTransform: "uppercase" as const, letterSpacing: "0.04em", color: "#94a3b8" };
const avgWinLossCardsStyle = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 };
const avgWinLossValueCardStyle = { display: "grid", gap: 6, padding: "12px 12px 10px", borderRadius: 16, background: "rgba(255, 255, 255, 0.98)", border: "1px solid rgba(15, 23, 42, 0.1)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.7)" };
const avgWinLossValueLabelStyle = { fontSize: 12, fontWeight: 700, color: "#475569" };
const avgWinLossValueStyle = { fontSize: 28, lineHeight: 1.05, fontWeight: 700 };
const slotMetricMetaStyle = { fontSize: 12, color: "#64748b", lineHeight: 1.45 };
const volumeSplitStyle = { display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 18, alignItems: "stretch" };
const volumeMetricColumnStyle = { display: "grid", gap: 0 };
const volumeBarChartStyle = { display: "grid", gridTemplateColumns: "repeat(3, 42px)", justifyContent: "center" as const, alignItems: "end", gap: 6, padding: "8px 0 0", minHeight: 214, width: "100%" };
const volumeBarColumnStyle = { display: "grid", justifyItems: "center" as const, alignItems: "end", gap: 8, height: "100%" };
const volumeBarStyle = { width: 36, borderRadius: 0, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22)" };
const volumeBarLabelStyle = { fontSize: 12, fontWeight: 700, letterSpacing: "0.02em" };
const recoveryHintStyle = { fontSize: 12, fontWeight: 700, color: "#64748b", textTransform: "uppercase" as const, letterSpacing: "0.04em" };
const recoveryStatsGridStyle = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 };
const recoveryStatCardStyle = { display: "grid", gap: 6, padding: "12px 12px 10px", borderRadius: 16, border: "1px solid transparent" };
const recoveryStatLabelStyle = { fontSize: 12, fontWeight: 700 };
const recoveryStatValueStyle = { fontSize: 28, lineHeight: 1.05, fontWeight: 700 };
const slotBreakdownListStyle = { display: "grid", gap: 8 };
const slotBreakdownRowStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 10px", borderRadius: 12, background: "rgba(247, 248, 250, 0.98)", border: "1px solid rgba(15, 23, 42, 0.08)" };
const slotBreakdownLabelStyle = { fontSize: 12, fontWeight: 700 };
const slotBreakdownValueStyle = { fontSize: 14, fontWeight: 700, color: "#334155" };
const tradeBreakdownListStyle = { display: "grid", gap: 10 };
const tradeBreakdownRowStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "8px 10px", borderRadius: 14, background: "rgba(247, 248, 250, 0.98)", border: "1px solid rgba(15, 23, 42, 0.09)" };
const tradeBreakdownLabelWrapStyle = { display: "flex", alignItems: "center", gap: 8, minWidth: 0 };
const tradeBreakdownDotStyle = { width: 10, height: 10, borderRadius: 999, flexShrink: 0 };
const tradeBreakdownLabelStyle = { fontSize: 12, fontWeight: 700, color: "#334155", whiteSpace: "nowrap" as const };
const tradeBreakdownValueWrapStyle = { display: "flex", alignItems: "center", minWidth: 0 };
const tradeBreakdownPctStyle = { fontSize: 18, lineHeight: 1.1, fontWeight: 700 };
const tradeWrCountsStyle = { display: "flex", gap: 8, flexWrap: "wrap" as const };
const tradeWrCountPillStyle = { display: "inline-flex", alignItems: "center", padding: "6px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700 };
