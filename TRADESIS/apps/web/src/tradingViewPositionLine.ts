/**
 * Jednowierszowy payload pozycji dla indykatora TRADESIS na TradingView.
 * Format zgodny z kolumną „TV” w tabeli pozycji.
 */

export type TradingViewPositionLineInput = {
  ticket: string;
  symbol: string;
  side: "buy" | "sell";
  volume: number;
  openTime: Date;
  closeTime: Date | null;
  profit: number;
  openPrice?: number;
  closePrice?: number;
  stopLossPrice?: number | null;
};

/** Buduje linię `ticket|symbol|SIDE|openMs|closeMs|...` */
export function buildTradingViewPositionLine(row: TradingViewPositionLineInput): string {
  const openMs = row.openTime.getTime();
  const closeMs = (row.closeTime ?? row.openTime).getTime();
  const openPrice = row.openPrice ?? 0;
  const closePrice = row.closePrice ?? row.openPrice ?? 0;
  const stopLoss = row.stopLossPrice != null && row.stopLossPrice > 0 ? row.stopLossPrice : "-";
  return [
    row.ticket,
    row.symbol,
    row.side.toUpperCase(),
    String(openMs),
    String(closeMs),
    String(openPrice),
    String(closePrice),
    String(stopLoss),
    String(openPrice),
    String(closePrice),
    row.profit.toFixed(2),
    row.volume.toFixed(2),
    Math.abs(row.profit).toFixed(2),
  ].join("|");
}

export async function copyTradingViewPositionLine(line: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(line);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = line;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } finally {
      ta.remove();
    }
    return ok;
  }
}

export function showTradingViewCopiedToast(message = "Skopiowano linię do TradingView"): void {
  const existing = document.querySelector<HTMLElement>(".positions-tv-toast");
  existing?.remove();
  const toast = document.createElement("div");
  toast.className = "positions-tv-toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("positions-tv-toast--visible"));
  setTimeout(() => {
    toast.classList.remove("positions-tv-toast--visible");
    setTimeout(() => toast.remove(), 260);
  }, 1400);
}

const fmtDt = (d: Date) =>
  d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Krótki podgląd pozycji w menu kontekstowym. */
export function formatTradingViewPositionPreview(row: TradingViewPositionLineInput): string {
  const lines = [
    `${row.symbol} · ${row.side.toUpperCase()} · ${row.volume} lot`,
    `Ticket ${row.ticket}`,
    `Open: ${fmtDt(row.openTime)}${row.openPrice ? ` @ ${row.openPrice}` : ""}`,
    `Close: ${row.closeTime ? fmtDt(row.closeTime) : "—"}${row.closePrice ? ` @ ${row.closePrice}` : ""}`,
    `PnL: ${row.profit >= 0 ? "+" : ""}${row.profit.toFixed(2)}`,
  ];
  if (row.stopLossPrice != null && row.stopLossPrice > 0) {
    lines.push(`SL: ${row.stopLossPrice}`);
  }
  return lines.join("\n");
}
