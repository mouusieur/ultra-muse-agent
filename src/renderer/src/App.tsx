import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from 'react'
import {
  Activity, AlertTriangle, ArrowDown, ArrowUp, AudioLines, Bot, Check, CheckCircle2, ChevronDown,
  CircleHelp, Clock3, Code2, Command, Compass, Cpu, FileCode2, Folder, FolderOpen, Gauge,
  GitBranch, Globe2, KeyRound, Layers3, LoaderCircle, LockKeyhole, MessageSquare, MoreHorizontal,
  Paperclip, PanelRightClose, PanelRightOpen, Plus, Search, Send, Server, Settings2, ShieldCheck,
  Sparkles, Square, Terminal, Trash2, X, Zap,
} from 'lucide-react'
import type {
  AgentEvent, AgentMode, AppSettings, BootstrapInfo, ChatTurn, McpServerConfig, McpServerStatus,
  ManagedServerInfo, ProviderCheck, SkillSummary, WorkspaceInfo,
} from '@shared/types'
import { previewApi } from './preview-api'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { createSavedSession, MAX_SAVED_SESSIONS, MAX_SESSION_MESSAGES, parseSavedSessions, parseStoredMessages, type SavedSession } from './session-store'

const api = window.ultraMuse ?? previewApi

type Route = 'chat' | 'skills' | 'servers' | 'settings'
interface ChatMessage extends ChatTurn { id: string; pending?: boolean }
interface ActivityItem { id: string; label: string; detail: string; state: 'running' | 'done' | 'error'; output?: string }

const providerLabels: Record<AppSettings['provider'], string> = {
  ollama: 'Ollama',
  'lm-studio': 'LM Studio',
  'llama.cpp': 'llama.cpp',
  custom: 'Endpoint local',
}

function storedSessions(): SavedSession[] {
  try { return parseSavedSessions(localStorage.getItem('ultra-muse-sessions')) }
  catch { return [] }
}

function storedMessages(): ChatMessage[] {
  const sessions = storedSessions()
  if (sessions.length) return sessions[0].messages.slice(-MAX_SESSION_MESSAGES)
  try { return parseStoredMessages(localStorage.getItem('ultra-muse-chat')) }
  catch { return [] }
}

function relativeWorkspace(path: string | null): string {
  if (!path) return 'Aucun workspace'
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Une erreur inattendue est survenue.'
}

