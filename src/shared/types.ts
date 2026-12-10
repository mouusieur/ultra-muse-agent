export type ProviderId = 'ollama' | 'lm-studio' | 'llama.cpp' | 'custom'
export type AgentMode = 'standard' | 'ultra'

export interface AppSettings {
  provider: ProviderId
  baseUrl: string
  model: string
  workspacePath: string | null
  maxAgentSteps: number
  projectSkillsTrusted: boolean
}

export interface ProviderDefaults {
  id: ProviderId
  label: string
  baseUrl: string
  description: string
}

export interface ProviderCheck {
  connected: boolean
  models: string[]
  error?: string
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface RunInput {
  prompt: string
  mode: AgentMode
  history: ChatTurn[]
}

export interface WorkspaceInfo {
  path: string
  name: string
}

export interface SkillSummary {
  name: string
  description: string
  source: 'bundled' | 'project'
  license?: string
}

export interface McpServerConfig {
  id: string
  name: string
  command: string
  args: string[]
}

export interface McpServerStatus {
  id: string
  name: string
  connected: boolean
  toolCount: number
  error?: string
}

export interface ManagedServerInfo {
  id: string
  label: string
  command: string
  cwd: string
  pid: number | null
  startedAt: number
  output: string
}

export interface BootstrapInfo {
  settings: AppSettings
  providers: ProviderDefaults[]
  skills: SkillSummary[]
  mcpServers: McpServerConfig[]
}

export type AgentEvent =
  | { type: 'phase'; taskId: string; phase: string; label: string }
  | { type: 'plan'; taskId: string; content: string }
  | { type: 'assistant_delta'; taskId: string; content: string }
  | { type: 'tool_start'; taskId: string; tool: string; summary: string }
  | { type: 'tool_result'; taskId: string; tool: string; output: string; success: boolean }
  | { type: 'approval_required'; taskId: string; requestId: string; action: string; detail: string }
  | { type: 'server_started'; taskId: string; server: ManagedServerInfo }
  | { type: 'server_stopped'; taskId: string; serverId: string }
  | { type: 'done'; taskId: string; content: string }
  | { type: 'error'; taskId: string; message: string }

export interface ApprovalReply {
  requestId: string
  approved: boolean
}

export interface UltraMuseAPI {
  bootstrap(): Promise<BootstrapInfo>
  chooseWorkspace(): Promise<WorkspaceInfo | null>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  checkProvider(): Promise<ProviderCheck>
  startTask(input: RunInput): Promise<string>
  cancelTask(taskId: string): Promise<void>
  respondToApproval(reply: ApprovalReply): Promise<void>
  onAgentEvent(listener: (event: AgentEvent) => void): () => void
  addMcpServer(config: Omit<McpServerConfig, 'id'>): Promise<McpServerConfig>
  removeMcpServer(id: string): Promise<void>
  connectMcpServer(id: string): Promise<McpServerStatus>
  disconnectMcpServer(id: string): Promise<void>
  listMcpStatuses(): Promise<McpServerStatus[]>
  listManagedServers(): Promise<ManagedServerInfo[]>
  stopManagedServer(id: string): Promise<void>
  openExternal(url: string): Promise<void>
}
