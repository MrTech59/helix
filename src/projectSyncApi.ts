import { backendInvoke, backendListen } from "./backend";
import type { FilesystemListResponse } from "./types";

export const PROJECT_SYNC_PROGRESS_EVENT = "project-sync:progress";

export const DEFAULT_PROJECT_SYNC_EXCLUDES = [
  "node_modules",
  "target",
  ".git",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".cache",
  ".DS_Store",
  "Thumbs.db",
] as const;

export const DEFAULT_MAX_FILE_SIZE_MB = 100;

export type ProjectSyncDirection = "push" | "pull";

export interface ProjectSyncOptions {
  deleteRemovedFiles: boolean;
  useDefaultExcludes: boolean;
  respectGitignore: boolean;
  customExcludes: string[];
  maxFileSizeBytes: number;
}

export interface ProjectSyncRequest {
  projectId: string;
  nodeId: string;
  direction: ProjectSyncDirection;
  remoteWorkingDir?: string;
  localWorkingDir?: string;
  options: ProjectSyncOptions;
}

export interface FileManifestEntry {
  relPath: string;
  size: number;
  sha256: string;
  mtimeMs: number;
  isExecutable: boolean;
}

export interface SkippedFileEntry {
  relPath: string;
  reason: string;
  size?: number;
}

export interface ProjectSyncDbSummary {
  projectName: string;
  projectExistsOnTarget: boolean;
  sessionCount: number;
  messageCount: number;
  attachmentCount: number;
  skillCount: number;
  tagCount: number;
  permissionRuleCount: number;
  memoryCount: number;
  queuedTaskCount: number;
}

export interface ProjectSyncPreview {
  direction: ProjectSyncDirection;
  nodeId: string;
  nodeName: string;
  projectId: string;
  localWorkingDir: string;
  remoteWorkingDir: string;
  filesToAdd: FileManifestEntry[];
  filesToUpdate: FileManifestEntry[];
  filesToDelete: string[];
  unchangedFileCount: number;
  transferBytes: number;
  skippedFiles: SkippedFileEntry[];
  dbSummary: ProjectSyncDbSummary;
}

export interface ProjectSyncDbApplyStats {
  projectCreated: boolean;
  sessionsInserted: number;
  sessionsUpdated: number;
  messagesInserted: number;
  attachmentsImported: number;
  skillsUpserted: number;
  tagsUpserted: number;
  permissionRulesUpserted: number;
  memoriesUpserted: number;
  queuedTasksUpserted: number;
}

export interface ProjectSyncResult {
  ok: boolean;
  direction: ProjectSyncDirection;
  nodeId: string;
  nodeName: string;
  projectId: string;
  localWorkingDir: string;
  remoteWorkingDir: string;
  filesTransferred: number;
  bytesTransferred: number;
  filesDeleted: number;
  skippedFiles: SkippedFileEntry[];
  dbApplied: ProjectSyncDbApplyStats;
  warnings: string[];
  syncedAt: string;
}

export interface ProjectSyncProgressEvent {
  projectId: string;
  nodeId: string;
  direction: ProjectSyncDirection;
  stage: string;
  message: string;
  filesCompleted: number;
  filesTotal: number;
  bytesCompleted: number;
  bytesTotal: number;
}

export interface RemoteProjectSummary {
  id: string;
  name: string;
  description: string;
  workingDir: string;
  sessionCount: number;
  updatedAt: string;
}

export function suggestRemoteWorkingDir(projectName: string): string {
  const slug = projectName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `~/helix-projects/${slug || "project"}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export async function listRemoteWorkerProjects(
  nodeId: string,
): Promise<RemoteProjectSummary[]> {
  return backendInvoke<RemoteProjectSummary[]>("list_remote_worker_projects", {
    nodeId,
  });
}

export async function browseRemoteWorkerDirectory(
  nodeId: string,
  path?: string,
): Promise<FilesystemListResponse> {
  return backendInvoke<FilesystemListResponse>("browse_remote_worker_directory", {
    nodeId,
    path: path?.trim() || undefined,
  });
}

export async function previewProjectSync(
  request: ProjectSyncRequest,
): Promise<ProjectSyncPreview> {
  return backendInvoke<ProjectSyncPreview>("preview_project_sync", {
    request,
  });
}

export async function pushProjectToWorker(
  request: ProjectSyncRequest,
): Promise<ProjectSyncResult> {
  return backendInvoke<ProjectSyncResult>("push_project_to_worker", {
    request,
  });
}

export async function pullProjectFromWorker(
  request: ProjectSyncRequest,
): Promise<ProjectSyncResult> {
  return backendInvoke<ProjectSyncResult>("pull_project_from_worker", {
    request,
  });
}

export async function listenProjectSyncProgress(
  handler: (event: ProjectSyncProgressEvent) => void,
): Promise<() => void> {
  return backendListen<ProjectSyncProgressEvent>(
    PROJECT_SYNC_PROGRESS_EVENT,
    (ev) => handler(ev.payload),
  );
}