function App(): ReactElement {
  const [route, setRoute] = useState<Route>('chat')
  const [bootstrap, setBootstrap] = useState<BootstrapInfo | null>(null)
  const [settings, setSettings] = useState<AppSettings>({
    provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: '', workspacePath: null, maxAgentSteps: 8, projectSkillsTrusted: false,
  })
  const [providerCheck, setProviderCheck] = useState<ProviderCheck>({ connected: false, models: [] })
  const [checkingProvider, setCheckingProvider] = useState(false)
  const [sessions, setSessions] = useState<SavedSession[]>(storedSessions)
  const [activeSessionId, setActiveSessionId] = useState(() => storedSessions()[0]?.id ?? `session-${Date.now()}`)
  const [messages, setMessages] = useState<ChatMessage[]>(storedMessages)
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<AgentMode>('ultra')
  const [taskId, setTaskId] = useState<string | null>(null)
  const [phase, setPhase] = useState('')
  const [activity, setActivity] = useState<ActivityItem[]>([])
  const [approval, setApproval] = useState<Extract<AgentEvent, { type: 'approval_required' }> | null>(null)
  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [mcpConfigs, setMcpConfigs] = useState<McpServerConfig[]>([])
  const [mcpStatuses, setMcpStatuses] = useState<McpServerStatus[]>([])
  const [managedServers, setManagedServers] = useState<ManagedServerInfo[]>([])
  const [showInspector, setShowInspector] = useState(true)
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false)
  const [mcpName, setMcpName] = useState('')
  const [mcpCommand, setMcpCommand] = useState('')
  const [mcpArgs, setMcpArgs] = useState('')
  const [skillSearch, setSkillSearch] = useState('')
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)

  const isDesktop = Boolean(window.ultraMuse)
  const workspaceName = relativeWorkspace(settings.workspacePath)
  const filteredSkills = useMemo(() => skills.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(skillSearch.toLowerCase())), [skills, skillSearch])

  useEffect(() => {
    let alive = true
    void api.bootstrap().then((data) => {
      if (!alive) return
      setBootstrap(data)
      setSettings(data.settings)
      setSkills(data.skills)
      setMcpConfigs(data.mcpServers)
      void api.checkProvider().then(async (result) => {
        if (!alive) return
        setProviderCheck(result)
        if (result.connected && result.models.length && !data.settings.model) {
          const updated = await api.updateSettings({ model: result.models[0] })
          if (alive) setSettings(updated)
        }
      }).catch(() => undefined)
    }).catch((reason) => setError(safeError(reason)))
    void api.listMcpStatuses().then(setMcpStatuses).catch(() => undefined)
    void api.listManagedServers().then(setManagedServers).catch(() => undefined)
    const unsubscribe = api.onAgentEvent((event) => handleAgentEvent(event))
    return () => { alive = false; unsubscribe() }
    // handleAgentEvent intentionally reads live state through functional updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!messages.length) return
    const timer = window.setTimeout(() => {
      const session = createSavedSession(activeSessionId, messages)
      setSessions((items) => [session, ...items.filter((item) => item.id !== activeSessionId)].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SAVED_SESSIONS))
    }, 260)
    return () => window.clearTimeout(timer)
  }, [messages, activeSessionId])
  useEffect(() => {
    try { localStorage.setItem('ultra-muse-sessions', JSON.stringify(sessions)) }
    catch { setError('Le stockage local est plein ou indisponible; les dernières conversations ne seront pas conservées.') }
  }, [sessions])
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, activity, phase])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const handleAgentEvent = useCallback((event: AgentEvent) => {
    if (event.type === 'approval_required') { setApproval(event); return }
    if (event.type === 'phase') { setPhase(event.label); return }
    if (event.type === 'plan') {
      setActivity((items) => [{ id: `plan-${event.taskId}`, label: 'Plan de mission', detail: event.content, state: 'done' as const }, ...items].slice(0, 24))
      return
    }
    if (event.type === 'assistant_delta') {
      setMessages((items) => {
        const last = items.at(-1)
        if (last?.role === 'assistant' && last.pending) return [...items.slice(0, -1), { ...last, content: last.content + event.content }]
        return [...items, { id: `assistant-${event.taskId}`, role: 'assistant', content: event.content, pending: true }]
      })
      return
    }
    if (event.type === 'tool_start') {
      setActivity((items) => [{ id: `${event.taskId}-${Date.now()}`, label: event.tool, detail: event.summary, state: 'running' as const }, ...items].slice(0, 24))
      return
    }
    if (event.type === 'tool_result') {
      setActivity((items) => {
        const index = items.findIndex((item) => item.label === event.tool && item.state === 'running')
        const state: ActivityItem['state'] = event.success ? 'done' : 'error'
        if (index < 0) return [{ id: `${Date.now()}`, label: event.tool, detail: event.output.slice(0, 150), state, output: event.output }, ...items].slice(0, 24)
        const next = [...items]
        next[index] = { ...next[index], state, output: event.output }
        return next
      })
      return
    }
    if (event.type === 'server_started' || event.type === 'server_stopped') {
      void api.listManagedServers().then(setManagedServers)
      return
    }
    if (event.type === 'error') {
      setError(event.message)
      setTaskId(null)
      setPhase('')
      setMessages((items) => {
        const last = items.at(-1)
        if (last?.role === 'assistant' && last.pending && !last.content) return items.slice(0, -1)
        if (last?.role === 'assistant' && last.pending) return [...items.slice(0, -1), { ...last, pending: false }]
        return items
      })
      return
    }
    if (event.type === 'done') {
      setTaskId(null)
      setPhase('')
      setApproval(null)
      setMessages((items) => {
        const last = items.at(-1)
        if (last?.role === 'assistant' && last.pending) return [...items.slice(0, -1), { ...last, content: event.content || last.content, pending: false }]
        return [...items, { id: `assistant-${event.taskId}`, role: 'assistant', content: event.content, pending: false }]
      })
    }
  }, [])

  const refreshProvider = useCallback(async () => {
    setCheckingProvider(true)
    setError('')
    try {
      const result = await api.checkProvider()
      setProviderCheck(result)
      if (result.connected && result.models.length && !result.models.includes(settings.model)) {
        const nextModel = result.models[0]
        const updated = await api.updateSettings({ model: nextModel })
        setSettings(updated)
      }
      if (!result.connected) setError(result.error ?? 'Moteur local indisponible.')
      return result
    } catch (reason) {
      setError(safeError(reason))
      return { connected: false, models: [], error: safeError(reason) }
    } finally { setCheckingProvider(false) }
  }, [settings.model])

  const chooseWorkspace = useCallback(async () => {
    try {
      const workspace = await api.chooseWorkspace()
      if (!workspace) return
      const data = await api.bootstrap()
      setBootstrap(data)
      setSettings(data.settings)
      setToast(`Workspace ouvert · ${workspace.name}`)
      setRoute('chat')
    } catch (reason) { setError(safeError(reason)) }
  }, [])

  const submitTask = useCallback(async (event?: FormEvent) => {
    event?.preventDefault()
    const text = prompt.trim()
    if (!text || taskId) return
    if (!settings.workspacePath) {
      setError('Choisissez un workspace avant de lancer une mission.')
      return
    }
    setError('')
    const history: ChatTurn[] = messages.filter((message) => !message.pending).slice(-16).map(({ role, content }) => ({ role, content }))
    const userMessage: ChatMessage = { id: `user-${Date.now()}`, role: 'user', content: text }
    setMessages((items) => [...items, userMessage, { id: `assistant-${Date.now()}`, role: 'assistant', content: '', pending: true }])
    setPrompt('')
    setActivity([])
    setPhase('Démarrage du moteur…')
    try {
      const id = await api.startTask({ prompt: text, mode, history })
      setTaskId(id)
      if (!isDesktop) setPhase('Aperçu de l’interface')
    } catch (reason) {
      setTaskId(null)
      setPhase('')
      setError(safeError(reason))
      setMessages((items) => items.filter((message) => message.content || message.role === 'user'))
    }
  }, [api, isDesktop, messages, mode, prompt, settings.workspacePath, taskId])

  const cancelTask = useCallback(async () => {
    if (!taskId) return
    await api.cancelTask(taskId)
    setToast('Arrêt demandé…')
  }, [taskId])

  const respondApproval = useCallback(async (approved: boolean) => {
    if (!approval) return
    try { await api.respondToApproval({ requestId: approval.requestId, approved }) }
    finally { setApproval(null) }
  }, [approval])

  const updateSetting = useCallback(async (patch: Partial<AppSettings>) => {
    setSettingsSaving(true)
    setError('')
    try {
      const updated = await api.updateSettings(patch)
      setSettings(updated)
      if (patch.provider || patch.baseUrl) setProviderCheck({ connected: false, models: [] })
      setToast('Réglage enregistré')
    } catch (reason) { setError(safeError(reason)) }
    finally { setSettingsSaving(false) }
  }, [])

  const selectProvider = useCallback(async (provider: AppSettings['provider']) => {
    const config = bootstrap?.providers.find((item) => item.id === provider)
    await updateSetting({ provider, baseUrl: config?.baseUrl ?? settings.baseUrl, model: '' })
  }, [bootstrap?.providers, settings.baseUrl, updateSetting])

  const addMcp = useCallback(async (event: FormEvent) => {
    event.preventDefault()
    let parsedArgs: string[]
    try {
      const parsed: unknown = mcpArgs.trim() ? JSON.parse(mcpArgs) : []
      if (!Array.isArray(parsed) || parsed.some((arg) => typeof arg !== 'string')) throw new Error('')
      parsedArgs = parsed
    } catch { setError('Les arguments MCP doivent être un tableau JSON de chaînes, par exemple ["-y", "@serveur/exemple"].'); return }
    const config = { name: mcpName.trim(), command: mcpCommand.trim(), args: parsedArgs }
    if (!config.name || !config.command) return
    try {
      const created = await api.addMcpServer(config)
      setMcpConfigs((items) => [...items, created])
      setMcpStatuses((items) => [...items, { id: created.id, name: created.name, connected: false, toolCount: 0 }])
      setMcpDialogOpen(false)
      setMcpName('')
      setMcpCommand('')
      setMcpArgs('')
      setToast('Serveur MCP ajouté · connexion manuelle requise')
    } catch (reason) { setError(safeError(reason)) }
  }, [mcpArgs, mcpCommand, mcpName])

  const connectMcp = useCallback(async (config: McpServerConfig, connected: boolean) => {
    try {
      if (connected) await api.disconnectMcpServer(config.id)
      else {
        const status = await api.connectMcpServer(config.id)
        if (status.error) setError(status.error)
      }
      setMcpStatuses(await api.listMcpStatuses())
    } catch (reason) { setError(safeError(reason)) }
  }, [])

  const removeMcp = useCallback(async (id: string) => {
    try {
      await api.removeMcpServer(id)
      setMcpConfigs((items) => items.filter((server) => server.id !== id))
      setMcpStatuses((items) => items.filter((server) => server.id !== id))
    } catch (reason) { setError(safeError(reason)) }
  }, [])

  const stopManagedServer = useCallback(async (server: ManagedServerInfo) => {
    try { await api.stopManagedServer(server.id); setManagedServers(await api.listManagedServers()) }
    catch (reason) { setError(safeError(reason)) }
  }, [])

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void submitTask()
    }
  }

  const persistCurrentSession = () => {
    if (!messages.length) return
    const current = createSavedSession(activeSessionId, messages)
    setSessions((items) => [current, ...items.filter((item) => item.id !== activeSessionId)].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SAVED_SESSIONS))
  }
  const resetChat = () => {
    if (taskId) { setError('Arrêtez la mission en cours avant de démarrer une nouvelle session.'); return }
    persistCurrentSession()
    setActiveSessionId(`session-${Date.now()}`)
    setMessages([])
    setActivity([])
    setPhase('')
    setError('')
    setRoute('chat')
    composerRef.current?.focus()
  }
  const openSavedSession = (session: SavedSession) => {
    if (taskId) { setError('Arrêtez la mission en cours avant de changer de session.'); return }
    persistCurrentSession()
    setActiveSessionId(session.id)
    setMessages(session.messages)
    setActivity([])
    setPhase('')
    setError('')
    setRoute('chat')
    setMobileNavOpen(false)
  }

  return (
    <div className="app-shell" onKeyDown={(event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        resetChat()
      }
    }}>
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar--open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><span>m</span><i /></div>
          <div className="brand-lockup"><strong>ultra muse</strong><span>WORKSPACE AGENT</span></div>
          <button className="icon-button sidebar-close" aria-label="Fermer le menu" onClick={() => setMobileNavOpen(false)}><X size={17} /></button>
        </div>
        <button className="new-mission" onClick={resetChat} disabled={Boolean(taskId)}><Plus size={16} strokeWidth={2.5} /><span>Nouvelle mission</span><kbd>⌘ K</kbd></button>
        <div className="side-section-label">ESPACE DE TRAVAIL <button className="quiet-icon" aria-label="Changer de workspace" onClick={() => void chooseWorkspace()}><MoreHorizontal size={17} /></button></div>
        <button className="workspace-row" onClick={() => void chooseWorkspace()}>
          <span className="workspace-icon"><Folder size={16} /></span>
          <span className="workspace-copy"><strong>{workspaceName}</strong><small>{settings.workspacePath ? 'Dossier actif' : 'Choisir un dossier'}</small></span>
          <ChevronDown size={14} className="muted-icon" />
        </button>
        <div className="nav-list">
          <button className={`nav-item ${route === 'chat' ? 'nav-item--active' : ''}`} onClick={() => { setRoute('chat'); setMobileNavOpen(false) }}><MessageSquare size={17} /><span>Conversation</span><span className="nav-count">{String(sessions.length).padStart(2, '0')}</span></button>
          <button className={`nav-item ${route === 'skills' ? 'nav-item--active' : ''}`} onClick={() => { setRoute('skills'); setMobileNavOpen(false) }}><Layers3 size={17} /><span>Compétences</span><span className="nav-count">{skills.length.toString().padStart(2, '0')}</span></button>
          <button className={`nav-item ${route === 'servers' ? 'nav-item--active' : ''}`} onClick={() => { setRoute('servers'); setMobileNavOpen(false) }}><Server size={17} /><span>Serveurs & MCP</span><span className={`status-mini ${mcpStatuses.some((item) => item.connected) || managedServers.length ? 'status-mini--on' : ''}`} /></button>
        </div>
        {sessions.length > 0 && <div className="session-list"><div className="side-section-label session-label">RÉCENTES <span>{String(sessions.length).padStart(2, '0')}</span></div>{sessions.slice(0, 5).map((session) => <button key={session.id} className={`session-row ${activeSessionId === session.id ? 'session-row--active' : ''}`} onClick={() => openSavedSession(session)} disabled={Boolean(taskId)}><MessageSquare size={13} /><span>{session.title}</span></button>)}</div>}
        <div className="sidebar-grow" />
        <div className="sidebar-local-card">
          <div className="local-card-top"><span className={`local-orb ${providerCheck.connected ? 'local-orb--on' : ''}`}><Cpu size={15} /></span><span><strong>{providerCheck.connected ? 'Moteur prêt' : 'Local · sans clé'}</strong><small>{providerLabels[settings.provider]}</small></span><span className={`connection-dot ${providerCheck.connected ? 'connection-dot--on' : ''}`} /></div>
          <button onClick={() => { setRoute('settings'); setMobileNavOpen(false) }}>Configurer le moteur <ArrowUp size={13} /></button>
        </div>
        <div className="sidebar-bottom">
          <button className={`nav-item ${route === 'settings' ? 'nav-item--active' : ''}`} onClick={() => { setRoute('settings'); setMobileNavOpen(false) }}><Settings2 size={17} /><span>Réglages</span></button>
          <div className="profile-row"><div className="profile-avatar">UM</div><div className="profile-copy"><strong>Stockage local</strong><small>Sessions gardées sur cet appareil</small></div><button className="quiet-icon" title="Informations"><CircleHelp size={16} /></button></div>
        </div>
      </aside>
      {mobileNavOpen && <button className="mobile-backdrop" aria-label="Fermer le menu" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-column">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Ouvrir le menu" onClick={() => setMobileNavOpen(true)}><Command size={17} /></button>
          <div className="topbar-context"><span className="crumb-muted">MUSE</span><span className="crumb-divider">/</span><span>{routeTitle(route)}</span></div>
          <div className="topbar-actions">
            <div className={`runtime-pill ${providerCheck.connected ? 'runtime-pill--ready' : ''}`}><span className="connection-dot" /><span>{providerCheck.connected ? 'Moteur en ligne' : 'Moteur hors ligne'}</span></div>
            <button className="icon-button inspector-toggle" title={showInspector ? 'Masquer le panneau' : 'Afficher le panneau'} onClick={() => setShowInspector((value) => !value)}>{showInspector ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button>
          </div>
        </header>

        {route === 'chat' && (
          <div className="chat-layout">
            <div className={`conversation ${messages.length ? 'conversation--active' : ''}`}>
              {messages.length === 0 ? (
                <section className="welcome-screen">
                  <div className="welcome-eyebrow"><span className="eyebrow-line" /> ATELIER D’EXÉCUTION <span className="eyebrow-line" /></div>
                  <div className="hero-glyph"><div className="hero-glyph-grid"><span /><span /><span /><span /></div><Sparkles size={17} /></div>
                  <h1>On construit<br /><em>quelque chose</em> de solide.</h1>
                  <p className="welcome-copy">Un workspace. Des outils concrets. Un agent qui travaille<br className="desktop-break" /> avec vous — pas à votre place.</p>
                  {!settings.workspacePath && <button className="select-workspace-button" onClick={() => void chooseWorkspace()}><FolderOpen size={15} /> Choisir un workspace <ArrowUp size={13} /></button>}
                  <div className="quick-grid">
                    <button className="quick-card" onClick={() => setPrompt('Analyse ce projet, résume son architecture et propose les améliorations prioritaires.')}><span className="quick-icon quick-icon--mint"><Compass size={17} /></span><span><strong>Explorer un projet</strong><small>Comprendre la structure et les choix</small></span><ArrowUp size={14} /></button>
                    <button className="quick-card" onClick={() => setPrompt('Aide-moi à concevoir et réaliser une fonctionnalité. Commence par clarifier les inconnues, puis implémente et vérifie.')}><span className="quick-icon quick-icon--blue"><Code2 size={17} /></span><span><strong>Créer une fonctionnalité</strong><small>Du plan jusqu’à la vérification</small></span><ArrowUp size={14} /></button>
                    <button className="quick-card" onClick={() => setPrompt('Relis ce projet à la recherche de bugs, risques de sécurité et cas limites. Classe les constats par priorité.')}><span className="quick-icon quick-icon--orange"><ShieldCheck size={17} /></span><span><strong>Revoir le code</strong><small>Risques, qualité et tests manquants</small></span><ArrowUp size={14} /></button>
                    <button className="quick-card" onClick={() => { setMode('ultra'); setPrompt('Planifie puis réalise cette tâche dans le workspace : ') }}><span className="quick-icon quick-icon--violet"><Zap size={17} /></span><span><strong>Lancer en mode Ultra</strong><small>Architecte · constructeur · relecture</small></span><ArrowUp size={14} /></button>
                  </div>
                  <div className="welcome-foot"><span><LockKeyhole size={13} /> Exécution locale, permissions visibles</span><span className="welcome-sep" /> <span>Pas de clé API requise avec un modèle local</span></div>
                </section>
              ) : (
                <div className="message-list">
                  <div className="conversation-heading"><div><span className="overline">SESSION ACTIVE</span><h2>{messages.find((message) => message.role === 'user')?.content.slice(0, 58) || 'Nouvelle mission'}{(messages.find((message) => message.role === 'user')?.content.length ?? 0) > 58 ? '…' : ''}</h2></div><button className="quiet-icon" title="Nouvelle session" onClick={resetChat} disabled={Boolean(taskId)}><Plus size={17} /></button></div>
                  {messages.map((message) => <MessageBubble key={message.id} message={message} />)}
                  {taskId && <div className="agent-working"><span className="working-mark"><AudioLines size={15} /></span><span>{phase || 'L’agent travaille…'}</span><LoaderCircle size={14} className="spin" /></div>}
                  {error && <div className="inline-error"><AlertTriangle size={15} /><span>{error}</span><button onClick={() => setError('')}><X size={14} /></button></div>}
                  <div ref={bottomRef} />
                </div>
              )}
              <form className={`composer-wrap ${messages.length ? 'composer-wrap--active' : ''}`} onSubmit={(event) => void submitTask(event)}>
                {error && messages.length === 0 && <div className="composer-error"><AlertTriangle size={14} /> {error} <button type="button" onClick={() => setError('')}><X size={13} /></button></div>}
                <div className="composer">
                  <textarea ref={composerRef} value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={handleKeyDown} rows={3} placeholder={settings.workspacePath ? 'Décris ce que tu veux accomplir…' : 'Choisis un workspace pour commencer'} aria-label="Décrivez votre mission" disabled={!settings.workspacePath || Boolean(taskId)} />
                  <div className="composer-controls">
                    <div className="composer-left">
                      <div className="mode-switch" role="group" aria-label="Mode agent">
                        <button type="button" className={mode === 'standard' ? 'mode-button mode-button--active' : 'mode-button'} onClick={() => setMode('standard')} title="Un agent, boucle d’outils supervisée"><Bot size={14} /> Standard</button>
                        <button type="button" className={mode === 'ultra' ? 'mode-button mode-button--active mode-button--ultra' : 'mode-button'} onClick={() => setMode('ultra')} title="Architecte, constructeur puis relecture"><Sparkles size={13} /> Ultra</button>
                      </div>
                      <span className="composer-divider" />
                      <button type="button" className="composer-model" onClick={() => setRoute('settings')}><span className="model-dot" />{settings.model || 'Choisir un modèle'}<ChevronDown size={13} /></button>
                    </div>
                    <div className="composer-right"><span className="send-shortcut">⌘ ↵</span>{taskId ? <button className="send-button send-button--stop" type="button" onClick={() => void cancelTask()} aria-label="Arrêter la mission"><Square size={14} fill="currentColor" /></button> : <button className="send-button" type="submit" disabled={!prompt.trim() || !settings.workspacePath} aria-label="Envoyer la mission"><Send size={15} /></button>}</div>
                  </div>
                </div>
                <div className="composer-foot"><span><ShieldCheck size={12} /> Les actions sensibles demandent votre accord</span><span>Les modèles locaux n’ont pas de quota API</span></div>
              </form>
            </div>
            {showInspector && <Inspector mode={mode} phase={phase} activity={activity} workspace={settings.workspacePath} provider={settings.provider} providerCheck={providerCheck} managedServers={managedServers} />}
          </div>
        )}

        {route === 'skills' && <SkillsPage skills={filteredSkills} search={skillSearch} setSearch={setSkillSearch} />}
        {route === 'settings' && (
          <SettingsPage
            settings={settings}
            providers={bootstrap?.providers ?? []}
            providerCheck={providerCheck}
            error={error}
            checking={checkingProvider}
            saving={settingsSaving}
            onChooseProvider={(provider) => void selectProvider(provider)}
            onUpdate={(patch) => void updateSetting(patch)}
            onCheck={() => void refreshProvider()}
            onChooseWorkspace={() => void chooseWorkspace()}
          />
        )}
        {route === 'servers' && (
          <ServersPage
            configs={mcpConfigs}
            statuses={mcpStatuses}
            managedServers={managedServers}
            addOpen={mcpDialogOpen}
            setAddOpen={setMcpDialogOpen}
            name={mcpName}
            setName={setMcpName}
            command={mcpCommand}
            setCommand={setMcpCommand}
            args={mcpArgs}
            setArgs={setMcpArgs}
            onAdd={addMcp}
            onConnect={connectMcp}
            onRemove={removeMcp}
            onStop={stopManagedServer}
            onRefresh={async () => { setMcpStatuses(await api.listMcpStatuses()); setManagedServers(await api.listManagedServers()) }}
          />
        )}
      </main>

      {approval && <ApprovalModal approval={approval} onRespond={(approved) => void respondApproval(approved)} />}
      {toast && <div className="toast"><Check size={14} /> {toast}</div>}
      {error && route !== 'chat' && <div className="global-error"><AlertTriangle size={14} /><span>{error}</span><button onClick={() => setError('')} aria-label="Fermer"><X size={13} /></button></div>}
      <div className="statusbar"><span><span className="statusbar-dot" /> SESSION LOCALE</span><span>{workspaceName}</span><span>ULTRA MUSE · 0.1.0</span></div>
    </div>
  )
}

