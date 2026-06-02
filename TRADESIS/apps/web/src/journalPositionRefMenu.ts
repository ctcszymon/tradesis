/**
 * Menu PPM na chipie pozycji w notatce — podgląd + kopia linii TradingView.
 */

import { readJournalPositionRefAttrs } from "./journalPositionRefExtension";
import { findStatementPosition } from "./statementStore";
import {
  buildTradingViewPositionLine,
  copyTradingViewPositionLine,
  formatTradingViewPositionPreview,
  showTradingViewCopiedToast,
  type TradingViewPositionLineInput,
} from "./tradingViewPositionLine";
import { statementSymbolToTradingView } from "./tradingViewAdvancedChart";

let openMenuEl: HTMLElement | null = null;

const closeMenu = () => {
  openMenuEl?.remove();
  openMenuEl = null;
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function attrsToLineInput(
  attrs: NonNullable<ReturnType<typeof readJournalPositionRefAttrs>>,
  position: ReturnType<typeof findStatementPosition>,
): TradingViewPositionLineInput {
  if (position) {
    return {
      ticket: position.ticket || String(position.index),
      symbol: position.symbol,
      side: position.side,
      volume: position.volume,
      openTime: position.openTime,
      closeTime: position.closeTime,
      profit: position.profit,
      openPrice: position.openPrice,
      closePrice: position.closePrice,
      stopLossPrice: position.stopLossPrice,
    };
  }
  return {
    ticket: attrs.ticket.replace(/^idx-/, "") || attrs.ticket,
    symbol: attrs.symbol,
    side: attrs.side,
    volume: 0,
    openTime: new Date(),
    closeTime: new Date(),
    profit: attrs.profit,
    openPrice: 0,
    closePrice: 0,
  };
}

function openPositionRefMenu(clientX: number, clientY: number, target: HTMLElement): void {
  const attrs = readJournalPositionRefAttrs(target);
  if (!attrs) return;

  closeMenu();

  const position = findStatementPosition(attrs.statementId, attrs.ticket);
  const lineInput = attrsToLineInput(attrs, position);
  const tvLine = buildTradingViewPositionLine(lineInput);
  const preview = formatTradingViewPositionPreview(lineInput);
  const missingStatement = !position;

  const menu = document.createElement("div");
  menu.className = "journal-pos-ref-menu";
  menu.setAttribute("role", "menu");

  menu.innerHTML = `
<div class="journal-pos-ref-menu-preview">
  <span class="journal-pos-ref-menu-preview-title">Podgląd pozycji</span>
  <pre class="journal-pos-ref-menu-preview-body">${escapeHtml(preview)}</pre>
  ${
    missingStatement
      ? `<p class="journal-pos-ref-menu-warn muted">Pełne dane (ceny, czasy) — zaimportuj ponownie statement lub użyj aktualnego pliku.</p>`
      : ""
  }
  <code class="journal-pos-ref-menu-line muted">${escapeHtml(tvLine.length > 120 ? `${tvLine.slice(0, 120)}…` : tvLine)}</code>
</div>
<button type="button" class="journal-pos-ref-menu-item" data-action="copy-tv">Kopiuj linię do TradingView</button>
<button type="button" class="journal-pos-ref-menu-item" data-action="open-tv">Otwórz wykres TradingView</button>
`;

  menu.querySelector<HTMLButtonElement>('[data-action="copy-tv"]')?.addEventListener("click", async () => {
    const ok = await copyTradingViewPositionLine(tvLine);
    if (ok) showTradingViewCopiedToast();
    else showTradingViewCopiedToast("Nie udało się skopiować");
    closeMenu();
  });

  menu.querySelector<HTMLButtonElement>('[data-action="open-tv"]')?.addEventListener("click", () => {
    const sym = statementSymbolToTradingView(lineInput.symbol);
    window.open(
      `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}`,
      "_blank",
      "noopener,noreferrer",
    );
    closeMenu();
  });

  document.body.appendChild(menu);
  openMenuEl = menu;

  const pad = 8;
  const rect = menu.getBoundingClientRect();
  let left = clientX;
  let top = clientY;
  if (left + rect.width > window.innerWidth - pad) left = window.innerWidth - rect.width - pad;
  if (top + rect.height > window.innerHeight - pad) top = window.innerHeight - rect.height - pad;
  menu.style.left = `${Math.max(pad, left)}px`;
  menu.style.top = `${Math.max(pad, top)}px`;
}

/**
 * PPM na `.journal-pos-ref` w edytorze lub podglądzie historii.
 */
export function bindJournalPositionRefContextMenu(root: HTMLElement): void {
  root.addEventListener("contextmenu", (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>(
      ".journal-pos-ref, [data-journal-pos-ref]",
    );
    if (!target || !root.contains(target)) return;
    e.preventDefault();
    e.stopPropagation();
    openPositionRefMenu(e.clientX, e.clientY, target);
  });
}

let globalCloseBound = false;

export function ensureJournalPositionRefMenuGlobalClose(): void {
  if (globalCloseBound) return;
  globalCloseBound = true;
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!openMenuEl) return;
      if (openMenuEl.contains(e.target as Node)) return;
      closeMenu();
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });
}
