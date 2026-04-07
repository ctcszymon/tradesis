import type { Trade } from "../api";

export type LoadImpact = {
  threshold: number;
  lowAvgNet: number;
  highAvgNet: number;
  delta: number;
  lowCount: number;
  highCount: number;
};

export type DurationImpact = {
  threshold: number;
  shortAvgNet: number;
  longAvgNet: number;
  delta: number;
  shortCount: number;
  longCount: number;
};

export function getRiskRewardValue(trade: Trade) {
  const openPrice = trade.open_price;
  const stopLoss = trade.sl;
  const takeProfit = trade.tp;
  const side = trade.side?.toUpperCase();

  if (
    openPrice === null ||
    openPrice === undefined ||
    stopLoss === null ||
    stopLoss === undefined ||
    takeProfit === null ||
    takeProfit === undefined
  ) {
    return null;
  }

  let riskDistance = Math.abs(openPrice - stopLoss);
  let rewardDistance = Math.abs(takeProfit - openPrice);

  if (side === "SELL") {
    riskDistance = Math.abs(stopLoss - openPrice);
    rewardDistance = Math.abs(openPrice - takeProfit);
  }

  if (riskDistance <= 0 || rewardDistance <= 0) {
    return null;
  }

  return rewardDistance / riskDistance;
}

function getTradeIntervals(trades: Trade[]) {
  return trades
    .map((trade) => {
      if (!trade.open_time || !trade.close_time) {
        return null;
      }

      const openTime = new Date(trade.open_time).getTime();
      const closeTime = new Date(trade.close_time).getTime();

      if (Number.isNaN(openTime) || Number.isNaN(closeTime) || closeTime < openTime) {
        return null;
      }

      return {
        openTime,
        closeTime,
        net: trade.net_result ?? 0,
      };
    })
    .filter(
      (
        interval
      ): interval is {
        openTime: number;
        closeTime: number;
        net: number;
      } => interval !== null
    );
}

export function getAverageConcurrentTrades(trades: Trade[]) {
  const intervals = getTradeIntervals(trades);

  if (intervals.length === 0) {
    return 0;
  }

  const concurrentCounts = intervals.map((current) =>
    intervals.reduce((count, candidate) => {
      const overlaps =
        candidate.openTime <= current.closeTime && candidate.closeTime >= current.openTime;
      return overlaps ? count + 1 : count;
    }, 0)
  );

  return concurrentCounts.reduce((sum, count) => sum + count, 0) / concurrentCounts.length;
}

export function getLoadImpact(trades: Trade[]): LoadImpact {
  const intervals = getTradeIntervals(trades);

  if (intervals.length === 0) {
    return {
      threshold: 0,
      lowAvgNet: 0,
      highAvgNet: 0,
      delta: 0,
      lowCount: 0,
      highCount: 0,
    };
  }

  const samples = intervals.map((current) => ({
    concurrentCount: intervals.reduce((count, candidate) => {
      const overlaps =
        candidate.openTime <= current.closeTime && candidate.closeTime >= current.openTime;
      return overlaps ? count + 1 : count;
    }, 0),
    net: current.net,
  }));

  const sortedCounts = [...samples].map((sample) => sample.concurrentCount).sort((a, b) => a - b);
  const threshold = sortedCounts[Math.floor(sortedCounts.length / 2)] ?? 0;

  const lowLoad = samples.filter((sample) => sample.concurrentCount <= threshold);
  const highLoad = samples.filter((sample) => sample.concurrentCount > threshold);
  const average = (group: Array<{ net: number }>) =>
    group.length > 0 ? group.reduce((sum, sample) => sum + sample.net, 0) / group.length : 0;

  const lowAvgNet = average(lowLoad);
  const highAvgNet = average(highLoad);

  return {
    threshold,
    lowAvgNet,
    highAvgNet,
    delta: highAvgNet - lowAvgNet,
    lowCount: lowLoad.length,
    highCount: highLoad.length,
  };
}

export function getDurationImpact(trades: Trade[]): DurationImpact {
  const samples = trades
    .map((trade) => {
      const durationMinutes = trade.duration_minutes ?? null;
      if (durationMinutes === null || durationMinutes === undefined || durationMinutes < 0) {
        return null;
      }

      return {
        durationMinutes,
        net: trade.net_result ?? 0,
      };
    })
    .filter((sample): sample is { durationMinutes: number; net: number } => sample !== null);

  if (samples.length === 0) {
    return {
      threshold: 0,
      shortAvgNet: 0,
      longAvgNet: 0,
      delta: 0,
      shortCount: 0,
      longCount: 0,
    };
  }

  const sortedDurations = [...samples].map((sample) => sample.durationMinutes).sort((a, b) => a - b);
  const threshold = sortedDurations[Math.floor(sortedDurations.length / 2)] ?? 0;
  const shortDuration = samples.filter((sample) => sample.durationMinutes <= threshold);
  const longDuration = samples.filter((sample) => sample.durationMinutes > threshold);
  const average = (group: Array<{ net: number }>) =>
    group.length > 0 ? group.reduce((sum, sample) => sum + sample.net, 0) / group.length : 0;

  const shortAvgNet = average(shortDuration);
  const longAvgNet = average(longDuration);

  return {
    threshold,
    shortAvgNet,
    longAvgNet,
    delta: longAvgNet - shortAvgNet,
    shortCount: shortDuration.length,
    longCount: longDuration.length,
  };
}