function routeTitle(route: Route): string {
  return { chat: 'Conversation', skills: 'Compétences', servers: 'Serveurs & MCP', settings: 'Réglages' }[route]
}

function MessageBubble({ message }: { message: ChatMessage }): ReactElement {
  if (message.role === 'user') return <div className="message-row message-row--user"><div className="user-bubble">{message.content}</div></div>
  return <div className="message-row message-row--assistant"><div className="assistant-avatar"><span>m</span></div><div className="assistant-content"><div className="assistant-byline"><strong>Ultra Muse</strong><span>AGENT LOCAL</span>{message.pending && <span className="typing-dot" />}</div><div className="assistant-text">{message.content ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} onClick={(event) => { event.preventDefault(); if (href?.startsWith('https://')) void api.openExternal(href).catch(() => undefined) }}>{children}</a> }}>{message.content}</ReactMarkdown> : message.pending ? <span className="thinking-label"><i /><i /><i /> Prépare une réponse…</span> : ''}</div></div></div>
}

function Inspector({ mode, phase, activity, workspace, provider, providerCheck, managedServers }: {
  mode: AgentMode; phase: string; activity: ActivityItem[]; workspace: string | null; provider: AppSettings['provider']; providerCheck: ProviderCheck; managedServers: ManagedServerInfo[];
}): ReactElement {
  const [tab, setTab] = useState<'mission' | 'activity'>('mission')
  return <aside className="inspector">
    <div className="inspector-header"><div className="inspector-tabs"><button className={tab === 'mission' ? 'inspector-tab inspector-tab--active' : 'inspector-tab'} onClick={() => setTab('mission')}>MISSION</button><button className={tab === 'activity' ? 'inspector-tab inspector-tab--active' : 'inspector-tab'} onClick={() => setTab('activity')}>ACTIVITÉ{activity.length > 0 && <span className="tab-count">{activity.length}</span>}</button></div><button className="quiet-icon" aria-label="Plus d’options"><MoreHorizontal size={16} /></button></div>
    {tab === 'mission' ? <div className="inspector-scroll">
      <div className="mission-card"><div className="mission-topline"><span className="mission-icon"><Sparkles size={15} /></span><span className="mission-label">ORCHESTRATION</span><span className="mission-status"><span />{phase ? 'EN COURS' : 'PRÊT'}</span></div><h3>{mode === 'ultra' ? 'Mode Ultra' : 'Agent standard'}</h3><p>{mode === 'ultra' ? 'Trois rôles se relaient pour planifier, construire et relire.' : 'Une boucle d’outils directe, avec approbation à chaque action sensible.'}</p><div className="agent-pipeline"><div className={`pipeline-step ${phase.includes('Architecte') ? 'pipeline-step--current' : 'pipeline-step--done'}`}><span className="pipeline-index">01</span><span><strong>Architecte</strong><small>Plan de mission</small></span><span className="pipeline-state">{mode === 'ultra' ? <CheckCircle2 size={14} /> : <span className="pipeline-idle" />}</span></div><div className={`pipeline-step ${phase.includes('Constructeur') || phase.includes('Agent ·') ? 'pipeline-step--current' : ''}`}><span className="pipeline-index">02</span><span><strong>Constructeur</strong><small>Outils & exécution</small></span><span className="pipeline-state"><span className="pipeline-idle" /></span></div><div className={`pipeline-step ${phase.includes('Relecteur') ? 'pipeline-step--current' : ''}`}><span className="pipeline-index">03</span><span><strong>Relecteur</strong><small>Contrôle de cohérence</small></span><span className="pipeline-state"><span className="pipeline-idle" /></span></div></div></div>
      <div className="inspector-section"><div className="section-heading"><span>CONTEXTE</span><button className="text-button">Gérer</button></div><div className="context-row"><span className="context-icon context-icon--mint"><FolderOpen size={15} /></span><span><strong>Workspace</strong><small>{workspace ?? 'Aucun dossier sélectionné'}</small></span><span className={workspace ? 'context-check context-check--on' : 'context-check'}>{workspace && <Check size={11} />}</span></div><div className="context-row"><span className="context-icon context-icon--blue"><Cpu size={15} /></span><span><strong>{providerLabels[provider]}</strong><small>{providerCheck.connected ? 'Endpoint local actif' : 'En attente de connexion'}</small></span><span className={providerCheck.connected ? 'context-check context-check--on' : 'context-check'}>{providerCheck.connected && <Check size={11} />}</span></div></div>
      <div className="inspector-section"><div className="section-heading"><span>GARDE-FOUS</span><span className="secure-badge"><ShieldCheck size={12} /> ACTIFS</span></div><div className="guardrail"><span className="guardrail-mark"><Check size={12} /></span><span>Outils fichiers limités au workspace</span></div><div className="guardrail"><span className="guardrail-mark"><Check size={12} /></span><span>Écritures & shell à confirmer</span></div><div className="guardrail"><span className="guardrail-mark"><Check size={12} /></span><span>Secrets & .git bloqués côté fichiers</span></div></div>
      <div className="inspector-section"><div className="section-heading"><span>SERVICES ACTIFS</span><span className="section-number">{managedServers.length.toString().padStart(2, '0')}</span></div>{managedServers.length ? managedServers.slice(0, 3).map((server) => <div className="service-row" key={server.id}><span className="service-pulse" /><span><strong>{server.label}</strong><small>PID {server.pid ?? '—'} · workspace</small></span></div>) : <div className="quiet-empty">Aucun serveur en cours.</div>}</div>
      <div className="inspector-note"><Zap size={13} /> Le mode Ultra structure le travail; la qualité dépend toujours du modèle, du prompt et de votre matériel.</div>
    </div> : <div className="activity-feed">{activity.length ? activity.map((item) => <div className="activity-entry" key={item.id}><span className={`activity-state activity-state--${item.state}`}>{item.state === 'running' ? <LoaderCircle size={12} className="spin" /> : item.state === 'error' ? <X size={12} /> : <Check size={12} />}</span><div><strong>{humanToolName(item.label)}</strong><small>{item.detail.slice(0, 120)}</small>{item.output && <details><summary>Voir la sortie</summary><pre>{item.output}</pre></details>}</div></div>) : <div className="activity-empty"><Activity size={17} /><strong>Tout est calme</strong><span>Les actions et sorties apparaîtront ici.</span></div>}</div>}
  </aside>
}

