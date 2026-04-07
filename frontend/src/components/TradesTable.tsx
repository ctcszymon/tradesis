import { Fragment, useState } from "react";
import type { Trade } from "../api";
import { isBreakEven, isLoss, isWin } from "../utils/tradeOutcome";

type Props = {
  trades: Trade[];
  breakEvenThreshold: number;
};

type Column = {
  key: string;
  label: string;
  render: (trade: Trade) => string;
  align?: "left" | "right" | "center";
  width?: number | string;
};

type DetailItem = {
  label: string;
  value: string;
};

type TradeTone = {
  rowBackground: string;
  detailBackground: string;
  accent: string;
};

type TradingViewExportState = {
  trade: Trade;
  payload: string;
  script: string;
};

function formatDate(value?: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("pl-PL");
}

function formatNumber(value?: number | null, digits = 2) {
  if (value === null || value === undefined) return "";
  return value.toLocaleString("pl-PL", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function formatPlain(value?: number | null) {
  if (value === null || value === undefined) return "";
  return String(value);
}

function formatInteger(value?: number | null) {
  if (value === null || value === undefined) return "";
  return Math.round(value).toString();
}

function formatRiskReward(trade: Trade) {
  const openPrice = trade.open_price;
  const stopLoss = trade.sl;
  const takeProfit = trade.tp;
  const side = trade.side?.toUpperCase();

  if (
    openPrice === null ||
    openPrice === undefined ||
    stopLoss === null ||
    stopLoss === undefined ||
    takeProfit === null ||
    takeProfit === undefined
  ) {
    return "";
  }

  let riskDistance = Math.abs(openPrice - stopLoss);
  let rewardDistance = Math.abs(takeProfit - openPrice);

  if (side === "SELL") {
    riskDistance = Math.abs(stopLoss - openPrice);
    rewardDistance = Math.abs(openPrice - takeProfit);
  }

  if (riskDistance <= 0 || rewardDistance <= 0) {
    return "";
  }

  return `1:${rewardDistance / riskDistance >= 10 ? (rewardDistance / riskDistance).toFixed(1) : (rewardDistance / riskDistance).toFixed(2)}`;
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

function buildTradingViewPayload(trade: Trade) {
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

function buildTradingViewPineScript(trade: Trade) {
  const symbol = normalizeSymbolForTradingView(trade.symbol);
  const side = (trade.side ?? "").toUpperCase();
  const entryTime = formatPineTimestamp(trade.open_time);
  const exitTime = formatPineTimestamp(trade.close_time);
  const entryPrice = formatPineNumber(trade.open_price);
  const exitPrice = formatPineNumber(trade.close_price);
  const stopLoss = formatPineNumber(trade.sl);
  const takeProfit = formatPineNumber(trade.tp);
  const netResult = trade.net_result ?? 0;
  const comment = escapePineString(trade.comment ?? "");
  const closeReason = escapePineString(trade.close_reason ?? "");
  const ticket = escapePineString(trade.ticket);
  const directionColor = side === "SELL" ? "color.new(color.red, 78)" : "color.new(color.teal, 78)";

  return `//@version=5
indicator("DeepView Position ${ticket}", overlay=true, max_lines_count=50, max_boxes_count=10, max_labels_count=20)

string expectedSymbol = "${escapePineString(symbol)}"
string tradeSide = "${escapePineString(side)}"
string ticket = "${ticket}"
string tradeComment = "${comment}"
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
        tradeLabel := label.new(exitTime, boxTop, "DeepView\\n" + ticket + "\\n" + tradeSide + "\\nNet: " + str.tostring(netResult) + "\\nReason: " + tradeCloseReason, xloc=xloc.bar_time, style=label.style_label_left, textcolor=color.white, color=color.new(color.black, 0))

if barstate.islast and not symbolMatches
    label.new(bar_index, high, "DeepView: otworz wykres " + expectedSymbol, style=label.style_label_down, color=color.new(color.black, 0), textcolor=color.white)
`;
}

function getTradeTone(trade: Trade, breakEvenThreshold: number): TradeTone {
  const net = trade.net_result ?? 0;

  if (isWin(net, breakEvenThreshold)) {
    return {
      rowBackground: "rgba(0, 152, 131, 0.3)",
      detailBackground: "rgba(0, 152, 131, 0.3)",
      accent: "#009883"
    };
  }

  if (isLoss(net, breakEvenThreshold)) {
    return {
      rowBackground: "rgba(243, 56, 68, 0.3)",
      detailBackground: "rgba(243, 56, 68, 0.3)",
      accent: "#f33844"
    };
  }

  return {
    rowBackground: "rgba(43, 103, 249, 0.3)",
    detailBackground: "rgba(43, 103, 249, 0.3)",
    accent: "#2b67f9"
  };
}

const summaryColumns: Column[] = [
  { key: "ticket", label: "Ticket", render: (trade) => trade.ticket, width: 110 },
  { key: "symbol", label: "Symbol", render: (trade) => trade.symbol || "", width: 100 },
  { key: "side", label: "Side", render: (trade) => trade.side || "", width: 70, align: "center" },
  { key: "open_time", label: "Open Time", render: (trade) => formatDate(trade.open_time), width: 165 },
  { key: "close_time", label: "Close Time", render: (trade) => formatDate(trade.close_time), width: 165 },
  { key: "size", label: "Size", render: (trade) => formatNumber(trade.size), width: 80, align: "right" },
  { key: "risk_reward", label: "R:R", render: (trade) => formatRiskReward(trade), width: 78, align: "center" },
  { key: "profit", label: "Profit", render: (trade) => formatNumber(trade.profit), width: 90, align: "right" },
  { key: "net_result", label: "Net", render: (trade) => formatNumber(trade.net_result), width: 90, align: "right" }
];

function getDetailGroups(trade: Trade) {
  return [
    {
      title: "Pozycja",
      items: [
        { label: "Open Price", value: formatPlain(trade.open_price) },
        { label: "Close Price", value: formatPlain(trade.close_price) },
        { label: "SL", value: formatPlain(trade.sl) },
        { label: "TP", value: formatPlain(trade.tp) },
        { label: "Risk : Reward", value: formatRiskReward(trade) }
      ]
    },
    {
      title: "Koszty",
      items: [
        { label: "Commission", value: formatNumber(trade.commission) },
        { label: "Taxes", value: formatNumber(trade.taxes) },
        { label: "Swap", value: formatNumber(trade.swap) },
        { label: "Duration Min", value: formatInteger(trade.duration_minutes) }
      ]
    },
    {
      title: "Czas",
      items: [
        { label: "Weekday", value: trade.weekday || "" },
        { label: "Open Hour", value: formatInteger(trade.open_hour) },
        { label: "Close Hour", value: formatInteger(trade.close_hour) },
        { label: "Close Reason", value: trade.close_reason || "" }
      ]
    },
    {
      title: "Opis",
      items: [{ label: "Comment", value: trade.comment || "" }]
    }
  ];
}

function DetailGroup({ title, items }: { title: string; items: DetailItem[] }) {
  const visibleItems = items.filter((item) => item.value !== "");
  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <div style={detailGroupStyle}>
      <div style={detailGroupTitleStyle}>{title}</div>
      <div style={detailGridStyle}>
        {visibleItems.map((item) => (
          <div key={`${title}-${item.label}`} style={detailItemStyle}>
            <div style={detailLabelStyle}>{item.label}</div>
            <div style={detailValueStyle}>{item.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TradesTable({ trades, breakEvenThreshold }: Props) {
  const [expandedTradeId, setExpandedTradeId] = useState<number | null>(null);
  const [tradingViewExport, setTradingViewExport] = useState<TradingViewExportState | null>(null);
  const [copiedType, setCopiedType] = useState<"payload" | "script" | null>(null);

  async function handleCopy(text: string, type: "payload" | "script") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      setCopiedType(null);
    }
  }

  function openTradingViewExport(trade: Trade) {
    setTradingViewExport({
      trade,
      payload: buildTradingViewPayload(trade),
      script: buildTradingViewPineScript(trade),
    });
    setCopiedType(null);
  }

  return (
    <>
      <div style={panelStyle}>
        <div style={headerRowStyle}>
          <h2 style={titleStyle}>Lista pozycji</h2>
          <div style={metaStyle}>{trades.length} transakcji</div>
        </div>

        <div style={helperBannerStyle}>
          Kliknij pozycje i wygeneruj gotowy Pine Script do TradingView. To jest MVP dla wizualizacji pojedynczego trade'u na wykresie.
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                {summaryColumns.map((column) => (
                  <th
                    key={column.key}
                    style={{
                      ...thStyle,
                      textAlign: column.align ?? "left",
                      width: column.width
                    }}
                  >
                    {column.label}
                  </th>
                ))}
                <th style={{ ...thStyle, textAlign: "right", width: 110 }}>Szczegoly</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((trade) => {
                const isExpanded = expandedTradeId === trade.id;
                const tone = getTradeTone(trade, breakEvenThreshold);

                return (
                  <Fragment key={trade.id}>
                    <tr>
                      {summaryColumns.map((column) => (
                        <td
                          key={column.key}
                          style={{
                            ...tdStyle,
                            textAlign: column.align ?? "left",
                            background: tone.rowBackground
                          }}
                        >
                          {column.render(trade)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...tdStyle,
                          textAlign: "right",
                          background: tone.rowBackground
                        }}
                      >
                        <button
                          onClick={() =>
                            setExpandedTradeId((current) => (current === trade.id ? null : trade.id))
                          }
                          style={{
                            ...detailsButtonStyle,
                            borderColor: tone.accent,
                            color: tone.accent
                          }}
                        >
                          {isExpanded ? "Ukryj" : "Szczegoly"}
                        </button>
                      </td>
                    </tr>

                    {isExpanded ? (
                      <tr>
                        <td
                          colSpan={summaryColumns.length + 1}
                          style={{
                            ...detailRowCellStyle,
                            background: tone.detailBackground
                          }}
                        >
                          <div
                            style={{
                              ...detailWrapStyle,
                              background: tone.detailBackground
                            }}
                          >
                            {getDetailGroups(trade).map((group) => (
                              <DetailGroup
                                key={`${trade.id}-${group.title}`}
                                title={group.title}
                                items={group.items}
                              />
                            ))}
                            <div style={tradingViewCardStyle}>
                              <div style={detailGroupTitleStyle}>TradingView</div>
                              <div style={tradingViewTextStyle}>
                                Wygeneruj gotowy Pine Script dla tej pozycji i zwizualizuj ja na wykresie TradingView.
                              </div>
                              <button
                                onClick={() => openTradingViewExport(trade)}
                                style={tradingViewButtonStyle}
                              >
                                Generuj Pine Script
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {trades.length === 0 && (
          <p style={{ color: "#7a7a72", marginTop: 12 }}>
            Brak pozycji dla wybranego projektu.
          </p>
        )}
      </div>

      {tradingViewExport ? (
        <div style={overlayStyle} onClick={() => setTradingViewExport(null)}>
          <div style={modalStyle} onClick={(event) => event.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <div>
                <div style={modalTitleStyle}>TradingView Export</div>
                <div style={modalSubtitleStyle}>
                  Pine Script dla pozycji {tradingViewExport.trade.ticket}. Otworz odpowiedni rynek w TradingView i wklej skrypt do Pine Editor.
                </div>
              </div>
              <button onClick={() => setTradingViewExport(null)} style={closeButtonStyle}>
                Zamknij
              </button>
            </div>

            <div style={instructionCardStyle}>
              <div style={instructionTitleStyle}>Jak uzyc</div>
              <div style={instructionTextStyle}>
                1. Otworz w TradingView wykres rynku {normalizeSymbolForTradingView(tradingViewExport.trade.symbol) || "dla tej pozycji"}.
                {"\n"}2. Otworz Pine Editor.
                {"\n"}3. Wklej wygenerowany skrypt.
                {"\n"}4. Kliknij Add to chart.
              </div>
            </div>

            <div style={exportGridStyle}>
              <div style={exportSectionStyle}>
                <div style={exportHeaderRowStyle}>
                  <div style={exportSectionTitleStyle}>Payload pozycji</div>
                  <button
                    onClick={() => handleCopy(tradingViewExport.payload, "payload")}
                    style={copyButtonStyle}
                  >
                    {copiedType === "payload" ? "Skopiowano" : "Kopiuj payload"}
                  </button>
                </div>
                <textarea readOnly value={tradingViewExport.payload} style={exportTextareaStyle} />
              </div>

              <div style={exportSectionStyle}>
                <div style={exportHeaderRowStyle}>
                  <div style={exportSectionTitleStyle}>Pine Script DeepView</div>
                  <button
                    onClick={() => handleCopy(tradingViewExport.script, "script")}
                    style={copyButtonStyle}
                  >
                    {copiedType === "script" ? "Skopiowano" : "Kopiuj skrypt"}
                  </button>
                </div>
                <textarea readOnly value={tradingViewExport.script} style={{ ...exportTextareaStyle, minHeight: 420 }} />
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

const panelStyle = {
  background: "white",
  border: "1px solid #e8e1d6",
  borderRadius: 18,
  padding: 18,
  boxShadow: "0 10px 30px rgba(77, 63, 44, 0.05)"
};

const headerRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  marginBottom: 12
};

const titleStyle = {
  margin: 0,
  color: "#1f2937"
};

const metaStyle = {
  fontSize: 12,
  color: "#7a7a72"
};

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse" as const,
  color: "#1f2937",
  tableLayout: "fixed" as const
};

const thStyle = {
  padding: "10px",
  borderBottom: "1px solid #ece7dc",
  fontSize: 13,
  color: "#7a7a72",
  fontWeight: 600,
  whiteSpace: "nowrap" as const,
  verticalAlign: "bottom" as const
};

const tdStyle = {
  padding: "12px 10px",
  borderBottom: "1px solid rgba(232, 225, 214, 0.9)",
  fontSize: 13,
  color: "#1f2937",
  verticalAlign: "top" as const,
  overflow: "hidden" as const,
  textOverflow: "ellipsis" as const,
  whiteSpace: "nowrap" as const
};

const detailsButtonStyle = {
  padding: "6px 10px",
  borderRadius: 999,
  border: "1px solid #d9d0c3",
  background: "rgba(255,255,255,0.7)",
  color: "#374151",
  fontSize: 12,
  cursor: "pointer"
};

const detailRowCellStyle = {
  padding: 0,
  borderBottom: "1px solid rgba(232, 225, 214, 0.9)"
};

const detailWrapStyle = {
  padding: 16,
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 12
};

const detailGroupStyle = {
  background: "rgba(255, 255, 255, 0.82)",
  border: "1px solid #ece3d6",
  borderRadius: 12,
  padding: 12
};

const detailGroupTitleStyle = {
  fontSize: 12,
  color: "#7a7a72",
  textTransform: "uppercase" as const,
  letterSpacing: "0.06em",
  marginBottom: 10
};

const detailGridStyle = {
  display: "grid",
  gap: 10
};

const detailItemStyle = {
  display: "grid",
  gap: 4
};

const detailLabelStyle = {
  fontSize: 11,
  color: "#8a8175"
};

const detailValueStyle = {
  fontSize: 13,
  color: "#1f2937",
  wordBreak: "break-word" as const
};

const helperBannerStyle = {
  marginBottom: 14,
  borderRadius: 14,
  border: "1px solid rgba(43, 103, 249, 0.16)",
  background: "rgba(43, 103, 249, 0.07)",
  color: "#35508c",
  padding: "11px 13px",
  fontSize: 13,
  lineHeight: 1.55
};

const tradingViewCardStyle = {
  background: "rgba(255, 255, 255, 0.82)",
  border: "1px solid #ece3d6",
  borderRadius: 12,
  padding: 12,
  display: "grid",
  gap: 10,
};

const tradingViewTextStyle = {
  fontSize: 13,
  color: "#4b5563",
  lineHeight: 1.55,
};

const tradingViewButtonStyle = {
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid rgba(43, 103, 249, 0.20)",
  background: "rgba(43, 103, 249, 0.08)",
  color: "#2b67f9",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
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
  whiteSpace: "pre-line" as const,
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
  background: "#2b67f9",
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
