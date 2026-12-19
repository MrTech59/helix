export interface ExtractedDroppedFiles {
  files: File[];
  skippedDirectories: string[];
}

/**
 * Returns true if the DataTransfer payload represents dragged files (e.g. from
 * the OS file manager or another app), ignoring plain text or internal drags.
 */
export function hasDraggedFiles(
  dataTransfer: DataTransfer | null | undefined,
): boolean {
  if (!dataTransfer) return false;
  if (dataTransfer.types) {
    const types = Array.from(dataTransfer.types);
    if (types.includes("Files")) {
      return true;
    }
  }
  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      if (dataTransfer.items[i].kind === "file") {
        return true;
      }
    }
  }
  return Boolean(dataTransfer.files && dataTransfer.files.length > 0);
}

/**
 * Extracts attachable File objects from a drop event's DataTransfer, skipping
 * dropped directories (which cannot be read as flat files by FileReader).
 */
export function extractDroppedFiles(
  dataTransfer: DataTransfer | null | undefined,
): ExtractedDroppedFiles {
  if (!dataTransfer) {
    return { files: [], skippedDirectories: [] };
  }

  const files: File[] = [];
  const skippedDirectories: string[] = [];

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item.kind !== "file") continue;
      const entry =
        typeof item.webkitGetAsEntry === "function"
          ? item.webkitGetAsEntry()
          : null;
      if (entry?.isDirectory) {
        skippedDirectories.push(entry.name || "folder");
        continue;
      }
      const file = item.getAsFile();
      if (file) {
        files.push(file);
      }
    }
    if (files.length > 0 || skippedDirectories.length > 0) {
      return { files, skippedDirectories };
    }
  }

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return {
      files: Array.from(dataTransfer.files),
      skippedDirectories: [],
    };
  }

  return { files: [], skippedDirectories: [] };
}

/**
 * Prevents the browser / Tauri WebView from navigating away when a user
 * accidentally drops a file outside a designated drop zone.
 */
export function installWindowFileDropGuard(
  targetWindow: Window | undefined = typeof window !== "undefined"
    ? window
    : undefined,
): () => void {
  if (!targetWindow) return () => {};

  const handleDragOver = (e: DragEvent) => {
    if (e.defaultPrevented) return;
    if (hasDraggedFiles(e.dataTransfer)) {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "none";
      }
    }
  };

  const handleDrop = (e: DragEvent) => {
    if (e.defaultPrevented) return;
    if (hasDraggedFiles(e.dataTransfer)) {
      e.preventDefault();
    }
  };

  targetWindow.addEventListener("dragover", handleDragOver);
  targetWindow.addEventListener("drop", handleDrop);

  return () => {
    targetWindow.removeEventListener("dragover", handleDragOver);
    targetWindow.removeEventListener("drop", handleDrop);
  };
}
