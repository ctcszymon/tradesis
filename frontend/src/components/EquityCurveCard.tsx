import type { Trade } from "../api";
import { getLocalDayKeyFromDate, parseLocalDayKey } from "../utils/tradeDates";

type Props = {
  trades: Trade[];
};

type ChartPoint = {
  date: Date;
  label: string;
  value: number;
};

const GREEN = "#009883";
const RED = "#f33844";
const BLUE = "#2b67f9";

function formatMoney(value: number) {
  const rounded = Math.round(value);
  return rounded.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  });
}

function formatDateLabel(date: Date) {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit"
  });
}

function normalizeDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function buildDailyCurve(trades: Trade[]): ChartPoint[] {
  const grouped = new Map<string, number>();

  for (const trade of trades) {
    if (!trade.close_time) continue;

    const closeDate = new Date(trade.close_time);
    if (Number.isNaN(closeDate.getTime())) continue;

    const day = normalizeDay(closeDate);
    const key = getLocalDayKeyFromDate(day);
    grouped.set(key, (grouped.get(key) ?? 0) + (trade.net_result ?? 0));
  }

  const sortedKeys = [...grouped.keys()].sort();
  if (sortedKeys.length === 0) {
    return [];
  }

  const start = parseLocalDayKey(sortedKeys[0]);
  const end = parseLocalDayKey(sortedKeys[sortedKeys.length - 1]);
  const points: ChartPoint[] = [];

  let cumulative = 0;
  for (let day = new Date(start); day <= end; day.setDate(day.getDate() + 1)) {
    const currentDay = new Date(day);
    const key = getLocalDayKeyFromDate(currentDay);
    cumulative += grouped.get(key) ?? 0;

    points.push({
      date: currentDay,
      label: formatDateLabel(currentDay),
      value: cumulative
    });
  }

  return points;
}

function createLinePath(
  points: Array<{ x: number; y: number }>
) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
}

function createAreaPath(
  points: Array<{ x: number; y: number }>,
  baselineY: number
) {
  if (points.length === 0) return "";

  const first = points[0];
  const last = points[points.length - 1];

  return [
    `M ${first.x.toFixed(2)} ${baselineY.toFixed(2)}`,
    ...points.map((point) => `L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`),
    `L ${last.x.toFixed(2)} ${baselineY.toFixed(2)}`,
    "Z"
  ].join(" ");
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

export default function EquityCurveCard({ trades }: Props) {
  const curve = buildDailyCurve(trades);

  if (curve.length === 0) {
    return (
      <div
        style={{
          background: "white",
          borderRadius: 22,
          border: "1px solid #edf0f4",
          boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
          overflow: "hidden"
        }}
      >
        <div style={{ padding: "22px 22px 18px", borderBottom: "1px solid #eef2f7" }}>
          <div style={{ fontSize: 14, color: "#111827", fontWeight: 600 }}>
            Daily net cumulative P&amp;L
          </div>
        </div>
        <div
          style={{
            padding: 24,
            color: "#94a3b8",
            fontSize: 14
          }}
        >
          Brak danych do narysowania wykresu.
        </div>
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

  const rawMin = Math.min(0, ...curve.map((point) => point.value));
  const rawMax = Math.max(0, ...curve.map((point) => point.value));
  const range = rawMax - rawMin || 1;
  const padding = range * 0.08;
  const minValue = rawMin - padding;
  const maxValue = rawMax + padding;
  const valueRange = maxValue - minValue || 1;

  const projectPoint = (value: number, index: number) => {
    const x =
      paddingLeft +
      (curve.length === 1 ? chartWidth / 2 : (index / (curve.length - 1)) * chartWidth);
    const y = paddingTop + ((maxValue - value) / valueRange) * chartHeight;
    return { x, y };
  };

  const projectedPoints = curve.map((point, index) => projectPoint(point.value, index));
  const baselineY = projectPoint(0, 0).y;
  const ticks = createTicks(minValue, maxValue, 6);
  const linePath = createLinePath(projectedPoints);
  const areaPath = createAreaPath(projectedPoints, baselineY);

  const xLabelIndexes = Array.from(
    new Set(
      [0, 0.25, 0.5, 0.75, 1].map((ratio) =>
        Math.min(curve.length - 1, Math.round((curve.length - 1) * ratio))
      )
    )
  );

  return (
    <div
      style={{
        background: "white",
        borderRadius: 22,
        border: "1px solid #edf0f4",
        boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
        overflow: "hidden"
      }}
    >
      <div
        style={{
          padding: "22px 22px 18px",
          borderBottom: "1px solid #eef2f7",
          display: "flex",
          alignItems: "center",
          gap: 8
        }}
      >
        <div style={{ fontSize: 14, color: "#111827", fontWeight: 600 }}>
          Daily net cumulative P&amp;L
        </div>
        <div
          style={{
            width: 18,
            height: 18,
            borderRadius: "50%",
            border: "1px solid #cbd5e1",
            color: "#64748b",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 12,
            fontWeight: 700
          }}
        >
          i
        </div>
      </div>

      <div style={{ padding: "18px 18px 14px" }}>
        <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
          <defs>
            <linearGradient id="equityPositiveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={GREEN} stopOpacity="0.36" />
              <stop offset="100%" stopColor={GREEN} stopOpacity="0.10" />
            </linearGradient>
            <linearGradient id="equityNegativeFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={RED} stopOpacity="0.12" />
              <stop offset="100%" stopColor={RED} stopOpacity="0.34" />
            </linearGradient>
            <clipPath id="equityPositiveClip">
              <rect x="0" y="0" width={width} height={baselineY} />
            </clipPath>
            <clipPath id="equityNegativeClip">
              <rect x="0" y={baselineY} width={width} height={height - baselineY} />
            </clipPath>
          </defs>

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
                <text
                  x={paddingLeft - 12}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  fill="#6b7280"
                >
                  {formatMoney(tick)}
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill="url(#equityPositiveFill)" clipPath="url(#equityPositiveClip)" />
          <path d={areaPath} fill="url(#equityNegativeFill)" clipPath="url(#equityNegativeClip)" />

          <line
            x1={paddingLeft}
            x2={width - paddingRight}
            y1={baselineY}
            y2={baselineY}
            stroke="#cbd5e1"
            strokeWidth="1"
          />

          <path
            d={linePath}
            fill="none"
            stroke={BLUE}
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {xLabelIndexes.map((index) => {
            const point = projectedPoints[index];
            return (
              <text
                key={`${curve[index].label}-${index}`}
                x={point.x}
                y={height - 10}
                textAnchor={index === 0 ? "start" : index === curve.length - 1 ? "end" : "middle"}
                fontSize="12"
                fill="#6b7280"
              >
                {curve[index].label}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
