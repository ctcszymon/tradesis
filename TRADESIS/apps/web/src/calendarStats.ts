import { classifyNet } from "./overviewStats";

/**
 * Minimalny rekord pozycji wymagany przez widok kalendarza.
 * `closeTime` ma pierwszeństwo przy przypisaniu pozycji do dnia (jak w historii salda).
 */
export type CalendarRowInput = {
  profit: number;
  volume: number;
  openTime: Date;
  closeTime: Date | null;
};

export type CalendarOutcomeFilter = "all" | "win" | "loss" | "be";

export type CalendarDayStats = {
  dayKey: string;
  date: Date;
  net: number;
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number;
  avgVolume: number;
  outcome: "win" | "loss" | "be";
};

export type CalendarCell = {
  kind: "day" | "empty";
  day?: CalendarDayStats;
};

export type CalendarMonth = {
  monthKey: string;
  monthLabel: string;
  weeks: CalendarCell[][];
};

/**
 * Buduje statystyki dzienne po przypisaniu pozycji do dnia zamknięcia (fallback: open).
 */
export const buildCalendarDayStats = (rows: CalendarRowInput[], breakEvenUsd: number): CalendarDayStats[] => {
  const byDay = new Map<
    string,
    {
      date: Date;
      net: number;
      trades: number;
      wins: number;
      losses: number;
      breakeven: number;
      volumeSum: number;
      volumeCount: number;
    }
  >();

  for (const row of rows) {
    const dt = row.closeTime ?? row.openTime;
    if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) continue;
    const dayKey = dt.toISOString().slice(0, 10);
    const bucket = byDay.get(dayKey) ?? {
      date: new Date(`${dayKey}T00:00:00`),
      net: 0,
      trades: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      volumeSum: 0,
      volumeCount: 0,
    };
    bucket.net += row.profit;
    bucket.trades += 1;
    const cls = classifyNet(row.profit, breakEvenUsd);
    if (cls === "win") bucket.wins += 1;
    else if (cls === "loss") bucket.losses += 1;
    else bucket.breakeven += 1;
    if (Number.isFinite(row.volume)) {
      bucket.volumeSum += row.volume;
      bucket.volumeCount += 1;
    }
    byDay.set(dayKey, bucket);
  }

  return [...byDay.entries()]
    .map(([dayKey, bucket]) => {
      const classified = bucket.wins + bucket.losses;
      const winRate = classified > 0 ? (bucket.wins / classified) * 100 : 0;
      const avgVolume = bucket.volumeCount > 0 ? bucket.volumeSum / bucket.volumeCount : 0;
      const outcome = classifyNet(bucket.net, breakEvenUsd);
      return {
        dayKey,
        date: bucket.date,
        net: bucket.net,
        trades: bucket.trades,
        wins: bucket.wins,
        losses: bucket.losses,
        breakeven: bucket.breakeven,
        winRate,
        avgVolume,
        outcome,
      } satisfies CalendarDayStats;
    })
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey));
};

const monthKeyOf = (date: Date): string => date.toISOString().slice(0, 7);

const monthLabel = (date: Date): string =>
  new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(date);

/**
 * Tworzy siatkę miesięcy z pustymi komórkami i tygodniami pon-ndz.
 */
export const buildCalendarMonths = (days: CalendarDayStats[], hideWeekends: boolean): CalendarMonth[] => {
  const byMonth = new Map<string, CalendarDayStats[]>();
  for (const day of days) {
    const mk = monthKeyOf(day.date);
    const arr = byMonth.get(mk) ?? [];
    arr.push(day);
    byMonth.set(mk, arr);
  }

  const monthKeys = [...byMonth.keys()].sort();
  return monthKeys.map((mk) => {
    const monthDays = (byMonth.get(mk) ?? []).sort((a, b) => a.dayKey.localeCompare(b.dayKey));
    const first = monthDays[0]?.date ?? new Date(`${mk}-01T00:00:00`);
    const firstWeekDayMon = (first.getDay() + 6) % 7;

    const items: CalendarCell[] = [];
    const leading = hideWeekends ? Math.min(5, firstWeekDayMon) : firstWeekDayMon;
    for (let i = 0; i < leading; i += 1) items.push({ kind: "empty" });
    for (const day of monthDays) {
      const wd = (day.date.getDay() + 6) % 7;
      if (hideWeekends && wd >= 5) continue;
      items.push({ kind: "day", day });
    }

    const cols = hideWeekends ? 5 : 7;
    while (items.length % cols !== 0) items.push({ kind: "empty" });
    const weeks: CalendarCell[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      weeks.push(items.slice(i, i + cols));
    }

    return {
      monthKey: mk,
      monthLabel: monthLabel(first),
      weeks,
    } satisfies CalendarMonth;
  });
};

/**
 * Lokalny filtr kalendarza: outcome + minimalna liczba transakcji.
 * Zwraca mapę dni, które mają pozostać „aktywne” (pozostałe można przygasić).
 */
export const buildCalendarActiveDayMap = (
  days: CalendarDayStats[],
  outcome: CalendarOutcomeFilter,
  minTrades: number,
): Map<string, boolean> => {
  const active = new Map<string, boolean>();
  for (const day of days) {
    const outcomeOk = outcome === "all" ? true : day.outcome === outcome;
    const tradesOk = day.trades >= Math.max(1, minTrades);
    active.set(day.dayKey, outcomeOk && tradesOk);
  }
  return active;
};
