import type { Trade } from "../api";
import StatCard from "./stats/StatCard";
import { isBreakEven } from "../utils/tradeOutcome";
import { getRiskRewardValue } from "../utils/tradeAnalytics";

type Props = {
  trades: Trade[];
  breakEvenThreshold: number;
  maxAverageRiskReward: number;
};

const GREEN = "#009883";

function InfoContent({
  formula,
  comment,
}: {
  formula: string;
  comment: string;
}) {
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

function formatRatio(value: number) {
  return `1:${value.toFixed(value >= 10 ? 1 : 2)}`;
}

function PlaceholderCard({ title }: { title: string }) {
  return (
    <StatCard title={title}>
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#94a3b8",
          fontSize: 14,
          border: "1px dashed rgba(148, 163, 184, 0.3)",
          borderRadius: 16,
          background: "rgba(248, 250, 252, 0.8)"
        }}
      >
        Slot w przygotowaniu
      </div>
    </StatCard>
  );
}

export default function PreparedSlotsRow({
  trades,
  breakEvenThreshold,
  maxAverageRiskReward
}: Props) {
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
  const breakEvenTrades = trades.filter((trade) => {
    const netResult = trade.net_result ?? 0;
    return isBreakEven(netResult, breakEvenThreshold);
  });
  const takeProfitPct =
    tradesWithKnownCloseReason.length > 0
      ? (takeProfitTrades.length / tradesWithKnownCloseReason.length) * 100
      : 0;
  const takeProfitColor = takeProfitPct < 50 ? "#f33844" : GREEN;
  const breakEvenPct = trades.length > 0 ? (breakEvenTrades.length / trades.length) * 100 : 0;
  const positiveStopLossPct =
    stopLossTrades.length > 0
      ? (positiveStopLossTrades.length / stopLossTrades.length) * 100
      : 0;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(4, minmax(220px, 1fr))",
        gap: 16,
        alignItems: "stretch"
      }}
    >
      <StatCard
        title="Sredni Risk : Reward"
        info={
          <InfoContent
            formula="avg R:R = srednia z reward / risk dla pozycji z policzalnym SL i TP"
            comment={`Do sredniej wchodza tylko pozycje z R:R <= 1:${maxAverageRiskReward.toFixed(2)}, zeby odciac anomalie po przesunieciu SL.`}
          />
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1
          }}
        >
          <div
            style={{
              fontSize: 36,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              color: GREEN,
              marginBottom: 10
            }}
          >
            {riskRewardValues.length > 0 ? formatRatio(averageRiskReward) : "-"}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Srednia relacja potencjalnego zysku do ryzyka liczona z open, SL i TP dla pozycji,
            ktore maja komplet tych danych. Do metryki wchodza tylko pozycje z R:R nie wiekszym
            niz 1:{maxAverageRiskReward.toFixed(2)}, zeby odciac anomalie po przesunieciu SL.
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              padding: "6px 10px",
              borderRadius: 999,
              background: "rgba(0, 152, 131, 0.10)",
              color: GREEN,
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {riskRewardValues.length} pozycji z policzalnym R:R
          </div>
        </div>
      </StatCard>
      <StatCard
        title="% pozycji zamknietych na TP"
        info={
          <InfoContent
            formula="% TP = pozycje zamkniete na TP / pozycje z rozpoznanym close reason"
            comment="Liczymy tylko trade'y z rozpoznanym powodem zamkniecia, zeby wynik nie byl znieksztalcony przez brak danych."
          />
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1
          }}
        >
          <div
            style={{
              fontSize: 36,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              color: takeProfitColor,
              marginBottom: 10
            }}
          >
            {tradesWithKnownCloseReason.length > 0 ? `${takeProfitPct.toFixed(2)}%` : "-"}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Odsetek pozycji zamknietych na take profit, liczony tylko dla trade&apos;ow z rozpoznanym
            powodem zamkniecia.
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              padding: "6px 10px",
              borderRadius: 999,
              background: takeProfitPct < 50 ? "rgba(243, 56, 68, 0.10)" : "rgba(0, 152, 131, 0.10)",
              color: takeProfitColor,
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {takeProfitTrades.length} z {tradesWithKnownCloseReason.length} pozycji z close reason
          </div>
        </div>
      </StatCard>
      <StatCard
        title="% pozycji w break even"
        info={
          <InfoContent
            formula="% BE = pozycje z net_result w zakresie BE / wszystkie pozycje"
            comment={`Zakres BE jest brany z ustawienia strony. Aktualnie liczony w przedziale od ${(-breakEvenThreshold).toFixed(2)} do ${breakEvenThreshold.toFixed(2)} USD.`}
          />
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1
          }}
        >
          <div
            style={{
              fontSize: 36,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              color: "#2b67f9",
              marginBottom: 10
            }}
          >
            {trades.length > 0 ? `${breakEvenPct.toFixed(2)}%` : "-"}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Odsetek pozycji konczacych sie na break even, liczony dla wyniku netto w przedziale od{" "}
            {(-breakEvenThreshold).toFixed(2)} do {breakEvenThreshold.toFixed(2)}.
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              padding: "6px 10px",
              borderRadius: 999,
              background: "rgba(43, 103, 249, 0.10)",
              color: "#2b67f9",
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {breakEvenTrades.length} z {trades.length} pozycji w zakresie BE
          </div>
        </div>
      </StatCard>
      <StatCard
        title="% SL zakonczonych zyskiem"
        info={
          <InfoContent
            formula="% dodatnich SL = pozycje zamkniete na SL z dodatnim netem / wszystkie pozycje SL"
            comment="Pokazuje, jak czesto SL byl juz przesuniety na plus i mimo wybicia pozycja konczyla sie zyskiem."
          />
        }
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1
          }}
        >
          <div
            style={{
              fontSize: 36,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              color: GREEN,
              marginBottom: 10
            }}
          >
            {stopLossTrades.length > 0 ? `${positiveStopLossPct.toFixed(2)}%` : "-"}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Odsetek pozycji zamknietych na SL, ktore mimo tego zakonczyly sie dodatnim wynikiem.
          </div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              padding: "6px 10px",
              borderRadius: 999,
              background: "rgba(0, 152, 131, 0.10)",
              color: GREEN,
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {positiveStopLossTrades.length} z {stopLossTrades.length} pozycji SL
          </div>
        </div>
      </StatCard>
    </div>
  );
}

const infoLabelStyle = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: "0.05em",
  textTransform: "uppercase" as const,
  color: "rgba(255,255,255,0.65)",
  marginBottom: 2,
};

const infoFormulaStyle = {
  color: "#93c5fd",
};
