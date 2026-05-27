/**
 * Persystencja w localStorage z prefiksem per zalogowany użytkownik (`baseKey::userId`).
 */

import { getSessionUserId } from "./auth";

export function userStorageKey(baseKey: string, userId: string): string {
  return `${baseKey}::${userId}`;
}

export function getUserStorageItem(baseKey: string): string | null {
  const userId = getSessionUserId();
  if (!userId) return null;
  return localStorage.getItem(userStorageKey(baseKey, userId));
}

export function setUserStorageItem(baseKey: string, value: string): void {
  const userId = getSessionUserId();
  if (!userId) return;
  localStorage.setItem(userStorageKey(baseKey, userId), value);
}

export function removeUserStorageItem(baseKey: string): void {
  const userId = getSessionUserId();
  if (!userId) return;
  localStorage.removeItem(userStorageKey(baseKey, userId));
}

const LEGACY_KEYS = [
  "tradesis_profile",
  "tradesis_profile_gamification",
  "tradesis_statement_history",
  "tradesis_statement_docs",
  "tradesis_max_profit_candles_v1",
  "tradesis_overview_be_usd",
  "tradesis_overview_capital_base",
  "tradesis_journal_v1",
] as const;

/**
 * Jednorazowe przeniesienie danych ze wspólnych kluczy (stary dev) do przestrzeni użytkownika.
 * Uruchamiane tylko gdy użytkownik nie ma jeszcze żadnych danych w scope.
 */
export function migrateLegacyGlobalStorageIfNeeded(userId: string): void {
  const hasScopedData = LEGACY_KEYS.some((base) => localStorage.getItem(userStorageKey(base, userId)) !== null);
  if (hasScopedData) return;

  const legacyAuth = localStorage.getItem("tradesis_auth");
  const hadLegacySession = legacyAuth === "1";
  if (!hadLegacySession && userId !== "dev") return;

  let migrated = false;
  for (const base of LEGACY_KEYS) {
    const legacy = localStorage.getItem(base);
    if (legacy === null) continue;
    localStorage.setItem(userStorageKey(base, userId), legacy);
    localStorage.removeItem(base);
    migrated = true;
  }
  if (migrated) {
    localStorage.removeItem("tradesis_auth");
  }
}
