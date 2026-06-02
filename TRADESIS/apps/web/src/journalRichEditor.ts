/**
 * Rich-text edytor notatek dziennika (TipTap).
 * Treść zapisywana jako HTML w `JournalEntry.content`.
 */

import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import {
  JournalPositionRefExtension,
  type JournalPositionRefAttrs,
} from "./journalPositionRefExtension";
import { JournalSlashExtension } from "./journalSlashExtension";
import { setJournalSlashImagePicker } from "./journalSlashCommands";
import { bindJournalPositionRefContextMenu, ensureJournalPositionRefMenuGlobalClose } from "./journalPositionRefMenu";
import { JournalImageExtension } from "./journalImageExtension";
import { JournalCalloutExtension } from "./journalCalloutExtension";
import { prepareJournalImageFiles, type PreparedJournalImage } from "./journalImageUpload";

let activeEditor: Editor | null = null;

/** Tekst bez znaczników — do streak, snippetów, podglądu. */
export function journalContentPlainText(content: string): string {
  const raw = content.trim();
  if (!raw) return "";
  if (!raw.includes("<")) return raw;
  const div = document.createElement("div");
  div.innerHTML = raw;
  return (div.textContent ?? "").replace(/\u00a0/g, " ").trim();
}

/** Plain text / legacy markdown → HTML dla TipTap. */
export function journalContentToEditorHtml(content: string): string {
  const raw = content.trim();
  if (!raw) return "";
  if (raw.includes("<")) return raw;
  const lines = raw.split("\n");
  const parts: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      parts.push("<p></p>");
      continue;
    }
    if (t.startsWith("## ")) {
      parts.push(`<h2>${escapeHtml(t.slice(3))}</h2>`);
    } else if (t.startsWith("# ")) {
      parts.push(`<h2>${escapeHtml(t.slice(2))}</h2>`);
    } else {
      parts.push(`<p>${escapeHtml(t)}</p>`);
    }
  }
  return parts.join("") || "<p></p>";
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export type JournalRichEditorOptions = {
  initialContent: string;
  placeholder?: string;
  onUpdate?: () => void;
};

type ToolbarBtn = { id: string; label: string; title: string; run: (ed: Editor) => void };

