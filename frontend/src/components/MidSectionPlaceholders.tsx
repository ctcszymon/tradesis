import type { Trade } from "../api";
import { isBreakEven, isLoss, isWin } from "../utils/tradeOutcome";
import { getLocalDayKey } from "../utils/tradeDates";

type Props = {
  trades: Trade[];
  breakEvenThreshold: number;
};

type BucketStats = {
  label: string;
  days: number;
  tradesAfterFirst: number;
  winRateRestOfDay: number;
  avgRestOfDay: number;
  totalRestOfDay: number;
  positiveDayClosePct: number;
  accent: string;
  tone: string;
};

type FirstTradeInsight = {
  losingFirstTrade: BucketStats;
  breakEvenFirstTrade: BucketStats;
  winningFirstTrade: BucketStats;
  delta: number;
};

const GREEN = "#009883";
const RED = "#f33844";
const BLUE = "#2b67f9";
const MIN_SAMPLE_DAYS = 5;

function formatMoney(value: number) {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}`;
}

function formatPercent(value: number) {
  return `${value.toFixed(2)}%`;
}

function getLosingStartComment(insight: FirstTradeInsight) {
  const losing = insight.losingFirstTrade;
  const winning = insight.winningFirstTrade;

  if (losing.days < MIN_SAMPLE_DAYS) {
    return "Probka po pierwszej stracie jest jeszcze mala, wiec traktuj ten odczyt ostroznie.";
  }

  if (losing.winRateRestOfDay >= winning.winRateRestOfDay && losing.avgRestOfDay >= 0) {
    return "Po pierwszej zlej transakcji reszta dnia nadal wyglada ok. Skutecznosc nie siada, a dalsza czesc dnia potrafi zostac odrobiona.";
  }

  if (losing.winRateRestOfDay >= winning.winRateRestOfDay) {
    return "Po pierwszej stracie skutecznosc dalszej czesci dnia nie spada, ale jakosc wyniku pozostaje slabsza niz po dobrym starcie.";
  }

  if (losing.avgRestOfDay >= 0) {
    return "Po pierwszej stracie WR dalszej czesci dnia spada, ale reszta dnia nadal potrafi wyjsc na plus.";
  }

  return "Po pierwszej zlej transakcji dalsza czesc dnia idzie gorzej: spada skutecznosc i sredni wynik reszty sesji.";
}

function getWinningStartComment(insight: FirstTradeInsight) {
  const winning = insight.winningFirstTrade;
  const losing = insight.losingFirstTrade;

  if (winning.days < MIN_SAMPLE_DAYS) {
    return "Probka po pierwszym zyskownym tradezie jest jeszcze mala, wiec ten efekt moze byc przypadkowy.";
  }

  if (winning.avgRestOfDay > losing.avgRestOfDay && winning.winRateRestOfDay > losing.winRateRestOfDay) {
    return "Po pierwszym zyskownym tradezie dalsza czesc dnia zazwyczaj wyglada lepiej: rośnie i skutecznosc, i sredni wynik.";
  }

  if (winning.avgRestOfDay > 0 && winning.winRateRestOfDay >= losing.winRateRestOfDay) {
    return "Dobry pierwszy trade pomaga utrzymac dzien w ryzach. Reszta sesji pozostaje zdrowa i nie widac pogorszenia.";
  }

  if (winning.avgRestOfDay > losing.avgRestOfDay) {
    return "Po pierwszym zysku jakosc dalszej czesci dnia jest lepsza, ale przewaga nie jest jednoznaczna po samej skutecznosci.";
  }

  return "Pierwszy zyskowny trade nie daje tu wyraznej przewagi. Dalsza czesc dnia nie wyglada istotnie lepiej niz po slabym starcie.";
}

function buildEmptyBucket(label: string, accent: string, tone: string): BucketStats {
  return {
    label,
    days: 0,
    tradesAfterFirst: 0,
    winRateRestOfDay: 0,
    avgRestOfDay: 0,
    totalRestOfDay: 0,
    positiveDayClosePct: 0,
    accent,
    tone,
  };
}

function getFirstTradeImpact(trades: Trade[], breakEvenThreshold: number): FirstTradeInsight {
  const grouped = new Map<string, Trade[]>();

  for (const trade of trades) {
    const dayKey = getLocalDayKey(trade.open_time);
    if (!dayKey) continue;

    const current = grouped.get(dayKey) ?? [];
    current.push(trade);
    grouped.set(dayKey, current);
  }

  const losingFirstTrade = buildEmptyBucket("1. trade na minusie", RED, "rgba(243, 56, 68, 0.08)");
  const breakEvenFirstTrade = buildEmptyBucket("1. trade BE", BLUE, "rgba(43, 103, 249, 0.08)");
  const winningFirstTrade = buildEmptyBucket("1. trade na plusie", GREEN, "rgba(0, 152, 131, 0.08)");

  for (const dayTrades of grouped.values()) {
    const sortedTrades = [...dayTrades].sort((a, b) => {
      const aTime = a.open_time ? new Date(a.open_time).getTime() : 0;
      const bTime = b.open_time ? new Date(b.open_time).getTime() : 0;
      return aTime - bTime;
    });

    const firstTrade = sortedTrades[0];
    if (!firstTrade) continue;

    const restTrades = sortedTrades.slice(1);
    const firstTradeNet = firstTrade.net_result ?? 0;
    const restOfDayNet = restTrades.reduce((sum, trade) => sum + (trade.net_result ?? 0), 0);
    const classifiedRestTrades = restTrades.filter((trade) => !isBreakEven(trade.net_result ?? 0, breakEvenThreshold));
    const winningRestTrades = restTrades.filter((trade) => isWin(trade.net_result ?? 0, breakEvenThreshold));

    let bucket = breakEvenFirstTrade;
    if (isWin(firstTradeNet, breakEvenThreshold)) {
      bucket = winningFirstTrade;
    } else if (isLoss(firstTradeNet, breakEvenThreshold)) {
      bucket = losingFirstTrade;
    } else if (isBreakEven(firstTradeNet, breakEvenThreshold)) {
      bucket = breakEvenFirstTrade;
    }

    bucket.days += 1;
    bucket.tradesAfterFirst += restTrades.length;
    bucket.totalRestOfDay += restOfDayNet;
    bucket.winRateRestOfDay +=
      classifiedRestTrades.length > 0 ? (winningRestTrades.length / classifiedRestTrades.length) * 100 : 0;
    bucket.positiveDayClosePct += restOfDayNet > 0 ? 100 : 0;
  }

  const finalize = (bucket: BucketStats): BucketStats => ({
    ...bucket,
    avgRestOfDay: bucket.days > 0 ? bucket.totalRestOfDay / bucket.days : 0,
    winRateRestOfDay: bucket.days > 0 ? bucket.winRateRestOfDay / bucket.days : 0,
    positiveDayClosePct: bucket.days > 0 ? bucket.positiveDayClosePct / bucket.days : 0,
  });

  const finalizedNegative = finalize(losingFirstTrade);
  const finalizedBreakEven = finalize(breakEvenFirstTrade);
  const finalizedPositive = finalize(winningFirstTrade);

  return {
    losingFirstTrade: finalizedNegative,
    breakEvenFirstTrade: finalizedBreakEven,
    winningFirstTrade: finalizedPositive,
    delta: finalizedPositive.winRateRestOfDay - finalizedNegative.winRateRestOfDay,
  };
}

function PlaceholderBlock({ title }: { title: string }) {
  return (
    <div style={blockStyle}>
      <div style={headerStyle}>{title}</div>
      <div style={bodyStyle}>Miejsce przygotowane pod kolejna wizualizacje.</div>
    </div>
  );
}

function SampleBadge({ days }: { days: number }) {
  const lowConfidence = days < MIN_SAMPLE_DAYS;

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        alignSelf: "flex-start",
        padding: "5px 9px",
        borderRadius: 999,
        background: lowConfidence ? "rgba(243, 56, 68, 0.10)" : "rgba(15, 23, 42, 0.06)",
        color: lowConfidence ? RED : "#475569",
        fontSize: 11,
        fontWeight: 700,
        marginBottom: 8,
      }}
    >
      n={days} dni{lowConfidence ? " • niska wiarygodnosc" : ""}
    </div>
  );
}

function FirstTradeImpactBlock({
  trades,
  breakEvenThreshold,
}: {
  trades: Trade[];
  breakEvenThreshold: number;
}) {
  const insight = getFirstTradeImpact(trades, breakEvenThreshold);
  const headlineColor = insight.delta >= 0 ? GREEN : RED;
  const comment = getLosingStartComment(insight);

  return (
    <div style={blockStyle}>
      <div style={headerStyle}>Wplyw pierwszego trade&apos;a na dalsza czesc dnia</div>
      <div style={analysisBodyStyle}>
        <div style={headlineWrapStyle}>
          <div style={headlineLabelStyle}>WR reszty dnia po 1. stracie vs po 1. zysku</div>
          <div style={{ ...headlineValueStyle, color: headlineColor }}>
            {formatPercent(insight.losingFirstTrade.winRateRestOfDay)}
            {" vs "}
            {formatPercent(insight.winningFirstTrade.winRateRestOfDay)}
          </div>
          <div style={headlineHintStyle}>
            Roznica wynosi {insight.delta >= 0 ? "+" : ""}
            {formatPercent(insight.delta)}. Pokazuje, czy zly start dnia obniża skutecznosc pozostalych trade&apos;ow.
          </div>
          <div style={commentaryStyle}>{comment}</div>
        </div>

        <div style={bucketGridStyle}>
          {[insight.losingFirstTrade, insight.breakEvenFirstTrade, insight.winningFirstTrade].map((bucket) => (
            <div key={bucket.label} style={{ ...bucketCardStyle, background: bucket.tone }}>
              <SampleBadge days={bucket.days} />
              <div style={bucketLabelStyle}>{bucket.label}</div>
              <div style={{ ...bucketValueStyle, color: bucket.accent }}>{formatPercent(bucket.winRateRestOfDay)}</div>
              <div style={bucketMetaStyle}>
                Avg net reszty dnia {formatMoney(bucket.avgRestOfDay)}
              </div>
              <div style={bucketMetaStyle}>
                {bucket.days} dni, {bucket.tradesAfterFirst} trade&apos;ow po pierwszym
              </div>
              <div style={bucketMetaStyle}>
                {bucket.positiveDayClosePct.toFixed(1)}% dni z dodatnia reszta dnia
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WinningStartImpactBlock({
  trades,
  breakEvenThreshold,
}: {
  trades: Trade[];
  breakEvenThreshold: number;
}) {
  const insight = getFirstTradeImpact(trades, breakEvenThreshold);
  const winningEdgeVsLoss =
    insight.winningFirstTrade.avgRestOfDay - insight.losingFirstTrade.avgRestOfDay;
  const headlineColor = winningEdgeVsLoss >= 0 ? GREEN : RED;
  const comment = getWinningStartComment(insight);

  return (
    <div style={blockStyle}>
      <div style={headerStyle}>Wplyw zyskownego pierwszego trade&apos;a na reszte dnia</div>
      <div style={analysisBodyStyle}>
        <div style={headlineWrapStyle}>
          <div style={headlineLabelStyle}>Avg net reszty dnia po 1. zysku vs po 1. stracie</div>
          <div style={{ ...headlineValueStyle, color: headlineColor }}>
            {formatMoney(insight.winningFirstTrade.avgRestOfDay)}
            {" vs "}
            {formatMoney(insight.losingFirstTrade.avgRestOfDay)}
          </div>
          <div style={headlineHintStyle}>
            Przewaga wynosi {winningEdgeVsLoss >= 0 ? "+" : ""}
            {winningEdgeVsLoss.toFixed(2)}. Pokazuje, czy po dobrym starcie dalsza czesc dnia ma lepsza jakosc wyniku.
          </div>
          <div style={commentaryStyle}>{comment}</div>
        </div>

        <div style={bucketGridStyle}>
          {[insight.winningFirstTrade, insight.breakEvenFirstTrade, insight.losingFirstTrade].map((bucket) => (
            <div key={bucket.label} style={{ ...bucketCardStyle, background: bucket.tone }}>
              <SampleBadge days={bucket.days} />
              <div style={bucketLabelStyle}>{bucket.label}</div>
              <div style={{ ...bucketValueStyle, color: bucket.accent }}>{formatMoney(bucket.avgRestOfDay)}</div>
              <div style={bucketMetaStyle}>
                WR reszty dnia {formatPercent(bucket.winRateRestOfDay)}
              </div>
              <div style={bucketMetaStyle}>
                {bucket.positiveDayClosePct.toFixed(1)}% dni z dodatnia reszta dnia
              </div>
              <div style={bucketMetaStyle}>
                {bucket.days} dni, {bucket.tradesAfterFirst} trade&apos;ow po pierwszym
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MidSectionPlaceholders({ trades, breakEvenThreshold }: Props) {
  return (
    <div style={wrapStyle}>
      <FirstTradeImpactBlock trades={trades} breakEvenThreshold={breakEvenThreshold} />
      <WinningStartImpactBlock trades={trades} breakEvenThreshold={breakEvenThreshold} />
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
  minHeight: 240,
};

const headerStyle = {
  padding: "18px 22px",
  borderBottom: "1px solid #eef2f7",
  fontSize: 16,
  fontWeight: 700,
  color: "#111827",
};

const bodyStyle = {
  minHeight: 180,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#94a3b8",
  fontSize: 14,
  background: "rgba(248, 250, 252, 0.68)",
};

const analysisBodyStyle = {
  padding: 20,
  display: "grid",
  gap: 18,
};

const headlineWrapStyle = {
  display: "grid",
  gap: 6,
};

const headlineLabelStyle = {
  fontSize: 12,
  color: "#64748b",
  textTransform: "uppercase" as const,
  letterSpacing: "0.05em",
  fontWeight: 700,
};

const headlineValueStyle = {
  fontSize: 34,
  lineHeight: 1.05,
  fontWeight: 700,
  letterSpacing: "-0.04em",
};

const headlineHintStyle = {
  fontSize: 13,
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

const bucketGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 12,
};

const bucketCardStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  padding: 14,
};

const bucketLabelStyle = {
  fontSize: 12,
  color: "#475569",
  fontWeight: 700,
  marginBottom: 10,
};

const bucketValueStyle = {
  fontSize: 24,
  lineHeight: 1.05,
  fontWeight: 700,
  marginBottom: 6,
};

const bucketMetaStyle = {
  fontSize: 12,
  color: "#64748b",
  lineHeight: 1.45,
};
