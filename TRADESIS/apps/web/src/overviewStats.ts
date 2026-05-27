/**
 * Agregaty KPI dla Overview — zgodnie z logiką Manticore (`getTradeStats` + klasyfikacja z progiem BE).
 * Klasyfikacja: win (profit > t), loss (profit < -t), break-even (|profit| ≤ t).
 */

export const OVERVIEW_BE_DEFAULT = 0;

export type OverviewStats = {
  breakEvenThreshold: number;
  tradeCount: number;
  wins: number;
  losses: number;
  breakeven: number;
  classifiedCount: number;
  totalNet: number;
  /** Win rate: wins / (wins + losses) × 100 */
  tradeWinPct: number;
  winSharePct: number;
  breakevenSharePct: number;
  lossSharePct: number;
  totalProfits: number;
  totalLossesAbs: number;
  profitFactor: number;
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  avgBreakevenNet: number;
  avgWinLossRatio: number;
  avgWinBarWidth: number;
  avgLossBarWidth: number;
  avgVolume: number;
  tradesWithVolume: number;
  avgVolumeWin: number;
  avgVolumeBreakeven: number;
  avgVolumeLoss: number;
  avgVolumeMax: number;
  maxDrawdown: number;
  recoveryFactor: number;
};

export type RowInput = {
  profit: number;
  openTime: Date;
  /** Brak / null → jak pozycja bez zamknięcia (na końcu chronologii salda). */
  closeTime?: Date | null;
  volume: number;
};

/** Dane pozycji wymagane przez interaktywny wykres w Overview v2. */
export type InteractiveRowInput = RowInput & {
  index: number;
  symbol: string;
};

/** Klasyfikacja jak Manticore `isWin` / `isLoss` / `isBreakEven` na samym net. */
export const classifyNet = (profit: number, beUsd: number): "win" | "loss" | "be" => {
  if (profit >= -beUsd && profit <= beUsd) return "be";
  if (profit > beUsd) return "win";
  return "loss";
};

/**
 * @param rows pozycje (po filtrach)
 * @param breakEvenUsd tolerancja BE w USD (jak w Manticore); 0 = tylko dokładnie 0.
 */
