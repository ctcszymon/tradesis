/**
 * Menu slash `/` — bloki Notion + /trade (pozycje).
 */

import { Extension } from "@tiptap/core";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import {
  buildJournalSlashMenuItems,
  type JournalSlashMenuItem,
} from "./journalSlashCommands";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function renderMenuItem(item: JournalSlashMenuItem, index: number, selected: number): string {
  const active = index === selected ? " journal-slash-item--active" : "";

  if (item.kind === "block") {
    return `<button type="button" class="journal-slash-item${active}" data-index="${index}">
  <span class="journal-slash-icon" aria-hidden="true">${escapeHtml(item.icon)}</span>
  <span class="journal-slash-item-body">
    <span class="journal-slash-item-title">${escapeHtml(item.title)}</span>
    <span class="journal-slash-item-sub muted">${escapeHtml(item.subtitle)}</span>
  </span>
</button>`;
  }

  if (item.kind === "trade-hint") {
    return `<button type="button" class="journal-slash-item journal-slash-item--trade${active}" data-index="${index}">
  <span class="journal-slash-icon" aria-hidden="true">📊</span>
  <span class="journal-slash-item-body">
    <span class="journal-slash-item-title">${escapeHtml(item.title)}</span>
    <span class="journal-slash-item-sub muted">${escapeHtml(item.subtitle)}</span>
  </span>
</button>`;
  }

  if (item.kind === "empty") {
    return `<div class="journal-slash-item journal-slash-item--empty${active}" data-index="${index}">
  <span class="journal-slash-item-title">${escapeHtml(item.title)}</span>
  <span class="journal-slash-item-sub muted">${escapeHtml(item.subtitle)}</span>
</div>`;
  }

  const { hit } = item;
  const pnlClass = hit.profit >= 0 ? "journal-slash-pnl--win" : "journal-slash-pnl--loss";
  const sign = hit.profit >= 0 ? "+" : "";
  return `<button type="button" class="journal-slash-item journal-slash-item--pos${active}" data-index="${index}">
  <span class="journal-slash-item-row">
    <span class="journal-slash-sym">${escapeHtml(hit.symbol)}</span>
    <span class="journal-slash-side journal-slash-side--${hit.side}">${hit.side === "buy" ? "Buy" : "Sell"}</span>
    <span class="journal-slash-pnl ${pnlClass}">${sign}${hit.profit.toFixed(2)}</span>
  </span>
  <span class="journal-slash-item-sub muted">#${escapeHtml(hit.ticket)} · ${escapeHtml(hit.statementName)}</span>
</button>`;
}

function paintList(listEl: HTMLDivElement, items: JournalSlashMenuItem[], selectedIndex: number) {
  let html = "";
  let lastGroup = "";
  let flatIndex = 0;
  for (const item of items) {
    if (item.kind === "block" && item.group !== lastGroup) {
      lastGroup = item.group;
      html += `<div class="journal-slash-group-label">${escapeHtml(item.group)}</div>`;
    }
    html += renderMenuItem(item, flatIndex, selectedIndex);
    flatIndex += 1;
  }
  listEl.innerHTML = html;
}

/** Scrollowalne przodki — menu slash musi się przeliczać przy scrollu kontenerów strony. */
function scrollParentsOf(el: HTMLElement | null): HTMLElement[] {
  const out: HTMLElement[] = [];
  let node = el?.parentElement ?? null;
  while (node && node !== document.documentElement) {
    const { overflowY, overflowX } = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(overflowY) || /(auto|scroll|overlay)/.test(overflowX)) {
      out.push(node);
    }
    node = node.parentElement;
  }
  return out;
}

