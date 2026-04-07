import { useEffect, useMemo, useState } from "react";
import type { Trade } from "../api";
import { isBreakEven, isLoss, isWin } from "../utils/tradeOutcome";
import { getLocalDayKey } from "../utils/tradeDates";

type Props = {
  trades: Trade[];
  breakEvenThreshold: number;
};

type SimulatorMode = "statement" | "manual";

type ManualGeometry = {
  winRatePct: number;
  breakEvenPct: number;
  avgRR: number;
  winStdDevR: number;
  lossStdDevR: number;
  tradesPerDay: number;
  riskPerTradePct: number;
};

type ChallengeRules = {
  accountSize: number;
  profitTargetPct: number;
  maxDailyLossPct: number;
  maxLossPct: number;
  minimumTradingDays: number;
  challengeFee: number;
  activationFee: number;
  payoutSplitPct: number;
  estimatedFirstPayout: number;
};

type StatementGeometry = {
  tradeCount: number;
  tradingDays: number;
  winRatePct: number;
  breakEvenPct: number;
  lossRatePct: number;
  avgRR: number;
  avgTradesPerDay: number;
  avgWin: number;
  avgLossAbs: number;
  winStdDevR: number;
  lossStdDevR: number;
  normalizedMultiples: number[];
  dayTradeCounts: number[];
  dayBlocks: number[][];
};

type SimulationStatus = "passed" | "failed" | "unresolved";

type ChallengeResult = {
  status: SimulationStatus;
  passed: boolean;
  failReason: string | null;
  finalPnL: number;
  tradesTaken: number;
  tradingDays: number;
  targetReachedAtTrade: number | null;
};

type MonteCarloSummary = {
  passRatePct: number;
  failRatePct: number;
  unresolvedRatePct: number;
  resolvedRatePct: number;
  avgFinalPnL: number;
  avgTradesTaken: number;
  avgTradingDays: number;
  mostCommonFailReason: string;
  netExpectedValue: number;
};

type PathPoint = {
  index: number;
  equity: number;
};

type SimulatedPath = {
  points: PathPoint[];
  status: SimulationStatus;
};

const GREEN = "#009883";
const RED = "#f33844";
const BLUE = "#2b67f9";
const PURPLE = "#6d4aff";

