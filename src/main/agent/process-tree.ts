import { spawn, type ChildProcess } from 'node:child_process'

export function terminateProcessTree(child: ChildProcess, force: boolean): void {
  const pid = child.pid
  if (!pid) return
  const signal: NodeJS.Signals = force ? 'SIGKILL' : 'SIGTERM'

  if (process.platform === 'win32') {
    const args = ['/PID', String(pid), '/T']
    if (force) args.push('/F')
    const killer = spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' })
    killer.once('error', () => { try { child.kill(signal) } catch { /* process already exited */ } })
    killer.unref()
    return
  }

  try { process.kill(-pid, signal) }
  catch { try { child.kill(signal) } catch { /* process already exited */ } }
}
