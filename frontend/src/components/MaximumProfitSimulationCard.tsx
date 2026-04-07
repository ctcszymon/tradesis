import { useEffect, useMemo, useState } from "react";
import {
  runMaximumProfitSimulation,
  type MaximumProfitSimulation,
  type MaximumProfitSimulationEquityPoint,
  type MaximumProfitSimulationTradeRow,
  type Trade,
} from "../api";

type Props = {
  selectedProjectId: number | null;
  trades: Trade[];
};

const GREEN = "#009883";
const RED = "#f33844";
const BLUE = "#2b67f9";
const PURPLE = "#6d4aff";

type TradingViewSimulationExportState = {
  row: MaximumProfitSimulationTradeRow;
  payload: string;
  script: string;
};

type BulkTradingViewExportState = {
  payload: string;
  script: string;
  rowsCount: number;
};

type ExportFilterMode =
  | "visible"
  | "ever_in_profit"
  | "high_giveback"
  | "winners"
  | "losers";

function formatMoney(value?: number | null) {
  if (value === null || value === undefined) return "-";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function formatNumber(value?: number | null, digits = 2) {
  if (value === null || value === undefined) return "-";
  return value.toFixed(digits);
}

function formatDateLabel(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

function formatDateTimeLabel(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeSymbolForTradingView(symbol?: string | null) {
  return (symbol ?? "")
    .split(".")[0]
    .replace(/[^A-Za-z0-9:_-]/g, "")
    .toUpperCase();
}

function formatPineNumber(value?: number | null, digits = 5) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "na";
  }
  return Number(value).toFixed(digits);
}

function formatOptionalPinePrice(value?: number | null, digits = 5) {
  if (value === null || value === undefined || Number.isNaN(value) || Number(value) <= 0) {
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

function formatPayloadTimestamp(value?: string | null) {
  if (!value) return "-";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) {
    return "-";
  }
  return String(Math.round(timestamp));
}

function formatOptionalPayloadPrice(value?: number | null) {
  if (value === null || value === undefined || Number.isNaN(value) || Number(value) <= 0) {
    return "-";
  }
  return String(value);
}

function escapePineString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildSimulationTradingViewPayload(row: MaximumProfitSimulationTradeRow, sourceTrade: Trade | undefined) {
  const symbol = normalizeSymbolForTradingView(row.symbol_root ?? sourceTrade?.symbol);
  return [
    `ticket=${row.ticket}`,
    `symbol=${symbol || "-"}`,
    `side=${row.side ?? "-"}`,
    `entry_time=${formatPayloadTimestamp(row.open_time)}`,
    `exit_time=${formatPayloadTimestamp(row.close_time)}`,
    `entry=${row.entry_price ?? "-"}`,
    `sl=${formatOptionalPayloadPrice(sourceTrade?.sl)}`,
    `tp=${formatOptionalPayloadPrice(sourceTrade?.tp)}`,
    `exit=${row.exit_price ?? "-"}`,
    `max_favorable_price=${formatOptionalPayloadPrice(row.max_favorable_price)}`,
    `max_profit_simulated=${row.max_profit_simulated ?? "-"}`,
    `final_result=${row.final_result ?? "-"}`,
    `giveback=${row.giveback_value ?? "-"}`,
  ].join("\n");
}

function buildSimulationTradingViewScript(row: MaximumProfitSimulationTradeRow, sourceTrade: Trade | undefined) {
  const symbol = normalizeSymbolForTradingView(row.symbol_root ?? sourceTrade?.symbol);
  const side = (row.side ?? "").toUpperCase();
  const ticket = escapePineString(row.ticket);
  const entryTime = formatPineTimestamp(row.open_time);
  const exitTime = formatPineTimestamp(row.close_time);
  const entryPrice = formatPineNumber(row.entry_price);
  const exitPrice = formatPineNumber(row.exit_price);
  const stopLoss = formatOptionalPinePrice(sourceTrade?.sl);
  const takeProfit = formatOptionalPinePrice(sourceTrade?.tp);
  const maxFavorablePrice = formatOptionalPinePrice(row.max_favorable_price);
  const finalResult = Number(row.final_result ?? 0);
  const maxProfit = Number(row.max_profit_simulated ?? 0);
  const giveback = Number(row.giveback_value ?? 0);
  const directionColor = side === "SELL" ? "color.new(color.red, 78)" : "color.new(color.teal, 78)";

  return `//@version=5
indicator("DeepView Sim ${ticket}", overlay=true, max_lines_count=50, max_boxes_count=10, max_labels_count=20)

string expectedSymbol = "${escapePineString(symbol)}"
string tradeSide = "${escapePineString(side)}"
string ticket = "${ticket}"
float entryPrice = ${entryPrice}
float exitPrice = ${exitPrice}
float stopLoss = ${stopLoss}
float takeProfit = ${takeProfit}
float maxFavorablePrice = ${maxFavorablePrice}
float finalResult = ${finalResult.toFixed(2)}
float maxProfit = ${maxProfit.toFixed(2)}
float giveback = ${giveback.toFixed(2)}
int entryTime = ${entryTime}
int exitTime = ${exitTime}

bool symbolMatches = expectedSymbol == "" ? true : str.contains(str.upper(syminfo.tickerid), expectedSymbol) or str.upper(syminfo.ticker) == expectedSymbol
float boxTop = math.max(entryPrice, math.max(nz(stopLoss, entryPrice), math.max(nz(takeProfit, entryPrice), nz(maxFavorablePrice, entryPrice))))
float boxBottom = math.min(entryPrice, math.min(nz(stopLoss, entryPrice), math.min(nz(takeProfit, entryPrice), nz(maxFavorablePrice, entryPrice))))
color tradeColor = ${directionColor}
color lineColor = tradeSide == "SELL" ? color.red : color.teal

var box tradeBox = na
var line entryLine = na
var line exitLine = na
var line slLine = na
var line tpLine = na
var line maxLine = na
var label tradeLabel = na

if barstate.islast and symbolMatches and not na(entryTime) and not na(exitTime) and not na(entryPrice)
    if na(tradeBox)
        tradeBox := box.new(entryTime, boxTop, exitTime, boxBottom, xloc=xloc.bar_time, bgcolor=tradeColor, border_color=lineColor)
        entryLine := line.new(entryTime, entryPrice, exitTime, entryPrice, xloc=xloc.bar_time, color=color.new(lineColor, 0), width=2)
        if not na(exitPrice)
            exitLine := line.new(entryTime, exitPrice, exitTime, exitPrice, xloc=xloc.bar_time, color=color.new(color.orange, 0), width=2)
        if not na(stopLoss)
            slLine := line.new(entryTime, stopLoss, exitTime, stopLoss, xloc=xloc.bar_time, color=color.new(color.red, 0), style=line.style_dotted, width=2)
        if not na(takeProfit)
            tpLine := line.new(entryTime, takeProfit, exitTime, takeProfit, xloc=xloc.bar_time, color=color.new(color.green, 0), style=line.style_dotted, width=2)
        if not na(maxFavorablePrice)
            maxLine := line.new(entryTime, maxFavorablePrice, exitTime, maxFavorablePrice, xloc=xloc.bar_time, color=color.new(color.fuchsia, 0), style=line.style_dashed, width=2)
        tradeLabel := label.new(exitTime, boxTop, "DeepView Sim\\n" + ticket + "\\n" + tradeSide + "\\nFinal: " + str.tostring(finalResult) + "\\nMax: " + str.tostring(maxProfit) + "\\nGiveback: " + str.tostring(giveback), xloc=xloc.bar_time, style=label.style_label_left, textcolor=color.white, color=color.new(color.black, 0))

if barstate.islast and not symbolMatches
    label.new(bar_index, high, "DeepView: otworz wykres " + expectedSymbol, style=label.style_label_down, color=color.new(color.black, 0), textcolor=color.white)
`;
}

function buildBulkSimulationPayload(rows: MaximumProfitSimulationTradeRow[], sourceTradeMap: Map<string, Trade>) {
  return rows
    .map((row) => {
      const sourceTrade = sourceTradeMap.get(`${row.ticket}|${row.open_time ?? ""}|${row.close_time ?? ""}`);
      const symbol = normalizeSymbolForTradingView(row.symbol_root ?? sourceTrade?.symbol);
      return [
        row.ticket,
        symbol || "-",
        (row.side ?? "-").toUpperCase(),
        formatPayloadTimestamp(row.open_time),
        formatPayloadTimestamp(row.close_time),
        row.entry_price ?? "-",
        formatOptionalPayloadPrice(sourceTrade?.sl),
        formatOptionalPayloadPrice(sourceTrade?.tp),
        row.exit_price ?? "-",
        formatOptionalPayloadPrice(row.max_favorable_price),
        row.final_result ?? "-",
        row.max_profit_simulated ?? "-",
        row.giveback_value ?? "-",
      ].join("|");
    })
    .join("\n");
}

function buildBulkSimulationViewerScript() {
  return `//@version=5
indicator("DeepView Max Profit Viewer", overlay=true, max_lines_count=500, max_boxes_count=200, max_labels_count=200)

string positionsPayload = input.text_area("", "DeepView positions payload")
bool showLabels = input.bool(true, "Show labels")
bool showSLTP = input.bool(true, "Show SL / TP")
bool showMaxLevel = input.bool(true, "Show max favorable price")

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
        float maxPrice = parseFloat(str.trim(array.get(fields, 9)))
        float finalResult = parseFloat(str.trim(array.get(fields, 10)))
        float maxProfit = parseFloat(str.trim(array.get(fields, 11)))
        float giveback = parseFloat(str.trim(array.get(fields, 12)))

        bool symbolMatches = symbol == "" ? true : str.contains(str.upper(syminfo.tickerid), symbol) or str.upper(syminfo.ticker) == symbol
        if not symbolMatches or na(entryTime) or na(exitTime) or na(entryPrice)
            continue

        float boxTop = math.max(entryPrice, math.max(nz(stopLoss, entryPrice), math.max(nz(takeProfit, entryPrice), nz(maxPrice, entryPrice))))
        float boxBottom = math.min(entryPrice, math.min(nz(stopLoss, entryPrice), math.min(nz(takeProfit, entryPrice), nz(maxPrice, entryPrice))))
        color baseColor = side == "SELL" ? color.red : color.teal
        color boxColor = color.new(baseColor, 82)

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

        if showMaxLevel and not na(maxPrice)
            line maxLine = line.new(entryTime, maxPrice, exitTime, maxPrice, xloc=xloc.bar_time, color=color.fuchsia, style=line.style_dashed, width=2)
            array.push(tradeLines, maxLine)

        if showLabels
            string labelText = ticket + " | " + side + "\\nFinal: " + str.tostring(finalResult) + "\\nMax: " + str.tostring(maxProfit) + "\\nGiveback: " + str.tostring(giveback)
            label tradeLabel = label.new(exitTime, boxTop, labelText, xloc=xloc.bar_time, style=label.style_label_left, textcolor=color.white, color=color.new(color.black, 0))
            array.push(tradeLabels, tradeLabel)
`;
}

function createLinePath(points: Array<{ x: number; y: number }>) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
}

function createTicks(minValue: number, maxValue: number, count: number) {
  if (count <= 1) return [minValue, maxValue];

  const ticks: number[] = [];
  const step = (maxValue - minValue) / (count - 1);

  for (let index = 0; index < count; index += 1) {
    ticks.push(minValue + step * index);
  }

  return ticks.reverse();
}

function SimulationEquityChart({ points }: { points: MaximumProfitSimulationEquityPoint[] }) {
  if (points.length === 0) {
    return (
      <div style={emptyChartStyle}>
        Brak danych do wykresu.
      </div>
    );
  }

  const width = 980;
  const height = 320;
  const paddingTop = 18;
  const paddingRight = 26;
  const paddingBottom = 44;
  const paddingLeft = 74;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  const allValues = points.flatMap((point) => [
    point.real_equity,
    point.simulated_equity,
    point.simulated_75_equity,
    point.simulated_50_equity,
  ]);
  const rawMin = Math.min(...allValues, 0);
  const rawMax = Math.max(...allValues, 0);
  const range = rawMax - rawMin || 1;
  const minValue = rawMin - range * 0.08;
  const maxValue = rawMax + range * 0.08;
  const valueRange = maxValue - minValue || 1;

  const projectPoint = (value: number, index: number) => {
    const x =
      paddingLeft +
      (points.length === 1 ? chartWidth / 2 : (index / (points.length - 1)) * chartWidth);
    const y = paddingTop + ((maxValue - value) / valueRange) * chartHeight;
    return { x, y };
  };

  const realPoints = points.map((point, index) => projectPoint(point.real_equity, index));
  const maxPoints = points.map((point, index) => projectPoint(point.simulated_equity, index));
  const seventyFivePoints = points.map((point, index) => projectPoint(point.simulated_75_equity, index));
  const fiftyPoints = points.map((point, index) => projectPoint(point.simulated_50_equity, index));

  const ticks = createTicks(minValue, maxValue, 6);
  const xLabelIndexes = Array.from(
    new Set([0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.min(points.length - 1, Math.round((points.length - 1) * ratio))))
  );

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
      {ticks.map((tick) => {
        const y = paddingTop + ((maxValue - tick) / valueRange) * chartHeight;
        return (
          <g key={tick}>
            <line
              x1={paddingLeft}
              x2={width - paddingRight}
              y1={y}
              y2={y}
              stroke="#d9e2ec"
              strokeDasharray="4 6"
              strokeWidth="1"
            />
            <text x={paddingLeft - 12} y={y + 4} textAnchor="end" fontSize="12" fill="#6b7280">
              {formatMoney(tick)}
            </text>
          </g>
        );
      })}

      <path d={createLinePath(realPoints)} fill="none" stroke="#1f2937" strokeWidth="2" />
      <path d={createLinePath(maxPoints)} fill="none" stroke={GREEN} strokeWidth="2.2" />
      <path d={createLinePath(seventyFivePoints)} fill="none" stroke={BLUE} strokeWidth="2" strokeDasharray="7 5" />
      <path d={createLinePath(fiftyPoints)} fill="none" stroke={PURPLE} strokeWidth="2" strokeDasharray="3 5" />

      {xLabelIndexes.map((index) => {
        const point = realPoints[index];
        return (
          <text
            key={`${points[index].label}-${index}`}
            x={point.x}
            y={height - 10}
            textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}
            fontSize="12"
            fill="#6b7280"
          >
            {formatDateLabel(points[index].label)}
          </text>
        );
      })}
    </svg>
  );
}

