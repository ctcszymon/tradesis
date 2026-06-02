/**
 * Blok callout (jak w Notion) — kolorowa ramka + ikona, treść w środku.
 */

import { Node, mergeAttributes } from "@tiptap/core";

export type JournalCalloutVariant = "note" | "tip" | "warning" | "success";

const CALLOUT_ICONS: Record<JournalCalloutVariant, string> = {
  note: "💡",
  tip: "✨",
  warning: "⚠️",
  success: "✅",
};

export const JournalCalloutExtension = Node.create({
  name: "journalCallout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      variant: {
        default: "note" as JournalCalloutVariant,
        parseHTML: (el) => (el as HTMLElement).getAttribute("data-variant") ?? "note",
        renderHTML: (attrs) => ({ "data-variant": attrs.variant }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-journal-callout]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const variant = (node.attrs.variant as JournalCalloutVariant) || "note";
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-journal-callout": "",
        class: `journal-callout journal-callout--${variant}`,
      }),
      [
        "div",
        { class: "journal-callout-icon", "aria-hidden": "true" },
        CALLOUT_ICONS[variant] ?? "💡",
      ],
      ["div", { class: "journal-callout-body" }, 0],
    ];
  },
});