function createSlashRenderer() {
  let root: HTMLDivElement | null = null;
  let listEl: HTMLDivElement | null = null;
  let items: JournalSlashMenuItem[] = [];
  let selectedIndex = 0;
  let selectItem: ((item: JournalSlashMenuItem) => void) | null = null;
  let getClientRect: (() => DOMRect | null) | null = null;
  let detachReposition: (() => void) | null = null;

  const positionRoot = () => {
    if (!root) return;
    const rect = getClientRect?.();
    if (!rect) return;
    const gap = 6;
    const minWidth = Math.max(300, rect.width);
    const maxLeft = Math.max(8, window.innerWidth - minWidth - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    let top = rect.bottom + gap;
    const menuH = root.offsetHeight || 320;
    if (top + menuH > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuH - gap);
    }
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
    root.style.minWidth = `${minWidth}px`;
  };

  const attachRepositionListeners = (anchorEl: HTMLElement | null) => {
    detachReposition?.();
    const handler = () => positionRoot();
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener("scroll", handler, opts);
    window.addEventListener("resize", handler, opts);
    const parents = scrollParentsOf(anchorEl);
    for (const p of parents) p.addEventListener("scroll", handler, opts);
    detachReposition = () => {
      window.removeEventListener("scroll", handler, opts);
      window.removeEventListener("resize", handler, opts);
      for (const p of parents) p.removeEventListener("scroll", handler, opts);
    };
  };

  const bindClicks = () => {
    if (!listEl) return;
    listEl.querySelectorAll<HTMLElement>("[data-index]").forEach((el) => {
      el.addEventListener("mousedown", (e) => e.preventDefault());
      el.addEventListener("click", () => {
        const idx = Number(el.getAttribute("data-index"));
        const item = items[idx];
        if (!item || item.kind === "empty") return;
        selectItem?.(item);
      });
    });
    listEl.querySelector(".journal-slash-item--active")?.scrollIntoView({ block: "nearest" });
  };

  const paint = () => {
    if (!listEl) return;
    paintList(listEl, items, selectedIndex);
    bindClicks();
  };

  return {
    onStart: (props: SuggestionProps<JournalSlashMenuItem, JournalSlashMenuItem>) => {
      root = document.createElement("div");
      root.className = "journal-slash-menu";
      root.setAttribute("role", "listbox");
      listEl = document.createElement("div");
      listEl.className = "journal-slash-list journal-scroll";
      const hint = document.createElement("p");
      hint.className = "journal-slash-hint muted";
      hint.textContent = "↑↓ wybierz · Enter wstaw · Esc zamknij";
      root.append(hint, listEl);
      document.body.appendChild(root);
      selectItem = (item) => props.command(item);
      items = props.items;
      selectedIndex = 0;
      getClientRect = props.clientRect ?? null;
      attachRepositionListeners(props.editor.view.dom);
      positionRoot();
      paint();
    },
    onUpdate: (props: SuggestionProps<JournalSlashMenuItem, JournalSlashMenuItem>) => {
      items = props.items;
      selectedIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));
      selectItem = (item) => props.command(item);
      getClientRect = props.clientRect ?? null;
      positionRoot();
      paint();
    },
    onKeyDown: (props: SuggestionKeyDownProps) => {
      if (props.event.key === "Escape") return true;
      const selectable = items.filter((i) => i.kind !== "empty");
      if (selectable.length === 0) return false;
      if (props.event.key === "ArrowUp") {
        selectedIndex = Math.max(0, selectedIndex - 1);
        while (items[selectedIndex]?.kind === "empty" && selectedIndex > 0) selectedIndex -= 1;
        paint();
        return true;
      }
      if (props.event.key === "ArrowDown") {
        selectedIndex = Math.min(items.length - 1, selectedIndex + 1);
        while (items[selectedIndex]?.kind === "empty" && selectedIndex < items.length - 1) selectedIndex += 1;
        paint();
        return true;
      }
      if (props.event.key === "Enter") {
        const item = items[selectedIndex];
        if (item && item.kind !== "empty") selectItem?.(item);
        return true;
      }
      return false;
    },
    onExit: () => {
      detachReposition?.();
      detachReposition = null;
      getClientRect = null;
      root?.remove();
      root = null;
      listEl = null;
      items = [];
      selectItem = null;
    },
  };
}

export const JournalSlashExtension = Extension.create({
  name: "journalSlash",

  addProseMirrorPlugins() {
    const renderer = createSlashRenderer();

    return [
      Suggestion<JournalSlashMenuItem, JournalSlashMenuItem>({
        editor: this.editor,
        pluginKey: new PluginKey("journalSlash"),
        char: "/",
        allowSpaces: true,
        allowedPrefixes: [" ", "\n"],
        decorationClass: "journal-slash-query",
        items: ({ query }) => buildJournalSlashMenuItems(query),
        command: ({ editor, range, props: item }) => {
          if (item.kind === "block") {
            item.run(editor, range);
            return;
          }
          if (item.kind === "trade-hint") {
            editor.chain().focus().deleteRange(range).insertContent("/trade ").run();
            return;
          }
          if (item.kind !== "position") return;
          const h = item.hit;
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertContent({
              type: "journalPositionRef",
              attrs: {
                statementId: h.statementId,
                ticket: h.ticket,
                symbol: h.symbol,
                side: h.side,
                profit: h.profit,
              },
            })
            .insertContent(" ")
            .run();
        },
        render: () => renderer,
      }),
    ];
  },
});
