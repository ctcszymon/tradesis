/**
 * Wyszukiwanie pozycji ze wszystkich statementów (slash /trade, filtry: symbol, data, ticket…).
 */

import {
  loadStatementDocuments,
  positionRefKey,
  type StatementPosition,
} from "./statementStore";

export type PositionSearchHit = {
  statementId: string;
  statementName: string;
  ticket: string;
  symbol: string;
  side: "buy" | "sell";
  profit: number;
  volume: number;
  openTime: Date;
  closeTime: Date | null;
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const dayIso = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const formatHitDate = (hit: PositionSearchHit) => {
  const d = hit.closeTime ?? hit.openTime;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

/** Tekst pomocniczy w menu slash. */
export function formatPositionSearchSubtitle(hit: PositionSearchHit): string {
  const side = hit.side === "buy" ? "Buy" : "Sell";
  const sign = hit.profit >= 0 ? "+" : "";
  const ticket = hit.ticket.startsWith("idx-") ? hit.ticket : `#${hit.ticket}`;
  return `${ticket} · ${side} · ${hit.volume} lot · ${formatHitDate(hit)} · ${sign}${hit.profit.toFixed(2)} · ${hit.statementName}`;
}

export function flattenPositionsForSearch(): PositionSearchHit[] {
  const hits: PositionSearchHit[] = [];
  for (const doc of loadStatementDocuments()) {
    for (const p of doc.positions) {
      hits.push(positionToSearchHit(doc.id, doc.name, p));
    }
  }
  return hits.sort(
    (a, b) => (b.closeTime ?? b.openTime).getTime() - (a.closeTime ?? a.openTime).getTime(),
  );
}

function positionToSearchHit(
  statementId: string,
  statementName: string,
  p: StatementPosition,
): PositionSearchHit {
  return {
    statementId,
    statementName,
    ticket: positionRefKey(p),
    symbol: p.symbol,
    side: p.side,
    profit: p.profit,
    volume: p.volume,
    openTime: p.openTime,
    closeTime: p.closeTime,
  };
}

function tokenMatchesDate(hit: PositionSearchHit, token: string): boolean {
  const d = hit.closeTime ?? hit.openTime;
  const iso = dayIso(d);
  const lower = token.toLowerCase();

  if (iso.includes(token) || iso.replace(/-/g, ".").includes(token)) return true;

  const dmy = token.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = dmy[3] ? Number(dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3]) : d.getFullYear();
    return d.getDate() === day && d.getMonth() + 1 === month && d.getFullYear() === year;
  }

  const ymd = token.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    return iso === token;
  }

  const monthWord = lower.match(/^(\d{1,2})?\s*([a-z]+)$/);
  if (monthWord) {
    const day = monthWord[1] ? Number(monthWord[1]) : null;
    const month = MONTH_MAP[monthWord[2]];
    if (!month) return false;
    if (day !== null && d.getDate() !== day) return false;
    return d.getMonth() + 1 === month;
  }

  const monthOnly = MONTH_MAP[lower];
  if (monthOnly) return d.getMonth() + 1 === monthOnly;

  const dateLabel = d
    .toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
    .toLowerCase();
  return dateLabel.includes(lower);
}

function tokenMatchesHit(hit: PositionSearchHit, token: string): boolean {
  const t = token.trim().toLowerCase();
  if (!t) return true;

  if (hit.symbol.toLowerCase().includes(t)) return true;
  if (hit.ticket.toLowerCase().includes(t.replace(/^#/, ""))) return true;
  if (hit.statementName.toLowerCase().includes(t)) return true;
  if (t === "buy" && hit.side === "buy") return true;
  if (t === "sell" && hit.side === "sell") return true;

  const num = t.replace(/^\+/, "");
  if (/^-?\d/.test(num) && String(hit.profit).includes(num)) return true;

  return tokenMatchesDate(hit, token);
}

function scoreHit(hit: PositionSearchHit, tokens: string[]): number {
  if (tokens.length === 0) return (hit.closeTime ?? hit.openTime).getTime() / 1e15;
  let score = 0;
  for (const token of tokens) {
    const t = token.toLowerCase();
    if (hit.symbol.toLowerCase() === t) score += 12;
    else if (hit.symbol.toLowerCase().startsWith(t)) score += 8;
    else if (hit.symbol.toLowerCase().includes(t)) score += 4;
    if (hit.ticket.toLowerCase() === t.replace(/^#/, "")) score += 10;
    if (tokenMatchesDate(hit, token)) score += 6;
  }
  return score;
}

/**
 * Filtruje pozycje po zapytaniu po `/trade` (np. `eurusd may 23` lub `123456`).
 * Puste zapytanie → ostatnie pozycje.
 */
export function searchPositionsForSlashQuery(query: string, limit = 12): PositionSearchHit[] {
  const all = flattenPositionsForSearch();
  if (all.length === 0) return [];

  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return all.slice(0, limit);

  const matched = all
    .filter((hit) => tokens.every((token) => tokenMatchesHit(hit, token)))
    .map((hit) => ({ hit, score: scoreHit(hit, tokens) }))
    .sort((a, b) => b.score - a.score || (b.hit.closeTime ?? b.hit.openTime).getTime() - (a.hit.closeTime ?? a.hit.openTime).getTime());

  return matched.slice(0, limit).map((m) => m.hit);
}

/** Czy query po `/` dotyczy komendy trade (np. `trade`, `trade eurusd`). */
export function isTradeSlashQuery(query: string): boolean {
  const q = query.toLowerCase();
  if (q === "") return true;
  if ("trade".startsWith(q)) return true;
  return q.startsWith("trade") || q.startsWith("trade ");
}

/** Część wyszukiwania po słowie `trade` (spacje dozwolone). */
export function tradeSlashSearchPart(query: string): string {
  const q = query.trim();
  if (!q.toLowerCase().startsWith("trade")) return "";
  if (q.length === 5) return "";
  if (q.toLowerCase().startsWith("trade ")) return q.slice(6).trim();
  return q.slice(5).trim();
}