function humanToolName(name: string): string { return name.replaceAll('_', ' ').replace(/^mcp\s+/, 'MCP · ') }

function SkillsPage({ skills, search, setSearch }: { skills: SkillSummary[]; search: string; setSearch: (value: string) => void }): ReactElement {
  return <div className="page-content">
    <div className="page-head"><div><span className="overline">BIBLIOTHÈQUE DE COMPÉTENCES</span><h1>Des savoir-faire<br /><em>à la demande.</em></h1><p>Guides courts, chargés uniquement quand la mission en a besoin. Format Agent Skills, sans exécuter de scripts inconnus.</p></div><div className="page-head-mark"><Layers3 size={28} /><span>{String(skills.length).padStart(2, '0')} INTÉGRÉES</span></div></div>
    <div className="skills-toolbar"><div className="search-field"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une compétence…" /></div><span className="skill-source"><span /> BUNDLED · MIT</span></div>
    <div className="skill-grid">{skills.map((skill, index) => <article className="skill-card" key={skill.name}><div className="skill-card-top"><span className={`skill-symbol skill-symbol--${index % 4}`}><SkillIcon index={index} /></span><span className="skill-license">{skill.license ?? 'SKILL'}</span><button className="quiet-icon" title="Compétence intégrée"><MoreHorizontal size={16} /></button></div><h3>{skill.name.replaceAll('-', ' ')}</h3><p>{skill.description}</p><div className="skill-card-foot"><span><span className="skill-availability" /> Disponible hors ligne</span><span>Progressive load <ArrowDown size={12} /></span></div></article>)}</div>
    <div className="skills-callout"><div className="callout-icon"><AlertTriangle size={16} /></div><div><strong>Compétences externes : prudence.</strong><p>Une compétence peut contenir des instructions ou scripts malveillants. Les imports depuis un dépôt seront isolés derrière un audit et une confirmation.</p></div><a href="https://agentskills.io/specification" onClick={(event) => { event.preventDefault(); void api.openExternal('https://agentskills.io/specification') }}>Lire le format <ArrowUp size={13} /></a></div>
  </div>
}