function SummaryChip({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div style={summaryChipStyle}>
      <div style={summaryLabelStyle}>{label}</div>
      <div style={{ ...summaryValueStyle, color: accent }}>{value}</div>
    </div>
  );
}

export default function MaximumProfitSimulationCard({ selectedProjectId, trades = [] }: Props) {
  const [selectedMarket, setSelectedMarket] = useState("");
  const [usdPerMovePerLot, setUsdPerMovePerLot] = useState(100);
  const [m1File, setM1File] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [simulation, setSimulation] = useState<MaximumProfitSimulation | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);
  const [tradingViewExport, setTradingViewExport] = useState<TradingViewSimulationExportState | null>(null);
  const [bulkExport, setBulkExport] = useState<BulkTradingViewExportState | null>(null);
  const [copiedType, setCopiedType] = useState<"payload" | "script" | null>(null);
  const [exportFilterMode, setExportFilterMode] = useState<ExportFilterMode>("visible");
  const [exportLimit, setExportLimit] = useState(20);

  const markets = useMemo(() => {
    return [...new Set(
      (trades ?? [])
        .map((trade) => (trade?.symbol || "").trim().split(".")[0]?.toUpperCase())
        .filter((value): value is string => Boolean(value))
    )].sort();
  }, [trades]);

  useEffect(() => {
    if (!selectedProjectId) {
      setSelectedMarket("");
      setSimulation(null);
      return;
    }

    setSelectedMarket((current) => (current && markets.includes(current) ? current : markets[0] ?? ""));
  }, [markets, selectedProjectId]);

  const summary = simulation?.summary ?? null;
  const simulationInsights = useMemo(() => {
    const rows = simulation?.trade_rows ?? [];
    const coveredRows = rows.filter((row) => row.max_profit_simulated !== null && row.max_profit_simulated !== undefined);
    const everInProfitRows = rows.filter((row) => row.was_ever_in_profit);
    const bookedCaptureRatios = rows
      .filter(
        (row) =>
          row.was_ever_in_profit &&
          row.max_profit_simulated !== null &&
          row.max_profit_simulated !== undefined &&
          Number(row.max_profit_simulated) > 0
      )
      .map((row) => {
        const maxProfitSimulated = Number(row.max_profit_simulated ?? 0);
        const finalResult = Math.max(Number(row.final_result ?? 0), 0);
        return finalResult / maxProfitSimulated;
      });

    const everInProfitPct =
      coveredRows.length > 0 ? (everInProfitRows.length / coveredRows.length) * 100 : null;
    const averageCapturePct =
      bookedCaptureRatios.length > 0
        ? (bookedCaptureRatios.reduce((total, value) => total + value, 0) / bookedCaptureRatios.length) * 100
        : null;

    return {
      coveredRowsCount: coveredRows.length,
      everInProfitCount: everInProfitRows.length,
      everInProfitPct,
      neverInProfitCount: coveredRows.length - everInProfitRows.length,
      neverInProfitPct:
        coveredRows.length > 0 ? ((coveredRows.length - everInProfitRows.length) / coveredRows.length) * 100 : null,
      averageCapturePct,
      captureSampleCount: bookedCaptureRatios.length,
    };
  }, [simulation]);

  const topRows = useMemo(
    () =>
      [...(simulation?.trade_rows ?? [])]
        .sort((a, b) => (b.max_profit_simulated ?? -Infinity) - (a.max_profit_simulated ?? -Infinity))
        .slice(0, 8),
    [simulation]
  );
  const sortedRows = useMemo(
    () => [...(simulation?.trade_rows ?? [])].sort((a, b) => (b.max_profit_simulated ?? -Infinity) - (a.max_profit_simulated ?? -Infinity)),
    [simulation]
  );
  const visibleRows = showAllRows ? sortedRows : topRows;
  const sourceTradeMap = useMemo(() => {
    const map = new Map<string, Trade>();
    for (const trade of trades) {
      const key = `${trade.ticket}|${trade.open_time ?? ""}|${trade.close_time ?? ""}`;
      map.set(key, trade);
    }
    return map;
  }, [trades]);

  function getSourceTrade(row: MaximumProfitSimulationTradeRow) {
    return sourceTradeMap.get(`${row.ticket}|${row.open_time ?? ""}|${row.close_time ?? ""}`);
  }

  async function handleCopy(text: string, type: "payload" | "script") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      setCopiedType(null);
    }
  }

  function openTradingViewExport(row: MaximumProfitSimulationTradeRow) {
    const sourceTrade = getSourceTrade(row);
    setTradingViewExport({
      row,
      payload: buildSimulationTradingViewPayload(row, sourceTrade),
      script: buildSimulationTradingViewScript(row, sourceTrade),
    });
    setCopiedType(null);
  }

  function openBulkTradingViewExport() {
    const filteredRows = getRowsForExport();
    setBulkExport({
      payload: buildBulkSimulationPayload(filteredRows, sourceTradeMap),
      script: buildBulkSimulationViewerScript(),
      rowsCount: filteredRows.length,
    });
    setCopiedType(null);
  }

  function getRowsForExport() {
    const positiveGivebacks = sortedRows
      .map((row) => Number(row.giveback_value ?? 0))
      .filter((value) => Number.isFinite(value) && value > 0)
      .sort((left, right) => right - left);
    const highGivebackThreshold =
      positiveGivebacks.length > 0
        ? positiveGivebacks[Math.min(positiveGivebacks.length - 1, Math.floor(positiveGivebacks.length * 0.25))]
        : 0;

    let baseRows = visibleRows;
    if (exportFilterMode === "ever_in_profit") {
      baseRows = visibleRows.filter((row) => row.was_ever_in_profit);
    } else if (exportFilterMode === "high_giveback") {
      baseRows = visibleRows.filter((row) => Number(row.giveback_value ?? 0) >= highGivebackThreshold && Number(row.giveback_value ?? 0) > 0);
    } else if (exportFilterMode === "winners") {
      baseRows = visibleRows.filter((row) => Number(row.final_result ?? 0) > 0);
    } else if (exportFilterMode === "losers") {
      baseRows = visibleRows.filter((row) => Number(row.final_result ?? 0) < 0);
    }

    return baseRows.slice(0, Math.max(1, exportLimit));
  }

  const exportRowsPreview = getRowsForExport();

  async function handleRunSimulation() {
    if (!selectedProjectId) {
      setError("Najpierw wybierz projekt.");
      return;
    }

    if (!selectedMarket) {
      setError("Wybierz rynek do symulacji.");
      return;
    }

    if (!m1File) {
      setError("Wgraj plik M1 z MT5.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      const result = await runMaximumProfitSimulation(
        selectedProjectId,
        selectedMarket,
        usdPerMovePerLot,
        m1File
      );
      setSimulation(result);
      setShowAllRows(false);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Nie udalo sie policzyc symulacji.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={panelStyle}>
      <div style={headerStyle}>
        <div>
          <div style={titleStyle}>Maximum Profit Simulation</div>
          <div style={subtitleStyle}>
            Symulacja maksymalnego zysku pozycji na podstawie swiec M1 z MT5 dla wybranego rynku.
          </div>
        </div>
      </div>

      <div style={controlsGridStyle}>
        <label style={fieldStyle}>
          <span style={fieldLabelStyle}>Rynek</span>
          <select
            value={selectedMarket}
            onChange={(event) => setSelectedMarket(event.target.value)}
            style={inputStyle}
            disabled={!selectedProjectId || markets.length === 0}
          >
            {markets.length === 0 ? <option value="">Brak rynkow</option> : null}
            {markets.map((market) => (
              <option key={market} value={market}>
                {market}
              </option>
            ))}
          </select>
        </label>

        <label style={fieldStyle}>
          <span style={fieldLabelStyle}>USD per 1.0 move / 1 lot</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={usdPerMovePerLot}
            onChange={(event) => setUsdPerMovePerLot(Number(event.target.value) || 0)}
            style={inputStyle}
          />
        </label>
      </div>

      <div style={fileActionRowStyle}>
        <label style={{ ...fieldStyle, minWidth: 0 }}>
          <span style={fieldLabelStyle}>Plik M1 z MT5</span>
          <div style={fileFieldStyle}>
            <input
              id="maximum-profit-m1-upload"
              type="file"
              accept=".csv,.txt"
              onChange={(event) => setM1File(event.target.files?.[0] ?? null)}
              style={{ display: "none" }}
            />
            <label htmlFor="maximum-profit-m1-upload" style={filePickerButtonStyle}>
              Wybierz plik
            </label>
            <div style={fileNameStyle}>
              {m1File?.name ?? "Nie wybrano pliku M1"}
            </div>
          </div>
        </label>

        <div style={actionWrapStyle}>
          <button onClick={handleRunSimulation} disabled={loading || !selectedProjectId} style={buttonStyle}>
            {loading ? "Liczenie..." : "Uruchom symulacje"}
          </button>
        </div>
      </div>

      {error ? <div style={errorStyle}>{error}</div> : null}

      {summary ? (
        <div style={coverageBoxStyle}>
          <div style={coverageTitleStyle}>Pokrycie danych M1</div>
          <div style={coverageTextStyle}>
            Policzone pozycje: <b>{summary.covered_positions_count ?? 0}</b> z <b>{summary.positions_count}</b>
            {summary.missing_positions_count ? `, brak pokrycia dla ${summary.missing_positions_count}` : ""}
          </div>
          <div style={coverageTextStyle}>
            Zakres pliku M1: <b>{formatDateTimeLabel(summary.m1_start)}</b> - <b>{formatDateTimeLabel(summary.m1_end)}</b>
          </div>
        </div>
      ) : null}

      <div style={summaryGridStyle}>
        <SummaryChip label="Wynik realny" value={formatMoney(summary?.real_result)} accent="#1f2937" />
        <SummaryChip label="Symulacja max" value={formatMoney(summary?.simulated_result)} accent={GREEN} />
        <SummaryChip label="Extra potential" value={formatMoney(summary?.extra_potential_full)} accent={BLUE} />
        <SummaryChip label="Sredni giveback" value={formatMoney(summary?.avg_giveback)} accent={RED} />
      </div>

      <div style={insightsGridStyle}>
        <SummaryChip
          label="Pozycje, ktore weszly na plus"
          value={
            simulationInsights.everInProfitPct !== null
              ? `${formatNumber(simulationInsights.everInProfitPct, 1)}%`
              : "-"
          }
          accent={GREEN}
        />
        <SummaryChip
          label="Pozycje, ktore nigdy nie byly na plusie"
          value={
            simulationInsights.neverInProfitPct !== null
              ? `${formatNumber(simulationInsights.neverInProfitPct, 1)}%`
              : "-"
          }
          accent={RED}
        />
        <SummaryChip
          label="Jesli pozycja weszla na plus: sredni % zaksiegowanego maksimum"
          value={
            simulationInsights.averageCapturePct !== null
              ? `${formatNumber(simulationInsights.averageCapturePct, 1)}%`
              : "-"
          }
          accent={BLUE}
        />
      </div>

      <div style={insightsMetaRowStyle}>
        <span>
          Na plus weszlo <b>{simulationInsights.everInProfitCount}</b> z{" "}
          <b>{simulationInsights.coveredRowsCount}</b> policzonych pozycji.
        </span>
        <span>
          Nigdy nie weszlo na plus <b>{simulationInsights.neverInProfitCount}</b> z{" "}
          <b>{simulationInsights.coveredRowsCount}</b>.
        </span>
        <span>
          Capture liczony dla <b>{simulationInsights.captureSampleCount}</b> pozycji,
          ktore chociaz przez chwile byly na dodatnim maksimum.
        </span>
      </div>

      <div style={legendStyle}>
        <span style={{ ...legendItemStyle, color: "#1f2937" }}>Real</span>
        <span style={{ ...legendItemStyle, color: GREEN }}>Max</span>
        <span style={{ ...legendItemStyle, color: BLUE }}>75%</span>
        <span style={{ ...legendItemStyle, color: PURPLE }}>50%</span>
      </div>

      <div style={{ marginBottom: 18 }}>
        <SimulationEquityChart points={simulation?.equity_points ?? []} />
      </div>

      <div style={tableHeaderRowStyle}>
        <div style={tableTitleStyle}>
          {showAllRows ? "Wszystkie pozycje wg maksimum symulowanego" : "Top pozycje wg maksimum symulowanego"}
        </div>
        <div style={tableActionsStyle}>
          <div style={exportFiltersWrapStyle}>
            <label style={compactFieldStyle}>
              <span style={compactFieldLabelStyle}>Eksport</span>
              <select
                value={exportFilterMode}
                onChange={(event) => setExportFilterMode(event.target.value as ExportFilterMode)}
                style={compactInputStyle}
              >
                <option value="visible">Widoczne</option>
                <option value="ever_in_profit">Tylko byly na plusie</option>
                <option value="high_giveback">Wysoki giveback</option>
                <option value="winners">Tylko winnerzy</option>
                <option value="losers">Tylko loserzy</option>
              </select>
            </label>
            <label style={compactFieldStyle}>
              <span style={compactFieldLabelStyle}>Limit</span>
              <input
                type="number"
                min="1"
                max="200"
                value={exportLimit}
                onChange={(event) => setExportLimit(Math.max(1, Number(event.target.value) || 1))}
                style={{ ...compactInputStyle, width: 88 }}
              />
            </label>
          </div>
          <button
            type="button"
            onClick={openBulkTradingViewExport}
            disabled={!simulation || exportRowsPreview.length === 0}
            style={exportVisibleButtonStyle}
          >
            Eksport do TradingView ({exportRowsPreview.length})
          </button>
          <button
            type="button"
            onClick={() => setShowAllRows((current) => !current)}
            disabled={!simulation || sortedRows.length === 0}
            style={toggleRowsButtonStyle}
          >
            {showAllRows ? "Pokaz tylko top" : "Pokaz wszystkie"}
          </button>
        </div>
      </div>
      <div style={exportHintStyle}>
        Eksport obejmie <b>{exportRowsPreview.length}</b> pozycji z aktualnie widocznej tabeli po zastosowaniu filtra.
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>Ticket</th>
              <th style={thStyle}>Side</th>
              <th style={thStyle}>Real</th>
              <th style={thStyle}>Max</th>
              <th style={thStyle}>Giveback</th>
              <th style={thStyle}>Capture</th>
              <th style={thStyle}>TradingView</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={`${row.ticket}-${row.open_time}`}>
                <td style={tdStyle}>{row.ticket}</td>
                <td style={tdStyle}>{row.side ?? "-"}</td>
                <td style={tdStyle}>{formatMoney(row.final_result)}</td>
                <td style={tdStyle}>{formatMoney(row.max_profit_simulated)}</td>
                <td style={tdStyle}>{formatMoney(row.giveback_value)}</td>
                <td style={tdStyle}>{row.capture_ratio !== null && row.capture_ratio !== undefined ? `${(row.capture_ratio * 100).toFixed(1)}%` : "-"}</td>
                <td style={tdStyle}>
                  <button type="button" onClick={() => openTradingViewExport(row)} style={visualizeButtonStyle}>
                    Wizualizuj
                  </button>
                </td>
              </tr>
            ))}
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ ...tdStyle, color: "#94a3b8" }}>
                  Uruchom symulacje, aby zobaczyc wyniki.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {tradingViewExport ? (
        <div style={overlayStyle} onClick={() => setTradingViewExport(null)}>
          <div style={modalStyle} onClick={(event) => event.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <div>
                <div style={modalTitleStyle}>TradingView dla symulacji</div>
                <div style={modalSubtitleStyle}>
                  Pozycja {tradingViewExport.row.ticket} z poziomami entry, exit, SL, TP i max favorable price.
                </div>
              </div>
              <button onClick={() => setTradingViewExport(null)} style={closeButtonStyle}>
                Zamknij
              </button>
            </div>

            <div style={instructionCardStyle}>
              <div style={instructionTitleStyle}>Jak czytac wizualizacje</div>
              <div style={instructionTextStyle}>
                Zielono/czerwony box pokazuje zycie pozycji. Linia przerywana fioletowa to maksymalny poziom, do ktorego pozycja doszla na plusie. Pomaranczowa linia to realne zamkniecie, a czerwona i zielona to SL oraz TP.
              </div>
            </div>

            <div style={exportGridStyle}>
              <div style={exportSectionStyle}>
                <div style={exportHeaderRowStyle}>
                  <div style={exportSectionTitleStyle}>Payload symulacji</div>
                  <button onClick={() => handleCopy(tradingViewExport.payload, "payload")} style={copyButtonStyle}>
                    {copiedType === "payload" ? "Skopiowano" : "Kopiuj payload"}
                  </button>
                </div>
                <textarea readOnly value={tradingViewExport.payload} style={exportTextareaStyle} />
              </div>

              <div style={exportSectionStyle}>
                <div style={exportHeaderRowStyle}>
                  <div style={exportSectionTitleStyle}>Pine Script symulacji</div>
                  <button onClick={() => handleCopy(tradingViewExport.script, "script")} style={copyButtonStyle}>
                    {copiedType === "script" ? "Skopiowano" : "Kopiuj skrypt"}
                  </button>
                </div>
                <textarea readOnly value={tradingViewExport.script} style={{ ...exportTextareaStyle, minHeight: 420 }} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {bulkExport ? (
        <div style={overlayStyle} onClick={() => setBulkExport(null)}>
          <div style={modalStyle} onClick={(event) => event.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <div>
                <div style={modalTitleStyle}>DeepView Max Profit Viewer</div>
                <div style={modalSubtitleStyle}>
                  Jeden staly Pine Script i payload dla {bulkExport.rowsCount} pozycji. Wklej skrypt raz do TradingView, a potem podmieniaj tylko payload w ustawieniach.
                </div>
              </div>
              <button onClick={() => setBulkExport(null)} style={closeButtonStyle}>
                Zamknij
              </button>
            </div>

            <div style={instructionCardStyle}>
              <div style={instructionTitleStyle}>Workflow</div>
              <div style={instructionTextStyle}>
                1. Skopiuj `Pine Script viewer` i wklej go do Pine Editor w TradingView.
                {"\n"}2. Dodaj skrypt do wykresu wybranego rynku.
                {"\n"}3. Otworz ustawienia skryptu i do pola `DeepView positions payload` wklej `Payload pozycji`.
                {"\n"}4. Viewer nalozy na wykres wszystkie pozycje z aktualnie widocznej listy symulacji.
              </div>
            </div>

            <div style={exportGridStyle}>
              <div style={exportSectionStyle}>
                <div style={exportHeaderRowStyle}>
                  <div style={exportSectionTitleStyle}>Payload pozycji</div>
                  <button onClick={() => handleCopy(bulkExport.payload, "payload")} style={copyButtonStyle}>
                    {copiedType === "payload" ? "Skopiowano" : "Kopiuj payload"}
                  </button>
                </div>
                <textarea readOnly value={bulkExport.payload} style={exportTextareaStyle} />
              </div>

              <div style={exportSectionStyle}>
                <div style={exportHeaderRowStyle}>
                  <div style={exportSectionTitleStyle}>Pine Script viewer</div>
                  <button onClick={() => handleCopy(bulkExport.script, "script")} style={copyButtonStyle}>
                    {copiedType === "script" ? "Skopiowano" : "Kopiuj skrypt"}
                  </button>
                </div>
                <textarea readOnly value={bulkExport.script} style={{ ...exportTextareaStyle, minHeight: 420 }} />
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const panelStyle = {
  background: "white",
  borderRadius: 22,
  border: "1px solid #edf0f4",
  boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
  overflow: "hidden",
  padding: 22,
};

const headerStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 16,
  marginBottom: 18,
};

const titleStyle = {
  fontSize: 24,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 6,
};

const subtitleStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.5,
};

const controlsGridStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(220px, 1.2fr) minmax(180px, 0.8fr)",
  gap: 12,
  alignItems: "end",
  marginBottom: 12,
};

const fileActionRowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  gap: 12,
  alignItems: "end",
  marginBottom: 16,
};

const fieldStyle = {
  display: "grid",
  gap: 8,
};

const fieldLabelStyle = {
  fontSize: 12,
  fontWeight: 700,
  color: "#475569",
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em",
};

const inputStyle = {
  width: "100%",
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "#f8fafc",
  color: "#111827",
  fontSize: 14,
};

const fileFieldStyle = {
  display: "grid",
  gridTemplateColumns: "140px minmax(0, 1fr)",
  gap: 10,
  alignItems: "center",
  minWidth: 0,
};

const filePickerButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "#f8fafc",
  color: "#111827",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap" as const,
};

const fileNameStyle = {
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "#f8fafc",
  color: "#475569",
  fontSize: 13,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap" as const,
};

const actionWrapStyle = {
  display: "flex",
  alignItems: "flex-end",
};

const buttonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "11px 16px",
  background: GREEN,
  color: "white",
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
};

