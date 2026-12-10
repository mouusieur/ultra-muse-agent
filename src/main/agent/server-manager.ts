import { randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import type { ManagedServerInfo } from '@shared/types'

function safeEnvironment(): NodeJS.ProcessEnv {
  const allowed = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'TERM']
  const result: NodeJS.ProcessEnv = {}
  for (const key of allowed) {
    const value = process.env[key]
    if (value) result[key] = value
  }
  return result
}

interface ManagedProcess {
  info: ManagedServerInfo
  child: ChildProcess
}

export class ManagedServerManager {
  private processes = new Map<string, ManagedProcess>()

  async start(input: { label: string; command: string; cwd: string }): Promise<ManagedServerInfo> {
    const label = input.label.trim().slice(0, 80) || 'Serveur local'
    const command = input.command.trim().slice(0, 1000)
    if (!command) throw new Error('La commande du serveur est vide.')
    const cwd = path.resolve(input.cwd)
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: safeEnvironment(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const id = randomUUID()
    const info: ManagedServerInfo = { id, label, command, cwd, pid: child.pid ?? null, startedAt: Date.now(), output: '' }
    const processInfo: ManagedProcess = { info, child }
    this.processes.set(id, processInfo)
    const append = (chunk: Buffer): void => {
      info.output = `${info.output}${chunk.toString('utf8')}`.slice(-7000)
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.once('error', (error) => {
      info.output = `${info.output}\n${error.message}`.slice(-7000)
      this.processes.delete(id)
    })
    child.once('exit', (code, signal) => {
      info.output = `${info.output}\n[processus terminé · code ${code ?? signal ?? 'inconnu'}]`.slice(-7000)
      info.pid = null
      this.processes.delete(id)
    })
    await new Promise((resolve) => setTimeout(resolve, 650))
    if (child.exitCode !== null) throw new Error(`Le serveur s’est arrêté immédiatement. ${info.output.slice(-800)}`)
    return { ...info }
  }

  list(): ManagedServerInfo[] {
    return [...this.processes.values()].map(({ info }) => ({ ...info }))
  }

  async stop(id: string): Promise<void> {
    const managed = this.processes.get(id)
    if (!managed) return
    const pid = managed.child.pid
    if (!pid) {
      this.processes.delete(id)
      return
    }
    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        killer.once('error', () => resolve())
        killer.once('exit', () => resolve())
      })
    } else {
      try { process.kill(-pid, 'SIGTERM') } catch { try { managed.child.kill('SIGTERM') } catch { /* already exited */ } }
    }
    this.processes.delete(id)
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.processes.keys()].map((id) => this.stop(id)))
  }
}

export function isWithinWorkspace(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate))
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}
