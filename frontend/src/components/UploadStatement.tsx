import { useState } from "react";
import type { StatementFormat } from "../api";

type Props = {
  selectedProjectId: number | null;
  onUpload: (file: File, statementFormat: StatementFormat) => Promise<void>;
};

const GREEN = "#009883";
const BLUE = "#2b67f9";

export default function UploadStatement({ selectedProjectId, onUpload }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [statementFormat, setStatementFormat] = useState<StatementFormat>("mt4");

  async function handleUpload() {
    if (!selectedProjectId) {
      alert("Najpierw wybierz projekt.");
      return;
    }

    if (!file) {
      alert("Najpierw wybierz plik HTML.");
      return;
    }

    try {
      setLoading(true);
      await onUpload(file, statementFormat);
      setFile(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={panelStyle}>
      <h2 style={titleStyle}>Upload statementu</h2>

      <input
        type="file"
        accept=".html,.htm"
        onChange={(e) => setFile(e.target.files?.[0] || null)}
        style={{ marginBottom: 12, color: "#4b5563" }}
      />

      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#6b7280", marginBottom: 8 }}>
          Format statementu
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <label style={getFormatOptionStyle(statementFormat === "mt4")}>
            <input
              type="radio"
              name="statement-format"
              value="mt4"
              checked={statementFormat === "mt4"}
              onChange={() => setStatementFormat("mt4")}
              style={{ display: "none" }}
            />
            <span style={formatLabelStyle}>MT4</span>
          </label>

          <label style={getFormatOptionStyle(statementFormat === "mt5")}>
            <input
              type="radio"
              name="statement-format"
              value="mt5"
              checked={statementFormat === "mt5"}
              onChange={() => setStatementFormat("mt5")}
              style={{ display: "none" }}
            />
            <span style={formatLabelStyle}>MT5</span>
          </label>
        </div>
      </div>

      <div>
        <button onClick={handleUpload} disabled={loading} style={buttonStyle}>
          {loading ? "Importowanie..." : "Wgraj statement"}
        </button>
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

const formatLabelStyle = {
  fontSize: 13,
  fontWeight: 700 as const
};

function getFormatOptionStyle(active: boolean) {
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 68,
    padding: "10px 14px",
    borderRadius: 12,
    border: `1px solid ${active ? BLUE : "#d9dee8"}`,
    background: active ? "rgba(43, 103, 249, 0.12)" : "#f8fafc",
    color: active ? BLUE : "#4b5563",
    cursor: "pointer"
  };
}

const buttonStyle = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "none",
  background: GREEN,
  color: "white",
  cursor: "pointer"
};
