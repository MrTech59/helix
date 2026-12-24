import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPendingMessages,
  dequeueNextPendingMessage,
  dequeuePendingMessageById,
  enqueuePendingMessage,
  getPendingQueueState,
  removePendingMessage,
  replacePendingQueueState,
  setPendingPriorityMessage,
  setPendingQueuePaused,
} from "./pendingMessages";

describe("pendingMessages store", () => {
  beforeEach(() => {
    clearPendingMessages();
  });

  it("enqueues FIFO per session and isolates sessions", () => {
    const a = enqueuePendingMessage("s1", { text: "first" });
    const b = enqueuePendingMessage("s1", { text: "second" });
    enqueuePendingMessage("s2", { text: "other session" });

    expect(getPendingQueueState("s1").items.map((m) => m.id)).toEqual([
      a.id,
      b.id,
    ]);
    expect(getPendingQueueState("s2").items.map((m) => m.text)).toEqual([
      "other session",
    ]);

    const first = dequeueNextPendingMessage("s1", { allowAutoDrain: true });
    expect(first?.text).toBe("first");
    expect(getPendingQueueState("s1").items.map((m) => m.text)).toEqual([
      "second",
    ]);
    expect(getPendingQueueState("s2").items).toHaveLength(1);
  });

  it("removes by id without affecting remaining items and clears stale priorityId", () => {
    const a = enqueuePendingMessage("s1", { text: "A" });
    const b = enqueuePendingMessage("s1", { text: "B" });
    const c = enqueuePendingMessage("s1", { text: "C" });

    setPendingPriorityMessage("s1", b.id);
    expect(getPendingQueueState("s1").priorityId).toBe(b.id);

    expect(removePendingMessage("s1", b.id)).toBe(true);
    expect(getPendingQueueState("s1").items.map((m) => m.id)).toEqual([
      a.id,
      c.id,
    ]);
    expect(getPendingQueueState("s1").priorityId).toBeNull();
  });

  it("pauses auto-drain after stop and resumes on priority or unpause", () => {
    const a = enqueuePendingMessage("s1", { text: "A" });
    const b = enqueuePendingMessage("s1", { text: "B" });

    setPendingQueuePaused("s1", true);
    expect(getPendingQueueState("s1").paused).toBe(true);
    expect(
      dequeueNextPendingMessage("s1", { allowAutoDrain: true }),
    ).toBeNull();

    // Setting priority resumes and dispatches that specific item even if allowAutoDrain is false (cancelled turn)
    setPendingPriorityMessage("s1", b.id);
    expect(getPendingQueueState("s1").paused).toBe(false);

    const priorityNext = dequeueNextPendingMessage("s1", {
      allowAutoDrain: false,
    });
    expect(priorityNext?.id).toBe(b.id);
    expect(getPendingQueueState("s1").items.map((m) => m.id)).toEqual([a.id]);

    // After priority item finishes normally, remaining FIFO item auto-drains
    const fifoNext = dequeueNextPendingMessage("s1", { allowAutoDrain: true });
    expect(fifoNext?.id).toBe(a.id);
    expect(getPendingQueueState("s1").items).toHaveLength(0);
  });

  it("supports immediate dequeue by id when idle/paused", () => {
    const a = enqueuePendingMessage("s1", { text: "A" });
    const b = enqueuePendingMessage("s1", { text: "B" });
    setPendingQueuePaused("s1", true);

    const popped = dequeuePendingMessageById("s1", b.id);
    expect(popped?.id).toBe(b.id);
    expect(getPendingQueueState("s1").paused).toBe(false);
    expect(getPendingQueueState("s1").items.map((m) => m.id)).toEqual([a.id]);
  });

  it("replaces and normalizes per-session queue state from backend payloads", () => {
    enqueuePendingMessage("s1", { text: "stale local item" });

    replacePendingQueueState("s1", {
      items: [
        {
          id: "backend-1",
          text: "From backend",
          persistedUserContent: "Persisted backend",
          promptText: "Prompt backend",
          attachments: [],
          quotedSnippets: [],
          browserComments: [],
          diffComments: [],
          createdAt: 1700000000000,
        },
      ],
      paused: true,
      priorityId: "backend-1",
    });

    const synced = getPendingQueueState("s1");
    expect(synced.items).toHaveLength(1);
    expect(synced.items[0].id).toBe("backend-1");
    expect(synced.items[0].persistedUserContent).toBe("Persisted backend");
    expect(synced.items[0].promptText).toBe("Prompt backend");
    expect(synced.paused).toBe(true);
    expect(synced.priorityId).toBe("backend-1");

    // Stale priorityId not matching any item is cleared
    replacePendingQueueState("s1", {
      items: synced.items,
      paused: false,
      priorityId: "missing-id",
    });
    expect(getPendingQueueState("s1").priorityId).toBeNull();

    // Empty items clears paused flag
    replacePendingQueueState("s1", {
      items: [],
      paused: true,
      priorityId: null,
    });
    expect(getPendingQueueState("s1")).toEqual({
      items: [],
      paused: false,
      priorityId: null,
    });
  });
});
