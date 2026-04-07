import type { Trade } from "../api";
import { isBreakEven, isLoss, isWin } from "../utils/tradeOutcome";
import { getLocalDayKey } from "../utils/tradeDates";

type Props = {
  trades: Trade[];
  breakEvenThreshold: number;
};

type TradeWithAccountState = Trade & {
  accountStateAtOpen: "loss" | "profit" | "neutral";
};

type StateMetrics = {
  state: "loss" | "profit";
  label: string;
  count: number;
  avgSize: number;
  avgDuration: number;
  avgTradesPerDay: number;
  avgNet: number;
  winRate: number;
  breakEvenRate: number;
  positiveDayRate: number;
  accent: string;
  tone: string;
};

const GREEN = "#009883";
const RED = "#f33844";

function formatMoney(value: number) {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}`;
}

function formatPercent(value: number) {
  return `${value.toFixed(2)}%`;
}

function formatDuration(minutes: number) {
  if (minutes >= 60 * 24) {
    return `${(minutes / (60 * 24)).toFixed(1)} d`;
  }

  if (minutes >= 60) {
    return `${(minutes / 60).toFixed(1)} h`;
  }

  return `${minutes.toFixed(0)} min`;
}

function getTimeValue(value?: string | null) {
  if (!value) return Number.POSITIVE_INFINITY;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function classifyAccountState(trades: Trade[]): TradeWithAccountState[] {
  const closedByTime = [...trades]
    .filter((trade) => trade.close_time)
    .sort((a, b) => getTimeValue(a.close_time) - getTimeValue(b.close_time));

  const openedByTime = [...trades].sort((a, b) => getTimeValue(a.open_time) - getTimeValue(b.open_time));

  let closedIndex = 0;
  let realizedEquity = 0;

  return openedByTime.map((trade) => {
    const openTimestamp = getTimeValue(trade.open_time);

    while (closedIndex < closedByTime.length && getTimeValue(closedByTime[closedIndex].close_time) < openTimestamp) {
      realizedEquity += closedByTime[closedIndex].net_result ?? 0;
      closedIndex += 1;
    }

    const accountStateAtOpen =
      realizedEquity > 0 ? "profit" : realizedEquity < 0 ? "loss" : "neutral";

    return {
      ...trade,
      accountStateAtOpen,
    };
  });
}

function buildEmptyMetrics(
  state: "loss" | "profit",
  label: string,
  accent: string,
  tone: string
): StateMetrics {
  return {
    state,
    label,
    count: 0,
    avgSize: 0,
    avgDuration: 0,
    avgTradesPerDay: 0,
    avgNet: 0,
    winRate: 0,
    breakEvenRate: 0,
    positiveDayRate: 0,
    accent,
    tone,
  };
}

function analyzeAccountStateBehavior(trades: Trade[], breakEvenThreshold: number) {
  const tradesWithState = classifyAccountState(trades);
  const dayTradeCount = new Map<string, number>();
  const dayNet = new Map<string, number>();

  for (const trade of tradesWithState) {
    const dayKey = getLocalDayKey(trade.open_time);
    if (!dayKey) continue;

    dayTradeCount.set(dayKey, (dayTradeCount.get(dayKey) ?? 0) + 1);
    dayNet.set(dayKey, (dayNet.get(dayKey) ?? 0) + (trade.net_result ?? 0));
  }

  const byState = {
    loss: buildEmptyMetrics("loss", "Wejscia gdy rachunek jest w stracie", RED, "rgba(243, 56, 68, 0.08)"),
    profit: buildEmptyMetrics("profit", "Wejscia gdy rachunek jest w zysku", GREEN, "rgba(0, 152, 131, 0.08)"),
  };

  const daySamples = {
    loss: new Set<string>(),
    profit: new Set<string>(),
  };

  for (const trade of tradesWithState) {
    if (trade.accountStateAtOpen !== "loss" && trade.accountStateAtOpen !== "profit") {
      continue;
    }

    const bucket = byState[trade.accountStateAtOpen];
    const dayKey = getLocalDayKey(trade.open_time);
    const net = trade.net_result ?? 0;

    bucket.count += 1;
    bucket.avgSize += trade.size ?? 0;
    bucket.avgDuration += trade.duration_minutes ?? 0;
    bucket.avgNet += net;

    if (isWin(net, breakEvenThreshold)) {
      bucket.winRate += 1;
    } else if (isBreakEven(net, breakEvenThreshold)) {
      bucket.breakEvenRate += 1;
    }

    if (dayKey) {
      bucket.avgTradesPerDay += dayTradeCount.get(dayKey) ?? 0;
      daySamples[trade.accountStateAtOpen].add(dayKey);
    }
  }

  const finalize = (metrics: StateMetrics): StateMetrics => {
    const uniqueDays = [...daySamples[metrics.state]];
    const positiveDays = uniqueDays.filter((dayKey) => (dayNet.get(dayKey) ?? 0) > 0).length;

    return {
      ...metrics,
      avgSize: metrics.count > 0 ? metrics.avgSize / metrics.count : 0,
      avgDuration: metrics.count > 0 ? metrics.avgDuration / metrics.count : 0,
      avgTradesPerDay: metrics.count > 0 ? metrics.avgTradesPerDay / metrics.count : 0,
      avgNet: metrics.count > 0 ? metrics.avgNet / metrics.count : 0,
      winRate: metrics.count > 0 ? (metrics.winRate / metrics.count) * 100 : 0,
      breakEvenRate: metrics.count > 0 ? (metrics.breakEvenRate / metrics.count) * 100 : 0,
      positiveDayRate: uniqueDays.length > 0 ? (positiveDays / uniqueDays.length) * 100 : 0,
    };
  };

  return {
    loss: finalize(byState.loss),
    profit: finalize(byState.profit),
  };
}

function getLossStateComment(loss: StateMetrics, profit: StateMetrics) {
  if (loss.count === 0) {
    return "Brak pozycji otwieranych w momencie, gdy rachunek byl pod kreska.";
  }

  if (loss.avgNet >= profit.avgNet && loss.winRate >= profit.winRate) {
    return "Gdy rachunek jest w stracie, decyzje nie wygladaja gorzej. Skutecznosc i sredni wynik pozostaja stabilne.";
  }

  if (loss.winRate < profit.winRate && loss.avgNet < profit.avgNet) {
    return "Gdy rachunek jest w stracie, styl decyzji wyraznie sie pogarsza: spada i skutecznosc, i sredni wynik pozycji.";
  }

  if (loss.avgSize > profit.avgSize) {
    return "Pod kreska pojawia sie tendencja do zwiekszania ekspozycji. To moze oznaczac probe odrabiania wyniku wiekszym wolumenem.";
  }

  return "Pod kreska widac zmiane zachowania, ale nie jest ona jednoznaczna. Czesci metryk sa slabsze, a czesci pozostaja stabilne.";
}

function getProfitStateComment(profit: StateMetrics, loss: StateMetrics) {
  if (profit.count === 0) {
    return "Brak pozycji otwieranych w momencie, gdy rachunek byl juz na plusie.";
  }

  if (profit.avgNet > loss.avgNet && profit.winRate > loss.winRate) {
    return "Gdy rachunek jest na plusie, decyzje wygladaja lepiej: wyzszy jest i sredni wynik, i skutecznosc pozycji.";
  }

  if (profit.avgSize < loss.avgSize && profit.winRate >= loss.winRate) {
    return "Na plusie handel wyglada bardziej kontrolowanie. Wolumen jest mniejszy, a skutecznosc nie spada.";
  }

  if (profit.avgDuration > loss.avgDuration && profit.avgNet <= loss.avgNet) {
    return "Na plusie pozycje sa trzymane dluzej, ale nie daje to lepszego efektu. Warto sprawdzic, czy nie oddajesz zyskow.";
  }

  return "Bycie na plusie nie daje tu automatycznej przewagi. Zachowanie zmienia sie, ale efekt na skutecznosc nie jest jednoznaczny.";
}

function MetricsBlock({
  title,
  metrics,
  commentary,
}: {
  title: string;
  metrics: StateMetrics;
  commentary: string;
}) {
  return (
    <div style={blockStyle}>
      <div style={headerStyle}>{title}</div>
      <div style={contentStyle}>
        <div style={{ ...heroCardStyle, background: metrics.tone }}>
          <div style={heroLabelStyle}>Skutecznosc pozycji</div>
          <div style={{ ...heroValueStyle, color: metrics.accent }}>{formatPercent(metrics.winRate)}</div>
          <div style={heroHintStyle}>
            Avg net {formatMoney(metrics.avgNet)} • BE {formatPercent(metrics.breakEvenRate)}
          </div>
        </div>

        <div style={metricGridStyle}>
          <div style={metricCardStyle}>
            <div style={metricLabelStyle}>Sredni vol</div>
            <div style={metricValueStyle}>{metrics.avgSize.toFixed(2)}</div>
          </div>
          <div style={metricCardStyle}>
            <div style={metricLabelStyle}>Sredni czas</div>
            <div style={metricValueStyle}>{formatDuration(metrics.avgDuration)}</div>
          </div>
          <div style={metricCardStyle}>
            <div style={metricLabelStyle}>Srednio pozycji / dzien</div>
            <div style={metricValueStyle}>{metrics.avgTradesPerDay.toFixed(1)}</div>
          </div>
          <div style={metricCardStyle}>
            <div style={metricLabelStyle}>Dni konczace na plusie</div>
            <div style={metricValueStyle}>{formatPercent(metrics.positiveDayRate)}</div>
          </div>
        </div>

        <div style={footnoteStyle}>
          {metrics.count} pozycji w probce • analiza dla wejsc, gdy rachunek byl {metrics.state === "loss" ? "pod kreska" : "na plusie"}
        </div>

        <div style={commentaryStyle}>{commentary}</div>
      </div>
    </div>
  );
}

export default function LowerMidSectionPlaceholders({ trades, breakEvenThreshold }: Props) {
  const analysis = analyzeAccountStateBehavior(trades, breakEvenThreshold);

  return (
    <div style={wrapStyle}>
      <MetricsBlock
        title="Jak tradujesz, gdy rachunek jest w stracie"
        metrics={analysis.loss}
        commentary={getLossStateComment(analysis.loss, analysis.profit)}
      />
      <MetricsBlock
        title="Jak tradujesz, gdy rachunek jest w zysku"
        metrics={analysis.profit}
        commentary={getProfitStateComment(analysis.profit, analysis.loss)}
      />
    </div>
  );
}

const wrapStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 16,
};

const blockStyle = {
  background: "white",
  borderRadius: 22,
  border: "1px solid #edf0f4",
  boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
  overflow: "hidden",
  minHeight: 260,
};

const headerStyle = {
  padding: "18px 22px",
  borderBottom: "1px solid #eef2f7",
  fontSize: 16,
  fontWeight: 700,
  color: "#111827",
};

const contentStyle = {
  padding: 20,
  display: "grid",
  gap: 14,
};

const heroCardStyle = {
  borderRadius: 18,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  padding: 16,
};

const heroLabelStyle = {
  fontSize: 12,
  textTransform: "uppercase" as const,
  letterSpacing: "0.05em",
  fontWeight: 700,
  color: "#64748b",
  marginBottom: 8,
};

const heroValueStyle = {
  fontSize: 34,
  lineHeight: 1.05,
  fontWeight: 700,
  letterSpacing: "-0.04em",
  marginBottom: 6,
};

const heroHintStyle = {
  fontSize: 13,
  color: "#475569",
  lineHeight: 1.45,
};

const metricGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 12,
};

const metricCardStyle = {
  borderRadius: 14,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  padding: 12,
  background: "rgba(248, 250, 252, 0.86)",
};

const metricLabelStyle = {
  fontSize: 12,
  color: "#64748b",
  marginBottom: 6,
};

const metricValueStyle = {
  fontSize: 22,
  lineHeight: 1.05,
  fontWeight: 700,
  color: "#0f172a",
};

const footnoteStyle = {
  fontSize: 12,
  color: "#64748b",
  lineHeight: 1.45,
};

const commentaryStyle = {
  fontSize: 13,
  color: "#334155",
  lineHeight: 1.55,
  padding: "10px 12px",
  borderRadius: 12,
  background: "rgba(15, 23, 42, 0.04)",
};
