import { useEffect, useMemo, useState } from "react";
import {
  runHoldPositionSimulation,
  type HoldPositionSimulation,
  type HoldPositionSimulationTradeRow,
  type Trade,
} from "../api";

type Props = {
  selectedProjectId: number | null;
  trades: Trade[];
};

const GREEN = "#009883";
const RED = "#f33844";
const BLUE = "#2b67f9";

function formatPercent(value?: number | null, digits = 1) {
  if (value === null || value === undefined) return "-";
  return `${value.toFixed(digits)}%`;
}

function formatNumber(value?: number | null, digits = 2) {
  if (value === null || value === undefined) return "-";
  return value.toFixed(digits);
}

function formatMoney(value?: number | null) {
  if (value === null || value === undefined) return "-";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SummaryCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div style={summaryCardStyle}>
      <div style={summaryLabelStyle}>{label}</div>
      <div style={{ ...summaryValueStyle, color: accent }}>{value}</div>
    </div>
  );
}

export default function HoldPositionSimulationCard({ selectedProjectId, trades }: Props) {
  const [selectedMarket, setSelectedMarket] = useState("");
  const [m1File, setM1File] = useState<File | null>(null);
  const [usdPerMovePerLot, setUsdPerMovePerLot] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [simulation, setSimulation] = useState<HoldPositionSimulation | null>(null);

  const markets = useMemo(
    () =>
      [...new Set(
        trades
          .map((trade) => (trade.symbol || "").trim().split(".")[0]?.toUpperCase())
          .filter((value): value is string => Boolean(value))
      )].sort(),
    [trades]
  );

  useEffect(() => {
    if (!selectedProjectId) {
      setSelectedMarket("");
      setSimulation(null);
      return;
    }

    setSelectedMarket((current) => (current && markets.includes(current) ? current : markets[0] ?? ""));
  }, [markets, selectedProjectId]);

  const summary = simulation?.summary ?? null;
  const coveredRows = useMemo(
    () => (simulation?.trade_rows ?? []).filter((row) => row.eligible && row.data_found),
    [simulation]
  );
  const visibleRows = useMemo(
    () =>
      [...coveredRows].sort((left, right) => {
        const outcomeOrder = { tp_hit: 0, sl_hit: 1, ambiguous: 2, neither_hit: 3 };
        const leftOrder = outcomeOrder[left.outcome as keyof typeof outcomeOrder] ?? 9;
        const rightOrder = outcomeOrder[right.outcome as keyof typeof outcomeOrder] ?? 9;
        if (leftOrder !== rightOrder) {
          return leftOrder - rightOrder;
        }
        return (left.minutes_to_tp ?? left.minutes_to_sl ?? Number.POSITIVE_INFINITY) - (right.minutes_to_tp ?? right.minutes_to_sl ?? Number.POSITIVE_INFINITY);
      }),
    [coveredRows]
  );

  async function handleRun() {
    if (!selectedProjectId) {
      setError("Najpierw wybierz projekt.");
      return;
    }
    if (!selectedMarket) {
      setError("Wybierz rynek.");
      return;
    }
    if (!m1File) {
      setError("Wgraj plik M1 z MT5.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      const result = await runHoldPositionSimulation(
        selectedProjectId,
        selectedMarket,
        usdPerMovePerLot,
        m1File
      );
      setSimulation(result);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Nie udalo sie policzyc hold simulation.");
    } finally {
      setLoading(false);
    }
  }

  function getRowTone(row: HoldPositionSimulationTradeRow) {
    if (row.outcome === "tp_hit") {
      return {
        background: "rgba(0, 152, 131, 0.16)",
        accent: GREEN,
      };
    }
    if (row.outcome === "sl_hit") {
      return {
        background: "rgba(243, 56, 68, 0.16)",
        accent: RED,
      };
    }
    return {
      background: "rgba(43, 103, 249, 0.16)",
      accent: BLUE,
    };
  }

  function getOutcomeLabel(row: HoldPositionSimulationTradeRow) {
    if (row.outcome === "tp_hit") {
      return "TP hit";
    }
    if (row.outcome === "sl_hit") {
      return "SL hit";
    }
    if (row.outcome === "ambiguous") {
      return "Ambiguous";
    }
    return "Neither hit";
  }

  function getOutcomeAccent(row: HoldPositionSimulationTradeRow) {
    if (row.outcome === "tp_hit") {
      return GREEN;
    }
    if (row.outcome === "sl_hit") {
      return RED;
    }
    return BLUE;
  }

  return (
    <div style={panelStyle}>
      <div style={headerStyle}>
        <div>
          <div style={titleStyle}>Hold Position Simulation</div>
          <div style={subtitleStyle}>
            Sprawdza, czy po realnym zamknieciu pozycja doszlaby dalej do TP albo SL na dostepnych swiecach M1, bez sztucznego horyzontu czasowego.
          </div>
        </div>
      </div>

      <div style={controlsGridStyle}>
        <label style={{ ...fieldStyle, gridColumn: "1 / -1" }}>
          <span style={fieldLabelStyle}>Rynek</span>
          <select
            value={selectedMarket}
            onChange={(event) => setSelectedMarket(event.target.value)}
            style={inputStyle}
            disabled={!selectedProjectId || markets.length === 0}
          >
            {markets.length === 0 ? <option value="">Brak rynkow</option> : null}
            {markets.map((market) => (
              <option key={market} value={market}>
                {market}
              </option>
            ))}
          </select>
        </label>

        <label style={fieldStyle}>
          <span style={fieldLabelStyle}>Plik M1 z MT5</span>
          <div style={fileFieldStyle}>
            <input
              id="hold-position-m1-upload"
              type="file"
              accept=".csv,.txt"
              onChange={(event) => setM1File(event.target.files?.[0] ?? null)}
              style={{ display: "none" }}
            />
            <label htmlFor="hold-position-m1-upload" style={filePickerButtonStyle}>
              Wybierz plik
            </label>
            <div style={fileNameStyle}>{m1File?.name ?? "Nie wybrano pliku M1"}</div>
          </div>
        </label>

        <label style={fieldStyle}>
          <span style={fieldLabelStyle}>USD per 1.0 move / 1 lot</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={usdPerMovePerLot}
            onChange={(event) => setUsdPerMovePerLot(Number(event.target.value) || 0)}
            style={inputStyle}
          />
        </label>

        <div style={{ ...actionWrapStyle, gridColumn: "1 / -1" }}>
          <button onClick={handleRun} disabled={loading || !selectedProjectId} style={buttonStyle}>
            {loading ? "Liczenie..." : "Uruchom hold simulation"}
          </button>
        </div>
      </div>

      {error ? <div style={errorStyle}>{error}</div> : null}

      {summary ? (
        <div style={coverageBoxStyle}>
          <div style={coverageTitleStyle}>Pokrycie danych M1</div>
          <div style={coverageTextStyle}>
            Kwalifikowane pozycje: <b>{summary.eligible_positions_count}</b>, policzone: <b>{summary.covered_positions_count}</b>, brak pokrycia: <b>{summary.missing_positions_count}</b>
          </div>
          <div style={coverageTextStyle}>
            Zakres pliku M1: <b>{formatDateTime(summary.m1_start)}</b> - <b>{formatDateTime(summary.m1_end)}</b>
          </div>
          <div style={coverageTextStyle}>
            Przelicznik: <b>{formatNumber(summary.usd_per_1_price_move_per_1_lot)}</b> USD per 1.0 move / 1 lot
          </div>
        </div>
      ) : null}

      <div style={summaryGridStyle}>
        <SummaryCard label="TP hit %" value={formatPercent(summary?.tp_hit_pct)} accent={GREEN} />
        <SummaryCard label="TP hit count" value={String(summary?.tp_hit_count ?? 0)} accent={GREEN} />
        <SummaryCard label="SL hit count" value={String(summary?.sl_hit_count ?? 0)} accent={RED} />
        <SummaryCard label="Neither hit" value={String(summary?.neither_hit_count ?? 0)} accent={BLUE} />
        <SummaryCard label="Ambiguous" value={String(summary?.ambiguous_count ?? 0)} accent={BLUE} />
        <SummaryCard label="Avg min to TP" value={formatNumber(summary?.avg_minutes_to_tp)} accent={GREEN} />
        <SummaryCard label="Avg min to SL" value={formatNumber(summary?.avg_minutes_to_sl)} accent={RED} />
      </div>

      <div style={moneyGridStyle}>
        <SummaryCard
          label="Potencjalnie na + do TP"
          value={formatMoney(summary?.total_extra_pnl_to_tp)}
          accent={GREEN}
        />
        <SummaryCard
          label="Potencjalnie na - do SL"
          value={formatMoney(summary?.total_extra_pnl_to_sl)}
          accent={RED}
        />
      </div>

      <div style={insightsRowStyle}>
        <div style={{ ...insightPillStyle, background: "rgba(0, 152, 131, 0.10)", color: GREEN }}>
          Zielone = po realnym zamknieciu pozycja i tak doszla do TP.
        </div>
        <div style={{ ...insightPillStyle, background: "rgba(243, 56, 68, 0.10)", color: RED }}>
          Czerwone = po realnym zamknieciu pozycja doszlaby do SL.
        </div>
        <div style={{ ...insightPillStyle, background: "rgba(43, 103, 249, 0.10)", color: BLUE }}>
          Niebieskie = do konca dostepnych danych nie trafila ani TP, ani SL lub wynik jest ambiguous.
        </div>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle}>Ticket</th>
              <th style={thStyle}>Side</th>
              <th style={thStyle}>Vol</th>
              <th style={thStyle}>Real Close</th>
              <th style={thStyle}>TP</th>
              <th style={thStyle}>SL</th>
              <th style={thStyle}>+ do TP</th>
              <th style={thStyle}>- do SL</th>
              <th style={thStyle}>Outcome</th>
              <th style={thStyle}>Min to TP</th>
              <th style={thStyle}>Min to SL</th>
              <th style={thStyle}>Sim close</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const tone = getRowTone(row);
              return (
                <tr key={`${row.ticket}-${row.close_time}`}>
                  <td style={{ ...tdStyle, background: tone.background }}>{row.ticket}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{row.side ?? "-"}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{formatNumber(row.volume, 2)}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{formatNumber(row.exit_price, 5)}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{formatNumber(row.tp, 5)}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{formatNumber(row.sl, 5)}</td>
                  <td style={{ ...tdStyle, background: tone.background, color: GREEN, fontWeight: 700 }}>
                    {formatMoney(row.extra_pnl_to_tp)}
                  </td>
                  <td style={{ ...tdStyle, background: tone.background, color: RED, fontWeight: 700 }}>
                    {formatMoney(row.extra_pnl_to_sl)}
                  </td>
                  <td style={{ ...tdStyle, background: tone.background, color: getOutcomeAccent(row), fontWeight: 700 }}>
                    {getOutcomeLabel(row)}
                  </td>
                  <td style={{ ...tdStyle, background: tone.background }}>{row.tp_hit ? formatNumber(row.minutes_to_tp) : "-"}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{row.sl_hit ? formatNumber(row.minutes_to_sl) : "-"}</td>
                  <td style={{ ...tdStyle, background: tone.background }}>{formatNumber(row.simulation_close_price, 5)}</td>
                </tr>
              );
            })}
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={12} style={{ ...tdStyle, color: "#94a3b8" }}>
                  Uruchom hold simulation, aby zobaczyc wyniki.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const panelStyle = {
  background: "white",
  borderRadius: 22,
  border: "1px solid #edf0f4",
  boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
  overflow: "hidden",
  padding: 22,
};

const headerStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 16,
  marginBottom: 18,
};

const titleStyle = {
  fontSize: 24,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 6,
};

const subtitleStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.5,
};

const controlsGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 12,
  alignItems: "end",
  marginBottom: 12,
};

const fileActionRowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: 12,
  alignItems: "end",
  marginBottom: 16,
};

const fieldStyle = {
  display: "grid",
  gap: 8,
};

const fieldLabelStyle = {
  fontSize: 12,
  fontWeight: 700,
  color: "#475569",
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em",
};

const inputStyle = {
  width: "100%",
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "#f8fafc",
  color: "#111827",
  fontSize: 14,
};

const fileFieldStyle = {
  display: "grid",
  gridTemplateColumns: "140px minmax(0, 1fr)",
  gap: 10,
  alignItems: "center",
  minWidth: 0,
};

const filePickerButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "#f8fafc",
  color: "#111827",
  fontSize: 14,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap" as const,
};

const fileNameStyle = {
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "#f8fafc",
  color: "#475569",
  fontSize: 13,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap" as const,
};

const actionWrapStyle = {
  display: "flex",
  alignItems: "flex-end",
  justifyContent: "flex-start",
};

const buttonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "11px 16px",
  background: GREEN,
  color: "white",
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
};

const errorStyle = {
  marginBottom: 14,
  padding: "10px 12px",
  borderRadius: 12,
  background: "rgba(243, 56, 68, 0.10)",
  color: RED,
  fontSize: 13,
};

