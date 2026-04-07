import { useState } from "react";
import Badge from "./Badge";

type Props = {
  value: number;
  greenCount: number;
  blueCount: number;
  redCount: number;
  scale?: number;
};

type HoveredSegment = {
  label: string;
  count: number;
  color: string;
};

const GREEN = "#009883";
const BLUE = "#2b67f9";
const RED = "#f33844";

export default function Gauge({
  greenCount,
  blueCount,
  redCount,
  scale = 1
}: Props) {
  const [hoveredSegment, setHoveredSegment] = useState<HoveredSegment | null>(null);
  const total = greenCount + blueCount + redCount;
  const gaugeWidth = 120;
  const gaugeHeight = 64;
  const arcPath = "M 16 56 A 44 44 0 0 1 104 56";
  const strokeWidth = 12;
  const segments = [
    {
      key: "wins",
      label: "Winning trades",
      count: greenCount,
      color: GREEN,
      badgeColor: "rgba(0, 152, 131, 0.3)",
      textColor: GREEN
    },
    {
      key: "breakeven",
      label: "Break-even trades",
      count: blueCount,
      color: BLUE,
      badgeColor: "rgba(43, 103, 249, 0.3)",
      textColor: BLUE
    },
    {
      key: "losses",
      label: "Losing trades",
      count: redCount,
      color: RED,
      badgeColor: "rgba(243, 56, 68, 0.3)",
      textColor: RED
    }
  ];

  let currentOffset = 0;
  const arcSegments = segments.map((segment) => {
    const length = total > 0 ? (segment.count / total) * 100 : 0;
    const dashArray = `${length} ${100 - length}`;
    const dashOffset = -currentOffset;
    currentOffset += length;

    return {
      ...segment,
      dashArray,
      dashOffset,
      hasArc: length > 0
    };
  });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        width: gaugeWidth * scale
      }}
    >
      <div style={{ position: "relative", width: gaugeWidth * scale, height: gaugeHeight * scale }}>
        {hoveredSegment ? (
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: -10,
              transform: "translate(-50%, -100%)",
              background: "#111827",
              color: "white",
              padding: "6px 10px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
              boxShadow: "0 10px 30px rgba(15, 23, 42, 0.2)",
              pointerEvents: "none",
              zIndex: 5
            }}
          >
            {hoveredSegment.label}: {hoveredSegment.count}
          </div>
        ) : null}

        <svg
          width={gaugeWidth * scale}
          height={gaugeHeight * scale}
          viewBox={`0 0 ${gaugeWidth} ${gaugeHeight}`}
          style={{ display: "block" }}
        >
          <path
            d={arcPath}
            fill="none"
            stroke="#e5e7eb"
            strokeWidth={strokeWidth}
            strokeLinecap="butt"
            pathLength={100}
          />

          {arcSegments.map((segment) =>
            segment.hasArc ? (
              <path
                key={segment.key}
                d={arcPath}
                fill="none"
                stroke={segment.color}
                strokeWidth={strokeWidth}
                strokeLinecap="butt"
                pathLength={100}
                strokeDasharray={segment.dashArray}
                strokeDashoffset={segment.dashOffset}
                style={{ cursor: "pointer" }}
                onMouseEnter={() =>
                  setHoveredSegment({
                    label: segment.label,
                    count: segment.count,
                    color: segment.color
                  })
                }
                onMouseLeave={() => setHoveredSegment(null)}
              />
            ) : null
          )}
        </svg>
      </div>

      <div style={{ display: "flex", gap: 8, position: "relative", zIndex: 2 }}>
        {arcSegments.map((segment) => (
          <span
            key={segment.key}
            onMouseEnter={() =>
              setHoveredSegment({
                label: segment.label,
                count: segment.count,
                color: segment.color
              })
            }
            onMouseLeave={() => setHoveredSegment(null)}
            style={{ cursor: "pointer" }}
          >
            <Badge value={segment.count} color={segment.badgeColor} textColor={segment.textColor} />
          </span>
        ))}
      </div>
    </div>
  );
}
