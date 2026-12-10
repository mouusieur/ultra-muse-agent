import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AppSettings, McpServerConfig, ProviderId } from '@shared/types'
import { validateLocalEndpoint } from './provider-endpoint'

const providerDefaults: Record<ProviderId, string> = {
  ollama: 'http://127.0.0.1:11434/v1',
  'lm-studio': 'http://127.0.0.1:1234/v1',
  'llama.cpp': 'http://127.0.0.1:8080/v1',
  custom: 'http://127.0.0.1:1234/v1',
}

export const providers = [
  { id: 'ollama', label: 'Ollama', baseUrl: providerDefaults.ollama, description: 'Modèles locaux · gratuit · sans clé' },
  { id: 'lm-studio', label: 'LM Studio', baseUrl: providerDefaults['lm-studio'], description: 'Serveur local OpenAI-compatible · sans clé' },
  { id: 'llama.cpp', label: 'llama.cpp', baseUrl: providerDefaults['llama.cpp'], description: 'Inference locale · GGUF · sans clé' },
  { id: 'custom', label: 'Endpoint local', baseUrl: providerDefaults.custom, description: 'Autre serveur local OpenAI-compatible' },
] as const

const defaultSettings: AppSettings = {
  provider: 'ollama',
  baseUrl: providerDefaults.ollama,
  model: '',
  workspacePath: null,
  maxAgentSteps: 8,
  projectSkillsTrusted: false,
}

interface PersistedState {
  settings: AppSettings
  mcpServers: McpServerConfig[]
}

function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && value in providerDefaults
}

function sanitizeServerList(value: unknown): McpServerConfig[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is McpServerConfig => {
    if (!item || typeof item !== 'object') return false
    const server = item as Record<string, unknown>
    return typeof server.id === 'string' && typeof server.name === 'string' &&
      typeof server.command === 'string' && Array.isArray(server.args) &&
      server.args.every((arg) => typeof arg === 'string')
  }).slice(0, 24)
}

export class AppStore {
  private statePath = ''
  private state: PersistedState = { settings: { ...defaultSettings }, mcpServers: [] }
  private ready = false

  async init(): Promise<void> {
    this.statePath = path.join(app.getPath('userData'), 'ultra-muse-state.json')
    await mkdir(path.dirname(this.statePath), { recursive: true })
    try {
      const parsed = JSON.parse(await readFile(this.statePath, 'utf8')) as Partial<PersistedState>
      const rawSettings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}
      const settings = rawSettings as Partial<AppSettings>
      this.state = {
        settings: {
          ...defaultSettings,
          ...settings,
          provider: isProviderId(settings.provider) ? settings.provider : defaultSettings.provider,
          baseUrl: typeof settings.baseUrl === 'string' ? settings.baseUrl : defaultSettings.baseUrl,
          model: typeof settings.model === 'string' ? settings.model : '',
          workspacePath: typeof settings.workspacePath === 'string' ? settings.workspacePath : null,
          maxAgentSteps: typeof settings.maxAgentSteps === 'number' ? Math.min(20, Math.max(4, settings.maxAgentSteps)) : defaultSettings.maxAgentSteps,
          projectSkillsTrusted: settings.projectSkillsTrusted === true,
        },
        mcpServers: sanitizeServerList(parsed.mcpServers),
      }
    } catch {
      this.state = { settings: { ...defaultSettings }, mcpServers: [] }
    }
    this.ready = true
    await this.persist()
  }

  getSettings(): AppSettings {
    this.assertReady()
    return { ...this.state.settings }
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.assertReady()
    const current = this.state.settings
    const provider = patch.provider ?? current.provider
    if (!isProviderId(provider)) throw new Error('Moteur local non reconnu.')
    const baseUrl = patch.baseUrl ?? current.baseUrl
    validateLocalEndpoint(baseUrl)
    const maxAgentSteps = patch.maxAgentSteps ?? current.maxAgentSteps
    if (!Number.isInteger(maxAgentSteps) || maxAgentSteps < 4 || maxAgentSteps > 20) {
      throw new Error('Le nombre d’étapes doit être compris entre 4 et 20.')
    }
    this.state.settings = {
      ...current,
      ...patch,
      provider,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      model: typeof patch.model === 'string' ? patch.model.slice(0, 256) : current.model,
      workspacePath: patch.workspacePath === undefined ? current.workspacePath : patch.workspacePath,
      maxAgentSteps,
      projectSkillsTrusted: patch.projectSkillsTrusted === undefined ? current.projectSkillsTrusted : patch.projectSkillsTrusted === true,
    }
    await this.persist()
    return this.getSettings()
  }

  getMcpServers(): McpServerConfig[] {
    this.assertReady()
    return this.state.mcpServers.map((server) => ({ ...server, args: [...server.args] }))
  }

  async addMcpServer(input: Omit<McpServerConfig, 'id'>): Promise<McpServerConfig> {
    this.assertReady()
    const name = input.name.trim().slice(0, 80)
    const command = input.command.trim().slice(0, 240)
    if (!name || !command) throw new Error('Un nom et une commande sont nécessaires.')
    if (!Array.isArray(input.args) || input.args.length > 32 || input.args.some((arg) => typeof arg !== 'string' || arg.length > 500)) {
      throw new Error('Arguments MCP invalides ou trop longs.')
    }
    const config: McpServerConfig = {
      id: randomUUID(),
      name,
      command,
      args: input.args.map((arg) => arg.slice(0, 500)),
    }
    this.state.mcpServers = [...this.state.mcpServers, config].slice(0, 24)
    await this.persist()
    return { ...config, args: [...config.args] }
  }

  async removeMcpServer(id: string): Promise<void> {
    this.assertReady()
    this.state.mcpServers = this.state.mcpServers.filter((server) => server.id !== id)
    await this.persist()
  }

  private async persist(): Promise<void> {
    if (!this.statePath) return
    const temporaryPath = `${this.statePath}.${process.pid}.tmp`
    await writeFile(temporaryPath, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 })
    await rename(temporaryPath, this.statePath)
  }

  private assertReady(): void {
    if (!this.ready) throw new Error('Le stockage de l’application n’est pas prêt.')
  }
}

export function getDefaultProviderUrl(provider: ProviderId): string {
  return providerDefaults[provider]
}
