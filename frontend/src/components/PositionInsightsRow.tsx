import type { Trade } from "../api";
import StatCard from "./stats/StatCard";
import {
  getAverageConcurrentTrades,
  getDurationImpact,
  getLoadImpact,
} from "../utils/tradeAnalytics";

type Props = {
  trades: Trade[];
};

const BLUE = "#2b67f9";
const GREEN = "#009883";
const RED = "#f33844";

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

function formatValue(value: number) {
  return value.toFixed(2);
}

function formatDuration(minutes: number) {
  if (minutes >= 60 * 24) {
    const days = minutes / (60 * 24);
    return `${days.toFixed(1)} d`;
  }

  if (minutes >= 60) {
    const hours = minutes / 60;
    return `${hours.toFixed(1)} h`;
  }

  return `${minutes.toFixed(0)} min`;
}

function buildDurationPerformancePoints(trades: Trade[]) {
  return trades
    .map((trade) => {
      const durationMinutes = trade.duration_minutes ?? null;
      const net = trade.net_result ?? null;

      if (
        durationMinutes === null ||
        durationMinutes === undefined ||
        durationMinutes < 0 ||
        net === null ||
        net === undefined
      ) {
        return null;
      }

      return {
        durationMinutes,
        net
      };
    })
    .filter((point): point is { durationMinutes: number; net: number } => point !== null);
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

function DurationPerformanceChart({ trades }: { trades: Trade[] }) {
  const points = buildDurationPerformancePoints(trades);

  if (points.length === 0) {
    return (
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
        Brak danych do wykresu
      </div>
    );
  }

  const width = 420;
  const height = 230;
  const paddingTop = 10;
  const paddingRight = 14;
  const paddingBottom = 50;
  const paddingLeft = 50;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  const maxDuration = Math.max(...points.map((point) => point.durationMinutes), 1);
  const rawMinNet = Math.min(...points.map((point) => point.net), 0);
  const rawMaxNet = Math.max(...points.map((point) => point.net), 0);
  const netRange = rawMaxNet - rawMinNet || 1;
  const paddedMinNet = rawMinNet - netRange * 0.08;
  const paddedMaxNet = rawMaxNet + netRange * 0.08;
  const valueRange = paddedMaxNet - paddedMinNet || 1;

  const projectX = (durationMinutes: number) =>
    paddingLeft + (Math.max(durationMinutes, 0) / maxDuration) * chartWidth;
  const projectY = (net: number) =>
    paddingTop + ((paddedMaxNet - net) / valueRange) * chartHeight;

  const yTicks = createTicks(paddedMinNet, paddedMaxNet, 5);
  const xTickRatios = [0, 0.2, 0.4, 0.6, 0.8, 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
      {yTicks.map((tick) => {
        const y = projectY(tick);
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
            <text x={paddingLeft - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#6b7280">
              {Math.round(tick)}
            </text>
          </g>
        );
      })}

      <line
        x1={paddingLeft}
        x2={width - paddingRight}
        y1={projectY(0)}
        y2={projectY(0)}
        stroke="#cbd5e1"
        strokeWidth="1"
      />

      {points.map((point, index) => (
        <circle
          key={`${point.durationMinutes}-${point.net}-${index}`}
          cx={projectX(point.durationMinutes)}
          cy={projectY(point.net)}
          r="3.6"
          fill={point.net >= 0 ? GREEN : RED}
          fillOpacity="0.7"
        />
      ))}

      {xTickRatios.map((ratio) => {
        const minutes = maxDuration * ratio;
        const x = projectX(minutes);

        return (
          <text
            key={ratio}
            x={x}
            y={height - 12}
            textAnchor={ratio === 0 ? "start" : ratio === 1 ? "end" : "middle"}
            fontSize="11"
            fill="#6b7280"
            transform={`rotate(-45 ${x} ${height - 12})`}
          >
            {formatDuration(minutes)}
          </text>
        );
      })}
    </svg>
  );
}

export default function PositionInsightsRow({ trades }: Props) {
  const averageConcurrentTrades = getAverageConcurrentTrades(trades);
  const loadImpact = getLoadImpact(trades);
  const durationImpact = getDurationImpact(trades);
  const loadImpactColor = loadImpact.delta >= 0 ? GREEN : RED;
  const loadImpactLabel =
    loadImpact.delta >= 0 ? "Wieksza ekspozycja poprawia wynik" : "Wieksza ekspozycja pogarsza wynik";
  const durationImpactColor = durationImpact.delta >= 0 ? GREEN : RED;
  const durationImpactLabel =
    durationImpact.delta >= 0 ? "Dluzsze prowadzenie poprawia wynik" : "Dluzsze prowadzenie pogarsza wynik";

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
        title="Srednia liczba pozycji jednoczesnie"
        info={
          <InfoContent
            formula="avg concurrent = srednia liczba pozycji nakladajacych sie czasowo"
            comment="Kazdy trade jest liczony na przedziale open_time -> close_time, a potem sprawdzamy ile pozycji bylo aktywnych w tym samym czasie."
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
              color: BLUE,
              marginBottom: 10
            }}
          >
            {formatValue(averageConcurrentTrades)}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Srednia liczba pozycji otwartych w tym samym czasie, liczona na podstawie nakladania
            sie przedzialow otwarcia i zamkniecia.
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
            {trades.length} pozycji w analizie
          </div>
        </div>
      </StatCard>

      <StatCard
        title="Wplyw wiekszej liczby pozycji na wynik"
        info={
          <InfoContent
            formula="delta = avg net przy wysokim oblozeniu - avg net przy niskim oblozeniu"
            comment="Prog podzialu jest oparty o mediane concurrent trades. Karta pokazuje, czy wieksza ekspozycja poprawia czy pogarsza sredni wynik."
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
              fontSize: 32,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              color: loadImpactColor,
              marginBottom: 8
            }}
          >
            {loadImpact.delta >= 0 ? "+" : ""}
            {formatValue(loadImpact.delta)}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Roznica w srednim `net` miedzy pozycjami granymi przy niskim i wysokim oblozeniu
            jednoczesnymi trade&apos;ami.
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
              marginBottom: 14
            }}
          >
            <div style={comparisonBoxStyle}>
              <div style={comparisonLabelStyle}>Niskie oblozenie</div>
              <div style={{ ...comparisonValueStyle, color: "#0f172a" }}>{formatValue(loadImpact.lowAvgNet)}</div>
              <div style={comparisonMetaStyle}>
                do {loadImpact.threshold} pozycji, {loadImpact.lowCount} trade&apos;ow
              </div>
            </div>
            <div style={comparisonBoxStyle}>
              <div style={comparisonLabelStyle}>Wysokie oblozenie</div>
              <div style={{ ...comparisonValueStyle, color: loadImpactColor }}>{formatValue(loadImpact.highAvgNet)}</div>
              <div style={comparisonMetaStyle}>
                powyzej {loadImpact.threshold}, {loadImpact.highCount} trade&apos;ow
              </div>
            </div>
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              padding: "6px 10px",
              borderRadius: 999,
              background: loadImpact.delta >= 0 ? "rgba(0, 152, 131, 0.10)" : "rgba(243, 56, 68, 0.10)",
              color: loadImpactColor,
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {loadImpactLabel}
          </div>
        </div>
      </StatCard>
      <StatCard
        title="Wplyw dlugosci prowadzenia na wynik"
        info={
          <InfoContent
            formula="delta = avg net dla dluzszych pozycji - avg net dla krotszych pozycji"
            comment="Prog podzialu jest oparty o mediane duration_minutes. To szybki test, czy zyskowniej trzymasz pozycje dluzej czy krocej."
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
              fontSize: 32,
              fontWeight: 700,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              color: durationImpactColor,
              marginBottom: 8
            }}
          >
            {durationImpact.delta >= 0 ? "+" : ""}
            {formatValue(durationImpact.delta)}
          </div>
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 14 }}>
            Roznica w srednim `net` miedzy krocej i dluzej prowadzonymi pozycjami.
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 10,
              marginBottom: 14
            }}
          >
            <div style={comparisonBoxStyle}>
              <div style={comparisonLabelStyle}>Krotsze pozycje</div>
              <div style={{ ...comparisonValueStyle, color: "#0f172a" }}>{formatValue(durationImpact.shortAvgNet)}</div>
              <div style={comparisonMetaStyle}>
                do {formatDuration(durationImpact.threshold)}, {durationImpact.shortCount} trade&apos;ow
              </div>
            </div>
            <div style={comparisonBoxStyle}>
              <div style={comparisonLabelStyle}>Dluzsze pozycje</div>
              <div style={{ ...comparisonValueStyle, color: durationImpactColor }}>{formatValue(durationImpact.longAvgNet)}</div>
              <div style={comparisonMetaStyle}>
                powyzej {formatDuration(durationImpact.threshold)}, {durationImpact.longCount} trade&apos;ow
              </div>
            </div>
          </div>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              alignSelf: "flex-start",
              padding: "6px 10px",
              borderRadius: 999,
              background: durationImpact.delta >= 0 ? "rgba(0, 152, 131, 0.10)" : "rgba(243, 56, 68, 0.10)",
              color: durationImpactColor,
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {durationImpactLabel}
          </div>
        </div>
      </StatCard>
      <StatCard
        title="Trade duration performance"
        info={
          <InfoContent
            formula="wykres: x = duration_minutes, y = net_result"
            comment="Kazdy punkt to pojedyncza pozycja. Zielone oznacza zysk, czerwone strate. Wykres pomaga znalezc klastry czasu trzymania pozycji."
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
          <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.45, marginBottom: 12 }}>
            Rozklad wyniku pozycji wzgledem czasu jej prowadzenia. Zielone punkty oznaczaja zysk,
            czerwone strate.
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>
            <DurationPerformanceChart trades={trades} />
          </div>
        </div>
      </StatCard>
    </div>
  );
}

const comparisonBoxStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  background: "rgba(248, 250, 252, 0.86)",
  padding: 12
};

const comparisonLabelStyle = {
  fontSize: 12,
  color: "#64748b",
  marginBottom: 6
};

const comparisonValueStyle = {
  fontSize: 22,
  fontWeight: 700,
  lineHeight: 1.05,
  marginBottom: 4
};

const comparisonMetaStyle = {
  fontSize: 11,
  color: "#94a3b8",
  lineHeight: 1.4
};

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
