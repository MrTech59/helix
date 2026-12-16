import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPendingMessages,
  dequeueNextPendingMessage,
  dequeuePendingMessageById,
  enqueuePendingMessage,
  getPendingQueueState,
  removePendingMessage,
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
});
