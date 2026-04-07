import { useMemo, useState } from "react";
import { analyzeWithDeepAssistant, type Trade } from "../api";
import { getTradeStats } from "./stats/tradeStats";
import { isBreakEven } from "../utils/tradeOutcome";
import {
  getAverageConcurrentTrades,
  getDurationImpact,
  getLoadImpact,
  getRiskRewardValue,
} from "../utils/tradeAnalytics";

type Props = {
  projectName: string | null;
  trades: Trade[];
  breakEvenThreshold: number;
  maxAverageRiskReward: number;
};

const GREEN = "#009883";
const BLUE = "#2b67f9";
const RED = "#f33844";

export default function DeepAIAssistantPanel({
  projectName,
  trades,
  breakEvenThreshold,
  maxAverageRiskReward,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [analysis, setAnalysis] = useState("");
  const [analysisModel, setAnalysisModel] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const stats = useMemo(() => getTradeStats(trades, breakEvenThreshold), [trades, breakEvenThreshold]);

  const reportText = useMemo(() => {
    const riskRewardValues = trades
      .map((trade) => getRiskRewardValue(trade))
      .filter((value): value is number => value !== null && value <= maxAverageRiskReward);
    const averageRiskReward =
      riskRewardValues.length > 0
        ? riskRewardValues.reduce((sum, value) => sum + value, 0) / riskRewardValues.length
        : 0;

    const tradesWithKnownCloseReason = trades.filter(
      (trade) => trade.close_reason && trade.close_reason.trim() !== ""
    );
    const takeProfitTrades = tradesWithKnownCloseReason.filter((trade) =>
      trade.close_reason?.toUpperCase().includes("TP")
    );
    const stopLossTrades = tradesWithKnownCloseReason.filter((trade) =>
      trade.close_reason?.toUpperCase().includes("SL")
    );
    const positiveStopLossTrades = stopLossTrades.filter((trade) => (trade.net_result ?? 0) > 0);
    const breakEvenTrades = trades.filter((trade) =>
      isBreakEven(trade.net_result ?? 0, breakEvenThreshold)
    );
    const takeProfitPct =
      tradesWithKnownCloseReason.length > 0
        ? (takeProfitTrades.length / tradesWithKnownCloseReason.length) * 100
        : 0;
    const breakEvenPct = trades.length > 0 ? (breakEvenTrades.length / trades.length) * 100 : 0;
    const positiveStopLossPct =
      stopLossTrades.length > 0
        ? (positiveStopLossTrades.length / stopLossTrades.length) * 100
        : 0;

    const averageConcurrentTrades = getAverageConcurrentTrades(trades);
    const loadImpact = getLoadImpact(trades);
    const durationImpact = getDurationImpact(trades);

    const formatRanking = (
      items: Array<{ label: string; avgNet: number; winRate: number; tradeCount: number; totalNet: number }>
    ) =>
      items
        .slice(0, 5)
        .map(
          (item, index) =>
            `${index + 1}. ${item.label} | avg_net=${item.avgNet.toFixed(2)} | win_rate_pct=${item.winRate.toFixed(
              2
            )} | trades=${item.tradeCount} | total_net=${item.totalNet.toFixed(2)}`
        )
        .join("\n");

    const formatTradeRanking = (
      items: Array<{ symbol: string; ticket: string; side: string; net: number }>
    ) =>
      items
        .slice(0, 5)
        .map(
          (item, index) =>
            `${index + 1}. ${item.symbol} | ticket=${item.ticket} | side=${item.side} | net=${item.net.toFixed(2)}`
        )
        .join("\n");

    const fullTradeList = trades
      .map((trade, index) => {
        const openTime = trade.open_time ?? "-";
        const closeTime = trade.close_time ?? "-";
        const symbol = trade.symbol ?? "-";
        const side = trade.side ?? "-";
        const size = trade.size ?? 0;
        const openPrice = trade.open_price ?? 0;
        const closePrice = trade.close_price ?? 0;
        const sl = trade.sl ?? 0;
        const tp = trade.tp ?? 0;
        const profit = trade.profit ?? 0;
        const net = trade.net_result ?? 0;
        const duration = trade.duration_minutes ?? 0;
        const weekday = trade.weekday ?? "-";
        const closeReason = trade.close_reason ?? "-";
        const comment = trade.comment ?? "-";

        return [
          `${index + 1}. ticket=${trade.ticket}`,
          `symbol=${symbol}`,
          `side=${side}`,
          `open_time=${openTime}`,
          `close_time=${closeTime}`,
          `size=${size}`,
          `open_price=${openPrice}`,
          `close_price=${closePrice}`,
          `sl=${sl}`,
          `tp=${tp}`,
          `profit=${profit}`,
          `net=${net}`,
          `duration_minutes=${duration}`,
          `weekday=${weekday}`,
          `close_reason=${closeReason}`,
          `comment=${comment}`,
        ].join(" | ");
      })
      .join("\n");

    return [
      "DEEP_AI_ASSISTANT_DASHBOARD_CONTEXT",
      "",
      "[scope]",
      "This payload contains only dashboard and trade analytics data.",
      "Do not include prop challenge simulator or maximum profit simulator assumptions in the analysis.",
      "",
      "[context]",
      `trade_count: ${stats.totalTrades}`,
      `break_even_threshold_usd: ${breakEvenThreshold}`,
      `max_average_risk_reward: ${maxAverageRiskReward}`,
      "",
      "[core_kpis]",
      `net_profit_usd: ${stats.totalNetProfit.toFixed(2)}`,
      `trade_win_pct: ${stats.tradeWinPct.toFixed(2)}`,
      `wins_count: ${stats.winsCount}`,
      `break_even_count: ${stats.breakevenCount}`,
      `losses_count: ${stats.lossesCount}`,
      `profit_factor: ${stats.profitFactor.toFixed(2)}`,
      `avg_win_usd: ${stats.avgWin.toFixed(2)}`,
      `avg_loss_usd: ${stats.avgLoss.toFixed(2)}`,
      `avg_win_loss_ratio: ${stats.avgWinLossRatio.toFixed(2)}`,
      `winning_days: ${stats.winningDays}`,
      `break_even_days: ${stats.breakevenDays}`,
      `losing_days: ${stats.losingDays}`,
      `day_win_pct: ${stats.dayWinPct.toFixed(2)}`,
      "",
      "[best_areas]",
      `best_weekday: ${stats.bestWeekday?.label ?? "n/a"} | avg_net=${(stats.bestWeekday?.avgNet ?? 0).toFixed(
        2
      )} | total_net=${(stats.bestWeekday?.totalNet ?? 0).toFixed(2)} | win_rate_pct=${(
        stats.bestWeekday?.winRate ?? 0
      ).toFixed(2)} | trades=${stats.bestWeekday?.tradeCount ?? 0}`,
      `best_market: ${stats.bestMarket?.label ?? "n/a"} | avg_net=${(stats.bestMarket?.avgNet ?? 0).toFixed(
        2
      )} | total_net=${(stats.bestMarket?.totalNet ?? 0).toFixed(2)} | win_rate_pct=${(
        stats.bestMarket?.winRate ?? 0
      ).toFixed(2)} | trades=${stats.bestMarket?.tradeCount ?? 0}`,
      `best_session: ${stats.bestSession?.label ?? "n/a"} | avg_net=${(stats.bestSession?.avgNet ?? 0).toFixed(
        2
      )} | total_net=${(stats.bestSession?.totalNet ?? 0).toFixed(2)} | win_rate_pct=${(
        stats.bestSession?.winRate ?? 0
      ).toFixed(2)} | trades=${stats.bestSession?.tradeCount ?? 0}`,
      `best_trade: ${stats.bestTrade?.symbol ?? "n/a"} | ticket=${stats.bestTrade?.ticket ?? "-"} | side=${
        stats.bestTrade?.side ?? "-"
      } | net=${(stats.bestTrade?.net ?? 0).toFixed(2)}`,
      "",
      "[worst_areas]",
      `worst_weekday: ${stats.worstWeekday?.label ?? "n/a"} | avg_net=${(stats.worstWeekday?.avgNet ?? 0).toFixed(
        2
      )} | total_net=${(stats.worstWeekday?.totalNet ?? 0).toFixed(2)} | win_rate_pct=${(
        stats.worstWeekday?.winRate ?? 0
      ).toFixed(2)} | trades=${stats.worstWeekday?.tradeCount ?? 0}`,
      `worst_market: ${stats.worstMarket?.label ?? "n/a"} | avg_net=${(stats.worstMarket?.avgNet ?? 0).toFixed(
        2
      )} | total_net=${(stats.worstMarket?.totalNet ?? 0).toFixed(2)} | win_rate_pct=${(
        stats.worstMarket?.winRate ?? 0
      ).toFixed(2)} | trades=${stats.worstMarket?.tradeCount ?? 0}`,
      `worst_session: ${stats.worstSession?.label ?? "n/a"} | avg_net=${(stats.worstSession?.avgNet ?? 0).toFixed(
        2
      )} | total_net=${(stats.worstSession?.totalNet ?? 0).toFixed(2)} | win_rate_pct=${(
        stats.worstSession?.winRate ?? 0
      ).toFixed(2)} | trades=${stats.worstSession?.tradeCount ?? 0}`,
      `worst_trade: ${stats.worstTrade?.symbol ?? "n/a"} | ticket=${stats.worstTrade?.ticket ?? "-"} | side=${
        stats.worstTrade?.side ?? "-"
      } | net=${(stats.worstTrade?.net ?? 0).toFixed(2)}`,
      "",
      "[position_insights]",
      `average_concurrent_trades: ${averageConcurrentTrades.toFixed(2)}`,
      `load_impact_delta_avg_net: ${loadImpact.delta.toFixed(2)}`,
      `load_threshold_concurrent_trades: ${loadImpact.threshold}`,
      `low_load_avg_net: ${loadImpact.lowAvgNet.toFixed(2)}`,
      `high_load_avg_net: ${loadImpact.highAvgNet.toFixed(2)}`,
      `duration_impact_delta_avg_net: ${durationImpact.delta.toFixed(2)}`,
      `duration_threshold_minutes: ${durationImpact.threshold.toFixed(2)}`,
      `short_duration_avg_net: ${durationImpact.shortAvgNet.toFixed(2)}`,
      `long_duration_avg_net: ${durationImpact.longAvgNet.toFixed(2)}`,
      "",
      "[execution_slots]",
      `average_risk_reward: ${averageRiskReward.toFixed(2)}`,
      `risk_reward_sample_count: ${riskRewardValues.length}`,
      `take_profit_pct: ${takeProfitPct.toFixed(2)}`,
      `take_profit_count: ${takeProfitTrades.length}`,
      `close_reason_sample_count: ${tradesWithKnownCloseReason.length}`,
      `break_even_pct: ${breakEvenPct.toFixed(2)}`,
      `break_even_trade_count: ${breakEvenTrades.length}`,
      `positive_stop_loss_pct: ${positiveStopLossPct.toFixed(2)}`,
      `positive_stop_loss_count: ${positiveStopLossTrades.length}`,
      `stop_loss_count: ${stopLossTrades.length}`,
      "",
      "[rankings]",
      "best_weekday_top5:",
      formatRanking(stats.weekdayRanking ?? []) || "n/a",
      "",
      "best_market_top5:",
      formatRanking(stats.marketRanking ?? []) || "n/a",
      "",
      "best_session_top5:",
      formatRanking(stats.sessionRanking ?? []) || "n/a",
      "",
      "best_trade_top5:",
      formatTradeRanking(stats.tradeRanking ?? []) || "n/a",
      "",
      "worst_trade_top5:",
      formatTradeRanking(stats.worstTradeRanking ?? []) || "n/a",
      "",
      "[all_trades_from_statement]",
      `all_trades_count: ${trades.length}`,
      fullTradeList || "n/a",
      "",
      "[task_for_ai]",
      "Analyze every important dashboard metric one by one, cross-check it against the full trade list, identify non-obvious patterns a normal user could miss, and produce a concise but concrete report with recommendations for the next trading period.",
    ].join("\n");
  }, [breakEvenThreshold, maxAverageRiskReward, stats, trades]);

  const displayText = analysis || reportText;
  const renderedParagraphs = useMemo(
    () =>
      displayText
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean),
    [displayText]
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(analysis || reportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  async function handleAnalyze() {
    setIsOpen(true);
    setIsLoading(true);
    setErrorMessage("");
    setAnalysis("");
    setAnalysisModel("");

    try {
      const result = await analyzeWithDeepAssistant(projectName, reportText);
      setAnalysis(result.analysis);
      setAnalysisModel(result.model);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Nie udalo sie pobrac analizy AI.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <div style={cardStyle}>
        <div>
          <div style={titleStyle}>Manticore AI Asystent</div>
          <div style={subtitleStyle}>
            Jeden panel do wyslania analizy z dashboardu bez symulatorow. Zawiera KPI, rankingi i insighty z pozycji.
          </div>
        </div>
        <button onClick={handleAnalyze} style={buttonStyle} disabled={isLoading || trades.length === 0}>
          Przeslij Analize do Manticore AI Asystent
        </button>
      </div>

      {isOpen ? (
        <div style={overlayStyle} onClick={() => setIsOpen(false)}>
          <div style={modalStyle} onClick={(event) => event.stopPropagation()}>
            <div style={headerStyle}>
              <div>
                <div style={modalTitleStyle}>Analiza do Manticore AI Asystent</div>
                <div style={modalSubtitleStyle}>
                  Odpowiedz AI jest budowana wyłącznie z dashboardu i trade analytics, bez sekcji symulacyjnych.
                </div>
              </div>
              <button onClick={() => setIsOpen(false)} style={closeButtonStyle}>
                Zamknij
              </button>
            </div>

            <div style={actionsRowStyle}>
              <button onClick={handleCopy} style={copyButtonStyle}>
                {copied ? "Skopiowano" : analysis ? "Kopiuj odpowiedz AI" : "Kopiuj kontekst"}
              </button>
              <button onClick={handleAnalyze} style={secondaryActionButtonStyle} disabled={isLoading || trades.length === 0}>
                {isLoading ? "Analiza trwa..." : "Uruchom ponownie"}
              </button>
            </div>

            <div style={metaGridStyle}>
              <div style={metaCardStyle}>
                <div style={metaLabelStyle}>Projekt</div>
                <div style={metaValueStyle}>{projectName || "Brak projektu"}</div>
              </div>
              <div style={metaCardStyle}>
                <div style={metaLabelStyle}>Pozycje w analizie</div>
                <div style={metaValueStyle}>{trades.length}</div>
              </div>
              <div style={metaCardStyle}>
                <div style={metaLabelStyle}>Model</div>
                <div style={metaValueStyle}>{analysisModel || "Oczekiwanie"}</div>
              </div>
            </div>
            {errorMessage ? <div style={errorStyle}>{errorMessage}</div> : null}
            {isLoading ? <div style={loadingStyle}>Manticore AI Asystent analizuje projekt...</div> : null}
            <div style={reportSurfaceStyle}>
              {renderedParagraphs.map((paragraph, index) => (
                <div key={`${index}-${paragraph.slice(0, 24)}`} style={paragraphCardStyle}>
                  <div style={paragraphTextStyle}>{paragraph}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

const cardStyle = {
  background: "white",
  borderRadius: 18,
  border: "1px solid #edf0f4",
  boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
  padding: 18,
  display: "flex",
  flexDirection: "column" as const,
  gap: 14,
};

const titleStyle = {
  fontSize: 18,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 6,
};

const subtitleStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.5,
};

const buttonStyle = {
  border: "1px solid rgba(0, 152, 131, 0.20)",
  borderRadius: 12,
  padding: "12px 14px",
  background: "rgba(0, 152, 131, 0.08)",
  color: GREEN,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  opacity: 1,
};

const overlayStyle = {
  position: "fixed" as const,
  inset: 0,
  background: "rgba(15, 23, 42, 0.38)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
  zIndex: 50,
};

const modalStyle = {
  width: "min(980px, 100%)",
  maxHeight: "85vh",
  overflowY: "auto" as const,
  background: "white",
  borderRadius: 22,
  border: "1px solid #e2e8f0",
  boxShadow: "0 24px 80px rgba(15, 23, 42, 0.20)",
  padding: 22,
};

const headerStyle = {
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

const actionsRowStyle = {
  display: "flex",
  justifyContent: "flex-start",
  flexWrap: "wrap" as const,
  gap: 10,
  marginBottom: 14,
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

const secondaryActionButtonStyle = {
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 14px",
  background: "white",
  color: "#111827",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const metaGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
  gap: 12,
  marginBottom: 14,
};

const metaCardStyle = {
  border: "1px solid rgba(226, 232, 240, 0.9)",
  borderRadius: 16,
  background: "rgba(248, 250, 252, 0.92)",
  padding: "12px 14px",
};

const metaLabelStyle = {
  fontSize: 11,
  fontWeight: 700,
  color: "#64748b",
  textTransform: "uppercase" as const,
  letterSpacing: "0.06em",
  marginBottom: 6,
};

const metaValueStyle = {
  fontSize: 15,
  fontWeight: 700,
  color: "#0f172a",
};

const loadingStyle = {
  border: "1px solid rgba(43, 103, 249, 0.16)",
  borderRadius: 14,
  padding: "12px 14px",
  background: "rgba(43, 103, 249, 0.08)",
  color: BLUE,
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 12,
};

const errorStyle = {
  border: "1px solid rgba(243, 56, 68, 0.16)",
  borderRadius: 14,
  padding: "12px 14px",
  background: "rgba(243, 56, 68, 0.08)",
  color: RED,
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 12,
};

const reportSurfaceStyle = {
  width: "100%",
  minHeight: "420px",
  boxSizing: "border-box" as const,
  border: "1px solid #d8deea",
  borderRadius: 16,
  padding: "16px",
  background: "linear-gradient(180deg, rgba(248, 250, 252, 0.96), rgba(244, 247, 251, 0.88))",
  display: "grid",
  gap: 12,
};

const paragraphCardStyle = {
  border: "1px solid rgba(226, 232, 240, 0.9)",
  borderRadius: 14,
  background: "white",
  padding: "14px 16px",
  boxShadow: "0 6px 20px rgba(15, 23, 42, 0.04)",
};

const paragraphTextStyle = {
  color: "#0f172a",
  fontSize: 14,
  lineHeight: 1.7,
  whiteSpace: "pre-wrap" as const,
};
