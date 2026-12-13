import { describe, expect, it } from "vitest";
import {
  encodeBrowserCommentsForMessage,
  formatBrowserCommentsForAgent,
  parseBrowserCommentsFromMessage,
  type BrowserElementComment,
} from "./browserComments";

describe("browserComments", () => {
  const sample: BrowserElementComment = {
    id: "c1",
    tag: "a",
    selector: 'a[aria-label="Gmail "]',
    text: "Gmail",
    url: "https://www.google.com/",
    title: "Google",
    comment: "what is this?",
    screenshotBase64: "iVBORw0KGgo=",
  };

  it("encodes and parses browser comments without leaking raw metadata into cleanContent", () => {
    const encoded = encodeBrowserCommentsForMessage([sample], "Please check");
    const parsed = parseBrowserCommentsFromMessage(encoded);
    expect(parsed.comments).toEqual([sample]);
    expect(parsed.cleanContent).toBe("Please check");

    const commentOnly = encodeBrowserCommentsForMessage([sample], "");
    const parsedOnly = parseBrowserCommentsFromMessage(commentOnly);
    expect(parsedOnly.comments).toEqual([sample]);
    expect(parsedOnly.cleanContent).toBe("");

    const plain = parseBrowserCommentsFromMessage("Hello world");
    expect(plain.comments).toEqual([]);
    expect(plain.cleanContent).toBe("Hello world");
  });

  it("formats structured browser comments cleanly for the ACP agent", () => {
    const formatted = formatBrowserCommentsForAgent([sample]);
    expect(formatted).toContain(
      'Comments on https://www.google.com/ (page title: "Google"):',
    );
    expect(formatted).toContain(
      '- Element `a[aria-label="Gmail "]` "Gmail" — Comment: "what is this?"',
    );
  });
});
