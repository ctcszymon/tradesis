import type { Trade } from "../../api";
import {
  isBreakEven,
  isLoss,
  isTradeBreakEven,
  isTradeLoss,
  isTradeWin,
  isWin,
} from "../../utils/tradeOutcome";
import { getLocalDayKey } from "../../utils/tradeDates";

type AggregateMetrics = {
  label: string;
  tradeCount: number;
  winRate: number;
  avgNet: number;
  totalNet: number;
  avgVolume: number;
};

type TradeRankingItem = {
  label: string;
  ticket: string;
  symbol: string;
  side: string;
  net: number;
  volume: number;
};

function getSessionLabel(openHour?: number | null) {
  if (openHour === null || openHour === undefined) {
    return null;
  }

  if (openHour >= 0 && openHour < 8) {
    return "Sesja azjatycka";
  }

  if (openHour >= 8 && openHour < 16) {
    return "Sesja europejska";
  }

  return "Sesja amerykanska";
}

function buildAggregateRanking(
  trades: Trade[],
  getKey: (trade: Trade) => string | null,
  breakEvenThreshold: number
): AggregateMetrics[] {
  const grouped = new Map<
    string,
    { tradeCount: number; classifiedCount: number; winsCount: number; totalNet: number; volumeSum: number; volumeCount: number }
  >();

  for (const trade of trades) {
    const key = getKey(trade);
    if (!key) continue;

    const net = trade.net_result ?? 0;
    const entry = grouped.get(key) ?? {
      tradeCount: 0,
      classifiedCount: 0,
      winsCount: 0,
      totalNet: 0,
      volumeSum: 0,
      volumeCount: 0,
    };

    entry.tradeCount += 1;
    entry.totalNet += net;
    if (typeof trade.size === "number" && Number.isFinite(trade.size)) {
      entry.volumeSum += trade.size;
      entry.volumeCount += 1;
    }

    if (isTradeWin(trade, breakEvenThreshold)) {
      entry.classifiedCount += 1;
      entry.winsCount += 1;
    } else if (isTradeLoss(trade, breakEvenThreshold)) {
      entry.classifiedCount += 1;
    }

    grouped.set(key, entry);
  }

  return Array.from(grouped.entries())
    .map(([label, entry]) => ({
      label,
      tradeCount: entry.tradeCount,
      winRate: entry.classifiedCount > 0 ? (entry.winsCount / entry.classifiedCount) * 100 : 0,
      avgNet: entry.tradeCount > 0 ? entry.totalNet / entry.tradeCount : 0,
      totalNet: entry.totalNet,
      avgVolume: entry.volumeCount > 0 ? entry.volumeSum / entry.volumeCount : 0,
    }))
    .sort((a, b) => {
      if (b.avgNet !== a.avgNet) return b.avgNet - a.avgNet;
      if (b.winRate !== a.winRate) return b.winRate - a.winRate;
      if (b.tradeCount !== a.tradeCount) return b.tradeCount - a.tradeCount;
      return b.totalNet - a.totalNet;
    });
}

function buildAggregateMetrics(
  trades: Trade[],
  getKey: (trade: Trade) => string | null,
  breakEvenThreshold: number
): AggregateMetrics | null {
  return buildAggregateRanking(trades, getKey, breakEvenThreshold)[0] ?? null;
}

function buildWorstAggregateRanking(
  trades: Trade[],
  getKey: (trade: Trade) => string | null,
  breakEvenThreshold: number
): AggregateMetrics[] {
  return [...buildAggregateRanking(trades, getKey, breakEvenThreshold)].sort((a, b) => {
    if (a.avgNet !== b.avgNet) return a.avgNet - b.avgNet;
    if (a.winRate !== b.winRate) return a.winRate - b.winRate;
    if (a.tradeCount !== b.tradeCount) return a.tradeCount - b.tradeCount;
    return a.totalNet - b.totalNet;
  });
}

function buildWorstAggregateMetrics(
  trades: Trade[],
  getKey: (trade: Trade) => string | null,
  breakEvenThreshold: number
): AggregateMetrics | null {
  return buildWorstAggregateRanking(trades, getKey, breakEvenThreshold)[0] ?? null;
}

