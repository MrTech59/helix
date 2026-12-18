import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ContextMenuState {
  x: number;
  y: number;
  kind: "editable" | "selection";
  editableEl: HTMLInputElement | HTMLTextAreaElement | null;
  selStart: number;
  selEnd: number;
  selectedText: string;
}

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /mac|iphone|ipad|ipod/i.test(
    navigator.platform || navigator.userAgent || "",
  );
}

function setReactInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  caretPos: number,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  try {
    el.setSelectionRange(caretPos, caretPos);
  } catch {
    // Some input types (e.g. email/number) do not support setSelectionRange
  }
}

export default function AppContextMenu() {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as Element | null;
      if (target?.closest?.('[data-allow-native-context-menu="true"]')) {
        setMenu(null);
        return;
      }

      const editable = target?.closest?.("input, textarea") as
        | HTMLInputElement
        | HTMLTextAreaElement
        | null;
      const isTextInput =
        editable &&
        !(
          editable instanceof HTMLInputElement &&
          [
            "button",
            "checkbox",
            "color",
            "file",
            "hidden",
            "image",
            "radio",
            "range",
            "reset",
            "submit",
          ].includes((editable.type || "text").toLowerCase())
        );

      if (isTextInput && editable) {
        e.preventDefault();
        const start = editable.selectionStart ?? 0;
        const end = editable.selectionEnd ?? start;
        const selectedText = editable.value.slice(start, end);
        setMenu({
          x: Math.min(e.clientX, Math.max(8, window.innerWidth - 196)),
          y: Math.min(e.clientY, Math.max(8, window.innerHeight - 170)),
          kind: "editable",
          editableEl: editable,
          selStart: start,
          selEnd: end,
          selectedText,
        });
        return;
      }

      const selectedText = window.getSelection()?.toString() ?? "";
      if (selectedText.trim().length > 0) {
        e.preventDefault();
        setMenu({
          x: Math.min(e.clientX, Math.max(8, window.innerWidth - 180)),
          y: Math.min(e.clientY, Math.max(8, window.innerHeight - 60)),
          kind: "selection",
          editableEl: null,
          selStart: 0,
          selEnd: 0,
          selectedText,
        });
        return;
      }

      // Suppress default WebView2/browser context menu on non-editable app chrome
      e.preventDefault();
      setMenu(null);
    };

    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const handleDismiss = () => setMenu(null);

    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleDismiss, true);
    window.addEventListener("blur", handleDismiss);
    return () => {
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("blur", handleDismiss);
    };
  }, [menu]);

  if (!menu || typeof document === "undefined") return null;

  const mod = isMacPlatform() ? "⌘" : "Ctrl+";
  const hasSelection = menu.selectedText.length > 0;
  const isReadOnly = Boolean(
    menu.editableEl && (menu.editableEl.readOnly || menu.editableEl.disabled),
  );

  const handleCut = () => {
    const { editableEl, selStart, selEnd, selectedText } = menu;
    setMenu(null);
    if (!editableEl || !selectedText || isReadOnly) return;
    void navigator.clipboard?.writeText(selectedText).catch(() => {});
    const next =
      editableEl.value.slice(0, selStart) + editableEl.value.slice(selEnd);
    setReactInputValue(editableEl, next, selStart);
  };

  const handleCopy = () => {
    const { selectedText, editableEl } = menu;
    setMenu(null);
    if (!selectedText) return;
    void navigator.clipboard?.writeText(selectedText).catch(() => {});
    editableEl?.focus();
  };

  const handlePaste = () => {
    const { editableEl, selStart, selEnd } = menu;
    setMenu(null);
    if (!editableEl || isReadOnly || !navigator.clipboard?.readText) return;
    void navigator.clipboard
      .readText()
      .then((text) => {
        if (typeof text !== "string") return;
        const next =
          editableEl.value.slice(0, selStart) +
          text +
          editableEl.value.slice(selEnd);
        setReactInputValue(editableEl, next, selStart + text.length);
      })
      .catch(() => {});
  };

  const handleSelectAll = () => {
    const { editableEl } = menu;
    setMenu(null);
    if (!editableEl) return;
    editableEl.focus();
    editableEl.select();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Edit actions"
      style={{ left: menu.x, top: menu.y }}
      className="fixed z-[100] min-w-[180px] rounded-xl border border-border bg-card text-card-foreground shadow-xl py-1.5 text-xs select-none"
    >
      {menu.kind === "editable" ? (
        <>
          <button
            type="button"
            role="menuitem"
            disabled={!hasSelection || isReadOnly}
            onClick={handleCut}
            className="w-full flex items-center justify-between gap-4 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground disabled:opacity-40 disabled:pointer-events-none transition-colors text-left"
          >
            <span>Cut</span>
            <span className="text-[11px] text-muted-foreground font-mono">
              {mod}X
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!hasSelection}
            onClick={handleCopy}
            className="w-full flex items-center justify-between gap-4 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground disabled:opacity-40 disabled:pointer-events-none transition-colors text-left"
          >
            <span>Copy</span>
            <span className="text-[11px] text-muted-foreground font-mono">
              {mod}C
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={isReadOnly}
            onClick={handlePaste}
            className="w-full flex items-center justify-between gap-4 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground disabled:opacity-40 disabled:pointer-events-none transition-colors text-left"
          >
            <span>Paste</span>
            <span className="text-[11px] text-muted-foreground font-mono">
              {mod}V
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!menu.editableEl?.value.length}
            onClick={handleSelectAll}
            className="w-full flex items-center justify-between gap-4 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground disabled:opacity-40 disabled:pointer-events-none transition-colors text-left"
          >
            <span>Select All</span>
            <span className="text-[11px] text-muted-foreground font-mono">
              {mod}A
            </span>
          </button>
        </>
      ) : (
        <button
          type="button"
          role="menuitem"
          onClick={handleCopy}
          className="w-full flex items-center justify-between gap-4 px-3 py-1.5 hover:bg-accent hover:text-accent-foreground transition-colors text-left"
        >
          <span>Copy</span>
          <span className="text-[11px] text-muted-foreground font-mono">
            {mod}C
          </span>
        </button>
      )}
    </div>,
    document.body,
  );
}
