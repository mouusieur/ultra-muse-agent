import type { AppSettings, BootstrapInfo, McpServerConfig, McpServerStatus, ProviderCheck, SkillSummary, UltraMuseAPI } from '@shared/types'

const defaultSettings: AppSettings = {
  provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: '', workspacePath: null, maxAgentSteps: 8, projectSkillsTrusted: false,
}

const providers: BootstrapInfo['providers'] = [
  { id: 'ollama', label: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', description: 'Modèles locaux · gratuit · sans clé' },
  { id: 'lm-studio', label: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', description: 'Serveur local OpenAI-compatible · sans clé' },
  { id: 'llama.cpp', label: 'llama.cpp', baseUrl: 'http://127.0.0.1:8080/v1', description: 'Inference locale · GGUF · sans clé' },
  { id: 'custom', label: 'Endpoint local', baseUrl: 'http://127.0.0.1:1234/v1', description: 'Autre serveur local OpenAI-compatible' },
]

const bundledSkills: SkillSummary[] = [
  { name: 'project-planning', description: 'Plans testables, étapes, risques et critères d’acceptation.', source: 'bundled', license: 'MIT' },
  { name: 'code-review', description: 'Relecture des changements, risques, cas limites et tests.', source: 'bundled', license: 'MIT' },
  { name: 'frontend-design', description: 'Conception UI, hiérarchie visuelle et accessibilité.', source: 'bundled', license: 'MIT' },
  { name: 'security-audit', description: 'Threat-model local, filesystem, shell, providers et MCP.', source: 'bundled', license: 'MIT' },
  { name: 'testing-and-verification', description: 'Vérification ciblée, tests, builds et rapport honnête.', source: 'bundled', license: 'MIT' },
]

let previewSettings: AppSettings = { ...defaultSettings }
let mcpConfigs: McpServerConfig[] = []
let listeners: Array<(event: import('@shared/types').AgentEvent) => void> = []

export const previewApi: UltraMuseAPI = {
  bootstrap: async () => ({ settings: { ...previewSettings }, providers, skills: bundledSkills, mcpServers: [...mcpConfigs] }),
  chooseWorkspace: async () => {
    previewSettings = { ...previewSettings, workspacePath: '/workspace/demo' }
    return { path: '/workspace/demo', name: 'demo-workspace' }
  },
  updateSettings: async (patch) => {
    previewSettings = { ...previewSettings, ...patch }
    return { ...previewSettings }
  },
  checkProvider: async (): Promise<ProviderCheck> => ({ connected: false, models: [], error: 'Aperçu UI uniquement · connectez Ollama dans l’application de bureau pour exécuter un modèle.' }),
  startTask: async () => {
    const taskId = `preview-${Date.now()}`
    window.setTimeout(() => listeners.forEach((listener) => listener({ type: 'error', taskId, message: 'Aperçu UI uniquement : les missions réelles nécessitent l’application de bureau et un moteur local.' })), 450)
    return taskId
  },
  cancelTask: async () => undefined,
  respondToApproval: async () => undefined,
  onAgentEvent: (listener) => { listeners = [...listeners, listener]; return () => { listeners = listeners.filter((entry) => entry !== listener) } },
  addMcpServer: async (config) => {
    const saved = { ...config, id: `preview-${Date.now()}` }
    mcpConfigs = [...mcpConfigs, saved]
    return saved
  },
  removeMcpServer: async (id) => { mcpConfigs = mcpConfigs.filter((server) => server.id !== id) },
  connectMcpServer: async (id) => ({ id, name: 'MCP en mode aperçu', connected: false, toolCount: 0, error: 'Aperçu UI uniquement.' }),
  disconnectMcpServer: async () => undefined,
  listMcpStatuses: async (): Promise<McpServerStatus[]> => [],
  listManagedServers: async () => [],
  stopManagedServer: async () => undefined,
  openExternal: async (url) => { window.open(url, '_blank', 'noopener,noreferrer') },
}
