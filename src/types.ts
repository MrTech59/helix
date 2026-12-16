export type PermissionPolicy = "ask" | "allow_all";

export type PermissionScope =
  | "once"
  | "session_tool"
  | "session_all"
  | "project_tool"
  | "project_all"
  | "global_tool";

export interface PermissionRule {
  id: string;
  scope: string;
  project_id: string | null;
  tool_name: string;
  created_at: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  instructions: string;
  working_dir: string;
  default_agent_connection_id: string | null;
  default_config_options: string;
  permission_policy: PermissionPolicy;
  memory_provider?: string | null;
  memory_bank_id?: string | null;
  enabled_mcp_server_ids?: string;
  created_at: string;
  updated_at: string;
}

export interface Skill {
  id: string;
  project_id: string;
  name: string;
  content: string;
  created_at: string;
}

export interface Session {
  id: string;
  project_id: string | null;
  title: string;
  agent_connection_id: string | null;
  acp_session_id: string | null;
  worktree_path?: string | null;
  worktree_branch?: string | null;
  parent_session_id?: string | null;
  enabled_mcp_server_ids?: string | null;
  created_at: string;
  updated_at: string;
}

export type McpTransport = "stdio" | "http";

export interface McpServer {
  id: string;
  name: string;
  transport: McpTransport | string;
  config: string;
  enabled_by_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface BrowserConfig {
  enabled: boolean;
  headless: boolean;
  executablePath: string;
  allowedDomains: string[];
}

export interface DetectedShell {
  id: string;
  name: string;
  executable: string;
}

export interface TerminalConfig {
  preferredShell: string;
}

export interface BrowserElementRef {
  refId: string;
  tag: string;
  role: string;
  text: string;
  selector: string;
}

export interface BrowserActionLog {
  timestamp: string;
  action: string;
  detail: string;
}

export interface BrowserCursor {
  x: number;
  y: number;
  viewportWidth: number;
  viewportHeight: number;
  label: string;
}

export interface BrowserState {
  sessionId?: string | null;
  url: string;
  title: string;
  screenshotBase64: string | null;
  elements: BrowserElementRef[];
  logs: BrowserActionLog[];
  cursor?: BrowserCursor | null;
  isOpen: boolean;
  headless: boolean;
}

export interface PlanEntry {
  content: string;
  status: string;
  priority?: string;
}

export interface Message {
  id: string;
  session_id: string;
  role: string;
  content: string;
  attachments?: string;
  created_at: string;
}

export type Transport = "stdio" | "http" | "websocket" | "hermes-gateway";

export interface AgentConnection {
  id: string;
  name: string;
  transport: Transport;
  config: string;
  is_default: boolean;
  default_config_options: string;
  created_at: string;
}

export interface AgentTestResult {
  ok: boolean;
  needsAuth: boolean;
  message: string;
  configOptions: SessionConfigOption[];
}

export interface DetectedAcpAgent {
  presetId: string;
  label: string;
  command: string;
  args: string[];
  source: "binary" | "app_bundle" | "npx" | "npx_companion" | string;
  version?: string | null;
  alreadyConfigured: boolean;
  authHint?: string | null;
}

export interface BulkAgentSpec {
  name: string;
  transport: string;
  command: string;
  args: string[];
}

export interface AgentAuthMethodInfo {
  id: string;
  name: string;
  description?: string | null;
  kind: "oauth_code" | "oauth_loopback" | "acp_agent" | "terminal" | "credentials" | string;
}

export interface AuthCredentialField {
  key: string;
  label: string;
  placeholder?: string | null;
  secret: boolean;
  required: boolean;
}

export type AgentAuthInteraction =
  | {
      type: "browser_url";
      url: string;
      mode: "auto_callback" | "paste_code" | "paste_callback_url";
      prompt: string;
    }
  | {
      type: "terminal";
      outputChunk: string;
      transcript: string;
      detectedUrls: string[];
    }
  | {
      type: "credentials";
      fields: AuthCredentialField[];
    };

export interface AgentAuthStateEvent {
  flowId: string;
  agentConnectionId: string;
  phase: "idle" | "starting" | "waiting" | "verifying" | "succeeded" | "failed" | "cancelled";
  message?: string | null;
  interaction?: AgentAuthInteraction | null;
}

export interface ConfigOptionChoice {
  value: string;
  name: string;
  description?: string;
  group?: string;
}

export interface SessionConfigOption {
  id: string;
  name: string;
  category?: string;
  type: string;
  currentValue: string;
  options: ConfigOptionChoice[];
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

export interface PermissionRequestEvent {
  requestId: string;
  sessionId: string;
  title: string;
  toolName?: string;
  kind?: string;
  rawInput?: unknown;
  options: PermissionOption[];
  parentSessionId?: string;
  teamworkRunId?: string;
  taskKey?: string;
  workerRole?: string;
}

export interface ToolCallState {
  toolCallId: string;
  title: string;
  name?: string;
  status: string;
  kind?: string;
  command?: string;
  output?: string;
}

export interface AcpLogEntry {
  sessionId: string;
  timestamp: string;
  direction: string;
  summary: string;
  raw: string;
}

export interface AcpConsoleEntry {
  sessionId: string;
  timestamp: string;
  source: string;
  title?: string;
  text: string;
}

export interface AvailableCommand {
  name: string;
  description: string;
  inputHint?: string;
}

export interface AcpListedSession {
  sessionId: string;
  cwd: string;
  title?: string;
  updatedAt?: string;
}

export interface PromptAttachment {
  kind: "image" | "file";
  data: string;
  mimeType: string;
  name?: string;
  size?: number;
}

export interface FileChangeEntry {
  path: string;
  status: "added" | "modified" | "deleted" | string;
  added: number;
  removed: number;
  diff: string;
}

export interface SubagentTranscriptEntry {
  stepIndex: number;
  kind: "thought" | "tool" | "output" | "response" | string;
  status: string;
  timestamp: string;
  title: string;
  text: string;
}

export interface SubagentActivitySnapshot {
  conversationId: string;
  status: "running" | "done" | string;
  entries: SubagentTranscriptEntry[];
}

export interface AcpSubagentState {
  sessionId: string;
  parentSessionId?: string;
  title?: string;
  description?: string;
  status: "running" | "completed" | "failed" | "cancelled" | string;
  stopReason?: string;
  error?: string;
  cwd?: string;
  prompt?: string;
  output?: string;
}

export interface SwarmMemberSnapshot {
  name: string;
  role: string;
  conversationId: string;
  status: "running" | "waiting" | "killed" | "stopped" | "completed" | string;
}

export interface MemoryScope {
  scope: "global" | "project" | string;
  projectId?: string | null;
  bankId?: string | null;
}

export interface MemoryItem {
  id: string;
  scope: string;
  projectId?: string | null;
  content: string;
  tags: string[];
  source: string;
  pinned: boolean;
  score?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryCapabilities {
  supportsReflect: boolean;
  supportsGraph: boolean;
  supportsList: boolean;
  supportsForget: boolean;
  supportsClear: boolean;
  supportsPin: boolean;
}

export interface MemoryHealth {
  ok: boolean;
  provider: string;
  message: string;
}

export interface MemoryReflectResult {
  text: string;
  basedOn: string[];
}

export interface HindsightBank {
  bankId: string;
  name?: string | null;
}

export type UsageTimeframe = "24h" | "7d" | "30d" | "all";

export interface DailyUsageBucket {
  date: string;
  turns: number;
  steps: number;
  totalTokens: number;
  llmMs: number;
  toolMs: number;
}

export interface AgentUsageSummary {
  agentName: string;
  modelId?: string | null;
  turns: number;
  steps: number;
  totalTokens: number;
  outputTokens: number;
  llmMs: number;
  avgTps?: number | null;
}

export interface SessionUsageSummary {
  sessionId: string;
  sessionTitle: string;
  projectName?: string | null;
  turns: number;
  steps: number;
  totalTokens: number;
  llmMs: number;
  toolMs: number;
  lastActiveAt: string;
}

export interface UsageReport {
  timeframe: UsageTimeframe | string;
  totalSessions: number;
  totalTurns: number;
  totalSteps: number;
  totalLlmMs: number;
  totalToolMs: number;
  avgTtftMs?: number | null;
  avgTps?: number | null;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  totalTokens: number;
  cacheHitPercent?: number | null;
  daily: DailyUsageBucket[];
  byAgent: AgentUsageSummary[];
  topSessions: SessionUsageSummary[];
}

export interface MemoryConfig {
  provider: "local" | "hindsight" | "none" | string;
  retrievalMode: "mcp" | "auto_recall" | "both" | "manual" | string;
  autoRetain: boolean;
  maxRecallItems: number;
  hindsightBaseUrl: string;
  hindsightApiKey: string;
  hindsightDefaultBank: string;
}

export interface EmbeddedServerStatus {
  enabled: boolean;
  running: boolean;
  host: string;
  port: number;
  localUrl: string;
  lanUrl?: string | null;
  error?: string | null;
}

export interface EmbeddedPairingCodeInfo {
  code: string;
  expiresAt: string;
  pairingUrl: string;
  qrSvg?: string | null;
}

export interface TeamRoleConfig {
  role: string;
  label: string;
  agentConnectionId?: string | null;
  configOptions: Record<string, string>;
  instructions: string;
  enabled?: boolean;
}

export interface TeamPreset {
  id: string;
  name: string;
  description: string;
  project_id?: string | null;
  roles_json: string;
  max_parallel_workers: number;
  max_retries: number;
  auto_run_plan: boolean;
  auto_approve_workers: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface TeamPresetInput {
  name: string;
  description?: string;
  projectId?: string | null;
  roles: TeamRoleConfig[];
  maxParallelWorkers?: number;
  maxRetries?: number;
  autoRunPlan?: boolean;
  autoApproveWorkers?: boolean;
  isDefault?: boolean;
}

export interface WorkspaceFileContent {
  path: string;
  relativePath: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
  isBinary: boolean;
  language: string;
  imageDataUrl?: string | null;
}

export interface WorkspaceFileDownload {
  name: string;
  mimeType: string;
  base64Data: string;
  sizeBytes: number;
}

export interface SavedDownloadResult {
  savedPath: string;
  fileName: string;
  sizeBytes: number;
}

export interface GenerateTeamPresetInput {
  description: string;
  projectId?: string | null;
  agentConnectionId?: string | null;
  currentConfig?: {
    roles: TeamRoleConfig[];
    maxParallelWorkers: number;
    maxRetries: number;
    autoRunPlan: boolean;
    autoApproveWorkers: boolean;
  } | null;
  currentPresetName?: string | null;
}

export interface GeneratedTeamPreset {
  name: string;
  description: string;
  roles: TeamRoleConfig[];
  maxParallelWorkers: number;
  maxRetries: number;
  autoRunPlan: boolean;
  autoApproveWorkers: boolean;
}

export interface TeamworkRunConfig {
  roles: TeamRoleConfig[];
  maxParallelWorkers: number;
  maxRetries: number;
  autoRunPlan: boolean;
  autoApproveWorkers: boolean;
}

export type TeamworkRunStatus =
  | "planning"
  | "awaiting_approval"
  | "running"
  | "synthesizing"
  | "completed"
  | "paused"
  | "failed"
  | "cancelled";

export interface TeamworkRun {
  id: string;
  session_id: string;
  preset_id?: string | null;
  goal_prompt: string;
  status: TeamworkRunStatus | string;
  config_json: string;
  error?: string | null;
  created_at: string;
  updated_at: string;
}

export type TeamworkTaskStatus =
  | "pending"
  | "in_progress"
  | "rework"
  | "needs_rework"
  | "completed"
  | "failed"
  | "blocked"
  | "skipped";

export interface TeamworkTask {
  id: string;
  run_id: string;
  task_key: string;
  title: string;
  description: string;
  acceptance_criteria: string;
  assigned_role: string;
  agent_connection_id?: string | null;
  config_options_json?: string;
  depends_on_json: string;
  status: TeamworkTaskStatus | string;
  use_worktree: boolean;
  worker_session_id?: string | null;
  worktree_branch?: string | null;
  worktree_merged: boolean;
  retry_count: number;
  max_retries: number;
  result_summary?: string | null;
  rework_feedback?: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface TeamworkNote {
  id: string;
  run_id: string;
  task_id?: string | null;
  author_role: string;
  author_label: string;
  kind: "handoff" | "finding" | "rework_request" | "question" | "status" | string;
  content: string;
  created_at: string;
}

export interface TeamworkTaskStats {
  taskId: string;
  turns: number;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  totalTokens: number;
  llmMs: number;
  toolMs: number;
}

export interface TeamworkRunStats {
  runId: string;
  totalTurns: number;
  totalSteps: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  totalTokens: number;
  totalLlmMs: number;
  totalToolMs: number;
  plannerTokens: number;
  byTask: Record<string, TeamworkTaskStats>;
}

export interface TeamworkArtifactFile {
  name: string;
  path: string;
  sizeBytes: number;
}

export interface TeamworkRunSnapshot {
  run: TeamworkRun;
  tasks: TeamworkTask[];
  notes: TeamworkNote[];
  stats?: TeamworkRunStats;
  artifacts?: TeamworkArtifactFile[];
}

export interface StartTeamworkRunInput {
  sessionId: string;
  goalPrompt: string;
  presetId?: string | null;
  roles?: TeamRoleConfig[];
  maxParallelWorkers?: number;
  maxRetries?: number;
  autoRunPlan?: boolean;
  autoApproveWorkers?: boolean;
}

export interface UpsertTeamworkTaskInput {
  taskKey: string;
  title: string;
  description?: string;
  acceptanceCriteria?: string;
  assignedRole: string;
  agentConnectionId?: string | null;
  dependsOn?: string[];
  useWorktree?: boolean;
}

export interface UpdateTeamworkTaskPatch {
  title?: string;
  description?: string;
  acceptanceCriteria?: string;
  assignedRole?: string;
  agentConnectionId?: string | null;
  configOptions?: Record<string, string>;
  dependsOn?: string[];
  useWorktree?: boolean;
}

export interface SecretMetadata {
  id: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface SecretSummary {
  id: string;
  name: string;
  description: string;
  used_by: string[];
  created_at: string;
  updated_at: string;
}

export interface SecretStoreInfo {
  backend: string;
}

export interface SessionLiveState {
  sessionId: string;
  isRunning: boolean;
  startedAtMs: number;
  streamingText: string;
  streamingThought: string;
  toolCalls: ToolCallState[];
  plan: PlanEntry[];
  subagents: AcpSubagentState[];
  pendingPermissions?: PermissionRequestEvent[];
}

export interface ActiveSessionsSummary {
  promptSessionIds: string[];
  teamworkSessionIds: string[];
  pendingPermissionSessionIds?: string[];
}

export interface AppControlConfig {
  enabled: boolean;
}

export type AppControlErrorCode =
  | "APP_CONTROL_DISABLED"
  | "UNKNOWN_TOOL"
  | "INVALID_PARAMS"
  | "NO_FRONTEND_CONNECTED"
  | "FRONTEND_TIMEOUT"
  | "NOT_FOUND"
  | "ACTION_FAILED"
  | "INTERNAL_ERROR";

export interface AppControlRequestEvent {
  requestId: string;
  sessionId: string | null;
  action: string;
  params: Record<string, unknown>;
}

export interface FilesystemEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface FilesystemRoot {
  name: string;
  path: string;
}

export interface FilesystemListResponse {
  currentPath: string;
  parentPath: string | null;
  roots: FilesystemRoot[];
  entries: FilesystemEntry[];
}
