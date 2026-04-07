import type { Trade } from "../api";

export type TradeOutcomeCategory = "win" | "breakeven" | "loss";

function normalizeCloseReason(closeReason?: string | null) {
  return (closeReason ?? "").trim().toUpperCase();
}

function isBreakEvenCloseReason(closeReason?: string | null) {
  const normalized = normalizeCloseReason(closeReason);
  if (!normalized) return false;

  return (
    normalized.includes("BREAK EVEN") ||
    normalized.includes("BREAKEVEN") ||
    normalized.includes(" BE") ||
    normalized.startsWith("BE") ||
    normalized.endsWith("BE") ||
    normalized.includes("/BE") ||
    normalized.includes(" BE ")
  );
}

function isStopLossCloseReason(closeReason?: string | null) {
  const normalized = normalizeCloseReason(closeReason);
  if (!normalized) return false;

  if (isBreakEvenCloseReason(normalized)) {
    return false;
  }

  return normalized.includes("SL");
}

function isTakeProfitCloseReason(closeReason?: string | null) {
  const normalized = normalizeCloseReason(closeReason);
  if (!normalized) return false;

  return normalized.includes("TP");
}

export function isBreakEven(netResult: number, breakEvenThreshold: number) {
  return netResult >= -breakEvenThreshold && netResult <= breakEvenThreshold;
}

export function isWin(netResult: number, breakEvenThreshold: number) {
  return netResult > breakEvenThreshold;
}

export function isLoss(netResult: number, breakEvenThreshold: number) {
  return netResult < -breakEvenThreshold;
}

export function getTradeOutcomeCategory(trade: Trade, breakEvenThreshold: number): TradeOutcomeCategory {
  const closeReason = trade.close_reason;
  const netResult = trade.net_result ?? 0;

  if (isBreakEvenCloseReason(closeReason)) {
    return "breakeven";
  }

  if (isStopLossCloseReason(closeReason)) {
    return "loss";
  }

  if (isTakeProfitCloseReason(closeReason)) {
    return "win";
  }

  if (isBreakEven(netResult, breakEvenThreshold)) {
    return "breakeven";
  }

  if (isWin(netResult, breakEvenThreshold)) {
    return "win";
  }

  return "loss";
}

export function isTradeBreakEven(trade: Trade, breakEvenThreshold: number) {
  return getTradeOutcomeCategory(trade, breakEvenThreshold) === "breakeven";
}

export function isTradeWin(trade: Trade, breakEvenThreshold: number) {
  return getTradeOutcomeCategory(trade, breakEvenThreshold) === "win";
}

export function isTradeLoss(trade: Trade, breakEvenThreshold: number) {
  return getTradeOutcomeCategory(trade, breakEvenThreshold) === "loss";
}
