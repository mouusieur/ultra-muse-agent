import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { stat, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentEvent, AppSettings, McpServerConfig, RunInput } from '@shared/types'
import { AgentEngine } from './agent/engine'
import { ApprovalBroker } from './agent/approval-broker'
import { SkillRegistry } from './agent/skills'
import { ManagedServerManager } from './agent/server-manager'
import { ToolExecutor } from './agent/tools'
import { checkProvider } from './agent/provider'
import { AppStore, getDefaultProviderUrl } from './storage'
import { McpManager } from './mcp/mcp-manager'
import { isTrustedRendererUrl } from './renderer-url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
let mainWindow: BrowserWindow | null = null
const store = new AppStore()
const approvals = new ApprovalBroker()
const skills = new SkillRegistry()
const mcp = new McpManager(store)
const servers = new ManagedServerManager()
let engine: AgentEngine

function emit(event: AgentEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('agent:event', event)
}

function rendererUrlIsTrusted(value: string): boolean {
  return isTrustedRendererUrl(
    value,
    path.resolve(__dirname, '../renderer/index.html'),
    process.env.ELECTRON_RENDERER_URL,
    app.isPackaged,
  )
}

function assertTrustedSender(event: Electron.IpcMainInvokeEvent): void {
  if (rendererUrlIsTrusted(event.senderFrame?.url ?? '')) return
  throw new Error('Appel IPC refusé : origine renderer non reconnue.')
}

function validatePatch(value: unknown): Partial<AppSettings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Réglages invalides.')
  const input = value as Record<string, unknown>
  const patch: Partial<AppSettings> = {}
  if ('provider' in input) {
    if (!['ollama', 'lm-studio', 'llama.cpp', 'custom'].includes(String(input.provider))) throw new Error('Moteur local invalide.')
    patch.provider = input.provider as AppSettings['provider']
  }
  if ('baseUrl' in input) {
    if (typeof input.baseUrl !== 'string' || input.baseUrl.length > 300) throw new Error('Adresse du moteur invalide.')
    patch.baseUrl = input.baseUrl
  } else if (patch.provider) {
    patch.baseUrl = getDefaultProviderUrl(patch.provider)
  }
  if ('model' in input) {
    if (typeof input.model !== 'string') throw new Error('Nom de modèle invalide.')
    patch.model = input.model
  }
  if ('maxAgentSteps' in input) {
    if (typeof input.maxAgentSteps !== 'number') throw new Error('Nombre d’étapes invalide.')
    patch.maxAgentSteps = input.maxAgentSteps
  }
  if ('projectSkillsTrusted' in input) {
    patch.projectSkillsTrusted = input.projectSkillsTrusted === true
  }
  return patch
}

