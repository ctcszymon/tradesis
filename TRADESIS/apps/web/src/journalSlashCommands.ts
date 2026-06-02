/**
 * Rejestr komend slash `/` (bloki w stylu Notion) + pomocniki dla /trade.
 */

import type { Editor, Range } from "@tiptap/core";
import type { JournalCalloutVariant } from "./journalCalloutExtension";
import {
  searchPositionsForSlashQuery,
  tradeSlashSearchPart,
  type PositionSearchHit,
} from "./journalPositionSearch";

export type JournalSlashGroup = "Podstawowe" | "Listy" | "Bloki" | "Handel" | "Media";

export type JournalSlashBlockCommand = {
  kind: "block";
  id: string;
  icon: string;
  title: string;
  subtitle: string;
  group: JournalSlashGroup;
  keywords: string[];
  run: (editor: Editor, range: Range) => void;
};

export type JournalSlashMenuItem =
  | JournalSlashBlockCommand
  | { kind: "trade-hint"; title: string; subtitle: string }
  | { kind: "position"; hit: PositionSearchHit }
  | { kind: "empty"; title: string; subtitle: string };

let pickImageHandler: (() => void) | null = null;

/** Rejestruje otwarcie wyboru pliku (ustawiane z `journalRichEditor`). */
export function setJournalSlashImagePicker(handler: (() => void) | null): void {
  pickImageHandler = handler;
}

const applyBlock = (editor: Editor, range: Range, fn: () => void) => {
  editor.chain().focus().deleteRange(range).run();
  fn();
};

const insertCallout = (editor: Editor, range: Range, variant: JournalCalloutVariant) => {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .insertContent({
      type: "journalCallout",
      attrs: { variant },
      content: [{ type: "paragraph" }],
    })
    .run();
};

/** Komendy bloków — filtrowane po tytule / słowach kluczowych. */
export const JOURNAL_SLASH_BLOCK_COMMANDS: JournalSlashBlockCommand[] = [
  {
    kind: "block",
    id: "text",
    icon: "¶",
    title: "Tekst",
    subtitle: "Zwykły akapit",
    group: "Podstawowe",
    keywords: ["text", "paragraph", "p", "tekst", "akapit"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().setParagraph().run()),
  },
  {
    kind: "block",
    id: "h1",
    icon: "H1",
    title: "Nagłówek 1",
    subtitle: "Duży tytuł sekcji",
    group: "Podstawowe",
    keywords: ["h1", "heading", "title", "nagłówek"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleHeading({ level: 1 }).run()),
  },
  {
    kind: "block",
    id: "h2",
    icon: "H2",
    title: "Nagłówek 2",
    subtitle: "Średni nagłówek",
    group: "Podstawowe",
    keywords: ["h2", "heading", "subtitle"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleHeading({ level: 2 }).run()),
  },
  {
    kind: "block",
    id: "h3",
    icon: "H3",
    title: "Nagłówek 3",
    subtitle: "Mały nagłówek",
    group: "Podstawowe",
    keywords: ["h3", "heading"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleHeading({ level: 3 }).run()),
  },
  {
    kind: "block",
    id: "bullet",
    icon: "•",
    title: "Lista punktowana",
    subtitle: "Bullet list",
    group: "Listy",
    keywords: ["bullet", "list", "ul", "lista"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleBulletList().run()),
  },
  {
    kind: "block",
    id: "numbered",
    icon: "1.",
    title: "Lista numerowana",
    subtitle: "Numbered list",
    group: "Listy",
    keywords: ["numbered", "ordered", "ol", "numer"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleOrderedList().run()),
  },
  {
    kind: "block",
    id: "todo",
    icon: "☑",
    title: "Lista zadań",
    subtitle: "To-do checklist",
    group: "Listy",
    keywords: ["todo", "task", "check", "checkbox", "zadania"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleTaskList().run()),
  },
  {
    kind: "block",
    id: "quote",
    icon: "❝",
    title: "Cytat",
    subtitle: "Wyróżniony fragment",
    group: "Bloki",
    keywords: ["quote", "blockquote", "cytat"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleBlockquote().run()),
  },
  {
    kind: "block",
    id: "callout-note",
    icon: "💡",
    title: "Callout — notatka",
    subtitle: "Niebieski blok informacji",
    group: "Bloki",
    keywords: ["callout", "note", "info", "notatka"],
    run: (ed, r) => insertCallout(ed, r, "note"),
  },
  {
    kind: "block",
    id: "callout-tip",
    icon: "✨",
    title: "Callout — wskazówka",
    subtitle: "Podpowiedź / tip",
    group: "Bloki",
    keywords: ["callout", "tip", "hint", "wskazówka"],
    run: (ed, r) => insertCallout(ed, r, "tip"),
  },
  {
    kind: "block",
    id: "callout-warning",
    icon: "⚠️",
    title: "Callout — ostrzeżenie",
    subtitle: "Uwaga, ryzyko",
    group: "Bloki",
    keywords: ["callout", "warning", "alert", "ostrzeżenie"],
    run: (ed, r) => insertCallout(ed, r, "warning"),
  },
  {
    kind: "block",
    id: "callout-success",
    icon: "✅",
    title: "Callout — sukces",
    subtitle: "Pozytywny wynik / lesson learned",
    group: "Bloki",
    keywords: ["callout", "success", "win", "sukces"],
    run: (ed, r) => insertCallout(ed, r, "success"),
  },
  {
    kind: "block",
    id: "divider",
    icon: "—",
    title: "Linia pozioma",
    subtitle: "Separator / divider",
    group: "Bloki",
    keywords: ["divider", "hr", "line", "separator", "linia"],
    run: (ed, r) =>
      applyBlock(ed, r, () => ed.chain().focus().setHorizontalRule().insertContent({ type: "paragraph" }).run()),
  },
  {
    kind: "block",
    id: "code",
    icon: "</>",
    title: "Kod",
    subtitle: "Blok kodu",
    group: "Bloki",
    keywords: ["code", "snippet", "kod"],
    run: (ed, r) => applyBlock(ed, r, () => ed.chain().focus().toggleCodeBlock().run()),
  },
  {
    kind: "block",
    id: "image",
    icon: "🖼",
    title: "Obraz",
    subtitle: "Wstaw zdjęcie lub screenshot",
    group: "Media",
    keywords: ["image", "photo", "screenshot", "obraz", "zdjęcie"],
    run: (ed, r) => {
      ed.chain().focus().deleteRange(r).run();
      pickImageHandler?.();
    },
  },
  {
    kind: "block",
    id: "trade",
    icon: "📊",
    title: "Pozycja (trade)",
    subtitle: "/trade — link do pozycji ze statementu",
    group: "Handel",
    keywords: ["trade", "position", "pozycja", "forex", "ticket"],
    run: (ed, r) => {
      ed.chain().focus().deleteRange(r).insertContent("/trade ").run();
    },
  },
];