export function computeOverviewStats(rows: RowInput[], breakEvenUsd: number): OverviewStats {
  const t = Math.max(0, breakEvenUsd);
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let totalNet = 0;
  let totalProfits = 0;
  let totalLossesAbs = 0;

  let running = 0;
  let peak = 0;
  let maxDd = 0;

  let volSumAll = 0;
  let volNAll = 0;
  let vw = 0;
  let cw = 0;
  let vl = 0;
  let cl = 0;
  let vb = 0;
  let cb = 0;

  for (const r of rows) {
    const p = r.profit;
    totalNet += p;
    running += p;
    peak = Math.max(peak, running);
    maxDd = Math.max(maxDd, peak - running);

    const cat = classifyNet(p, t);
    if (cat === "win") {
      wins += 1;
      totalProfits += p;
    } else if (cat === "loss") {
      losses += 1;
      totalLossesAbs += Math.abs(p);
    } else {
      breakeven += 1;
    }

    if (typeof r.volume === "number" && Number.isFinite(r.volume)) {
      volSumAll += r.volume;
      volNAll += 1;
      if (cat === "win") {
        vw += r.volume;
        cw += 1;
      } else if (cat === "loss") {
        vl += r.volume;
        cl += 1;
      } else {
        vb += r.volume;
        cb += 1;
      }
    }
  }

  const tradeCount = rows.length;
  const classifiedCount = wins + losses;
  const tradeWinPct = classifiedCount > 0 ? (wins / classifiedCount) * 100 : 0;
  const winSharePct = tradeCount > 0 ? (wins / tradeCount) * 100 : 0;
  const breakevenSharePct = tradeCount > 0 ? (breakeven / tradeCount) * 100 : 0;
  const lossSharePct = tradeCount > 0 ? (losses / tradeCount) * 100 : 0;

  const profitFactor =
    totalLossesAbs > 0 ? totalProfits / totalLossesAbs : totalProfits > 0 ? 999 : 0;
  const expectancy = tradeCount > 0 ? totalNet / tradeCount : 0;
  const avgWin = wins > 0 ? totalProfits / wins : 0;
  const avgLoss = losses > 0 ? totalLossesAbs / losses : 0;

  const beRows = rows.filter((r) => classifyNet(r.profit, t) === "be");
  const avgBreakevenNet =
    beRows.length > 0 ? beRows.reduce((s, r) => s + r.profit, 0) / beRows.length : 0;

  const avgWinLossRatio = avgLoss > 0 ? avgWin / avgLoss : 0;
  const avgWinLossTotal = Math.max(avgWin + avgLoss, 0.0001);
  const avgWinShare = avgWinLossTotal > 0 ? (avgWin / avgWinLossTotal) * 100 : 0;
  const hasAvgWinAndLoss = avgWin > 0 && avgLoss > 0;
  const avgWinBarWidth = hasAvgWinAndLoss
    ? Math.max(18, Math.min(82, avgWinShare))
    : avgWin > 0
      ? 100
      : 0;
  const avgLossBarWidth = hasAvgWinAndLoss ? 100 - avgWinBarWidth : avgLoss > 0 ? 100 : 0;

  const avgVolume = volNAll > 0 ? volSumAll / volNAll : 0;
  const avgVolumeWin = cw > 0 ? vw / cw : 0;
  const avgVolumeBreakeven = cb > 0 ? vb / cb : 0;
  const avgVolumeLoss = cl > 0 ? vl / cl : 0;
  const avgVolumeMax = Math.max(avgVolumeWin, avgVolumeBreakeven, avgVolumeLoss, 0.0001);

  const recoveryFactor = maxDd > 0 ? totalNet / maxDd : totalNet > 0 ? 999 : 0;

  return {
    breakEvenThreshold: t,
    tradeCount,
    wins,
    losses,
    breakeven,
    classifiedCount,
    totalNet,
    tradeWinPct,
    winSharePct,
    breakevenSharePct,
    lossSharePct,
    totalProfits,
    totalLossesAbs,
    profitFactor,
    expectancy,
    avgWin,
    avgLoss,
    avgBreakevenNet,
    avgWinLossRatio,
    avgWinBarWidth,
    avgLossBarWidth,
    avgVolume,
    tradesWithVolume: volNAll,
    avgVolumeWin,
    avgVolumeBreakeven,
    avgVolumeLoss,
    avgVolumeMax,
    maxDrawdown: maxDd,
    recoveryFactor,
  };
}

export type BalanceChartModel = {
  chartLeft: number;
  chartRight: number;
  chartTop: number;
  chartBottom: number;
  /** Krzywa salda: punkt 0 = saldo przed pierwszą pozycją (kapitał początkowy), kolejne = po kolejnych trade’ach w czasie. */
  polylinePoints: string;
  yTicks: { value: number; y: number }[];
  minY: number;
  maxY: number;
  /** Wartość salda na osi Y użyta jako linia referencyjna (kapitał początkowy). */
  startingBalanceUsd: number;
};

export type InteractiveBalancePoint = {
  x: number;
  y: number;
  index: number;
  symbol: string;
  profit: number;
  balanceAfter: number;
  timeLabel: string;
  classification: "win" | "loss" | "be";
};

export type InteractiveBalanceChartModel = BalanceChartModel & {
  points: InteractiveBalancePoint[];
};

/**
 * Wykres salda rachunku jak w Manticore: **kapitał początkowy + skumulowany PnL** pozycji
 * (chronologicznie po dacie otwarcia). Bez osobnych wpłat/wypłat z HTML — to przybliżenie salda.
 *
 * @param startingBalanceUsd saldo przed pierwszą pozycją na wykresie; `0` = krzywa od zera (sam skumulowany PnL).
 */
/**
 * Kolejność jak wyciąg z MT: zdarzenie salda przy **zamknięciu**; brak close → na koniec (otwarte / brak daty).
 * Sortowanie leksykalne: [0, closeTime] przed [1, openTime].
 */