function sanitizeRunInput(value: unknown): RunInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Demande de mission invalide.')
  const input = value as Record<string, unknown>
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim().slice(0, 10_000) : ''
  if (!prompt) throw new Error('La demande ne peut pas être vide.')
  const mode = input.mode === 'ultra' ? 'ultra' : 'standard'
  const history = Array.isArray(input.history) ? input.history.slice(-16).flatMap((turn) => {
    if (!turn || typeof turn !== 'object') return []
    const item = turn as Record<string, unknown>
    if ((item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') return []
    const role: 'user' | 'assistant' = item.role
    return [{ role, content: item.content.slice(0, 10_000) }]
  }) : []
  return { prompt, mode, history }
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:bootstrap', async (event) => {
    assertTrustedSender(event)
    return {
      settings: store.getSettings(),
      providers: [
        { id: 'ollama', label: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', description: 'Modèles locaux · gratuit · sans clé' },
        { id: 'lm-studio', label: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', description: 'Serveur local OpenAI-compatible · sans clé' },
        { id: 'llama.cpp', label: 'llama.cpp', baseUrl: 'http://127.0.0.1:8080/v1', description: 'Inference locale · GGUF · sans clé' },
        { id: 'custom', label: 'Endpoint local', baseUrl: 'http://127.0.0.1:1234/v1', description: 'Autre serveur local OpenAI-compatible' },
      ],
      skills: await skills.list(),
      mcpServers: store.getMcpServers(),
    }
  })

  ipcMain.handle('workspace:choose', async (event) => {
    assertTrustedSender(event)
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choisir un workspace',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Ouvrir ce workspace',
    })
    if (result.canceled || !result.filePaths[0]) return null
    const root = await realpath(result.filePaths[0])
    if (!(await stat(root)).isDirectory()) throw new Error('Le workspace choisi n’est pas un dossier.')
    await store.updateSettings({ workspacePath: root })
    return { path: root, name: path.basename(root) || root }
  })

  ipcMain.handle('settings:update', async (event, patch: unknown) => {
    assertTrustedSender(event)
    return store.updateSettings(validatePatch(patch))
  })

  ipcMain.handle('provider:check', async (event) => {
    assertTrustedSender(event)
    return checkProvider(store.getSettings().baseUrl)
  })

  ipcMain.handle('agent:start', (event, input: unknown) => {
    assertTrustedSender(event)
    return engine.start(sanitizeRunInput(input))
  })

  ipcMain.handle('agent:cancel', (event, taskId: unknown) => {
    assertTrustedSender(event)
    if (typeof taskId !== 'string') throw new Error('Identifiant de mission invalide.')
    engine.cancel(taskId)
  })

  ipcMain.handle('approval:respond', (event, reply: unknown) => {
    assertTrustedSender(event)
    if (!reply || typeof reply !== 'object') throw new Error('Réponse d’approbation invalide.')
    const value = reply as Record<string, unknown>
    if (typeof value.requestId !== 'string' || typeof value.approved !== 'boolean') throw new Error('Réponse d’approbation invalide.')
    approvals.settle(value.requestId, value.approved)
  })

  ipcMain.handle('mcp:add', async (event, config: unknown) => {
    assertTrustedSender(event)
    if (!config || typeof config !== 'object') throw new Error('Configuration MCP invalide.')
    const value = config as Record<string, unknown>
    if (typeof value.name !== 'string' || typeof value.command !== 'string' || !Array.isArray(value.args) || value.args.some((arg) => typeof arg !== 'string')) {
      throw new Error('Nom, commande et arguments MCP requis.')
    }
    return store.addMcpServer({ name: value.name, command: value.command, args: value.args })
  })

  ipcMain.handle('mcp:remove', async (event, id: unknown) => {
    assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant MCP invalide.')
    await mcp.disconnect(id)
    await store.removeMcpServer(id)
  })

  ipcMain.handle('mcp:connect', async (event, id: unknown) => {
    assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant MCP invalide.')
    const config = mcp.getServerConfig(id)
    if (!config) throw new Error('Serveur MCP introuvable.')
    const detail = `${config.name}\n${config.command} ${config.args.join(' ')}\n\nCe programme local peut accéder aux ressources et permissions de votre compte. N’installez que des serveurs de confiance.`
    const approved = await approvals.request('mcp-setup', 'Démarrer le serveur MCP', detail, emit)
    if (!approved) return { id, name: config.name, connected: false, toolCount: 0, error: 'Connexion refusée.' }
    return mcp.connect(config)
  })

  ipcMain.handle('mcp:disconnect', async (event, id: unknown) => {
    assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant MCP invalide.')
    await mcp.disconnect(id)
  })

  ipcMain.handle('mcp:statuses', (event) => {
    assertTrustedSender(event)
    return mcp.statuses()
  })

  ipcMain.handle('servers:list', (event) => {
    assertTrustedSender(event)
    return servers.list()
  })

  ipcMain.handle('servers:stop', async (event, id: unknown) => {
    assertTrustedSender(event)
    if (typeof id !== 'string') throw new Error('Identifiant de serveur invalide.')
    await servers.stop(id)
  })

  ipcMain.handle('app:open-external', async (event, value: unknown) => {
    assertTrustedSender(event)
    if (typeof value !== 'string' || value.length > 1000) throw new Error('Lien externe invalide.')
    const url = new URL(value)
    const allowedHosts = new Set(['agentskills.io', 'modelcontextprotocol.io', 'github.com', 'docs.ollama.com', 'ollama.com', 'lmstudio.ai', 'www.electronjs.org'])
    if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname)) throw new Error('Ce domaine externe n’est pas autorisé.')
    await shell.openExternal(url.toString())
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1512,
    height: 980,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: '#0c1012',
    title: 'Ultra Muse Agent',
    autoHideMenuBar: true,
    icon: path.join(app.getAppPath(), 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })
  Menu.setApplicationMenu(null)
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (rendererUrlIsTrusted(url)) return
    event.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
  mainWindow.on('closed', () => { mainWindow = null })
}

app.whenReady().then(async () => {
  await store.init()
  const tools = new ToolExecutor(store, approvals, skills, mcp, servers)
  engine = new AgentEngine(store, approvals, skills, tools, emit)
  registerIpcHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch((error: unknown) => {
  dialog.showErrorBox('Ultra Muse Agent', error instanceof Error ? error.message : 'Échec du démarrage.')
  app.quit()
})

app.on('before-quit', () => {
  approvals.cancelAll()
  void engine?.cancelAll()
  void mcp.disconnectAll()
  void servers.stopAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
