/**
 * Własne snippety Quick add / Templates — per profil użytkownika.
 */

import { getUserStorageItem, setUserStorageItem } from "./userStorage";

export const JOURNAL_SNIPPETS_STORAGE_KEY = "tradesis_journal_snippets_v1";

export type JournalSnippetKind = "quick" | "template";

export type JournalSavedSnippet = {
  id: string;
  kind: JournalSnippetKind;
  label: string;
  html: string;
  createdAt: string;
  updatedAt: string;
};

type SnippetStore = Record<string, JournalSavedSnippet[]>;

const newId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `snip_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

const loadStore = (): SnippetStore => {
  try {
    const raw = getUserStorageItem(JOURNAL_SNIPPETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SnippetStore;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const saveStore = (store: SnippetStore) => {
  setUserStorageItem(JOURNAL_SNIPPETS_STORAGE_KEY, JSON.stringify(store));
};

export function loadJournalSnippets(profileKey: string): JournalSavedSnippet[] {
  const list = loadStore()[profileKey];
  return Array.isArray(list) ? list : [];
}

export function saveJournalSnippet(
  profileKey: string,
  kind: JournalSnippetKind,
  label: string,
  html: string,
): JournalSavedSnippet {
  const trimmedLabel = label.trim().slice(0, 64);
  const trimmedHtml = html.trim();
  if (!trimmedLabel) throw new Error("Podaj nazwę.");
  if (!trimmedHtml) throw new Error("Edytor jest pusty.");

  const now = new Date().toISOString();
  const snippet: JournalSavedSnippet = {
    id: newId(),
    kind,
    label: trimmedLabel,
    html: trimmedHtml,
    createdAt: now,
    updatedAt: now,
  };

  const store = loadStore();
  const list = store[profileKey] ?? [];
  store[profileKey] = [...list, snippet];
  saveStore(store);
  return snippet;
}

export function renameJournalSnippet(profileKey: string, id: string, label: string): boolean {
  const trimmed = label.trim().slice(0, 64);
  if (!trimmed) return false;
  const store = loadStore();
  const list = store[profileKey];
  if (!list) return false;
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0) return false;
  list[idx] = { ...list[idx], label: trimmed, updatedAt: new Date().toISOString() };
  store[profileKey] = list;
  saveStore(store);
  return true;
}

export function deleteJournalSnippet(profileKey: string, id: string): boolean {
  const store = loadStore();
  const list = store[profileKey];
  if (!list) return false;
  const next = list.filter((s) => s.id !== id);
  if (next.length === list.length) return false;
  store[profileKey] = next;
  saveStore(store);
  return true;
}

export function getJournalSnippetById(profileKey: string, id: string): JournalSavedSnippet | null {
  return loadJournalSnippets(profileKey).find((s) => s.id === id) ?? null;
}

/** Propozycja nazwy z pierwszego nagłówka lub początku tekstu. */
export function suggestSnippetLabelFromHtml(html: string, kind: JournalSnippetKind): string {
  const div = document.createElement("div");
  div.innerHTML = html;
  const h = div.querySelector("h1, h2, h3");
  if (h?.textContent?.trim()) return h.textContent.trim().slice(0, 48);
  const plain = (div.textContent ?? "").replace(/\s+/g, " ").trim();
  if (plain) return plain.slice(0, 48);
  return kind === "template" ? "Mój szablon" : "Mój skrót";
}