const errorStyle = {
  marginBottom: 14,
  padding: "10px 12px",
  borderRadius: 12,
  background: "rgba(243, 56, 68, 0.10)",
  color: RED,
  fontSize: 13,
};

const coverageBoxStyle = {
  marginBottom: 14,
  padding: "12px 14px",
  borderRadius: 14,
  background: "rgba(43, 103, 249, 0.08)",
  border: "1px solid rgba(43, 103, 249, 0.18)",
};

const coverageTitleStyle = {
  fontSize: 13,
  fontWeight: 700,
  color: "#1f2937",
  marginBottom: 6,
};

const coverageTextStyle = {
  fontSize: 13,
  color: "#475569",
  lineHeight: 1.5,
};

const summaryGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: 12,
  marginBottom: 16,
};

const insightsGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 12,
  marginBottom: 10,
};

const insightsMetaRowStyle = {
  display: "flex",
  gap: 18,
  flexWrap: "wrap" as const,
  fontSize: 13,
  color: "#64748b",
  marginBottom: 16,
};

const summaryChipStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  background: "rgba(248, 250, 252, 0.86)",
  padding: 14,
};

const summaryLabelStyle = {
  fontSize: 12,
  color: "#64748b",
  marginBottom: 8,
};

const summaryValueStyle = {
  fontSize: 24,
  fontWeight: 700,
  lineHeight: 1.05,
};