export function getTradeStats(trades: Trade[], breakEvenThreshold: number) {
  const totalTrades = trades.length;

  const wins = trades.filter((trade) => isTradeWin(trade, breakEvenThreshold));
  const losses = trades.filter((trade) => isTradeLoss(trade, breakEvenThreshold));
  const breakeven = trades.filter((trade) => isTradeBreakEven(trade, breakEvenThreshold));

  const classifiedTrades = wins.length + losses.length;
  const totalNetProfit = trades.reduce((acc, trade) => acc + (trade.net_result ?? 0), 0);
  const totalProfits = wins.reduce((acc, trade) => acc + (trade.net_result ?? 0), 0);
  const totalLossesAbs = Math.abs(losses.reduce((acc, trade) => acc + (trade.net_result ?? 0), 0));

  const tradeWinPct = classifiedTrades > 0 ? (wins.length / classifiedTrades) * 100 : 0;
  const winSharePct = totalTrades > 0 ? (wins.length / totalTrades) * 100 : 0;
  const breakevenSharePct = totalTrades > 0 ? (breakeven.length / totalTrades) * 100 : 0;
  const lossSharePct = totalTrades > 0 ? (losses.length / totalTrades) * 100 : 0;
  const profitFactor = totalLossesAbs > 0 ? totalProfits / totalLossesAbs : totalProfits > 0 ? 999 : 0;
  const avgWin = wins.length > 0 ? totalProfits / wins.length : 0;
  const avgLoss = losses.length > 0 ? totalLossesAbs / losses.length : 0;
  const avgBreakevenNet =
    breakeven.length > 0
      ? breakeven.reduce((acc, trade) => acc + (trade.net_result ?? 0), 0) / breakeven.length
      : 0;
  const avgWinLossRatio = avgLoss > 0 ? avgWin / avgLoss : 0;
  const expectancyPerTrade = totalTrades > 0 ? totalNetProfit / totalTrades : 0;

  const dayMap = new Map<string, number>();
  for (const trade of trades) {
    if (!trade.open_time) continue;

    const day = getLocalDayKey(trade.open_time);
    if (!day) continue;
    dayMap.set(day, (dayMap.get(day) ?? 0) + (trade.net_result ?? 0));
  }

  const days = Array.from(dayMap.values());
  const winningDays = days.filter((dayNet) => isWin(dayNet, breakEvenThreshold)).length;
  const breakevenDays = days.filter((dayNet) => isBreakEven(dayNet, breakEvenThreshold)).length;
  const losingDays = days.filter((dayNet) => isLoss(dayNet, breakEvenThreshold)).length;
  const classifiedDays = winningDays + losingDays;
  const dayWinPct = classifiedDays > 0 ? (winningDays / classifiedDays) * 100 : 0;

  const bestWeekday = buildAggregateMetrics(trades, (trade) => trade.weekday ?? null, breakEvenThreshold);
  const weekdayRanking = buildAggregateRanking(trades, (trade) => trade.weekday ?? null, breakEvenThreshold);
  const worstWeekday = buildWorstAggregateMetrics(trades, (trade) => trade.weekday ?? null, breakEvenThreshold);
  const worstWeekdayRanking = buildWorstAggregateRanking(trades, (trade) => trade.weekday ?? null, breakEvenThreshold);

  const bestMarket = buildAggregateMetrics(trades, (trade) => trade.symbol ?? null, breakEvenThreshold);
  const marketRanking = buildAggregateRanking(trades, (trade) => trade.symbol ?? null, breakEvenThreshold);
  const worstMarket = buildWorstAggregateMetrics(trades, (trade) => trade.symbol ?? null, breakEvenThreshold);
  const worstMarketRanking = buildWorstAggregateRanking(trades, (trade) => trade.symbol ?? null, breakEvenThreshold);

  const bestSession = buildAggregateMetrics(trades, (trade) => getSessionLabel(trade.open_hour), breakEvenThreshold);
  const sessionRanking = buildAggregateRanking(trades, (trade) => getSessionLabel(trade.open_hour), breakEvenThreshold);
  const worstSession = buildWorstAggregateMetrics(trades, (trade) => getSessionLabel(trade.open_hour), breakEvenThreshold);
  const worstSessionRanking = buildWorstAggregateRanking(trades, (trade) => getSessionLabel(trade.open_hour), breakEvenThreshold);

  const tradeRanking: TradeRankingItem[] = [...trades]
    .sort((a, b) => (b.net_result ?? 0) - (a.net_result ?? 0))
    .map((trade) => ({
      label: trade.symbol ?? "Brak symbolu",
      ticket: String(trade.ticket ?? "-"),
      symbol: trade.symbol ?? "Brak symbolu",
      side: trade.side ?? "-",
      net: trade.net_result ?? 0,
      volume: typeof trade.size === "number" && Number.isFinite(trade.size) ? trade.size : 0,
    }));

  const worstTradeRanking: TradeRankingItem[] = [...tradeRanking].reverse();

  return {
    totalTrades,
    winsCount: wins.length,
    lossesCount: losses.length,
    breakevenCount: breakeven.length,
    totalNetProfit,
    totalProfits,
    totalLossesAbs,
    tradeWinPct,
    winSharePct,
    breakevenSharePct,
    lossSharePct,
    profitFactor,
    avgWin,
    avgLoss,
    avgBreakevenNet,
    avgWinLossRatio,
    expectancyPerTrade,
    winningDays,
    breakevenDays,
    losingDays,
    dayWinPct,
    bestWeekday,
    weekdayRanking,
    worstWeekday,
    worstWeekdayRanking,
    bestMarket,
    marketRanking,
    worstMarket,
    worstMarketRanking,
    bestSession,
    sessionRanking,
    worstSession,
    worstSessionRanking,
    bestTrade: tradeRanking[0] ?? null,
    tradeRanking,
    worstTrade: worstTradeRanking[0] ?? null,
    worstTradeRanking
  };
}