function createSeededRandom(seed: number) {
  let current = seed >>> 0;
  return () => {
    current += 0x6d2b79f5;
    let result = Math.imul(current ^ (current >>> 15), 1 | current);
    result ^= result + Math.imul(result ^ (result >>> 7), 61 | result);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

function formatMoney(value: number) {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

function getTradeTimeValue(trade: Trade) {
  const raw = trade.close_time ?? trade.open_time ?? null;
  if (!raw) return Number.POSITIVE_INFINITY;
  const time = new Date(raw).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function calculateStandardDeviation(values: number[]) {
  if (values.length <= 1) {
    return 0;
  }

  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;

  return Math.sqrt(variance);
}

function sampleNormal(mean: number, standardDeviation: number, random: () => number) {
  if (standardDeviation <= 0) {
    return mean;
  }

  const u1 = Math.max(random(), 1e-8);
  const u2 = Math.max(random(), 1e-8);
  const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z0 * standardDeviation;
}

function deriveStatementGeometry(trades: Trade[], breakEvenThreshold: number): StatementGeometry {
  const wins = trades.filter((trade) => isWin(trade.net_result ?? 0, breakEvenThreshold));
  const losses = trades.filter((trade) => isLoss(trade.net_result ?? 0, breakEvenThreshold));
  const breakEvenTrades = trades.filter((trade) => isBreakEven(trade.net_result ?? 0, breakEvenThreshold));

  const totalTrades = trades.length;
  const avgLossAbs =
    losses.length > 0
      ? Math.abs(losses.reduce((sum, trade) => sum + (trade.net_result ?? 0), 0) / losses.length)
      : 1;
  const avgWin =
    wins.length > 0
      ? wins.reduce((sum, trade) => sum + (trade.net_result ?? 0), 0) / wins.length
      : 0;
  const avgRR = avgLossAbs > 0 ? avgWin / avgLossAbs : 0;

  const normalizationBase = Math.max(avgLossAbs, 0.0001);
  const normalizedMultiples = trades.map((trade) => (trade.net_result ?? 0) / normalizationBase);
  const sortedTrades = [...trades].sort((left, right) => getTradeTimeValue(left) - getTradeTimeValue(right));
  const dayBlockMap = new Map<string, number[]>();

  for (const trade of sortedTrades) {
    const key = getLocalDayKey(trade.open_time ?? trade.close_time);
    if (!key) continue;

    const currentBlock = dayBlockMap.get(key) ?? [];
    currentBlock.push((trade.net_result ?? 0) / normalizationBase);
    dayBlockMap.set(key, currentBlock);
  }

  const dayBlocks = [...dayBlockMap.values()].filter((dayBlock) => dayBlock.length > 0);
  const dayTradeCounts = dayBlocks.map((dayBlock) => dayBlock.length);
  const winMultiples = wins.map((trade) => (trade.net_result ?? 0) / normalizationBase);
  const lossMultiples = losses.map((trade) => Math.abs(trade.net_result ?? 0) / normalizationBase);

  return {
    tradeCount: totalTrades,
    tradingDays: dayTradeCounts.length,
    winRatePct: totalTrades > 0 ? (wins.length / totalTrades) * 100 : 0,
    breakEvenPct: totalTrades > 0 ? (breakEvenTrades.length / totalTrades) * 100 : 0,
    lossRatePct: totalTrades > 0 ? (losses.length / totalTrades) * 100 : 0,
    avgRR,
    avgTradesPerDay: dayTradeCounts.length > 0 ? dayTradeCounts.reduce((sum, count) => sum + count, 0) / dayTradeCounts.length : 0,
    avgWin,
    avgLossAbs,
    winStdDevR: calculateStandardDeviation(winMultiples),
    lossStdDevR: calculateStandardDeviation(lossMultiples),
    normalizedMultiples: normalizedMultiples.length > 0 ? normalizedMultiples : [0],
    dayTradeCounts: dayTradeCounts.length > 0 ? dayTradeCounts : [1],
    dayBlocks: dayBlocks.length > 0 ? dayBlocks : [[0]],
  };
}

function sampleTradeMultiple(
  mode: SimulatorMode,
  geometry: StatementGeometry,
  manual: ManualGeometry,
  random: () => number
) {
  if (mode === "statement") {
    const pool = geometry.normalizedMultiples;
    return pool[Math.floor(random() * pool.length)] ?? 0;
  }

  const roll = random() * 100;
  if (roll < manual.winRatePct) {
    return Math.max(0.05, sampleNormal(manual.avgRR, manual.winStdDevR, random));
  }

  if (roll < manual.winRatePct + manual.breakEvenPct) {
    return 0;
  }

  return -Math.max(0.05, sampleNormal(1, manual.lossStdDevR, random));
}

function sampleStatementDayBlock(geometry: StatementGeometry, random: () => number) {
  const pool = geometry.dayBlocks;
  return pool[Math.floor(random() * pool.length)] ?? [0];
}

function sampleTradesPerDay(
  mode: SimulatorMode,
  geometry: StatementGeometry,
  manual: ManualGeometry,
  random: () => number
) {
  if (mode === "statement") {
    const pool = geometry.dayTradeCounts;
    return Math.max(1, Math.round(pool[Math.floor(random() * pool.length)] ?? 1));
  }

  return Math.max(1, Math.round(manual.tradesPerDay));
}

function evaluateChallengePath(
  mode: SimulatorMode,
  geometry: StatementGeometry,
  manual: ManualGeometry,
  rules: ChallengeRules,
  maxTradesToSimulate: number,
  seed: number
): ChallengeResult {
  return simulateChallengeRun(
    mode,
    geometry,
    manual,
    rules,
    maxTradesToSimulate,
    seed,
    false
  );
}

function simulateChallengeRun(
  mode: SimulatorMode,
  geometry: StatementGeometry,
  manual: ManualGeometry,
  rules: ChallengeRules,
  maxTradesToSimulate: number,
  seed: number,
  collectPoints: boolean
): ChallengeResult & { points: PathPoint[] } {
  const random = createSeededRandom(seed);
  const riskAmount = rules.accountSize * (manual.riskPerTradePct / 100);
  const profitTargetAmount = rules.accountSize * (rules.profitTargetPct / 100);
  const maxDailyLossAmount = rules.accountSize * (rules.maxDailyLossPct / 100);
  const maxLossAmount = rules.accountSize * (rules.maxLossPct / 100);

  const points: PathPoint[] = [];
  let cumulativePnL = 0;
  let tradesTaken = 0;
  let tradingDays = 0;
  let targetReachedAtTrade: number | null = null;
  let status: SimulationStatus = "unresolved";
  let failReason: string | null = null;

  while (tradesTaken < maxTradesToSimulate && status === "unresolved") {
    tradingDays += 1;
    let dayPnL = 0;

    const processTrade = (multiple: number) => {
      const pnl = multiple * riskAmount;

      cumulativePnL += pnl;
      dayPnL += pnl;
      tradesTaken += 1;

      if (collectPoints) {
        points.push({
          index: tradesTaken,
          equity: cumulativePnL,
        });
      }

      if (targetReachedAtTrade === null && cumulativePnL >= profitTargetAmount) {
        targetReachedAtTrade = tradesTaken;
      }

      if (cumulativePnL <= -maxLossAmount) {
        status = "failed";
        failReason = "Max Loss breached";
        return;
      }

      if (cumulativePnL >= profitTargetAmount && tradingDays >= rules.minimumTradingDays) {
        status = "passed";
      }
    };

    if (mode === "statement") {
      const dayBlock = sampleStatementDayBlock(geometry, random);
      for (const multiple of dayBlock) {
        if (tradesTaken >= maxTradesToSimulate || status !== "unresolved") {
          break;
        }
        processTrade(multiple);
      }
    } else {
      const tradesToday = sampleTradesPerDay(mode, geometry, manual, random);
      for (let index = 0; index < tradesToday && tradesTaken < maxTradesToSimulate; index += 1) {
        if (status !== "unresolved") {
          break;
        }

        const multiple = sampleTradeMultiple(mode, geometry, manual, random);
        processTrade(multiple);
      }
    }

    if (status !== "unresolved") {
      break;
    }

    if (dayPnL <= -maxDailyLossAmount) {
      status = "failed";
      failReason = "Max Daily Loss breached (approx)";
      break;
    }
  }

  const didPass = ["passed"].includes(status);

  return {
    status,
    passed: didPass,
    failReason,
    finalPnL: cumulativePnL,
    tradesTaken,
    tradingDays,
    targetReachedAtTrade,
    points,
  };
}

function runMonteCarlo(
  mode: SimulatorMode,
  geometry: StatementGeometry,
  manual: ManualGeometry,
  rules: ChallengeRules,
  runs: number,
  maxTradesToSimulate: number,
  seed: number
): MonteCarloSummary {
  if (runs <= 0) {
    return {
      passRatePct: 0,
      failRatePct: 0,
      unresolvedRatePct: 0,
      resolvedRatePct: 0,
      avgFinalPnL: 0,
      avgTradesTaken: 0,
      avgTradingDays: 0,
      mostCommonFailReason: "-",
      netExpectedValue: 0,
    };
  }

  const failReasons = new Map<string, number>();
  const results = Array.from({ length: runs }, (_, index) =>
    evaluateChallengePath(mode, geometry, manual, rules, maxTradesToSimulate, seed + index * 17)
  );

  let passCount = 0;
  let failCount = 0;
  let unresolvedCount = 0;
  let totalFinalPnL = 0;
  let totalTradesTaken = 0;
  let totalTradingDays = 0;

  for (const result of results) {
    totalFinalPnL += result.finalPnL;
    totalTradesTaken += result.tradesTaken;
    totalTradingDays += result.tradingDays;

    if (result.status === "passed") {
      passCount += 1;
    } else if (result.status === "failed") {
      failCount += 1;
      const key = result.failReason ?? "Unknown";
      failReasons.set(key, (failReasons.get(key) ?? 0) + 1);
    } else {
      unresolvedCount += 1;
    }
  }

  const passRate = passCount / runs;
  const failRate = failCount / runs;
  const unresolvedRate = unresolvedCount / runs;
  const estimatedNetValue =
    passRate * ((rules.estimatedFirstPayout * (rules.payoutSplitPct / 100)) - rules.activationFee) -
    rules.challengeFee;

  return {
    passRatePct: passRate * 100,
    failRatePct: failRate * 100,
    unresolvedRatePct: unresolvedRate * 100,
    resolvedRatePct: (1 - unresolvedRate) * 100,
    avgFinalPnL: totalFinalPnL / runs,
    avgTradesTaken: totalTradesTaken / runs,
    avgTradingDays: totalTradingDays / runs,
    mostCommonFailReason: [...failReasons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "-",
    netExpectedValue: estimatedNetValue,
  };
}

function buildSimulationPath(
  mode: SimulatorMode,
  geometry: StatementGeometry,
  manual: ManualGeometry,
  rules: ChallengeRules,
  tradesToSimulate: number,
  seed: number
): SimulatedPath {
  const result = simulateChallengeRun(
    mode,
    geometry,
    manual,
    rules,
    tradesToSimulate,
    seed,
    true
  );

  return {
    points: result.points,
    status: result.status,
  };
}

function createLinePath(points: Array<{ x: number; y: number }>) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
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

function PathChart({
  paths,
  rules,
}: {
  paths: SimulatedPath[];
  rules: ChallengeRules;
}) {
  const nonEmptyPaths = paths.filter((path) => path.points.length > 0);

  if (nonEmptyPaths.length === 0) {
    return <div style={emptyChartStyle}>Brak danych do wykresu.</div>;
  }

  const width = 980;
  const height = 320;
  const paddingTop = 20;
  const paddingRight = 18;
  const paddingBottom = 42;
  const paddingLeft = 72;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  const target = rules.accountSize * (rules.profitTargetPct / 100);
  const maxLoss = -rules.accountSize * (rules.maxLossPct / 100);

  const flattenedPoints = nonEmptyPaths.flatMap((path) => path.points);
  const longestPathLength = Math.max(...nonEmptyPaths.map((path) => path.points.length));
  const allValues = [...flattenedPoints.map((point) => point.equity), 0, target, maxLoss];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const range = rawMax - rawMin || 1;
  const minValue = rawMin - range * 0.08;
  const maxValue = rawMax + range * 0.08;
  const valueRange = maxValue - minValue || 1;

  const project = (value: number, index: number) => ({
    x:
      paddingLeft +
      (longestPathLength === 1 ? chartWidth / 2 : (index / (longestPathLength - 1)) * chartWidth),
    y: paddingTop + ((maxValue - value) / valueRange) * chartHeight,
  });

  const projectedPaths = nonEmptyPaths.map((path) => ({
    status: path.status,
    points: path.points.map((point, index) => project(point.equity, index)),
  }));
  const ticks = createTicks(minValue, maxValue, 6);
  const targetY = project(target, 0).y;
  const maxLossY = project(maxLoss, 0).y;
  const zeroY = project(0, 0).y;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }}>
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
            <text x={paddingLeft - 10} y={y + 4} textAnchor="end" fontSize="12" fill="#6b7280">
              {formatMoney(tick)}
            </text>
          </g>
        );
      })}

      <line x1={paddingLeft} x2={width - paddingRight} y1={zeroY} y2={zeroY} stroke="#cbd5e1" strokeWidth="1" />
      <line x1={paddingLeft} x2={width - paddingRight} y1={targetY} y2={targetY} stroke={GREEN} strokeWidth="1.5" strokeDasharray="8 5" />
      <line x1={paddingLeft} x2={width - paddingRight} y1={maxLossY} y2={maxLossY} stroke={RED} strokeWidth="1.5" strokeDasharray="8 5" />

      {projectedPaths.map((path, index) => (
        <path
          key={`path-${index}`}
          d={createLinePath(path.points)}
          fill="none"
          stroke={path.status === "passed" ? GREEN : path.status === "failed" ? RED : BLUE}
          strokeOpacity={index === 0 ? 0.85 : 0.12}
          strokeWidth={index === 0 ? 2.2 : 1.35}
        />
      ))}

      <text x={width - paddingRight} y={targetY - 8} textAnchor="end" fontSize="12" fill={GREEN}>
        Profit Target
      </text>
      <text x={width - paddingRight} y={maxLossY - 8} textAnchor="end" fontSize="12" fill={RED}>
        Max Loss
      </text>

      <text x={paddingLeft} y={height - 10} textAnchor="start" fontSize="12" fill="#6b7280">
        1
      </text>
      <text x={width - paddingRight} y={height - 10} textAnchor="end" fontSize="12" fill="#6b7280">
        {longestPathLength}
      </text>
    </svg>
  );
}

function RuleCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div style={ruleCardStyle}>
      <div style={ruleLabelStyle}>{label}</div>
      <div style={{ ...ruleValueStyle, color: accent }}>{value}</div>
    </div>
  );
}

export default function FTMOChallengeSimulatorCard({ trades, breakEvenThreshold }: Props) {
  const statementGeometry = useMemo(
    () => deriveStatementGeometry(trades, breakEvenThreshold),
    [trades, breakEvenThreshold]
  );

  const [mode, setMode] = useState<SimulatorMode>("statement");
  const [rules, setRules] = useState<ChallengeRules>({
    accountSize: 100000,
    profitTargetPct: 10,
    maxDailyLossPct: 5,
    maxLossPct: 10,
    minimumTradingDays: 4,
    challengeFee: 49,
    activationFee: 149,
    payoutSplitPct: 90,
    estimatedFirstPayout: 3000,
  });
  const [manual, setManual] = useState<ManualGeometry>({
    winRatePct: 45,
    breakEvenPct: 10,
    avgRR: 1.5,
    winStdDevR: 0.35,
    lossStdDevR: 0.25,
    tradesPerDay: 3,
    riskPerTradePct: 0.5,
  });
  const [tradesToSimulate, setTradesToSimulate] = useState(1000);
  const [simulationRuns, setSimulationRuns] = useState(2000);
  const [visiblePaths, setVisiblePaths] = useState(100);
  const [seed, setSeed] = useState(42);
  const [isDocumentationOpen, setIsDocumentationOpen] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);

  useEffect(() => {
    if (trades.length === 0) {
      return;
    }

    setManual((current) => ({
      ...current,
      winRatePct: Number(statementGeometry.winRatePct.toFixed(1)),
      breakEvenPct: Number(statementGeometry.breakEvenPct.toFixed(1)),
      avgRR: Number(statementGeometry.avgRR.toFixed(2)),
      winStdDevR: Number(statementGeometry.winStdDevR.toFixed(2)),
      lossStdDevR: Number(statementGeometry.lossStdDevR.toFixed(2)),
      tradesPerDay: Number(Math.max(1, statementGeometry.avgTradesPerDay).toFixed(1)),
    }));
  }, [
    trades.length,
    statementGeometry.winRatePct,
    statementGeometry.breakEvenPct,
    statementGeometry.avgRR,
    statementGeometry.winStdDevR,
    statementGeometry.lossStdDevR,
    statementGeometry.avgTradesPerDay,
  ]);

  const monteCarlo = useMemo(
    () => runMonteCarlo(mode, statementGeometry, manual, rules, simulationRuns, tradesToSimulate, seed),
    [mode, statementGeometry, manual, rules, simulationRuns, tradesToSimulate, seed]
  );

  const actualPath = useMemo(
    () => evaluateChallengePath(mode, statementGeometry, manual, rules, tradesToSimulate, seed + 999),
    [mode, statementGeometry, manual, rules, tradesToSimulate, seed]
  );

  const pathSets = useMemo(
    () =>
      Array.from({ length: visiblePaths }, (_, index) =>
        buildSimulationPath(
          mode,
          statementGeometry,
          manual,
          rules,
          tradesToSimulate,
          seed + 321 + index * 29
        )
      ),
    [mode, statementGeometry, manual, rules, tradesToSimulate, visiblePaths, seed]
  );

  const visiblePathSummary = useMemo(() => {
    let passed = 0;
    let failed = 0;
    let unresolved = 0;

    for (const path of pathSets) {
      if (path.status === "passed") {
        passed += 1;
      } else if (path.status === "failed") {
        failed += 1;
      } else {
        unresolved += 1;
      }
    }

    return { passed, failed, unresolved };
  }, [pathSets]);

  const readiness = trades.length > 0 ? "Silnik gotowy" : "Brak danych ze statementu";
  const manualLossRatePct = clamp(100 - manual.winRatePct - manual.breakEvenPct, 0, 100);
  const reportText = useMemo(() => {
    const challengeRulesBlock = [
      `account_size: ${rules.accountSize}`,
      `profit_target_pct: ${rules.profitTargetPct}`,
      `max_daily_loss_pct: ${rules.maxDailyLossPct}`,
      `max_loss_pct: ${rules.maxLossPct}`,
      `minimum_trading_days: ${rules.minimumTradingDays}`,
      `challenge_fee: ${rules.challengeFee}`,
      `activation_fee: ${rules.activationFee}`,
      `payout_split_pct: ${rules.payoutSplitPct}`,
      `estimated_first_payout: ${rules.estimatedFirstPayout}`,
      `trades_in_horizon: ${tradesToSimulate}`,
      `monte_carlo_runs: ${simulationRuns}`,
      `visible_paths_on_chart: ${visiblePaths}`,
    ].join("\n");

    const statementBlock = [
      `trade_count: ${statementGeometry.tradeCount}`,
      `trading_days: ${statementGeometry.tradingDays}`,
      `win_rate_pct: ${statementGeometry.winRatePct.toFixed(2)}`,
      `break_even_pct: ${statementGeometry.breakEvenPct.toFixed(2)}`,
      `loss_rate_pct: ${statementGeometry.lossRatePct.toFixed(2)}`,
      `avg_rr: ${statementGeometry.avgRR.toFixed(2)}`,
      `avg_trades_per_day: ${statementGeometry.avgTradesPerDay.toFixed(2)}`,
      `avg_win_usd: ${statementGeometry.avgWin.toFixed(2)}`,
      `avg_loss_abs_usd: ${statementGeometry.avgLossAbs.toFixed(2)}`,
      `win_sigma_r: ${statementGeometry.winStdDevR.toFixed(2)}`,
      `loss_sigma_r: ${statementGeometry.lossStdDevR.toFixed(2)}`,
      `sampling_model: whole_day_bootstrap`,
    ].join("\n");

    const manualBlock = [
      `win_rate_pct: ${manual.winRatePct.toFixed(2)}`,
      `break_even_pct: ${manual.breakEvenPct.toFixed(2)}`,
      `loss_rate_pct: ${manualLossRatePct.toFixed(2)}`,
      `avg_rr: ${manual.avgRR.toFixed(2)}`,
      `win_sigma_r: ${manual.winStdDevR.toFixed(2)}`,
      `loss_sigma_r: ${manual.lossStdDevR.toFixed(2)}`,
      `trades_per_day: ${manual.tradesPerDay.toFixed(2)}`,
      `risk_per_trade_pct: ${manual.riskPerTradePct.toFixed(2)}`,
    ].join("\n");

    const monteCarloBlock = [
      `pass_rate_pct: ${monteCarlo.passRatePct.toFixed(2)}`,
      `fail_rate_pct: ${monteCarlo.failRatePct.toFixed(2)}`,
      `unresolved_rate_pct: ${monteCarlo.unresolvedRatePct.toFixed(2)}`,
      `resolved_rate_pct: ${monteCarlo.resolvedRatePct.toFixed(2)}`,
      `avg_final_pnl_usd: ${monteCarlo.avgFinalPnL.toFixed(2)}`,
      `avg_trades_to_decision: ${monteCarlo.avgTradesTaken.toFixed(2)}`,
      `avg_trading_days: ${monteCarlo.avgTradingDays.toFixed(2)}`,
      `net_ev_horizon_usd: ${monteCarlo.netExpectedValue.toFixed(2)}`,
      `most_common_fail_reason: ${monteCarlo.mostCommonFailReason}`,
    ].join("\n");

    const actualPathBlock = [
      `status: ${actualPath.status}`,
      `fail_reason: ${actualPath.failReason ?? "none"}`,
      `final_pnl_usd: ${actualPath.finalPnL.toFixed(2)}`,
      `trades_taken: ${actualPath.tradesTaken}`,
      `trading_days: ${actualPath.tradingDays}`,
      `target_reached_at_trade: ${actualPath.targetReachedAtTrade ?? "not_reached"}`,
    ].join("\n");

    const visiblePathsBlock = [
      `passed_paths: ${visiblePathSummary.passed}`,
      `failed_paths: ${visiblePathSummary.failed}`,
      `unresolved_paths: ${visiblePathSummary.unresolved}`,
    ].join("\n");

    return [
      "PROP_CHALLENGE_SIMULATOR_REPORT",
      "",
      "[context]",
      `mode: ${mode}`,
      `statement_ready: ${trades.length > 0 ? "yes" : "no"}`,
      `break_even_threshold_usd: ${breakEvenThreshold}`,
      "",
      "[challenge_rules]",
      challengeRulesBlock,
      "",
      "[statement_geometry]",
      statementBlock,
      "",
      "[manual_geometry]",
      manualBlock,
      "",
      "[monte_carlo_output]",
      monteCarloBlock,
      "",
      "[actual_path]",
      actualPathBlock,
      "",
      "[visible_path_summary]",
      visiblePathsBlock,
      "",
      "[notes_for_ai]",
      "Use this data to assess challenge passability, key risks, sensitivity to risk-per-trade and horizon, and identify which assumptions are likely over-optimistic.",
      "Important limitation: max daily loss remains approximate because floating intraday PnL is not modeled here.",
    ].join("\n");
  }, [
    actualPath.failReason,
    actualPath.finalPnL,
    actualPath.status,
    actualPath.targetReachedAtTrade,
    actualPath.tradesTaken,
    actualPath.tradingDays,
    breakEvenThreshold,
    manual,
    manualLossRatePct,
    mode,
    monteCarlo,
    rules,
    simulationRuns,
    statementGeometry,
    trades.length,
    tradesToSimulate,
    visiblePathSummary,
    visiblePaths,
  ]);

  async function handleCopyReport() {
    try {
      await navigator.clipboard.writeText(reportText);
      setReportCopied(true);
      window.setTimeout(() => setReportCopied(false), 1800);
    } catch {
      setReportCopied(false);
    }
  }

  return (
    <div style={panelStyle}>
      <div style={headerStyle}>
        <div>
          <div style={titleStyle}>PROP Challenge Simulator</div>
          <div style={subtitleStyle}>
            W pelni modyfikowalny symulator challenge. Moze korzystac z danych ze statementu albo z parametrow wpisanych recznie.
          </div>
        </div>
      </div>

      <div style={modeRowStyle}>
        <div style={segmentedControlStyle}>
          <button
            onClick={() => setMode("statement")}
            style={{
              ...modeButtonStyle,
              background: mode === "statement" ? "#111827" : "transparent",
              color: mode === "statement" ? "white" : "#475569",
              boxShadow: mode === "statement" ? "0 8px 20px rgba(15, 23, 42, 0.18)" : "none",
            }}
          >
            Auto ze statementu
          </button>
          <button
            onClick={() => setMode("manual")}
            style={{
              ...modeButtonStyle,
              background: mode === "manual" ? "#111827" : "transparent",
              color: mode === "manual" ? "white" : "#475569",
              boxShadow: mode === "manual" ? "0 8px 20px rgba(15, 23, 42, 0.18)" : "none",
            }}
          >
            Ustawienia reczne
          </button>
        </div>
        <div style={{ ...statusCardStyle, background: trades.length > 0 ? "rgba(0, 152, 131, 0.10)" : "rgba(243, 56, 68, 0.10)" }}>
          <div style={fieldLabelStyle}>Status</div>
          <div style={{ ...statusValueStyle, color: trades.length > 0 ? GREEN : RED }}>{readiness}</div>
        </div>
      </div>

      <div style={documentationRowStyle}>
        <button onClick={() => setIsDocumentationOpen(true)} style={documentationButtonStyle}>
          Dokumentacja
        </button>
      </div>

      <div style={sectionTitleStyle}>Challenge Rules</div>
      <div style={sectionPanelStyle}>
      <div style={rulesFormGridStyle}>
        <LabeledNumber
          label="Account Size"
          value={rules.accountSize}
          step={1000}
          onChange={(value) => setRules((current) => ({ ...current, accountSize: value }))}
        />
        <LabeledNumber
          label="Profit Target %"
          value={rules.profitTargetPct}
          step={0.1}
          onChange={(value) => setRules((current) => ({ ...current, profitTargetPct: value }))}
        />
        <LabeledNumber
          label="Max Daily Loss %"
          value={rules.maxDailyLossPct}
          step={0.1}
          onChange={(value) => setRules((current) => ({ ...current, maxDailyLossPct: value }))}
        />
        <LabeledNumber
          label="Max Loss %"
          value={rules.maxLossPct}
          step={0.1}
          onChange={(value) => setRules((current) => ({ ...current, maxLossPct: value }))}
        />
        <LabeledNumber
          label="Minimum Trading Days"
          value={rules.minimumTradingDays}
          step={1}
          onChange={(value) => setRules((current) => ({ ...current, minimumTradingDays: Math.max(1, Math.round(value)) }))}
        />
        <LabeledNumber
          label="Challenge Fee"
          value={rules.challengeFee}
          step={1}
          onChange={(value) => setRules((current) => ({ ...current, challengeFee: value }))}
        />
        <LabeledNumber
          label="Activation Fee"
          value={rules.activationFee}
          step={1}
          onChange={(value) => setRules((current) => ({ ...current, activationFee: value }))}
        />
        <LabeledNumber
          label="Payout Split %"
          value={rules.payoutSplitPct}
          step={1}
          onChange={(value) => setRules((current) => ({ ...current, payoutSplitPct: clamp(value, 0, 100) }))}
        />
        <LabeledNumber
          label="Estimated First Payout"
          value={rules.estimatedFirstPayout}
          step={50}
          onChange={(value) => setRules((current) => ({ ...current, estimatedFirstPayout: value }))}
        />
        <LabeledNumber
          label="Trades in path"
          value={tradesToSimulate}
          step={50}
          onChange={(value) => setTradesToSimulate(Math.max(10, Math.round(value)))}
        />
        <LabeledNumber
          label="Monte Carlo runs"
          value={simulationRuns}
          step={100}
          onChange={(value) => setSimulationRuns(Math.max(100, Math.round(value)))}
        />
        <LabeledNumber
          label="Visible paths on chart"
          value={visiblePaths}
          step={10}
          onChange={(value) => setVisiblePaths(Math.max(1, Math.round(value)))}
        />
        <div style={challengeButtonRowStyle}>
          <button onClick={() => setSeed((current) => current + 1)} style={rerunButtonStyle}>
            Przelicz symulacje
          </button>
        </div>
      </div>
      </div>

      <div style={sectionTitleStyle}>Strategy Geometry</div>
      {mode === "statement" ? (
        <div style={sectionPanelStyle}>
        <div style={readinessGridStyle}>
          <RuleCard label="Trades" value={String(statementGeometry.tradeCount)} accent="#1f2937" />
          <RuleCard label="Trading days" value={String(statementGeometry.tradingDays)} accent={BLUE} />
          <RuleCard label="Win %" value={formatPercent(statementGeometry.winRatePct)} accent={GREEN} />
          <RuleCard label="BE %" value={formatPercent(statementGeometry.breakEvenPct)} accent={BLUE} />
          <RuleCard label="Loss %" value={formatPercent(statementGeometry.lossRatePct)} accent={RED} />
          <RuleCard label="Avg RR" value={statementGeometry.avgRR.toFixed(2)} accent={PURPLE} />
          <RuleCard label="Win sigma (R)" value={statementGeometry.winStdDevR.toFixed(2)} accent={GREEN} />
          <RuleCard label="Loss sigma (R)" value={statementGeometry.lossStdDevR.toFixed(2)} accent={RED} />
          <RuleCard label="Avg trades/day" value={statementGeometry.avgTradesPerDay.toFixed(2)} accent="#1f2937" />
          <RuleCard label="Risk / trade %" value={manual.riskPerTradePct.toFixed(2)} accent="#1f2937" />
          <RuleCard label="Sampling model" value="Whole-day bootstrap" accent={BLUE} />
        </div>
        </div>
      ) : (
        <div style={sectionPanelStyle}>
        <div style={rulesFormGridStyle}>
          <LabeledNumber
            label="Win %"
            value={manual.winRatePct}
            step={0.1}
            onChange={(value) =>
              setManual((current) => ({
                ...current,
                winRatePct: clamp(value, 0, 100 - current.breakEvenPct),
              }))
            }
          />
          <LabeledNumber
            label="Break Even %"
            value={manual.breakEvenPct}
            step={0.1}
            onChange={(value) =>
              setManual((current) => ({
                ...current,
                breakEvenPct: clamp(value, 0, 100 - current.winRatePct),
              }))
            }
          />
          <LabeledNumber
            label="Avg RR"
            value={manual.avgRR}
            step={0.1}
            onChange={(value) => setManual((current) => ({ ...current, avgRR: Math.max(0, value) }))}
          />
          <LabeledNumber
            label="Win sigma (R)"
            value={manual.winStdDevR}
            step={0.05}
            onChange={(value) => setManual((current) => ({ ...current, winStdDevR: Math.max(0, value) }))}
          />
          <LabeledNumber
            label="Loss sigma (R)"
            value={manual.lossStdDevR}
            step={0.05}
            onChange={(value) => setManual((current) => ({ ...current, lossStdDevR: Math.max(0, value) }))}
          />
          <LabeledNumber
            label="Trades / day"
            value={manual.tradesPerDay}
            step={0.1}
            onChange={(value) => setManual((current) => ({ ...current, tradesPerDay: Math.max(1, value) }))}
          />
          <LabeledNumber
            label="Risk / trade %"
            value={manual.riskPerTradePct}
            step={0.05}
            onChange={(value) => setManual((current) => ({ ...current, riskPerTradePct: Math.max(0.01, value) }))}
          />
          <div style={buttonFieldStyle}>
            <button
              onClick={() =>
                setManual((current) => ({
                  ...current,
                  winRatePct: Number(statementGeometry.winRatePct.toFixed(1)),
                  breakEvenPct: Number(statementGeometry.breakEvenPct.toFixed(1)),
                  avgRR: Number(statementGeometry.avgRR.toFixed(2)),
                  winStdDevR: Number(statementGeometry.winStdDevR.toFixed(2)),
                  lossStdDevR: Number(statementGeometry.lossStdDevR.toFixed(2)),
                  tradesPerDay: Number(Math.max(1, statementGeometry.avgTradesPerDay).toFixed(1)),
                }))
              }
              style={secondaryButtonStyle}
            >
              Wczytaj staty ze statementu
            </button>
          </div>
        </div>
        <div style={manualMetaRowStyle}>
          <span style={manualMetaTextStyle}>Derived loss %: {formatPercent(manualLossRatePct)}</span>
          <span style={manualMetaTextStyle}>Manual mode samples variable wins and losses around your R assumptions.</span>
        </div>
        </div>
      )}

      <div style={sectionTitleStyle}>Simulation Output</div>
      <div style={sectionPanelStyle}>
      <div style={outputGridStyle}>
        <RuleCard label="Pass rate" value={formatPercent(monteCarlo.passRatePct)} accent={GREEN} />
        <RuleCard label="Fail rate" value={formatPercent(monteCarlo.failRatePct)} accent={RED} />
        <RuleCard label="Unresolved rate" value={formatPercent(monteCarlo.unresolvedRatePct)} accent={BLUE} />
        <RuleCard label="Resolved rate" value={formatPercent(monteCarlo.resolvedRatePct)} accent="#1f2937" />
        <RuleCard label="Avg final PnL" value={formatMoney(monteCarlo.avgFinalPnL)} accent={monteCarlo.avgFinalPnL >= 0 ? GREEN : RED} />
        <RuleCard label="Avg trades to decision" value={monteCarlo.avgTradesTaken.toFixed(1)} accent={BLUE} />
        <RuleCard label="Avg trading days" value={monteCarlo.avgTradingDays.toFixed(1)} accent={PURPLE} />
        <RuleCard label="Net EV / horizon" value={formatMoney(monteCarlo.netExpectedValue)} accent={monteCarlo.netExpectedValue >= 0 ? GREEN : RED} />
        <RuleCard label="Most common fail" value={monteCarlo.mostCommonFailReason} accent={RED} />
        <RuleCard
          label="Actual path status"
          value={actualPath.status === "passed" ? "PASS" : actualPath.status === "failed" ? "FAIL" : "UNRESOLVED"}
          accent={actualPath.status === "passed" ? GREEN : actualPath.status === "failed" ? RED : BLUE}
        />
        <RuleCard
          label="Actual fail reason"
          value={actualPath.failReason ?? (actualPath.status === "passed" ? "Passed" : "Still alive at horizon")}
          accent={actualPath.status === "passed" ? GREEN : actualPath.status === "failed" ? RED : BLUE}
        />
      </div>
      </div>

      <div style={sectionTitleStyle}>Sample Paths ({visiblePaths} x {tradesToSimulate} trades)</div>
      <div style={{ ...sectionPanelStyle, marginBottom: 18 }}>
        <div style={pathSummaryRowStyle}>
          <div style={{ ...pathSummaryCardStyle, background: "rgba(0, 152, 131, 0.10)" }}>
            <span style={pathSummaryLabelStyle}>Zaliczone</span>
            <span style={{ ...pathSummaryValueStyle, color: GREEN }}>{visiblePathSummary.passed}</span>
          </div>
          <div style={{ ...pathSummaryCardStyle, background: "rgba(243, 56, 68, 0.10)" }}>
            <span style={pathSummaryLabelStyle}>Niezaliczone</span>
            <span style={{ ...pathSummaryValueStyle, color: RED }}>{visiblePathSummary.failed}</span>
          </div>
          <div style={{ ...pathSummaryCardStyle, background: "rgba(43, 103, 249, 0.10)" }}>
            <span style={pathSummaryLabelStyle}>Nierozstrzygniete</span>
            <span style={{ ...pathSummaryValueStyle, color: BLUE }}>{visiblePathSummary.unresolved}</span>
          </div>
        </div>
        <PathChart paths={pathSets} rules={rules} />
      </div>

      <div style={placeholderWrapStyle}>
        <div style={placeholderTitleStyle}>Jak czytac ten panel</div>
        <div style={currentPlaceholderTextStyle}>
          1. W trybie `Auto ze statementu` symulator losuje cale dni tradingowe z Twojego statementu, a nie pojedyncze trade'y.
          {"\n"}2. W trybie `Ustawienia reczne` wpisujesz WR, BE, RR, sigma wygranych i strat, trades/day oraz risk/trade.
          {"\n"}3. `Unresolved` oznacza, ze sciezka w badanym horyzoncie dalej zyje, ale nie zdala ani nie oblala challenge.
          {"\n"}4. `Net EV / horizon` jest uproszczonym wynikiem dla badanego horyzontu, nie pelnym EV biznesowym funded account.
          {"\n"}5. `Max Daily Loss` nadal pozostaje przyblizeniem, bo bez danych intraday nie widzimy floating PnL w ciagu dnia.
        </div>
        <div style={placeholderTextStyle}>
          1. W trybie `Auto ze statementu` symulator korzysta z empirycznego rozkladu wynikow i liczby pozycji na dzien z Twojego statementu.
          {"\n"}2. W trybie `Ustawienia reczne` sam wpisujesz geometrie strategii: WR, BE, RR, trades/day i risk/trade.
          {"\n"}3. `Pass rate` i `Net EV / attempt` to glówne wyniki do optymalizacji.
          {"\n"}4. `Max Daily Loss` pozostaje przyblizeniem, bo bez danych intraday nie widzimy floating PnL w ciagu dnia.
        </div>
      </div>

      {isDocumentationOpen ? (
        <div style={documentationOverlayStyle} onClick={() => setIsDocumentationOpen(false)}>
          <div style={documentationModalStyle} onClick={(event) => event.stopPropagation()}>
            <div style={documentationHeaderStyle}>
              <div>
                <div style={documentationTitleStyle}>Dokumentacja narzedzia</div>
                <div style={documentationSubtitleStyle}>
                  Pelna logika, instrukcja korzystania i glowne ograniczenia symulatora.
                </div>
              </div>
              <button onClick={() => setIsDocumentationOpen(false)} style={documentationCloseButtonStyle}>
                Zamknij
              </button>
            </div>

            <div style={documentationContentStyle}>
              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Co robi narzedzie</div>
                <div style={documentationTextStyle}>
                  PROP Challenge Simulator buduje wiele losowych sciezek equity i sprawdza, ile z nich
                  konczy sie jako `PASS`, `FAIL` albo `UNRESOLVED` przy zadanych zasadach challenge.
                </div>
              </div>

              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Auto Ze Statementu</div>
                <div style={documentationTextStyle}>
                  Ten tryb uzywa `whole-day bootstrap`, czyli losuje cale dni tradingowe z Twojego
                  statementu razem z kolejnoscia wynikow i liczba pozycji. To jest lepsze niz losowanie
                  pojedynczych trade'ow, bo lepiej zachowuje charakter dnia tradingowego.
                </div>
              </div>

              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Ustawienia Reczne</div>
                <div style={documentationTextStyle}>
                  W tym trybie wpisujesz wlasna geometrie strategii: `Win %`, `Break Even %`, `Avg RR`,
                  `Win sigma`, `Loss sigma`, `Trades / day` i `Risk / trade %`. Zyski i straty sa losowane
                  wokol tych parametrow, wiec model jest bardziej realistyczny niz sztywny `+RR / -1R`.
                </div>
              </div>

              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Znaczenie statusow</div>
                <div style={documentationTextStyle}>
                  `PASS` = sciezka osiagnela target przy ustawionych zasadach.
                  {"\n"}`FAIL` = sciezka zlamala limit challenge.
                  {"\n"}`UNRESOLVED` = po zadanym horyzoncie nadal zyje, ale nie zdala ani nie oblala challenge.
                </div>
              </div>

              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Jak czytac wynik</div>
                <div style={documentationTextStyle}>
                  `Pass rate` pokazuje procent sukcesow.
                  {"\n"}`Fail rate` pokazuje procent porazek.
                  {"\n"}`Unresolved rate` pokazuje procent sciezek, ktore nie zostaly rozstrzygniete w badanym horyzoncie.
                  {"\n"}`Net EV / horizon` to uproszczony wynik ekonomiczny dla badanego horyzontu, nie pelny EV funded account.
                </div>
              </div>

              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Najwazniejsze ograniczenia</div>
                <div style={documentationTextStyle}>
                  `Max Daily Loss` nadal jest przyblizeniem, bo bez danych intraday nie widzimy floating PnL
                  w trakcie dnia. To znaczy, ze wynik moze byc bardziej optymistyczny niz realne zasady
                  niektorych prop firm. To narzedzie jest bardzo dobre do testowania geometrii ryzyka,
                  ale nie jest jeszcze idealnym kalkulatorem realnego pass rate.
                </div>
              </div>

              <div style={documentationSectionStyle}>
                <div style={documentationSectionTitleStyle}>Praktyczny workflow</div>
                <div style={documentationTextStyle}>
                  1. Zacznij od `Auto ze statementu`, zeby zobaczyc bazowy profil.
                  {"\n"}2. Zmieniaj `Risk / trade`, `Trades in path`, `Monte Carlo runs` i zasady challenge.
                  {"\n"}3. Potem przejdz do `Ustawienia reczne`, jesli chcesz testowac alternatywna geometrie.
                  {"\n"}4. Patrz nie tylko na `Pass rate`, ale tez na `Fail`, `Unresolved` i ksztalt sciezek.
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

    </div>
  );
}

function LabeledNumber({
  label,
  value,
  step,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const [draftValue, setDraftValue] = useState(String(value));

  useEffect(() => {
    setDraftValue(String(value));
  }, [value]);

  return (
    <label style={fieldStyle}>
      <span style={fieldLabelStyle}>{label}</span>
      <input
        type="number"
        value={draftValue}
        step={step}
        onChange={(event) => {
          const nextValue = event.target.value;
          setDraftValue(nextValue);

          if (nextValue === "" || nextValue === "-" || nextValue === "." || nextValue === "-.") {
            return;
          }

          const parsedValue = Number(nextValue);
          if (!Number.isNaN(parsedValue)) {
            onChange(parsedValue);
          }
        }}
        onBlur={() => {
          const parsedValue = Number(draftValue);
          if (draftValue === "" || Number.isNaN(parsedValue)) {
            setDraftValue(String(value));
            return;
          }

          onChange(parsedValue);
          setDraftValue(String(parsedValue));
        }}
        style={inputStyle}
      />
    </label>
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

const modeRowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(320px, max-content) minmax(240px, 1fr)",
  gap: 12,
  alignItems: "stretch",
  marginBottom: 18,
};

const documentationRowStyle = {
  display: "flex",
  justifyContent: "flex-start",
  gap: 10,
  marginBottom: 18,
};

const modeButtonStyle = {
  border: "none",
  borderRadius: 10,
  padding: "11px 16px",
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
  transition: "all 160ms ease",
};

const segmentedControlStyle = {
  display: "inline-grid",
  gridAutoFlow: "column",
  gap: 6,
  padding: 6,
  borderRadius: 16,
  background: "rgba(15, 23, 42, 0.05)",
  alignSelf: "start",
  justifySelf: "start",
};

const statusCardStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  padding: 16,
  minHeight: 72,
  display: "grid",
  gap: 8,
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.65)",
};

const statusValueStyle = {
  fontSize: 20,
  lineHeight: 1.1,
  fontWeight: 700,
};

const sectionTitleStyle = {
  fontSize: 13,
  fontWeight: 700,
  color: "#334155",
  marginBottom: 8,
  marginTop: 2,
  textTransform: "uppercase" as const,
  letterSpacing: "0.05em",
};

const sectionPanelStyle = {
  borderRadius: 18,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  background: "rgba(248, 250, 252, 0.62)",
  padding: 14,
  marginBottom: 18,
};

const rulesFormGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 12,
  alignItems: "end",
};

