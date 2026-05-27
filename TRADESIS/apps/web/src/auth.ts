/**
 * Lokalna autoryzacja TRADESIS (bez backendu).
 * Konta wbudowane; sesja w localStorage — każdy użytkownik ma osobny klucz persystencji danych.
 */

export type AuthUser = {
  /** Stabilny identyfikator do namespacingu localStorage. */
  id: string;
  /** Wartość wpisywana w polu login (znormalizowana). */
  login: string;
  email: string;
  displayName: string;
};

const BUILTIN_USERS: { login: string; password: string; email: string; displayName: string }[] = [
  { login: "dev", password: "dev", email: "", displayName: "dev" },
  {
    login: "jaroslaw.dzwiezynski@gmail.com",
    password: "tjarek",
    email: "jaroslaw.dzwiezynski@gmail.com",
    displayName: "Jarosław",
  },
  {
    login: "konrad.dzwierzynski@gmail.com",
    password: "tkonrad",
    email: "konrad.dzwierzynski@gmail.com",
    displayName: "Konrad",
  },
  {
    login: "gabinet.mikstat@gmail.com",
    password: "tdominik",
    email: "gabinet.mikstat@gmail.com",
    displayName: "Dominik",
  },
];

const AUTH_SESSION_KEY = "tradesis_auth_user_id";

const usersByLogin = new Map<string, AuthUser>();

for (const row of BUILTIN_USERS) {
  const loginNorm = normalizeLogin(row.login);
  usersByLogin.set(loginNorm, {
    id: loginNorm === "dev" ? "dev" : loginNorm,
    login: loginNorm,
    email: row.email,
    displayName: row.displayName,
  });
}

/** Normalizacja loginu: dev bez zmian wielkości liter; e-mail → lowercase. */
export function normalizeLogin(login: string): string {
  const trimmed = login.trim();
  if (trimmed.toLowerCase() === "dev") return "dev";
  return trimmed.toLowerCase();
}

/** Weryfikuje login i hasło; zwraca użytkownika lub null. */
export function verifyCredentials(login: string, password: string): AuthUser | null {
  const key = normalizeLogin(login);
  const expected = BUILTIN_USERS.find((u) => normalizeLogin(u.login) === key);
  if (!expected || expected.password !== password) return null;
  return usersByLogin.get(key) ?? null;
}

export function getSessionUserId(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw || typeof raw !== "string") return null;
    return usersByLogin.has(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function getCurrentUser(): AuthUser | null {
  const id = getSessionUserId();
  if (!id) return null;
  return usersByLogin.get(id) ?? null;
}

export function isAuthenticated(): boolean {
  return getSessionUserId() !== null;
}

export function setSession(user: AuthUser): void {
  localStorage.setItem(AUTH_SESSION_KEY, user.id);
}

export function clearSession(): void {
  localStorage.removeItem(AUTH_SESSION_KEY);
  // Stary format sesji (wspólny dla wszystkich) — usuń przy wylogowaniu.
  localStorage.removeItem("tradesis_auth");
}

/** Klucz profilu dla dziennika i innych modułów per konto. */
export function getJournalProfileKey(): string {
  const id = getSessionUserId();
  return id ? `user:${id}` : "anonymous";
}