function SkillIcon({ index }: { index: number }): ReactElement {
  const icons = [<Compass size={18} />, <Code2 size={18} />, <Sparkles size={18} />, <ShieldCheck size={18} />]
  return icons[index % icons.length]
}

function SettingsPage({ settings, providers, providerCheck, error, checking, saving, onChooseProvider, onUpdate, onCheck, onChooseWorkspace }: {
  settings: AppSettings; providers: BootstrapInfo['providers']; providerCheck: ProviderCheck; error: string; checking: boolean; saving: boolean;
  onChooseProvider: (provider: AppSettings['provider']) => void; onUpdate: (patch: Partial<AppSettings>) => void; onCheck: () => void; onChooseWorkspace: () => void;
}): ReactElement {
  const [baseUrlDraft, setBaseUrlDraft] = useState(settings.baseUrl)
  useEffect(() => setBaseUrlDraft(settings.baseUrl), [settings.baseUrl])
  return <div className="page-content page-content--settings">
    <div className="page-head page-head--compact"><div><span className="overline">PRÉFÉRENCES DE SESSION</span><h1>Réglages <em>locaux.</em></h1><p>Le modèle tourne sur votre machine. Aucune clé ni compte requis.</p></div><div className="settings-shield"><ShieldCheck size={22} /><span>LOCAL BY DESIGN</span></div></div>
    <div className="settings-layout">
      <section className="settings-card"><div className="settings-card-title"><div className="settings-card-icon"><Cpu size={17} /></div><div><h2>Moteur de modèle</h2><p>Choisissez un serveur d’inférence local.</p></div><span className="settings-status">{providerCheck.connected ? <><i className="connected-dot" /> CONNECTÉ</> : <><i /> HORS LIGNE</>}</span></div>
        <div className="provider-grid">{providers.map((provider) => <button key={provider.id} className={`provider-option ${settings.provider === provider.id ? 'provider-option--active' : ''}`} onClick={() => onChooseProvider(provider.id)}><span className="provider-option-icon"><ProviderIcon id={provider.id} /></span><span><strong>{provider.label}</strong><small>{provider.description}</small></span><span className="radio-mark">{settings.provider === provider.id && <i />}</span></button>)}</div>
        <label className="field-label">ENDPOINT LOCAL <span>OpenAI-compatible</span><input value={baseUrlDraft} onChange={(event) => setBaseUrlDraft(event.target.value)} onBlur={() => { if (baseUrlDraft !== settings.baseUrl) onUpdate({ baseUrl: baseUrlDraft, model: '' }) }} placeholder="http://127.0.0.1:11434/v1" spellCheck={false} /></label>
        <div className="model-row"><label className="field-label">MODÈLE DISPONIBLE<select value={settings.model} onChange={(event) => onUpdate({ model: event.target.value })}><option value="">{providerCheck.models.length ? 'Sélectionner un modèle…' : 'Tester le moteur pour lister les modèles'}</option>{providerCheck.models.map((model) => <option key={model} value={model}>{model}</option>)}</select></label><button className="outline-button" onClick={onCheck} disabled={checking}>{checking ? <LoaderCircle size={14} className="spin" /> : <Activity size={14} />}{checking ? 'Test…' : 'Tester la connexion'}</button></div>
        {(error || providerCheck.error) && <div className="settings-inline-error"><AlertTriangle size={14} />{error || providerCheck.error}</div>}
        <div className="settings-hint"><KeyRound size={14} /><span><strong>Sans clé avec une API locale.</strong> Ollama confirme que son API sur 127.0.0.1 ne requiert pas d’authentification. Les endpoints cloud sont différents.</span></div>
      </section>
      <section className="settings-card"><div className="settings-card-title"><div className="settings-card-icon settings-card-icon--violet"><FolderOpen size={17} /></div><div><h2>Workspace</h2><p>Le périmètre de fichiers et de commandes de l’agent.</p></div></div><button className="workspace-picker" onClick={onChooseWorkspace}><span className="workspace-picker-icon"><Folder size={18} /></span><span><strong>{relativeWorkspace(settings.workspacePath)}</strong><small>{settings.workspacePath ?? 'Aucun dossier sélectionné'}</small></span><ChevronDown size={15} /></button><div className="security-note"><LockKeyhole size={14} /><span>Les outils fichiers restent dans le dossier choisi et bloquent les secrets. Le shell et MCP restent puissants : vérifiez chaque approbation (aucun sandbox OS n’est activé).</span></div></section>
      <section className="settings-card settings-card--wide"><div className="settings-card-title"><div className="settings-card-icon settings-card-icon--orange"><Gauge size={17} /></div><div><h2>Orchestration Ultra</h2><p>Limites explicites — pas de boucle infinie cachée.</p></div></div><div className="steps-setting"><div><strong>Étapes de travail max.</strong><small>Chaque étape peut inclure une réponse du modèle et des outils.</small></div><div className="stepper"><button onClick={() => onUpdate({ maxAgentSteps: Math.max(4, settings.maxAgentSteps - 1) })} disabled={settings.maxAgentSteps <= 4}>−</button><span>{settings.maxAgentSteps}</span><button onClick={() => onUpdate({ maxAgentSteps: Math.min(20, settings.maxAgentSteps + 1) })} disabled={settings.maxAgentSteps >= 20}>+</button></div></div><div className="ultra-roles"><span><span>01</span> Architecte</span><ArrowUp size={12} className="role-arrow" /><span><span>02</span> Constructeur</span><ArrowUp size={12} className="role-arrow" /><span><span>03</span> Relecteur</span></div><div className="settings-hint settings-hint--neutral"><Sparkles size={14} /><span>Les rôles Ultra partagent actuellement le même modèle local. Un pipeline multi-modèle configurable est prévu dans la feuille de route.</span></div></section>
    </div>
    {saving && <div className="saving-indicator"><LoaderCircle size={13} className="spin" /> Enregistrement…</div>}
  </div>
}

