import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { AppStore } from '../storage'
import type { McpServerConfig, McpServerStatus } from '@shared/types'
import type { ToolDefinition } from '../agent/provider'

interface McpToolRef {
  serverId: string
  toolName: string
  serverName: string
  displayName: string
  inputSchema: Record<string, unknown>
}

interface McpRuntime {
  config: McpServerConfig
  client: Client
  tools: McpToolRef[]
}

function safeMcpEnvironment(): Record<string, string> {
  const allowed = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'TERM']
  return Object.fromEntries(allowed.flatMap((key) => process.env[key] ? [[key, process.env[key] as string]] : []))
}

function functionName(serverId: string, toolName: string): string {
  const cleanTool = toolName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 42) || 'tool'
  return `mcp_${serverId.slice(0, 8).replace(/-/g, '')}_${cleanTool}`.slice(0, 64)
}

class OperationTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OperationTimeoutError'
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new OperationTimeoutError(message)), timeoutMs) }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export class McpManager {
  private runtimes = new Map<string, McpRuntime>()
  private toolMap = new Map<string, McpToolRef>()

  constructor(private readonly store: AppStore) {}

  async connect(config: McpServerConfig): Promise<McpServerStatus> {
    await this.disconnect(config.id)
    const client = new Client({ name: 'ultra-muse-agent', version: '0.1.0' })
    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: safeMcpEnvironment(),
      stderr: 'ignore',
    })
    try {
      await withTimeout(client.connect(transport), 15_000, 'Le serveur MCP n’a pas répondu en 15 secondes.')
      const response = await withTimeout(client.listTools(), 12_000, 'La découverte des outils MCP a dépassé 12 secondes.')
      const tools: McpToolRef[] = response.tools.slice(0, 100).map((tool) => ({
        serverId: config.id,
        toolName: tool.name,
        serverName: config.name,
        displayName: functionName(config.id, tool.name),
        inputSchema: (tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} }) as Record<string, unknown>,
      }))
      const runtime: McpRuntime = { config, client, tools }
      this.runtimes.set(config.id, runtime)
      for (const tool of tools) this.toolMap.set(tool.displayName, tool)
      return { id: config.id, name: config.name, connected: true, toolCount: tools.length }
    } catch (error) {
      await client.close().catch(() => undefined)
      const message = error instanceof Error ? error.message : 'Connexion MCP impossible.'
      return { id: config.id, name: config.name, connected: false, toolCount: 0, error: message.slice(0, 500) }
    }
  }

  async disconnect(id: string): Promise<void> {
    const runtime = this.runtimes.get(id)
    if (!runtime) return
    for (const tool of runtime.tools) this.toolMap.delete(tool.displayName)
    this.runtimes.delete(id)
    await runtime.client.close().catch(() => undefined)
  }

  async disconnectAll(): Promise<void> {
    await Promise.all([...this.runtimes.keys()].map((id) => this.disconnect(id)))
  }

  toolDefinitions(): ToolDefinition[] {
    return [...this.toolMap.entries()].map(([name, tool]) => ({
      type: 'function',
      function: {
        name,
        description: `[Serveur MCP ${tool.serverName}] ${tool.toolName}. Outil externe non vérifié : un accord utilisateur est demandé avant chaque appel.`,
        parameters: tool.inputSchema,
      },
    }))
  }

  async call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<{ output: string; success: boolean; detail: string }> {
    const ref = this.toolMap.get(name)
    const runtime = ref ? this.runtimes.get(ref.serverId) : undefined
    if (!ref || !runtime) throw new Error('Ce serveur MCP n’est plus connecté.')
    let result: Awaited<ReturnType<typeof runtime.client.callTool>>
    try {
      result = await withTimeout(
        runtime.client.callTool({ name: ref.toolName, arguments: args }, undefined, { signal }),
        45_000,
        'Délai MCP dépassé (45 s).',
      )
    } catch (error) {
      if (error instanceof OperationTimeoutError) {
        await this.disconnect(ref.serverId)
        throw new Error(`${error.message} Le serveur MCP a été déconnecté.`)
      }
      throw error
    }
    const blocks = Array.isArray(result.content) ? result.content : []
    const text = blocks.flatMap((block) => {
      if (block && typeof block === 'object' && 'type' in block && block.type === 'text' && 'text' in block && typeof block.text === 'string') return [block.text]
      return []
    }).join('\n')
    const output = (text || JSON.stringify(result.structuredContent ?? result)).slice(0, 12_000)
    const success = result.isError !== true
    return { output, success, detail: `${ref.serverName} · ${ref.toolName}` }
  }

  statuses(): McpServerStatus[] {
    return this.store.getMcpServers().map((config) => {
      const runtime = this.runtimes.get(config.id)
      return {
        id: config.id,
        name: config.name,
        connected: Boolean(runtime),
        toolCount: runtime?.tools.length ?? 0,
      }
    })
  }

  getServerConfig(id: string): McpServerConfig | undefined {
    return this.store.getMcpServers().find((server) => server.id === id)
  }
}
