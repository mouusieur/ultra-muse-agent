import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { mkdir, open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import type { AgentEvent, ManagedServerInfo } from '@shared/types'
import type { AppStore } from '../storage'
import { ApprovalBroker } from './approval-broker'
import { resolveWorkspacePath, isSensitiveFileName } from './path-guard'
import { SkillRegistry } from './skills'
import { ManagedServerManager, isWithinWorkspace } from './server-manager'
import { terminateProcessTree } from './process-tree'
import { McpManager } from '../mcp/mcp-manager'
import type { ToolDefinition } from './provider'

const MAX_TEXT = 1_500_000
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', 'dist', 'build', 'coverage', '.next', '.cache', 'target'])

const builtInTools: ToolDefinition[] = [
  { type: 'function', function: { name: 'list_files', description: 'Liste les fichiers du workspace sélectionné (sans .git, dépendances ni fichiers sensibles). Chemin relatif, défaut « . ».', parameters: { type: 'object', properties: { path: { type: 'string', description: 'Dossier relatif au workspace.' }, max_depth: { type: 'integer', description: 'Profondeur maximale (1 à 4).' } }, required: [] } } },
  { type: 'function', function: { name: 'search_files', description: 'Recherche une chaîne ou une expression régulière simple dans les fichiers texte du workspace. Ne lit pas les fichiers secrets.', parameters: { type: 'object', properties: { query: { type: 'string' }, path: { type: 'string', description: 'Dossier relatif, défaut « . ».' }, max_results: { type: 'integer' } }, required: ['query'] } } },
  { type: 'function', function: { name: 'read_file', description: 'Lit un fichier dans le workspace. Utilise base64 pour les fichiers binaires. Les secrets et .git sont bloqués.', parameters: { type: 'object', properties: { path: { type: 'string' }, encoding: { type: 'string', enum: ['utf8', 'base64'] } }, required: ['path'] } } },
  { type: 'function', function: { name: 'create_directory', description: 'Crée un dossier dans le workspace après confirmation de l’utilisateur.', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'write_file', description: 'Crée ou remplace un fichier du workspace après confirmation. Le contenu est du texte UTF-8 par défaut; choisir base64 pour un fichier binaire. Taille maximale 1,5 Mo.', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' }, encoding: { type: 'string', enum: ['utf8', 'base64'] } }, required: ['path', 'content'] } } },
  { type: 'function', function: { name: 'run_command', description: 'Exécute une commande dans un sous-dossier du workspace (shell natif) après confirmation. Durée maximale 120 s. Ne jamais demander ni afficher de secrets.', parameters: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string', description: 'Dossier relatif au workspace.' }, timeout_ms: { type: 'integer', description: '1000–120000 ms.' } }, required: ['command'] } } },
  { type: 'function', function: { name: 'start_server', description: 'Lance un serveur local persistant depuis le workspace après confirmation. Le processus s’arrête à la fermeture de l’application ou via stop_server.', parameters: { type: 'object', properties: { label: { type: 'string' }, command: { type: 'string' }, cwd: { type: 'string' } }, required: ['label', 'command'] } } },
  { type: 'function', function: { name: 'list_servers', description: 'Liste les serveurs locaux lancés par Ultra Muse Agent.', parameters: { type: 'object', properties: {}, required: [] } } },
  { type: 'function', function: { name: 'stop_server', description: 'Arrête un serveur lancé par Ultra Muse Agent après confirmation. Utilise un id renvoyé par list_servers.', parameters: { type: 'object', properties: { server_id: { type: 'string' } }, required: ['server_id'] } } },
  { type: 'function', function: { name: 'list_skills', description: 'Liste les compétences intégrées et leur description. Charge ensuite celle qui convient avec load_skill.', parameters: { type: 'object', properties: {}, required: [] } } },
  { type: 'function', function: { name: 'load_skill', description: 'Charge le guide complet d’une compétence intégrée. Les fichiers de compétence du projet ne sont pas exécutés automatiquement.', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } } },
  { type: 'function', function: { name: 'github_search_repositories', description: 'Recherche des dépôts publics GitHub via l’API publique sans clé. Envoie uniquement la requête de recherche à GitHub; nécessite confirmation. Limites et quotas GitHub s’appliquent.', parameters: { type: 'object', properties: { query: { type: 'string', description: 'Mots-clés non confidentiels.' }, max_results: { type: 'integer', description: '1 à 5.' } }, required: ['query'] } } },
]

interface ToolContext {
  taskId: string
  signal: AbortSignal
  emit: (event: AgentEvent) => void
}

interface ToolResult {
  output: string
  success: boolean
  server?: ManagedServerInfo
  stoppedServerId?: string
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Les arguments de l’outil doivent être un objet JSON.')
  return value as Record<string, unknown>
}

function stringArg(args: Record<string, unknown>, key: string, required = true): string {
  const value = args[key]
  if (typeof value !== 'string') {
    if (!required && value === undefined) return ''
    throw new Error(`Argument « ${key} » manquant ou invalide.`)
  }
  return value
}

function safeEnvironment(): NodeJS.ProcessEnv {
  const allowed = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'TERM']
  return Object.fromEntries(allowed.flatMap((key) => process.env[key] ? [[key, process.env[key] as string]] : []))
}

function summarizeArgs(args: Record<string, unknown>): string {
  return JSON.stringify(args, null, 2).slice(0, 1200)
}

export class ToolExecutor {
  constructor(
    private readonly store: AppStore,
    private readonly approvals: ApprovalBroker,
    private readonly skills: SkillRegistry,
    private readonly mcp: McpManager,
    private readonly servers: ManagedServerManager,
  ) {}

  definitions(): ToolDefinition[] {
    return [...builtInTools, ...this.mcp.toolDefinitions()]
  }

  async execute(name: string, rawArgs: unknown, context: ToolContext): Promise<ToolResult> {
    context.signal.throwIfAborted()
    const args = record(rawArgs)
    if (name.startsWith('mcp_')) return this.executeMcp(name, args, context)
    switch (name) {
      case 'list_files': return { output: await this.listFiles(args), success: true }
      case 'search_files': return { output: await this.searchFiles(args, context.signal), success: true }
      case 'read_file': return { output: await this.readFileTool(args), success: true }
      case 'create_directory': return this.createDirectory(args, context)
      case 'write_file': return this.writeFileTool(args, context)
      case 'run_command': return this.runCommand(args, context)
      case 'start_server': return this.startServer(args, context)
      case 'list_servers': return { output: JSON.stringify(this.servers.list(), null, 2), success: true }
      case 'stop_server': return this.stopServer(args, context)
      case 'list_skills': return { output: JSON.stringify(await this.skills.list(), null, 2), success: true }
      case 'load_skill': return { output: await this.skills.load(stringArg(args, 'name')), success: true }
      case 'github_search_repositories': return this.searchGithub(args, context)
      default: throw new Error(`Outil inconnu : ${name}`)
    }
  }

  private async workspace(): Promise<string> {
    const root = this.store.getSettings().workspacePath
    if (!root) throw new Error('Sélectionnez d’abord un workspace dans Ultra Muse.')
    const resolved = await realpath(root)
    if (!(await stat(resolved)).isDirectory()) throw new Error('Le workspace sélectionné n’est pas un dossier.')
    return resolved
  }

  private async listFiles(args: Record<string, unknown>): Promise<string> {
    const root = await this.workspace()
    const requested = stringArg(args, 'path', false) || '.'
    const folder = await resolveWorkspacePath(root, requested, { allowRoot: true })
    const maxDepthValue = typeof args.max_depth === 'number' ? args.max_depth : 3
    const maxDepth = Math.min(4, Math.max(1, Math.floor(maxDepthValue)))
    const output: string[] = []
    const walk = async (dir: string, relative: string, depth: number): Promise<void> => {
      if (output.length >= 350 || depth > maxDepth) return
      const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
      items.sort((a, b) => a.name.localeCompare(b.name))
      for (const item of items) {
        if (output.length >= 350) break
        if (item.isSymbolicLink() || IGNORED_DIRS.has(item.name) || isSensitiveFileName(item.name)) continue
        const childRel = relative ? path.join(relative, item.name) : item.name
        output.push(`${item.isDirectory() ? '📁' : '📄'} ${childRel}`)
        if (item.isDirectory()) await walk(path.join(dir, item.name), childRel, depth + 1)
      }
    }
    await walk(folder, requested === '.' ? '' : requested, 1)
    return output.length ? output.join('\n') : 'Aucun fichier visible dans ce dossier.'
  }

  private async searchFiles(args: Record<string, unknown>, signal: AbortSignal): Promise<string> {
    const query = stringArg(args, 'query').trim()
    if (!query || query.length > 200) throw new Error('La recherche doit contenir entre 1 et 200 caractères.')
    const root = await this.workspace()
    const requested = stringArg(args, 'path', false) || '.'
    const folder = await resolveWorkspacePath(root, requested, { allowRoot: true })
    const maxResults = Math.min(100, Math.max(1, Number(args.max_results) || 40))
    const results: string[] = []
    let filesVisited = 0
    const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(safeQuery, 'i')
    const walk = async (dir: string, relative: string, depth: number): Promise<void> => {
      if (signal.aborted || results.length >= maxResults || filesVisited >= 400 || depth > 5) return
      const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const item of items) {
        if (results.length >= maxResults || signal.aborted) break
        if (item.isSymbolicLink() || IGNORED_DIRS.has(item.name) || isSensitiveFileName(item.name)) continue
        const child = path.join(dir, item.name)
        const childRelative = relative ? path.join(relative, item.name) : item.name
        if (item.isDirectory()) {
          await walk(child, childRelative, depth + 1)
          continue
        }
        filesVisited += 1
        const size = await stat(child).then((value) => value.size).catch(() => 0)
        if (size > 500_000) continue
        const content = await readFile(child, 'utf8').catch(() => '')
        if (content.includes('\u0000')) continue
        const lines = content.split(/\r?\n/)
        for (let index = 0; index < lines.length; index += 1) {
          if (pattern.test(lines[index])) results.push(`${childRelative}:${index + 1}: ${lines[index].slice(0, 240)}`)
          if (results.length >= maxResults) break
        }
      }
    }
    await walk(folder, requested === '.' ? '' : requested, 1)
    return results.length ? results.join('\n') : 'Aucune correspondance trouvée dans les fichiers texte consultables.'
  }

  private async readFileTool(args: Record<string, unknown>): Promise<string> {
    const root = await this.workspace()
    const relativePath = stringArg(args, 'path')
    const target = await resolveWorkspacePath(root, relativePath)
    const info = await stat(target)
    if (!info.isFile()) throw new Error('Le chemin ne désigne pas un fichier.')
    if (info.size > MAX_TEXT) throw new Error('Fichier trop volumineux (limite 1,5 Mo).')
    const content = await readFile(target)
    if (args.encoding === 'base64') return content.toString('base64')
    if (content.includes(0)) throw new Error('Ce fichier semble binaire. Relancez avec encoding="base64" si un aperçu brut est nécessaire.')
    return content.toString('utf8')
  }

  private async createDirectory(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const root = await this.workspace()
    const relativePath = stringArg(args, 'path')
    await resolveWorkspacePath(root, relativePath, { write: true })
    const approved = await this.approve(context, 'Créer un dossier', relativePath)
    if (!approved) return { output: 'Action refusée par l’utilisateur.', success: false }
    const safeTarget = await resolveWorkspacePath(root, relativePath, { write: true })
    await mkdir(safeTarget, { recursive: true })
    return { output: `Dossier créé : ${path.relative(root, safeTarget)}`, success: true }
  }

  private async writeFileTool(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const root = await this.workspace()
    const relativePath = stringArg(args, 'path')
    const content = stringArg(args, 'content')
    if (content.length > 2_000_000) throw new Error('Contenu trop volumineux (limite 1,5 Mo après décodage).')
    const encoding = args.encoding === 'base64' ? 'base64' : 'utf8'
    const data = Buffer.from(content, encoding)
    if (data.length > MAX_TEXT) throw new Error('Fichier trop volumineux (limite 1,5 Mo).')
    await resolveWorkspacePath(root, relativePath, { write: true })
    const approved = await this.approve(context, 'Écrire ou remplacer un fichier', `${relativePath}\n${data.length.toLocaleString('fr-FR')} octets · ${encoding}`)
    if (!approved) return { output: 'Écriture refusée par l’utilisateur.', success: false }
    const targetAfterApproval = await resolveWorkspacePath(root, relativePath, { write: true })
    await mkdir(path.dirname(targetAfterApproval), { recursive: true })
    const safeTarget = await resolveWorkspacePath(root, relativePath, { write: true })
    const noFollow = process.platform === 'win32' ? 0 : (constants.O_NOFOLLOW ?? 0)
    const handle = await open(safeTarget, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | noFollow, 0o600)
    try { await handle.writeFile(data) } finally { await handle.close() }
    return { output: `Fichier écrit : ${path.relative(root, safeTarget)} (${data.length.toLocaleString('fr-FR')} octets).`, success: true }
  }

  private async runCommand(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const command = stringArg(args, 'command').trim()
    if (!command || command.length > 1000) throw new Error('Commande vide ou trop longue (limite 1000 caractères).')
    const root = await this.workspace()
    const cwdInput = stringArg(args, 'cwd', false) || '.'
    const cwd = await resolveWorkspacePath(root, cwdInput, { allowRoot: true })
    if (!isWithinWorkspace(root, cwd)) throw new Error('Répertoire de commande hors workspace.')
    const timeoutMs = Math.min(120_000, Math.max(1000, Number(args.timeout_ms) || 30_000))
    const approved = await this.approve(context, 'Exécuter une commande', `${command}\nDossier : ${path.relative(root, cwd) || '.'}\nDélai max : ${Math.ceil(timeoutMs / 1000)} s`)
    if (!approved) return { output: 'Commande refusée par l’utilisateur.', success: false }
    context.signal.throwIfAborted()
    const safeCwd = await resolveWorkspacePath(root, cwdInput, { allowRoot: true })
    if (!isWithinWorkspace(root, safeCwd)) throw new Error('Répertoire de commande hors workspace après confirmation.')
    return this.executeShell(command, safeCwd, timeoutMs, context.signal)
  }

  private executeShell(command: string, cwd: string, timeoutMs: number, signal: AbortSignal): Promise<ToolResult> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted()
      const child = spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== 'win32', env: safeEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] })
      let output = ''
      let timedOut = false
      let forceKillTimer: NodeJS.Timeout | undefined
      const append = (chunk: Buffer): void => { output = `${output}${chunk.toString('utf8')}`.slice(-14_000) }
      const requestStop = (): void => {
        terminateProcessTree(child, false)
        if (!forceKillTimer) {
          forceKillTimer = setTimeout(() => terminateProcessTree(child, true), 1200)
          forceKillTimer.unref?.()
        }
      }
      child.stdout?.on('data', append)
      child.stderr?.on('data', append)
      const timeout = setTimeout(() => {
        timedOut = true
        requestStop()
      }, timeoutMs)
      const abort = (): void => requestStop()
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
      child.once('error', (error) => {
        clearTimeout(timeout)
        if (forceKillTimer) clearTimeout(forceKillTimer)
        signal.removeEventListener('abort', abort)
        reject(error)
      })
      child.once('close', (code, closeSignal) => {
        clearTimeout(timeout)
        if (forceKillTimer) clearTimeout(forceKillTimer)
        signal.removeEventListener('abort', abort)
        const status = timedOut ? `Commande interrompue après ${Math.ceil(timeoutMs / 1000)} s.` : `Code de sortie : ${code ?? closeSignal ?? 'inconnu'}.`
        resolve({ output: `${status}\n${output || '(aucune sortie)'}`, success: code === 0 && !timedOut })
      })
    })
  }

  private async startServer(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const root = await this.workspace()
    const label = stringArg(args, 'label')
    const command = stringArg(args, 'command').trim()
    if (!command || command.length > 1000) throw new Error('Commande du serveur vide ou trop longue.')
    const cwdInput = stringArg(args, 'cwd', false) || '.'
    const cwd = await resolveWorkspacePath(root, cwdInput, { allowRoot: true })
    const approved = await this.approve(context, 'Démarrer un processus local', `${label}\n${command}\nDossier : ${path.relative(root, cwd) || '.'}`)
    if (!approved) return { output: 'Démarrage refusé par l’utilisateur.', success: false }
    context.signal.throwIfAborted()
    const safeCwd = await resolveWorkspacePath(root, cwdInput, { allowRoot: true })
    if (!isWithinWorkspace(root, safeCwd)) throw new Error('Répertoire du serveur hors workspace après confirmation.')
    const server = await this.servers.start({ label, command, cwd: safeCwd })
    context.emit({ type: 'server_started', taskId: context.taskId, server })
    return { output: `Serveur démarré (id ${server.id}, pid ${server.pid ?? 'inconnu'}). Vérifiez sa disponibilité dans le panneau Serveurs.\n${server.output || '(pas encore de sortie)'}`, success: true, server }
  }

  private async stopServer(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const id = stringArg(args, 'server_id')
    const server = this.servers.list().find((item) => item.id === id)
    if (!server) throw new Error('Serveur introuvable ou déjà arrêté.')
    const approved = await this.approve(context, 'Arrêter un serveur local', `${server.label}\n${server.command}`)
    if (!approved) return { output: 'Arrêt refusé par l’utilisateur.', success: false }
    await this.servers.stop(id)
    context.emit({ type: 'server_stopped', taskId: context.taskId, serverId: id })
    return { output: `Serveur arrêté : ${server.label}`, success: true, stoppedServerId: id }
  }

  private async searchGithub(args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const query = stringArg(args, 'query').trim()
    if (!query || query.length > 180) throw new Error('La requête GitHub doit faire entre 1 et 180 caractères.')
    if (/\b(api[_ -]?key|token|password|secret|private key)\b|\bgh[pousr]_[A-Za-z0-9_]{20,}\b|\bsk-[A-Za-z0-9]{20,}\b|\bAKIA[A-Z0-9]{16}\b|-----BEGIN (?:RSA|OPENSSH|EC) PRIVATE KEY-----/i.test(query)) throw new Error('La requête semble contenir une référence à un secret. Retirez toute donnée sensible avant de chercher.')
    const limit = Math.min(5, Math.max(1, Number(args.max_results) || 5))
    const approved = await this.approve(context, 'Rechercher sur GitHub (requête publique)', `Envoi à api.github.com :\n${query}\nAucun fichier local ni historique de conversation ne sera transmis.`)
    if (!approved) return { output: 'Recherche externe refusée par l’utilisateur.', success: false }
    const url = new URL('https://api.github.com/search/repositories')
    url.searchParams.set('q', query)
    url.searchParams.set('per_page', String(limit))
    const response = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Ultra-Muse-Agent' },
      redirect: 'error',
      signal: AbortSignal.any([context.signal, AbortSignal.timeout(12_000)]),
    })
    if (!response.ok) throw new Error(`GitHub API ${response.status}: ${response.statusText}. Les quotas publics peuvent limiter les recherches.`)
    const data = await response.json() as { items?: Array<{ full_name?: string; html_url?: string; description?: string | null; stargazers_count?: number; language?: string | null; updated_at?: string }> }
    const repos = (data.items ?? []).slice(0, limit).map((repo) => ({
      name: repo.full_name,
      url: repo.html_url,
      description: repo.description,
      stars: repo.stargazers_count,
      language: repo.language,
      updated: repo.updated_at,
    }))
    return { output: JSON.stringify(repos, null, 2), success: true }
  }

  private async executeMcp(name: string, args: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const detail = `${name}\n${summarizeArgs(args)}\nLe serveur MCP peut agir avec les permissions de votre compte.`
    const approved = await this.approve(context, 'Appeler un outil MCP externe', detail)
    if (!approved) return { output: 'Appel MCP refusé par l’utilisateur.', success: false }
    const result = await this.mcp.call(name, args, context.signal)
    return { output: result.output || '(aucune sortie)', success: result.success }
  }

  private async approve(context: ToolContext, action: string, detail: string): Promise<boolean> {
    context.signal.throwIfAborted()
    return this.approvals.request(context.taskId, action, detail, context.emit)
  }
}
