import { randomUUID } from 'node:crypto'
import type { AgentEvent } from '@shared/types'

interface PendingApproval {
  taskId: string
  resolve: (approved: boolean) => void
  timer: NodeJS.Timeout
}

export class ApprovalBroker {
  private pending = new Map<string, PendingApproval>()

  request(
    taskId: string,
    action: string,
    detail: string,
    emit: (event: AgentEvent) => void,
    timeoutMs = 5 * 60_000,
  ): Promise<boolean> {
    const requestId = randomUUID()
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.settle(requestId, false), timeoutMs)
      timer.unref?.()
      this.pending.set(requestId, { taskId, resolve, timer })
      emit({ type: 'approval_required', taskId, requestId, action, detail: detail.slice(0, 1600) })
    })
  }

  settle(requestId: string, approved: boolean): void {
    const pending = this.pending.get(requestId)
    if (!pending) return
    clearTimeout(pending.timer)
    this.pending.delete(requestId)
    pending.resolve(approved)
  }

  cancelTask(taskId: string): void {
    for (const [requestId, pending] of this.pending) {
      if (pending.taskId === taskId) this.settle(requestId, false)
    }
  }

  cancelAll(): void {
    for (const requestId of this.pending.keys()) this.settle(requestId, false)
  }
}