const fieldStyle = {
  display: "grid",
  gap: 8,
  minWidth: 0,
};

const buttonFieldStyle = {
  display: "flex",
  alignItems: "flex-end",
};

const challengeButtonRowStyle = {
  gridColumn: "1 / -1",
  display: "flex",
  justifyContent: "flex-start",
  marginTop: 4,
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
  boxSizing: "border-box" as const,
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "10px 12px",
  background: "white",
  color: "#111827",
  fontSize: 14,
  boxShadow: "inset 0 1px 2px rgba(15, 23, 42, 0.03)",
  minWidth: 0,
};

const rerunButtonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "11px 16px",
  background: "#111827",
  color: "white",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  minWidth: 180,
};

const secondaryButtonStyle = {
  border: "1px solid #d8deea",
  borderRadius: 12,
  padding: "11px 12px",
  background: "white",
  color: "#111827",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  width: "100%",
};

const documentationButtonStyle = {
  border: "1px solid rgba(43, 103, 249, 0.20)",
  borderRadius: 12,
  padding: "10px 14px",
  background: "rgba(43, 103, 249, 0.08)",
  color: BLUE,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const reportButtonStyle = {
  border: "1px solid rgba(0, 152, 131, 0.20)",
  borderRadius: 12,
  padding: "10px 14px",
  background: "rgba(0, 152, 131, 0.08)",
  color: GREEN,
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const readinessGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 12,
};

const outputGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 12,
};

