import { describe, expect, it, vi } from "vitest";
import {
  extractDroppedFiles,
  hasDraggedFiles,
  installWindowFileDropGuard,
} from "./fileDrop";

describe("fileDrop utilities", () => {
  it("detects file drags via types, items, or files and ignores plain text drags", () => {
    expect(hasDraggedFiles(null)).toBe(false);
    expect(
      hasDraggedFiles({ types: ["text/plain"] } as unknown as DataTransfer),
    ).toBe(false);
    expect(
      hasDraggedFiles({
        types: ["text/plain", "Files"],
      } as unknown as DataTransfer),
    ).toBe(true);
    expect(
      hasDraggedFiles({
        types: [],
        items: [{ kind: "file" }],
      } as unknown as DataTransfer),
    ).toBe(true);
    expect(
      hasDraggedFiles({
        types: [],
        files: [new File(["hi"], "hi.txt", { type: "text/plain" })],
      } as unknown as DataTransfer),
    ).toBe(true);
  });

  it("extracts files from DataTransfer.items and skips dropped directories", () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const dt = {
      items: [
        {
          kind: "file",
          webkitGetAsEntry: () => ({ isDirectory: true, name: "my-folder" }),
          getAsFile: () => new File([], "my-folder"),
        },
        {
          kind: "file",
          webkitGetAsEntry: () => ({ isDirectory: false, name: "notes.txt" }),
          getAsFile: () => file,
        },
        {
          kind: "string",
          getAsFile: () => null,
        },
      ],
      files: [file],
    } as unknown as DataTransfer;

    const result = extractDroppedFiles(dt);
    expect(result.files).toEqual([file]);
    expect(result.skippedDirectories).toEqual(["my-folder"]);
  });

  it("falls back to DataTransfer.files when items is unavailable", () => {
    const file = new File(["img"], "shot.png", { type: "image/png" });
    const dt = {
      files: [file],
    } as unknown as DataTransfer;

    const result = extractDroppedFiles(dt);
    expect(result.files).toEqual([file]);
    expect(result.skippedDirectories).toEqual([]);
  });

  it("guards window against accidental file navigation while preserving handled drops", () => {
    const listeners: Record<string, EventListener> = {};
    const fakeWindow = {
      addEventListener: vi.fn((type: string, fn: EventListener) => {
        listeners[type] = fn;
      }),
      removeEventListener: vi.fn((type: string) => {
        delete listeners[type];
      }),
    } as unknown as Window;

    const cleanup = installWindowFileDropGuard(fakeWindow);

    // Unhandled file dragover is prevented and sets dropEffect = "none"
    const dragOverDt = { types: ["Files"], dropEffect: "copy" };
    const dragOverEvent = {
      defaultPrevented: false,
      dataTransfer: dragOverDt,
      preventDefault: vi.fn(),
    } as unknown as DragEvent;
    listeners.dragover(dragOverEvent);
    expect(dragOverEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(dragOverDt.dropEffect).toBe("none");

    // Already-handled dragover (e.g. over SessionView) is left alone
    const handledDt = { types: ["Files"], dropEffect: "copy" };
    const handledEvent = {
      defaultPrevented: true,
      dataTransfer: handledDt,
      preventDefault: vi.fn(),
    } as unknown as DragEvent;
    listeners.dragover(handledEvent);
    expect(handledEvent.preventDefault).not.toHaveBeenCalled();
    expect(handledDt.dropEffect).toBe("copy");

    // Unhandled file drop is prevented
    const dropEvent = {
      defaultPrevented: false,
      dataTransfer: { types: ["Files"] },
      preventDefault: vi.fn(),
    } as unknown as DragEvent;
    listeners.drop(dropEvent);
    expect(dropEvent.preventDefault).toHaveBeenCalledTimes(1);

    // Non-file drop is not prevented
    const textDrop = {
      defaultPrevented: false,
      dataTransfer: { types: ["text/plain"] },
      preventDefault: vi.fn(),
    } as unknown as DragEvent;
    listeners.drop(textDrop);
    expect(textDrop.preventDefault).not.toHaveBeenCalled();

    cleanup();
    expect(fakeWindow.removeEventListener).toHaveBeenCalledTimes(2);
  });
});
