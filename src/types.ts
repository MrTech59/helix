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