const manualMetaRowStyle = {
  display: "flex",
  flexWrap: "wrap" as const,
  gap: 10,
  marginTop: 12,
};

const manualMetaTextStyle = {
  fontSize: 12,
  color: "#475569",
  background: "rgba(255, 255, 255, 0.72)",
  border: "1px solid rgba(226, 232, 240, 0.9)",
  borderRadius: 999,
  padding: "7px 10px",
};

const ruleCardStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  background: "white",
  padding: 14,
  minHeight: 84,
  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.03)",
};

const ruleLabelStyle = {
  fontSize: 12,
  color: "#64748b",
  marginBottom: 8,
};

const ruleValueStyle = {
  fontSize: 24,
  lineHeight: 1.15,
  fontWeight: 700,
};

const emptyChartStyle = {
  minHeight: 220,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#94a3b8",
  fontSize: 14,
  border: "1px dashed rgba(148, 163, 184, 0.3)",
  borderRadius: 16,
  background: "rgba(248, 250, 252, 0.8)",
};

const pathSummaryRowStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 12,
  marginBottom: 14,
};

const pathSummaryCardStyle = {
  borderRadius: 14,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  padding: "12px 14px",
  display: "grid",
  gap: 6,
};

const pathSummaryLabelStyle = {
  fontSize: 12,
  fontWeight: 700,
  color: "#475569",
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em",
};