const rowBalanceSortKey = (r: RowInput): [number, number] => {
  const c = r.closeTime?.getTime();
  if (c != null && !Number.isNaN(c)) return [0, c];
  return [1, r.openTime.getTime()];
};

/**
 * Saldo na wykresie naliczane w kolejności zamknięć — przybliżenie przebiegu salda konta (bez wpłat/wypłat).
 */
export function buildBalanceChartModel(rows: RowInput[], startingBalanceUsd: number): BalanceChartModel | null {
  if (!rows.length) return null;
  const start = Number.isFinite(startingBalanceUsd) ? startingBalanceUsd : 0;
  const sorted = [...rows].sort((a, b) => {
    const ka = rowBalanceSortKey(a);
    const kb = rowBalanceSortKey(b);
    if (ka[0] !== kb[0]) return ka[0] - kb[0];
    return ka[1] - kb[1];
  });
  const chartLeft = 86;
  const chartRight = 1550;
  const chartTop = 24;
  const chartBottom = 248;

  let cum = 0;
  const balances: number[] = [start];
  for (const r of sorted) {
    cum += r.profit;
    balances.push(start + cum);
  }

  const rawMin = Math.min(...balances);
  const rawMax = Math.max(...balances);
  const rawRange = Math.max(rawMax - rawMin, 1);
  const pad = rawRange * 0.12;
  const maxY = rawMax + pad;
  const minY = rawMin - pad;
  const yRange = Math.max(maxY - minY, 1);

  const pointCount = balances.length;
  const points: string[] = [];
  balances.forEach((bal, i) => {
    const x =
      pointCount <= 1 ? chartLeft : chartLeft + (i / Math.max(pointCount - 1, 1)) * (chartRight - chartLeft);
    const y = chartBottom - ((bal - minY) / yRange) * (chartBottom - chartTop);
    points.push(`${x},${y}`);
  });

  if (points.length === 1) {
    const [, y] = points[0].split(",");
    points.push(`${chartRight},${y}`);
  }

  const yTicks = Array.from({ length: 5 }, (_, index) => {
    const value = maxY - (index * (maxY - minY)) / 4;
    const y = chartTop + (index * (chartBottom - chartTop)) / 4;
    return { value, y };
  });

  return {
    chartLeft,
    chartRight,
    chartTop,
    chartBottom,
    polylinePoints: points.join(" "),
    yTicks,
    minY,
    maxY,
    startingBalanceUsd: start,
  };
}

/**
 * Rozszerzona wersja modelu wykresu do interakcji hover/focus (Overview v2).
 * Zwraca punkty odpowiadające pojedynczym trade'om po sortowaniu "zdarzeń salda".
 */
export function buildInteractiveBalanceChartModel(
  rows: InteractiveRowInput[],
  startingBalanceUsd: number,
  breakEvenUsd: number,
): InteractiveBalanceChartModel | null {
  const base = buildBalanceChartModel(rows, startingBalanceUsd);
  if (!base || rows.length === 0) return null;

  const sorted = [...rows].sort((a, b) => {
    const ka = rowBalanceSortKey(a);
    const kb = rowBalanceSortKey(b);
    if (ka[0] !== kb[0]) return ka[0] - kb[0];
    return ka[1] - kb[1];
  });

  const pointsRaw = base.polylinePoints.split(" ");
  if (pointsRaw.length <= 1) {
    return { ...base, points: [] };
  }

  const points: InteractiveBalancePoint[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const pair = pointsRaw[i + 1];
    if (!pair) continue;
    const [xRaw, yRaw] = pair.split(",");
    const x = Number(xRaw);
    const y = Number(yRaw);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const row = sorted[i];
    const c = classifyNet(row.profit, Math.max(0, breakEvenUsd));
    const date = row.closeTime ?? row.openTime;
    points.push({
      x,
      y,
      index: row.index,
      symbol: row.symbol,
      profit: row.profit,
      balanceAfter: startingBalanceUsd + sorted.slice(0, i + 1).reduce((s, r) => s + r.profit, 0),
      timeLabel: Number.isFinite(date.getTime()) ? date.toISOString() : "-",
      classification: c,
    });
  }

  return {
    ...base,
    points,
  };
}
