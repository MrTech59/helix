import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export function formatWorktreeMergeError(err: unknown): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === "string" && err.trim()) {
    return err.trim();
  }
  const text = String(err ?? "").trim();
  return text || "Failed to merge worktree branch.";
}

interface UseWorktreeMergeStateOptions {
  onMergeWorktree?: (taskId: string) => Promise<void> | void;
  mergingTaskIds?: ReadonlySet<string>;
  mergeErrorsByTaskId?: Readonly<Record<string, string>>;
}

export function useWorktreeMergeState({
  onMergeWorktree,
  mergingTaskIds,
  mergeErrorsByTaskId,
}: UseWorktreeMergeStateOptions) {
  const [localMergingIds, setLocalMergingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const localMergingRef = useRef<Set<string>>(new Set());
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const effectiveMergingTaskIds = useMemo(() => {
    if (!mergingTaskIds || mergingTaskIds.size === 0) return localMergingIds;
    if (localMergingIds.size === 0) return mergingTaskIds;
    const combined = new Set<string>(mergingTaskIds);
    for (const id of localMergingIds) combined.add(id);
    return combined;
  }, [mergingTaskIds, localMergingIds]);

  const effectiveMergeErrorsByTaskId = useMemo(() => {
    if (!mergeErrorsByTaskId || Object.keys(mergeErrorsByTaskId).length === 0) {
      return localErrors;
    }
    if (Object.keys(localErrors).length === 0) {
      return mergeErrorsByTaskId;
    }
    return {
      ...localErrors,
      ...mergeErrorsByTaskId,
    };
  }, [mergeErrorsByTaskId, localErrors]);

  const isMerging = useCallback(
    (taskId: string) => effectiveMergingTaskIds.has(taskId),
    [effectiveMergingTaskIds],
  );

  const getMergeError = useCallback(
    (taskId: string): string | null =>
      effectiveMergeErrorsByTaskId[taskId] ?? null,
    [effectiveMergeErrorsByTaskId],
  );

  const triggerMerge = useCallback(
    async (taskId: string) => {
      if (!onMergeWorktree) return;
      if (mergingTaskIds?.has(taskId) || localMergingRef.current.has(taskId)) {
        return;
      }

      setLocalErrors((prev) => {
        if (!(taskId in prev)) return prev;
        const next = { ...prev };
        delete next[taskId];
        return next;
      });

      let result: Promise<void> | void;
      try {
        result = onMergeWorktree(taskId);
      } catch (err) {
        if (mountedRef.current) {
          setLocalErrors((prev) => ({
            ...prev,
            [taskId]: formatWorktreeMergeError(err),
          }));
        }
        return;
      }

      if (result && typeof (result as Promise<void>).then === "function") {
        localMergingRef.current.add(taskId);
        if (mountedRef.current) {
          setLocalMergingIds(new Set(localMergingRef.current));
        }
        try {
          await result;
        } catch (err) {
          if (mountedRef.current) {
            setLocalErrors((prev) => ({
              ...prev,
              [taskId]: formatWorktreeMergeError(err),
            }));
          }
        } finally {
          localMergingRef.current.delete(taskId);
          if (mountedRef.current) {
            setLocalMergingIds(new Set(localMergingRef.current));
          }
        }
      }
    },
    [onMergeWorktree, mergingTaskIds],
  );

  return {
    effectiveMergingTaskIds,
    effectiveMergeErrorsByTaskId,
    isMerging,
    getMergeError,
    triggerMerge,
  };
}