const TOOLBAR_GROUPS: { label: string; items: ToolbarBtn[] }[] = [
  {
    label: "Styl",
    items: [
      { id: "bold", label: "B", title: "Pogrubienie", run: (ed) => ed.chain().focus().toggleBold().run() },
      { id: "italic", label: "I", title: "Kursywa", run: (ed) => ed.chain().focus().toggleItalic().run() },
      { id: "underline", label: "U", title: "Podkreślenie", run: (ed) => ed.chain().focus().toggleUnderline().run() },
      { id: "strike", label: "S", title: "Przekreślenie", run: (ed) => ed.chain().focus().toggleStrike().run() },
    ],
  },
  {
    label: "Nagłówki",
    items: [
      { id: "h1", label: "H1", title: "Nagłówek 1", run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
      { id: "h2", label: "H2", title: "Nagłówek 2", run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
      { id: "h3", label: "H3", title: "Nagłówek 3", run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
    ],
  },
  {
    label: "Listy",
    items: [
      { id: "bullet", label: "•", title: "Lista punktowana", run: (ed) => ed.chain().focus().toggleBulletList().run() },
      { id: "ordered", label: "1.", title: "Lista numerowana", run: (ed) => ed.chain().focus().toggleOrderedList().run() },
      { id: "todo", label: "☑", title: "Lista zadań", run: (ed) => ed.chain().focus().toggleTaskList().run() },
    ],
  },
  {
    label: "Bloki",
    items: [
      { id: "quote", label: "❝", title: "Cytat", run: (ed) => ed.chain().focus().toggleBlockquote().run() },
      {
        id: "callout",
        label: "💡",
        title: "Callout (notatka)",
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: "journalCallout",
              attrs: { variant: "note" },
              content: [{ type: "paragraph" }],
            })
            .run(),
      },
      { id: "divider", label: "—", title: "Linia pozioma", run: (ed) => ed.chain().focus().setHorizontalRule().run() },
      { id: "code", label: "</>", title: "Blok kodu", run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
    ],
  },
  {
    label: "Wstaw",
    items: [
      {
        id: "link",
        label: "🔗",
        title: "Link",
        run: (ed) => {
          const prev = ed.getAttributes("link").href as string | undefined;
          const url = window.prompt("URL", prev ?? "https://");
          if (url === null) return;
          if (url === "") {
            ed.chain().focus().extendMarkRange("link").unsetLink().run();
            return;
          }
          ed.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
        },
      },
    ],
  },
];

function setImageStatus(mountEl: HTMLElement, message: string, isError = false) {
  const el = mountEl.querySelector<HTMLElement>(".journal-rich-image-status");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("journal-rich-image-status--error", isError);
  if (message) {
    window.setTimeout(() => {
      if (el.textContent === message) el.textContent = "";
    }, 4000);
  }
}

function insertPreparedImages(images: PreparedJournalImage[], onUpdate?: () => void) {
  if (!activeEditor || images.length === 0) return;
  let chain = activeEditor.chain().focus();
  for (const img of images) {
    chain = chain.setImage({
      src: img.src,
      alt: img.alt,
      ...(img.width != null ? { width: img.width } : {}),
    });
  }
  chain.run();
  onUpdate?.();
}

async function ingestImageFiles(
  files: FileList | File[],
  mountEl: HTMLElement,
  onUpdate?: () => void,
): Promise<void> {
  const list = Array.from(files);
  if (list.length === 0) return;
  setImageStatus(mountEl, "Przetwarzanie obrazu…");
  try {
    const prepared = await prepareJournalImageFiles(list);
    insertPreparedImages(prepared, onUpdate);
    setImageStatus(mountEl, prepared.length > 1 ? `Dodano ${prepared.length} obrazy` : "Dodano obraz");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Nie udało się dodać obrazu";
    setImageStatus(mountEl, msg, true);
  }
}

function bindEditorDragDrop(mountEl: HTMLElement, onUpdate?: () => void) {
  let depth = 0;

  const hasImageFiles = (dt: DataTransfer | null) => {
    if (!dt?.types.includes("Files")) return false;
    return Array.from(dt.items).some((i) => i.kind === "file" && i.type.startsWith("image/"));
  };

  const enter = (e: DragEvent) => {
    if (!hasImageFiles(e.dataTransfer)) return;
    e.preventDefault();
    depth += 1;
    mountEl.classList.add("journal-rich-editor-mount--dragover");
  };

  const leave = (e: DragEvent) => {
    if (!hasImageFiles(e.dataTransfer)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) mountEl.classList.remove("journal-rich-editor-mount--dragover");
  };

  const drop = (e: DragEvent) => {
    if (!hasImageFiles(e.dataTransfer)) return;
    e.preventDefault();
    depth = 0;
    mountEl.classList.remove("journal-rich-editor-mount--dragover");
    const files = e.dataTransfer?.files;
    if (files?.length) void ingestImageFiles(files, mountEl, onUpdate);
  };

  mountEl.addEventListener("dragenter", enter);
  mountEl.addEventListener("dragleave", leave);
  mountEl.addEventListener("dragover", (e) => {
    if (hasImageFiles(e.dataTransfer)) e.preventDefault();
  });
  mountEl.addEventListener("drop", drop);
}

function buildToolbar(toolbar: HTMLElement, mountEl: HTMLElement, onUpdate?: () => void) {
  const slashHint = document.createElement("span");
  slashHint.className = "journal-rich-slash-hint muted";
  slashHint.textContent = "Wpisz / aby dodać blok";
  toolbar.appendChild(slashHint);

  for (const group of TOOLBAR_GROUPS) {
    const wrap = document.createElement("div");
    wrap.className = "journal-rich-toolbar-group";
    wrap.title = group.label;
    for (const action of group.items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "journal-rich-toolbar-btn";
      btn.title = action.title;
      btn.setAttribute("data-rich-cmd", action.id);
      btn.innerHTML = action.label;
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        if (activeEditor) action.run(activeEditor);
      });
      wrap.appendChild(btn);
    }
    toolbar.appendChild(wrap);
  }

  const imageBtn = document.createElement("button");
  imageBtn.type = "button";
  imageBtn.className = "journal-rich-toolbar-btn";
  imageBtn.title = "Obraz (wklej lub przeciągnij)";
  imageBtn.setAttribute("data-rich-cmd", "image");
  imageBtn.innerHTML = "🖼";
  imageBtn.addEventListener("mousedown", (e) => e.preventDefault());

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.multiple = true;
  fileInput.hidden = true;
  const openImagePicker = () => fileInput.click();
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.length) void ingestImageFiles(fileInput.files, mountEl, onUpdate);
    fileInput.value = "";
  });
  imageBtn.addEventListener("click", openImagePicker);
  setJournalSlashImagePicker(openImagePicker);

  const insertGroup = document.createElement("div");
  insertGroup.className = "journal-rich-toolbar-group";
  insertGroup.append(imageBtn, fileInput);
  toolbar.appendChild(insertGroup);

  const statusEl = document.createElement("span");
  statusEl.className = "journal-rich-image-status muted";
  statusEl.setAttribute("aria-live", "polite");
  toolbar.appendChild(statusEl);
}

