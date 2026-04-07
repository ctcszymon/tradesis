import { useState, type ReactNode } from "react";

type Props = {
  title: string;
  children: ReactNode;
  info?: ReactNode;
};

export default function StatCard({ title, children, info }: Props) {
  const [showInfo, setShowInfo] = useState(false);

  return (
    <div
      style={{
        background: "linear-gradient(180deg, rgba(255,255,255,0.96), rgba(250,248,244,0.94))",
        borderRadius: 22,
        padding: 22,
        minHeight: 158,
        border: "1px solid rgba(219, 211, 198, 0.92)",
        boxShadow: "0 12px 28px rgba(77, 63, 44, 0.06)",
        display: "flex",
        flexDirection: "column"
      }}
    >
      <div
        style={{
          marginBottom: 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          position: "relative"
        }}
      >
        <div
          style={{
            fontSize: 14,
            color: "#4b5563",
            lineHeight: 1.2
          }}
        >
          {title}
        </div>

        {info ? (
          <div
            style={{ position: "relative", flexShrink: 0 }}
            onMouseEnter={() => setShowInfo(true)}
            onMouseLeave={() => setShowInfo(false)}
          >
            <button
              type="button"
              onClick={() => setShowInfo((current) => !current)}
              style={infoButtonStyle}
              aria-label={`Informacja o metryce: ${title}`}
            >
              i
            </button>

            {showInfo ? <div style={tooltipStyle}>{info}</div> : null}
          </div>
        ) : null}
      </div>

      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>{children}</div>
    </div>
  );
}

const infoButtonStyle = {
  width: 20,
  height: 20,
  borderRadius: 999,
  border: "1px solid rgba(148, 163, 184, 0.62)",
  background: "rgba(248,250,252,0.98)",
  color: "#5b6678",
  fontSize: 12,
  fontWeight: 700,
  lineHeight: "18px",
  cursor: "pointer",
  padding: 0,
};

const tooltipStyle = {
  position: "absolute" as const,
  right: 0,
  top: 28,
  width: 250,
  zIndex: 20,
  padding: "10px 12px",
  borderRadius: 12,
  background: "#111827",
  color: "white",
  boxShadow: "0 14px 30px rgba(15, 23, 42, 0.24)",
  fontSize: 12,
  lineHeight: 1.5,
  whiteSpace: "normal" as const,
};
