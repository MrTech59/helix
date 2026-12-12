import { invoke } from "@tauri-apps/api/core";
import type {
  AgentConnection,
  Message,
  Project,
  Session,
  SessionConfigOption,
  Skill,
  Transport,
} from "./types";

// Projects
export const createProject = (
  name: string,
  description: string,
  instructions: string,
  workingDir = "",
  defaultAgentConnectionId: string | null = null,
  defaultConfigOptions = "{}",
): Promise<Project> =>
  invoke("create_project", {
    name,
    description,
    instructions,
    workingDir,
    defaultAgentConnectionId,
    defaultConfigOptions,
  });

export const listProjects = (): Promise<Project[]> => invoke("list_projects");

export const getProject = (id: string): Promise<Project> =>
  invoke("get_project", { id });

export const updateProject = (
  id: string,
  name: string,
  description: string,
  instructions: string,
  workingDir: string,
  defaultAgentConnectionId: string | null = null,
  defaultConfigOptions?: string,
): Promise<Project> =>
  invoke("update_project", {
    id,
    name,
    description,
    instructions,
    workingDir,
    defaultAgentConnectionId,
    defaultConfigOptions: defaultConfigOptions ?? null,
  });

export const deleteProject = (id: string): Promise<void> =>
  invoke("delete_project", { id });

// Skills
export const createSkill = (
  projectId: string,
  name: string,
  content: string,
): Promise<Skill> =>
  invoke("create_skill", { projectId, name, content });

export const listSkillsForProject = (projectId: string): Promise<Skill[]> =>
  invoke("list_skills_for_project", { projectId });

export const updateSkill = (
  id: string,
  name: string,
  content: string,
): Promise<Skill> => invoke("update_skill", { id, name, content });

export const deleteSkill = (id: string): Promise<void> =>
  invoke("delete_skill", { id });

// Sessions
export const createSession = (
  projectId: string,
  title: string,
  agentConnectionId?: string,
): Promise<Session> =>
  invoke("create_session", {
    projectId,
    title,
    agentConnectionId: agentConnectionId ?? null,
  });

export const listSessionsForProject = (projectId: string): Promise<Session[]> =>
  invoke("list_sessions_for_project", { projectId });

export const getSession = (id: string): Promise<Session> =>
  invoke("get_session", { id });

export const updateSessionTitle = (
  id: string,
  title: string,
): Promise<Session> => invoke("update_session_title", { id, title });

export const updateSessionAgent = (
  id: string,
  agentConnectionId: string | null,
): Promise<Session> =>
  invoke("update_session_agent", {
    id,
    agentConnectionId,
  });

export const deleteSession = (id: string): Promise<void> =>
  invoke("delete_session", { id });

// Messages
export const createMessage = (
  sessionId: string,
  role: string,
  content: string,
): Promise<Message> =>
  invoke("create_message", { sessionId, role, content });

export const listMessagesForSession = (sessionId: string): Promise<Message[]> =>
  invoke("list_messages_for_session", { sessionId });

export const connectAcpSession = (
  sessionId: string,
): Promise<SessionConfigOption[]> =>
  invoke("connect_acp_session", { sessionId });

export const probeAgentConfigOptions = (
  agentConnectionId: string,
  workingDir?: string,
): Promise<SessionConfigOption[]> =>
  invoke("probe_agent_config_options", {
    agentConnectionId,
    workingDir: workingDir ?? null,
  });

export const setSessionConfigOption = (
  sessionId: string,
  configId: string,
  value: string,
): Promise<SessionConfigOption[]> =>
  invoke("set_session_config_option", { sessionId, configId, value });

export const respondPermission = (
  requestId: string,
  optionId: string | null,
): Promise<void> => invoke("respond_permission", { requestId, optionId });

export const sendPrompt = (sessionId: string, content: string): Promise<void> =>
  invoke("send_prompt", { sessionId, content });

export const deleteMessage = (id: string): Promise<void> =>
  invoke("delete_message", { id });
export const createAgentConnection = (
  name: string,
  transport: Transport,
  config: string,
): Promise<AgentConnection> =>
  invoke("create_agent_connection", { name, transport, config });

export const listAgentConnections = (): Promise<AgentConnection[]> =>
  invoke("list_agent_connections");

export const getAgentConnection = (id: string): Promise<AgentConnection> =>
  invoke("get_agent_connection", { id });

export const updateAgentConnection = (
  id: string,
  name: string,
  transport: Transport,
  config: string,
): Promise<AgentConnection> =>
  invoke("update_agent_connection", { id, name, transport, config });

export const deleteAgentConnection = (id: string): Promise<void> =>
  invoke("delete_agent_connection", { id });
