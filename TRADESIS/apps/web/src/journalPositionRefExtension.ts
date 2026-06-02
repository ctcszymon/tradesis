/**
 * TipTap: atomowe odwołanie do pozycji (inline mention, jak task w ClickUp).
 * Atrybuty: statementId, ticket, symbol, side, profit.
 */

import { Node, mergeAttributes } from "@tiptap/core";

export type JournalPositionRefAttrs = {
  statementId: string;
  ticket: string;
  symbol: string;
  side: "buy" | "sell";
  profit: number;
};

/** Parsuje starą etykietę `#123 EURUSD +50.00`. */
export function parseLegacyPositionRefLabel(text: string): Partial<JournalPositionRefAttrs> {
  const t = text.trim();
  const m = t.match(/^#(\S+)\s+(\S+)\s+([+-]?\d+(?:\.\d+)?)/);
  if (!m) return {};
  return {
    ticket: m[1],
    symbol: m[2],
    profit: Number(m[3]) || 0,
  };
}

const readAttr = (el: HTMLElement, name: string): string | null => el.getAttribute(name);

/** Atrybuty chipa z DOM (edytor lub podgląd historii). */
export const readJournalPositionRefAttrs = (el: HTMLElement): JournalPositionRefAttrs | null => {
  const parsed = attrsFromElement(el);
  return parsed === false ? null : parsed;
};

const attrsFromElement = (el: HTMLElement): false | JournalPositionRefAttrs => {
  const statementId = readAttr(el, "data-statement-id");
  const ticket = readAttr(el, "data-ticket");
  if (!statementId || !ticket) return false;

  let symbol = readAttr(el, "data-symbol") ?? "";
  const sideRaw = readAttr(el, "data-side");
  let side: "buy" | "sell" = sideRaw === "sell" ? "sell" : "buy";
  let profit = Number(readAttr(el, "data-profit"));
  if (!Number.isFinite(profit)) profit = 0;

  if (!symbol) {
    const legacy = parseLegacyPositionRefLabel(el.textContent ?? "");
    symbol = legacy.symbol ?? symbol;
    if (legacy.profit !== undefined) profit = legacy.profit;
  }

  return { statementId, ticket, symbol: symbol || "—", side, profit };
};

export const JournalPositionRefExtension = Node.create({
  name: "journalPositionRef",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      statementId: { default: null as string | null },
      ticket: { default: null as string | null },
      symbol: { default: "" },
      side: { default: "buy" as "buy" | "sell" },
      profit: { default: 0 },
    };
  },

  parseHTML() {
    return [
      { tag: 'span[data-journal-pos-ref=""]', getAttrs: (node) => attrsFromElement(node as HTMLElement) },
      { tag: "span[data-journal-pos-ref]", getAttrs: (node) => attrsFromElement(node as HTMLElement) },
      { tag: "span.journal-pos-ref", getAttrs: (node) => attrsFromElement(node as HTMLElement) },
    ];
  },

  renderHTML({ node }) {
    const { statementId, ticket, symbol, side, profit } = node.attrs as JournalPositionRefAttrs;
    const pnl = Number(profit) || 0;
    const sign = pnl >= 0 ? "+" : "";
    const pnlText = `${sign}${pnl.toFixed(2)}`;
    const pnlClass = pnl >= 0 ? "journal-pos-ref__pnl--win" : "journal-pos-ref__pnl--loss";
    const sideLabel = side === "sell" ? "Sell" : "Buy";
    const ticketLabel = ticket.startsWith("idx-") ? ticket : `#${ticket}`;

    return [
      "span",
      mergeAttributes({
        class: "journal-pos-ref",
        "data-journal-pos-ref": "",
        "data-statement-id": statementId,
        "data-ticket": ticket,
        "data-symbol": symbol,
        "data-side": side,
        "data-profit": String(pnl),
        contenteditable: "false",
        title: `${symbol} ${ticketLabel} · ${sideLabel} · ${pnlText} · PPM: kopia do TradingView`,
      }),
      ["span", { class: "journal-pos-ref__icon", "aria-hidden": "true" }],
      ["span", { class: "journal-pos-ref__symbol" }, symbol],
      ["span", { class: "journal-pos-ref__ticket" }, ticketLabel],
      ["span", { class: `journal-pos-ref__side journal-pos-ref__side--${side}` }, sideLabel],
      ["span", { class: `journal-pos-ref__pnl ${pnlClass}` }, pnlText],
    ];
  },
});
