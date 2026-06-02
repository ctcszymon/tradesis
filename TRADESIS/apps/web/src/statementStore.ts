/**
 * Odczyt zapisanych statementów z localStorage (współdzielone z importem w main.ts).
 */

import { getUserStorageItem } from "./userStorage";

const STATEMENT_DOCS_STORAGE_KEY = "tradesis_statement_docs";

export type StatementPosition = {
  index: number;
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
  takeProfitPrice?: number | null;
};

export type StatementDocumentSummary = {
  id: string;
  name: string;
  platform: "mt4" | "mt5";
  uploadedAt: Date;
  positions: StatementPosition[];
};

type PersistedPosition = {
  index: number;
  ticket: string;
  symbol: string;
  side: "buy" | "sell";
  volume: number;
  openTime: string;
  closeTime: string | null;
  profit: number;
  openPrice?: number;
  closePrice?: number;
  stopLossPrice?: number | null;
  takeProfitPrice?: number | null;
};

type PersistedDoc = {
  id: string;
  name: string;
  platform: "mt4" | "mt5";
  uploadedAt: string;
  positions: PersistedPosition[];
};

/** Stabilny klucz pozycji w obrębie statementu (ticket lub index). */
export function positionRefKey(position: Pick<StatementPosition, "ticket" | "index">): string {
  const t = position.ticket.trim();
  return t || `idx-${position.index}`;
}

/** Etykieta do chipa w notatce. */
export function formatPositionRefLabel(position: StatementPosition): string {
  const sign = position.profit >= 0 ? "+" : "";
  return `#${position.ticket || position.index} ${position.symbol} ${sign}${position.profit.toFixed(2)}`;
}

export function loadStatementDocuments(): StatementDocumentSummary[] {
  try {
    const raw = getUserStorageItem(STATEMENT_DOCS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const docs: StatementDocumentSummary[] = [];
    for (const item of parsed) {
      const doc = item as PersistedDoc;
      if (!doc || typeof doc.id !== "string" || typeof doc.name !== "string") continue;
      if (doc.platform !== "mt4" && doc.platform !== "mt5") continue;
      if (!Array.isArray(doc.positions)) continue;
      const uploadedAt = new Date(doc.uploadedAt);
      if (Number.isNaN(uploadedAt.getTime())) continue;
      docs.push({
        id: doc.id,
        name: doc.name,
        platform: doc.platform,
        uploadedAt,
        positions: doc.positions.map((p) => ({
          index: p.index,
          ticket: String(p.ticket ?? ""),
          symbol: String(p.symbol ?? ""),
          side: p.side === "sell" ? "sell" : "buy",
          volume: Number(p.volume) || 0,
          openTime: new Date(p.openTime),
          closeTime: p.closeTime ? new Date(p.closeTime) : null,
          profit: Number(p.profit) || 0,
          openPrice: typeof p.openPrice === "number" ? p.openPrice : undefined,
          closePrice: typeof p.closePrice === "number" ? p.closePrice : undefined,
          stopLossPrice: typeof p.stopLossPrice === "number" ? p.stopLossPrice : p.stopLossPrice ?? null,
          takeProfitPrice: typeof p.takeProfitPrice === "number" ? p.takeProfitPrice : p.takeProfitPrice ?? null,
        })),
      });
    }
    const byId = new Map<string, StatementDocumentSummary>();
    for (const doc of docs) {
      const prev = byId.get(doc.id);
      if (!prev || doc.uploadedAt.getTime() > prev.uploadedAt.getTime()) {
        byId.set(doc.id, doc);
      }
    }
    return [...byId.values()]
      .sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime())
      .slice(0, 25);
  } catch {
    return [];
  }
}

/** Krótka data importu do listy statementów. */
export function formatStatementUploadedAt(date: Date): string {
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function statementPlatformLabel(platform: "mt4" | "mt5"): string {
  return platform === "mt5" ? "MT5" : "MT4";
}

export function getStatementDocumentById(statementId: string): StatementDocumentSummary | null {
  return loadStatementDocuments().find((d) => d.id === statementId) ?? null;
}

/** Pozycja po statementId + kluczu ticket (z chipa w notatce). */
export function findStatementPosition(
  statementId: string,
  ticketKey: string,
): StatementPosition | null {
  const doc = getStatementDocumentById(statementId);
  if (!doc) return null;
  const key = ticketKey.trim();
  const byKey = doc.positions.find((p) => positionRefKey(p) === key);
  if (byKey) return byKey;
  if (key.startsWith("idx-")) {
    const idx = Number(key.slice(4));
    if (Number.isFinite(idx)) {
      return doc.positions.find((p) => p.index === idx) ?? null;
    }
  }
  return doc.positions.find((p) => p.ticket === key || p.ticket === key.replace(/^#/, "")) ?? null;
}