function ProviderIcon({ id }: { id: AppSettings['provider'] }): ReactElement {
  if (id === 'ollama') return <Sparkles size={17} />
  if (id === 'lm-studio') return <AudioLines size={17} />
  if (id === 'llama.cpp') return <Code2 size={17} />
  return <Globe2 size={17} />
}

function ServersPage({ configs, statuses, managedServers, addOpen, setAddOpen, name, setName, command, setCommand, args, setArgs, onAdd, onConnect, onRemove, onStop, onRefresh }: {
  configs: McpServerConfig[]; statuses: McpServerStatus[]; managedServers: ManagedServerInfo[]; addOpen: boolean; setAddOpen: (value: boolean) => void; name: string; setName: (value: string) => void; command: string; setCommand: (value: string) => void; args: string; setArgs: (value: string) => void; onAdd: (event: FormEvent) => void; onConnect: (server: McpServerConfig, connected: boolean) => void; onRemove: (id: string) => void; onStop: (server: ManagedServerInfo) => void; onRefresh: () => void;
}): ReactElement {
  return <div className="page-content page-content--servers">
    <div className="page-head page-head--compact"><div><span className="overline">EXTENSIONS & PROCESSUS</span><h1>Outils <em>connectés.</em></h1><p>Étendez le workspace avec MCP ou surveillez vos serveurs locaux.</p></div><button className="primary-button" onClick={() => setAddOpen(true)}><Plus size={15} /> Ajouter un serveur MCP</button></div>
    <div className="mcp-warning"><span className="warning-icon"><AlertTriangle size={15} /></span><span><strong>Un serveur MCP exécute du code sur votre machine.</strong> N’ajoutez que des commandes de confiance. Ultra Muse demande une confirmation avant le lancement, puis avant chaque appel d’outil.</span><a href="https://modelcontextprotocol.io/docs/learn/architecture" onClick={(event) => { event.preventDefault(); void api.openExternal("https://modelcontextprotocol.io/docs/learn/architecture") }}>Architecture MCP <ArrowUp size={12} /></a></div>
    <section className="server-section"><div className="server-section-head"><div><span className="overline">MODEL CONTEXT PROTOCOL · STDIO</span><h2>Serveurs MCP</h2></div><span className="section-number">{configs.length.toString().padStart(2, '0')} CONFIGURÉS</span></div>
      {configs.length ? <div className="mcp-list">{configs.map((config) => { const status = statuses.find((item) => item.id === config.id); return <article className="mcp-card" key={config.id}><span className={`mcp-status-orb ${status?.connected ? 'mcp-status-orb--on' : ''}`}><Server size={16} /></span><div className="mcp-card-copy"><strong>{config.name}</strong><small><code>{config.command} {config.args.join(' ')}</code></small><span className="mcp-card-meta">{status?.connected ? `${status.toolCount} outils · connecté` : status?.error ?? 'Déconnecté'}</span></div><div className="mcp-card-actions"><button className={status?.connected ? 'outline-button outline-button--danger' : 'outline-button'} onClick={() => void onConnect(config, Boolean(status?.connected))}>{status?.connected ? 'Déconnecter' : 'Connecter'}</button><button className="quiet-icon" title="Supprimer" onClick={() => void onRemove(config.id)}><Trash2 size={15} /></button></div></article> })}</div> : <div className="empty-card"><span className="empty-card-icon"><Server size={18} /></span><strong>Aucun serveur ajouté</strong><p>Ajoutez un serveur MCP local, puis connectez-le quand vous en avez besoin. Son installation et son premier démarrage restent manuels.</p><button className="outline-button" onClick={() => setAddOpen(true)}><Plus size={14} /> Ajouter une commande</button></div>}
    </section>
    <section className="server-section"><div className="server-section-head"><div><span className="overline">PROCESSUS LANCÉS PAR L’AGENT</span><h2>Serveurs locaux</h2></div><button className="text-button" onClick={onRefresh}><Activity size={13} /> Actualiser</button></div>{managedServers.length ? <div className="managed-list">{managedServers.map((server) => <article className="managed-card" key={server.id}><span className="service-pulse" /><div><strong>{server.label}</strong><small><code>{server.command}</code></small><small>PID {server.pid ?? '—'} · {server.cwd}</small>{server.output && <pre>{server.output.slice(-1000)}</pre>}</div><button className="outline-button outline-button--danger" onClick={() => void onStop(server)}><Square size={12} fill="currentColor" /> Arrêter</button></article>)}</div> : <div className="quiet-empty quiet-empty--large">Aucun serveur démarré par l’agent.</div>}</section>
    {addOpen && <div className="modal-backdrop" role="presentation"><form className="mcp-form-modal" onSubmit={onAdd}><div className="modal-top"><span className="approval-symbol approval-symbol--amber"><Server size={18} /></span><button type="button" className="quiet-icon" onClick={() => setAddOpen(false)} aria-label="Fermer"><X size={16} /></button></div><span className="overline">NOUVELLE EXTENSION LOCALE</span><h2>Ajouter un serveur MCP</h2><p>Déclarez une commande. Ultra Muse ne la lancera qu’après votre confirmation explicite.</p><label className="field-label">NOM D’AFFICHAGE<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex. Filesystem" required /></label><label className="field-label">COMMANDE<input value={command} onChange={(event) => setCommand(event.target.value)} placeholder="Ex. npx" required spellCheck={false} /></label><label className="field-label">ARGUMENTS <span>tableau JSON · chemins avec espaces acceptés</span><input value={args} onChange={(event) => setArgs(event.target.value)} placeholder='["-y", "@modelcontextprotocol/server-filesystem", "C:\\Projets\\mon dossier"]' spellCheck={false} /></label><div className="modal-warning"><AlertTriangle size={14} /> Les arguments ne sont pas échappés pour les secrets. N’y mettez pas de clés privées.</div><div className="modal-actions"><button className="outline-button" type="button" onClick={() => setAddOpen(false)}>Annuler</button><button className="primary-button" type="submit"><Plus size={14} /> Enregistrer</button></div></form></div>}
  </div>
}

function ApprovalModal({ approval, onRespond }: { approval: Extract<AgentEvent, { type: 'approval_required' }>; onRespond: (approved: boolean) => void }): ReactElement {
  const dangerous = /commande|processus|serveur|MCP|GitHub|écrire|remplacer/i.test(approval.action)
  return <div className="modal-backdrop approval-backdrop"><div className="approval-modal"><div className="modal-top"><span className={`approval-symbol ${dangerous ? 'approval-symbol--amber' : ''}`}>{dangerous ? <AlertTriangle size={19} /> : <ShieldCheck size={19} />}</span><button className="quiet-icon" aria-label="Refuser" onClick={() => onRespond(false)}><X size={17} /></button></div><span className="overline">AUTORISATION REQUISE</span><h2>{approval.action}</h2><p>Ultra Muse attend votre accord avant de continuer.</p><pre className="approval-detail">{approval.detail}</pre><div className="approval-safety"><LockKeyhole size={14} /><span>Le modèle ne peut pas approuver cette action lui-même. Refuser n’arrête pas la mission.</span></div><div className="modal-actions"><button className="outline-button" onClick={() => onRespond(false)}>Refuser</button><button className="primary-button" onClick={() => onRespond(true)}><Check size={14} /> Autoriser cette fois</button></div></div></div>
}

export default App
