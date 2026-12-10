import { contextBridge, ipcRenderer } from 'electron'
import type { ApprovalReply, AppSettings, AgentEvent, McpServerConfig, McpServerStatus, ManagedServerInfo, ProviderCheck, RunInput, UltraMuseAPI } from '@shared/types'

const api: UltraMuseAPI = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  chooseWorkspace: () => ipcRenderer.invoke('workspace:choose'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  checkProvider: () => ipcRenderer.invoke('provider:check'),
  startTask: (input: RunInput) => ipcRenderer.invoke('agent:start', input),
  cancelTask: (taskId: string) => ipcRenderer.invoke('agent:cancel', taskId),
  respondToApproval: (reply: ApprovalReply) => ipcRenderer.invoke('approval:respond', reply),
  onAgentEvent: (listener: (event: AgentEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AgentEvent): void => listener(payload)
    ipcRenderer.on('agent:event', handler)
    return () => ipcRenderer.removeListener('agent:event', handler)
  },
  addMcpServer: (config: Omit<McpServerConfig, 'id'>) => ipcRenderer.invoke('mcp:add', config),
  removeMcpServer: (id: string) => ipcRenderer.invoke('mcp:remove', id),
  connectMcpServer: (id: string) => ipcRenderer.invoke('mcp:connect', id),
  disconnectMcpServer: (id: string) => ipcRenderer.invoke('mcp:disconnect', id),
  listMcpStatuses: () => ipcRenderer.invoke('mcp:statuses'),
  listManagedServers: () => ipcRenderer.invoke('servers:list'),
  stopManagedServer: (id: string) => ipcRenderer.invoke('servers:stop', id),
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
}

contextBridge.exposeInMainWorld('ultraMuse', api)
