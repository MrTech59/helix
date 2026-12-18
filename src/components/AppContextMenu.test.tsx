import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AppContextMenu from "./AppContextMenu";

describe("AppContextMenu", () => {
  it("shows Cut, Copy, Paste, and Select All on right-click inside a textarea and performs edits", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn().mockResolvedValue("WORLD");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText, readText },
    });

    render(
      <div>
        <textarea aria-label="Chat box" defaultValue="Hello there" />
        <AppContextMenu />
      </div>,
    );

    const ta = screen.getByLabelText("Chat box") as HTMLTextAreaElement;
    ta.setSelectionRange(6, 11); // "there"
    fireEvent.contextMenu(ta, { clientX: 50, clientY: 50 });

    expect(
      screen.getByRole("menu", { name: "Edit actions" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Cut/i })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: /Copy/i })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: /Paste/i })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: /Select All/i })).toBeEnabled();

    // Cut "there"
    fireEvent.click(screen.getByRole("menuitem", { name: /Cut/i }));
    expect(writeText).toHaveBeenCalledWith("there");
    expect(ta.value).toBe("Hello ");

    // Paste "WORLD" at caret
    ta.setSelectionRange(6, 6);
    fireEvent.contextMenu(ta, { clientX: 50, clientY: 50 });
    fireEvent.click(screen.getByRole("menuitem", { name: /Paste/i }));
    await waitFor(() => {
      expect(ta.value).toBe("Hello WORLD");
    });

    // Select All
    fireEvent.contextMenu(ta, { clientX: 50, clientY: 50 });
    fireEvent.click(screen.getByRole("menuitem", { name: /Select All/i }));
    expect(ta.selectionStart).toBe(0);
    expect(ta.selectionEnd).toBe("Hello WORLD".length);
  });

  it("shows Copy when right-clicking selected non-editable text and suppresses menu on empty chrome", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const getSelectionSpy = vi.spyOn(window, "getSelection");

    render(
      <div>
        <p>Some assistant message</p>
        <AppContextMenu />
      </div>,
    );

    // No selection -> menu stays hidden
    getSelectionSpy.mockReturnValue({ toString: () => "" } as Selection);
    fireEvent.contextMenu(screen.getByText("Some assistant message"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    // With selection -> shows Copy menu
    getSelectionSpy.mockReturnValue({
      toString: () => "assistant message",
    } as Selection);
    fireEvent.contextMenu(screen.getByText("Some assistant message"));
    const copyItem = screen.getByRole("menuitem", { name: /Copy/i });
    expect(copyItem).toBeInTheDocument();
    fireEvent.click(copyItem);
    expect(writeText).toHaveBeenCalledWith("assistant message");

    getSelectionSpy.mockRestore();
  });

  it("allows the native context menu on elements with data-allow-native-context-menu and dismisses any open custom menu", () => {
    render(
      <div>
        <input aria-label="Plain input" defaultValue="abc" />
        <textarea
          aria-label="Spellcheck chat box"
          spellCheck={true}
          data-allow-native-context-menu="true"
          defaultValue="teh"
        />
        <AppContextMenu />
      </div>,
    );

    // Open custom menu on a plain input first
    fireEvent.contextMenu(screen.getByLabelText("Plain input"), {
      clientX: 20,
      clientY: 20,
    });
    expect(
      screen.getByRole("menu", { name: "Edit actions" }),
    ).toBeInTheDocument();

    // Right-clicking the spellcheck chat box leaves defaultPrevented=false and closes the custom menu
    const chatBox = screen.getByLabelText("Spellcheck chat box");
    const nativeEvt = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 60,
      clientY: 60,
    });
    fireEvent(chatBox, nativeEvt);

    expect(nativeEvt.defaultPrevented).toBe(false);
    expect(
      screen.queryByRole("menu", { name: "Edit actions" }),
    ).not.toBeInTheDocument();
  });
});
