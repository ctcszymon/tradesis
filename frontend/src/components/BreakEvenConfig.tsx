type Props = {
  breakEvenThreshold: number;
  maxAverageRiskReward: number;
  onBreakEvenChange: (value: number) => void;
  onMaxAverageRiskRewardChange: (value: number) => void;
};

const BLUE = "#2b67f9";

export default function BreakEvenConfig({
  breakEvenThreshold,
  maxAverageRiskReward,
  onBreakEvenChange,
  onMaxAverageRiskRewardChange
}: Props) {
  return (
    <div style={panelStyle}>
      <h2 style={titleStyle}>Konfiguracja statystyk</h2>

      <div style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 8 }}>
          <span style={labelStyle}>Zakres break even</span>
          <div style={inputWrapStyle}>
            <span style={prefixStyle}>+/-</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={breakEvenThreshold}
              onChange={(event) => {
                const nextValue = Number(event.target.value);
                onBreakEvenChange(Number.isFinite(nextValue) && nextValue >= 0 ? nextValue : 0);
              }}
              style={inputStyle}
            />
            <span style={suffixStyle}>$</span>
          </div>
        </label>

        <label style={{ display: "grid", gap: 8 }}>
          <span style={labelStyle}>Maksymalne R:R do sredniej</span>
          <div style={inputWrapStyle}>
            <span style={prefixStyle}>1:</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={maxAverageRiskReward}
              onChange={(event) => {
                const nextValue = Number(event.target.value);
                onMaxAverageRiskRewardChange(Number.isFinite(nextValue) && nextValue >= 0 ? nextValue : 0);
              }}
              style={inputStyle}
            />
            <span style={suffixStyle}>max</span>
          </div>
        </label>

        <div style={hintStyle}>
          Pozycje z wynikiem netto od `{(-breakEvenThreshold).toFixed(2)}` do `{breakEvenThreshold.toFixed(2)}`
          {" "}sa traktowane jako break even. Do sredniego Risk : Reward trafiaja tylko pozycje z
          R:R nie wiekszym niz `1:{maxAverageRiskReward.toFixed(2)}`.
        </div>
      </div>
    </div>
  );
}

const panelStyle = {
  background: "white",
  border: "1px solid #e8e1d6",
  borderRadius: 18,
  padding: 18,
  boxShadow: "0 10px 30px rgba(77, 63, 44, 0.05)"
};

const titleStyle = {
  marginTop: 0,
  marginBottom: 14,
  color: "#1f2937"
};

const labelStyle = {
  fontSize: 13,
  fontWeight: 600,
  color: "#4b5563"
};

const inputWrapStyle = {
  display: "grid",
  gridTemplateColumns: "44px 1fr 36px",
  alignItems: "center",
  border: "1px solid #d8deea",
  borderRadius: 12,
  overflow: "hidden",
  background: "#f8fafc"
};

const prefixStyle = {
  textAlign: "center" as const,
  color: "#64748b",
  fontWeight: 700,
  fontSize: 13
};

const suffixStyle = {
  textAlign: "center" as const,
  color: BLUE,
  fontWeight: 700,
  fontSize: 13
};

const inputStyle = {
  border: "none",
  outline: "none",
  background: "white",
  padding: "10px 12px",
  fontSize: 14,
  color: "#1f2937"
};

const hintStyle = {
  fontSize: 12,
  lineHeight: 1.45,
  color: "#64748b"
};