const pathSummaryValueStyle = {
  fontSize: 24,
  lineHeight: 1.1,
  fontWeight: 700,
};

const placeholderWrapStyle = {
  borderRadius: 18,
  border: "1px dashed rgba(148, 163, 184, 0.35)",
  background: "rgba(248, 250, 252, 0.7)",
  padding: 18,
};

const placeholderTitleStyle = {
  fontSize: 14,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 8,
};

const placeholderTextStyle = {
  display: "none",
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.55,
  whiteSpace: "pre-line" as const,
};

const currentPlaceholderTextStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.55,
  whiteSpace: "pre-line" as const,
};

const documentationOverlayStyle = {
  position: "fixed" as const,
  inset: 0,
  background: "rgba(15, 23, 42, 0.38)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
  zIndex: 50,
};

const documentationModalStyle = {
  width: "min(860px, 100%)",
  maxHeight: "85vh",
  overflowY: "auto" as const,
  background: "white",
  borderRadius: 22,
  border: "1px solid #e2e8f0",
  boxShadow: "0 24px 80px rgba(15, 23, 42, 0.20)",
  padding: 22,
};

const reportModalStyle = {
  width: "min(980px, 100%)",
  maxHeight: "85vh",
  overflowY: "auto" as const,
  background: "white",
  borderRadius: 22,
  border: "1px solid #e2e8f0",
  boxShadow: "0 24px 80px rgba(15, 23, 42, 0.20)",
  padding: 22,
};

const documentationHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 16,
  marginBottom: 18,
};

const documentationTitleStyle = {
  fontSize: 22,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 6,
};

const documentationSubtitleStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.5,
};

const documentationCloseButtonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "10px 14px",
  background: "#111827",
  color: "white",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const documentationContentStyle = {
  display: "grid",
  gap: 14,
};

const documentationSectionStyle = {
  borderRadius: 16,
  border: "1px solid rgba(226, 232, 240, 0.9)",
  background: "rgba(248, 250, 252, 0.72)",
  padding: 16,
};

const documentationSectionTitleStyle = {
  fontSize: 14,
  fontWeight: 700,
  color: "#111827",
  marginBottom: 8,
};

const documentationTextStyle = {
  fontSize: 13,
  color: "#64748b",
  lineHeight: 1.65,
  whiteSpace: "pre-line" as const,
};

const reportActionsRowStyle = {
  display: "flex",
  justifyContent: "flex-start",
  marginBottom: 14,
};

const copyReportButtonStyle = {
  border: "none",
  borderRadius: 12,
  padding: "10px 14px",
  background: GREEN,
  color: "white",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
};

const reportTextareaStyle = {
  width: "100%",
  minHeight: "420px",
  boxSizing: "border-box" as const,
  border: "1px solid #d8deea",
  borderRadius: 16,
  padding: "16px 18px",
  background: "rgba(248, 250, 252, 0.8)",
  color: "#0f172a",
  fontSize: 13,
  lineHeight: 1.6,
  fontFamily: "Consolas, 'Courier New', monospace",
  resize: "vertical" as const,
};