const coverageBoxStyle = {
  marginBottom: 14,
  padding: "12px 14px",
  borderRadius: 14,
  background: "rgba(43, 103, 249, 0.08)",
  border: "1px solid rgba(43, 103, 249, 0.18)",
};

const coverageTitleStyle = {
  fontSize: 13,
  fontWeight: 700,
  color: "#1f2937",
  marginBottom: 6,
};

const coverageTextStyle = {
  fontSize: 13,
  color: "#475569",
  lineHeight: 1.5,
};

const summaryGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: 12,
  marginBottom: 16,
};

const moneyGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 12,
  marginBottom: 16,
};

const summaryCardStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  background: "rgba(248, 250, 252, 0.86)",
  padding: 14,
};

const summaryLabelStyle = {
  fontSize: 12,
  color: "#64748b",
  marginBottom: 8,
};

const summaryValueStyle = {
  fontSize: 24,
  fontWeight: 700,
  lineHeight: 1.05,
};

const insightsRowStyle = {
  display: "flex",
  gap: 12,
  flexWrap: "wrap" as const,
  marginBottom: 14,
};

const insightPillStyle = {
  borderRadius: 999,
  padding: "9px 12px",
  fontSize: 12,
  fontWeight: 700,
};

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse" as const,
};

const thStyle = {
  textAlign: "left" as const,
  padding: "10px 12px",
  borderBottom: "1px solid #e2e8f0",
  fontSize: 12,
  color: "#64748b",
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em",
};

const tdStyle = {
  padding: "10px 12px",
  borderBottom: "1px solid #eef2f7",
  fontSize: 13,
  color: "#1f2937",
};