const matchesQuery = (cmd: JournalSlashBlockCommand, query: string): boolean => {
  const q = query.toLowerCase().trim();
  if (!q) return true;
  if (cmd.title.toLowerCase().includes(q)) return true;
  if (cmd.subtitle.toLowerCase().includes(q)) return true;
  return cmd.keywords.some((k) => k.includes(q) || q.includes(k));
};

/** Czy pokazać tylko tryb wyszukiwania pozycji (/trade). */
export function isTradeOnlySlashQuery(query: string): boolean {
  const q = query.toLowerCase().trim();
  if (!q) return false;
  if (q === "t" || q === "tr" || q === "tra" || q === "trad") return true;
  return q.startsWith("trade");
}

function buildTradeSlashItems(query: string): JournalSlashMenuItem[] {
  const q = query.toLowerCase();

  if (q === "t" || q === "tr" || q === "tra" || q === "trad") {
    return [
      {
        kind: "trade-hint",
        title: "/trade",
        subtitle: "Kontynuuj pisanie, potem symbol / data / ticket…",
      },
    ];
  }

  if (q === "trade") {
    const recent = searchPositionsForSlashQuery("", 8);
    if (recent.length === 0) {
      return [
        {
          kind: "empty",
          title: "Brak pozycji",
          subtitle: "Zaimportuj statement w Import Trades",
        },
      ];
    }
    return recent.map((hit) => ({ kind: "position", hit }));
  }

  if (!q.startsWith("trade")) return [];

  const searchPart = tradeSlashSearchPart(query);
  const hits = searchPositionsForSlashQuery(searchPart, 12);
  if (hits.length === 0) {
    return [
      {
        kind: "empty",
        title: "Brak wyników",
        subtitle: searchPart ? `Nic dla „${searchPart}"` : "Spróbuj symbol, datę lub ticket",
      },
    ];
  }
  return hits.map((hit) => ({ kind: "position", hit }));
}

/** Pozycje menu slash: bloki Notion + opcjonalnie /trade. */
export function buildJournalSlashMenuItems(query: string): JournalSlashMenuItem[] {
  if (isTradeOnlySlashQuery(query)) {
    return buildTradeSlashItems(query);
  }

  const blocks = JOURNAL_SLASH_BLOCK_COMMANDS.filter((c) => matchesQuery(c, query)).slice(0, 16);
  return blocks;
}

export function getJournalSlashBlockCommand(id: string): JournalSlashBlockCommand | null {
  return JOURNAL_SLASH_BLOCK_COMMANDS.find((c) => c.id === id) ?? null;
}
