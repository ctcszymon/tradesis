/**
 * Obrazy w notatce: wstawianie, przeciąganie w tekście, zmiana rozmiaru uchwytem.
 */

import Image from "@tiptap/extension-image";

export const JournalImageExtension = Image.extend({
  name: "image",

  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null as number | null,
        parseHTML: (el) => {
          const w = (el as HTMLElement).getAttribute("width") ?? (el as HTMLElement).style.width;
          if (!w) return null;
          const n = Number.parseInt(String(w).replace("px", ""), 10);
          return Number.isFinite(n) ? n : null;
        },
        renderHTML: (attrs) => {
          if (!attrs.width) return {};
          return { width: attrs.width, style: `width: ${attrs.width}px` };
        },
      },
      alt: {
        default: null as string | null,
      },
    };
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", { ...HTMLAttributes, class: "journal-note-image" }];
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      const wrap = document.createElement("div");
      wrap.className = "journal-image-wrap";
      wrap.dataset.dragHandle = "";

      const img = document.createElement("img");
      img.className = "journal-note-image";
      img.draggable = false;
      img.alt = node.attrs.alt ?? "";
      img.src = node.attrs.src ?? "";
      if (node.attrs.width) img.style.width = `${node.attrs.width}px`;

      const toolbar = document.createElement("div");
      toolbar.className = "journal-image-toolbar";

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "journal-image-tool-btn journal-image-tool-btn--delete";
      delBtn.title = "Remove image";
      delBtn.setAttribute("aria-label", "Remove image");
      delBtn.textContent = "×";

      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "journal-image-resize-handle";
      handle.title = "Drag to resize";
      handle.setAttribute("aria-label", "Resize image");

      toolbar.append(delBtn);
      wrap.append(img, toolbar, handle);

      const commitWidth = (width: number) => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        editor
          .chain()
          .setNodeSelection(pos)
          .updateAttributes("image", { width: Math.round(width) })
          .run();
      };

      handle.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = img.offsetWidth;
        const maxW = wrap.parentElement?.clientWidth ?? 900;

        const onMove = (ev: MouseEvent) => {
          const next = Math.max(96, Math.min(startW + (ev.clientX - startX), maxW));
          img.style.width = `${next}px`;
        };
        const onUp = () => {
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp);
          commitWidth(img.offsetWidth);
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
      });

      delBtn.addEventListener("mousedown", (e) => e.preventDefault());
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const pos = getPos();
        if (typeof pos !== "number") return;
        editor.chain().setNodeSelection(pos).deleteSelection().run();
      });

      const sync = (attrs: typeof node.attrs) => {
        if (attrs.src !== img.src) img.src = attrs.src ?? "";
        img.alt = attrs.alt ?? "";
        if (attrs.width) img.style.width = `${attrs.width}px`;
        else img.style.removeProperty("width");
      };

      sync(node.attrs);

      return {
        dom: wrap,
        update: (updated) => {
          if (updated.type.name !== "image") return false;
          sync(updated.attrs);
          return true;
        },
        selectNode: () => wrap.classList.add("journal-image-wrap--selected"),
        deselectNode: () => wrap.classList.remove("journal-image-wrap--selected"),
      };
    };
  },
}).configure({
  inline: false,
  allowBase64: true,
});