const legendStyle = {
  display: "flex",
  gap: 16,
  alignItems: "center",
  marginBottom: 8,
  flexWrap: "wrap" as const,
};

const legendItemStyle = {
  fontSize: 12,
  fontWeight: 700,
};

const tableTitleStyle = {
  fontSize: 14,
  fontWeight: 700,
  color: "#111827",
};

const tableHeaderRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  marginBottom: 10,
};

const tableActionsStyle = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  flexWrap: "wrap" as const,
};

const exportFiltersWrapStyle = {
  display: "flex",
  alignItems: "flex-end",
  gap: 10,
  flexWrap: "wrap" as const,
};

const compactFieldStyle = {
  display: "grid",
  gap: 6,
};

const compactFieldLabelStyle = {
  fontSize: 11,
  fontWeight: 700,
  color: "#64748b",
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em",
};

const compactInputStyle = {
  border: "1px solid #d8deea",
  borderRadius: 10,
  padding: "8px 10px",
  background: "#f8fafc",
  color: "#111827",
  fontSize: 13,
};

const toggleRowsButtonStyle = {
  border: "1px solid #d8deea",
  borderRadius: 10,
  padding: "8px 12px",
  background: "#f8fafc",
  color: "#1f2937",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const exportVisibleButtonStyle = {
  border: "1px solid rgba(0, 152, 131, 0.20)",
  borderRadius: 10,
  padding: "8px 12px",
  background: "rgba(0, 152, 131, 0.08)",
  color: GREEN,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const exportHintStyle = {
  fontSize: 12,
  color: "#64748b",
  marginBottom: 10,
};

const visualizeButtonStyle = {
  border: "1px solid rgba(43, 103, 249, 0.20)",
  borderRadius: 10,
  padding: "8px 12px",
  background: "rgba(43, 103, 249, 0.08)",
  color: BLUE,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse" as const,
};

const thStyle = {
  textAlign: "left" as const,
  padding: "10px 12px",
  borderBottom: "1px solid #e2e8f0",
  fontSize: 12,
  color: "#64748b",
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em",
};

const tdStyle = {
  padding: "10px 12px",
  borderBottom: "1px solid #eef2f7",
  fontSize: 13,
  color: "#1f2937",
};

const emptyChartStyle = {
  minHeight: 220,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#94a3b8",
  fontSize: 14,
  border: "1px dashed rgba(148, 163, 184, 0.3)",
  borderRadius: 16,
  background: "rgba(248, 250, 252, 0.8)",
};

const overlayStyle = {
  position: "fixed" as const,
  inset: 0,
  background: "rgba(15, 23, 42, 0.42)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
  zIndex: 70,
};

const modalStyle = {
  width: "min(1120px, 100%)",
  maxHeight: "88vh",
  overflowY: "auto" as const,
  background: "white",
  borderRadius: 22,
  border: "1px solid #e2e8f0",
  boxShadow: "0 24px 80px rgba(15, 23, 42, 0.20)",
  padding: 22,
};

const modalHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 16,
  marginBottom: 18,
};

const modalTitleStyle = {
  fontSize: 22,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 6,
};

const modalSubtitleStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.5,
};

const closeButtonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "10px 14px",
  background: "#111827",
  color: "white",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const instructionCardStyle = {
  border: "1px solid rgba(0, 152, 131, 0.16)",
  borderRadius: 16,
  background: "rgba(0, 152, 131, 0.07)",
  padding: 14,
  marginBottom: 16,
};

const instructionTitleStyle = {
  fontSize: 13,
  fontWeight: 700,
  color: "#005f52",
  marginBottom: 8,
  textTransform: "uppercase" as const,
  letterSpacing: "0.05em",
};

const instructionTextStyle = {
  fontSize: 13,
  color: "#155e56",
  lineHeight: 1.6,
};

const exportGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
  gap: 16,
};

const exportSectionStyle = {
  display: "grid",
  gap: 10,
};

const exportHeaderRowStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 10,
};

const exportSectionTitleStyle = {
  fontSize: 15,
  fontWeight: 700,
  color: "#111827",
};

const copyButtonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "10px 14px",
  background: BLUE,
  color: "white",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const exportTextareaStyle = {
  width: "100%",
  minHeight: 220,
  boxSizing: "border-box" as const,
  border: "1px solid #d8deea",
  borderRadius: 16,
  padding: "16px 18px",
  background: "rgba(248, 250, 252, 0.8)",
  color: "#0f172a",
  fontSize: 13,
  lineHeight: 1.6,
  fontFamily: "Consolas, 'Courier New', monospace",
  resize: "vertical" as const,
};