/**
 * Montuje edytor w `#journal-rich-editor` (najpierw wypełnia mount pustym shell + toolbar).
 */
export function mountJournalRichEditor(mountEl: HTMLElement, options: JournalRichEditorOptions): void {
  destroyJournalRichEditor();
  mountEl.innerHTML = `<div class="journal-rich-toolbar" role="toolbar" aria-label="Formatowanie"></div>
<div class="journal-rich-drop-hint" aria-hidden="true">Upuść zdjęcia lub screenshoty tutaj</div>
<div class="journal-rich-prose journal-scroll"></div>`;
  const toolbar = mountEl.querySelector<HTMLElement>(".journal-rich-toolbar");
  const proseMount = mountEl.querySelector<HTMLElement>(".journal-rich-prose");
  if (!toolbar || !proseMount) return;

  bindEditorDragDrop(mountEl, options.onUpdate);
  buildToolbar(toolbar, mountEl, options.onUpdate);

  activeEditor = new Editor({
    element: proseMount,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        blockquote: { HTMLAttributes: { class: "journal-blockquote" } },
        codeBlock: { HTMLAttributes: { class: "journal-code-block" } },
        horizontalRule: { HTMLAttributes: { class: "journal-hr" } },
      }),
      TaskList.configure({ HTMLAttributes: { class: "journal-task-list" } }),
      TaskItem.configure({ nested: true, HTMLAttributes: { class: "journal-task-item" } }),
      Underline,
      Link.configure({ openOnClick: false }),
      JournalImageExtension,
      JournalCalloutExtension,
      JournalPositionRefExtension,
      JournalSlashExtension,
      Placeholder.configure({
        placeholder:
          options.placeholder ??
          "Pisz notatkę… wpisz / dla bloków (callout, lista, kod) lub /trade dla pozycji",
      }),
    ],
    content: journalContentToEditorHtml(options.initialContent),
    onUpdate: () => options.onUpdate?.(),
    editorProps: {
      handlePaste(view, event) {
        void view;
        const items = event.clipboardData?.items;
        if (!items) return false;
        const imageFiles: File[] = [];
        for (const item of items) {
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const f = item.getAsFile();
            if (f) imageFiles.push(f);
          }
        }
        if (imageFiles.length === 0) return false;
        event.preventDefault();
        void ingestImageFiles(imageFiles, mountEl, options.onUpdate);
        return true;
      },
      handleDrop(view, event, _slice, moved) {
        if (moved) return false;
        const files = event.dataTransfer?.files;
        if (!files?.length) return false;
        const images = Array.from(files).filter((f) => f.type.startsWith("image/"));
        if (images.length === 0) return false;
        event.preventDefault();
        const coords = { left: event.clientX, top: event.clientY };
        void ingestImageFiles(images, mountEl, options.onUpdate).then(() => {
          const pos = view.posAtCoords(coords);
          if (pos && activeEditor) activeEditor.commands.setTextSelection(pos.pos);
        });
        return true;
      },
    },
  });

  ensureJournalPositionRefMenuGlobalClose();
  bindJournalPositionRefContextMenu(mountEl);
}

export function destroyJournalRichEditor(): void {
  activeEditor?.destroy();
  activeEditor = null;
  setJournalSlashImagePicker(null);
}

export function getJournalRichEditorHtml(): string {
  if (!activeEditor) return "";
  return activeEditor.getHTML();
}

export function setJournalRichEditorHtml(html: string): void {
  if (!activeEditor) return;
  activeEditor.commands.setContent(journalContentToEditorHtml(html), { emitUpdate: false });
}

export function insertJournalRichEditorHtml(html: string): void {
  if (!activeEditor) return;
  activeEditor.chain().focus().insertContent(html).run();
}

/** Mention pozycji w notatce (atom TipTap — jak link do taska w ClickUp). */
export function insertJournalPositionRefChip(
  statementId: string,
  ticket: string,
  position: Pick<JournalPositionRefAttrs, "symbol" | "side" | "profit">,
): void {
  if (!activeEditor) return;
  activeEditor
    .chain()
    .focus()
    .insertContent({
      type: "journalPositionRef",
      attrs: {
        statementId,
        ticket,
        symbol: position.symbol,
        side: position.side,
        profit: position.profit,
      },
    })
    .insertContent(" ")
    .run();
}

export function focusJournalRichEditor(): void {
  activeEditor?.commands.focus();
}
