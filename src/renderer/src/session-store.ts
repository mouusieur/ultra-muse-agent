export interface StoredChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  pending?: boolean
}

export interface SavedSession {
  id: string
  title: string
  updatedAt: number
  messages: StoredChatMessage[]
}

export const MAX_SAVED_SESSIONS = 8
export const MAX_SESSION_MESSAGES = 16
export const MAX_SAVED_MESSAGE_CHARS = 8_000

function sanitizeMessages(value: unknown[]): StoredChatMessage[] {
  return value.slice(-MAX_SESSION_MESSAGES).flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return []
    const message = raw as Record<string, unknown>
    if ((message.role !== 'user' && message.role !== 'assistant') || typeof message.content !== 'string') return []
    return [{
      id: typeof message.id === 'string' && message.id ? message.id.slice(0, 120) : `restored-${index}`,
      role: message.role,
      content: message.content.slice(0, MAX_SAVED_MESSAGE_CHARS),
      pending: false,
    }]
  })
}

export function parseSavedSessions(serialized: string | null): SavedSession[] {
  if (!serialized) return []
  try {
    const value: unknown = JSON.parse(serialized)
    if (!Array.isArray(value)) return []
    const sessions: SavedSession[] = []
    for (const raw of value) {
      if (!raw || typeof raw !== 'object') continue
      const session = raw as Record<string, unknown>
      if (typeof session.id !== 'string' || !Array.isArray(session.messages)) continue
      const id = session.id.slice(0, 120)
      if (!id || sessions.some((saved) => saved.id === id)) continue
      const messages = sanitizeMessages(session.messages)
      const firstUser = messages.find((message) => message.role === 'user')
      sessions.push({
        id,
        title: typeof session.title === 'string' ? session.title.slice(0, 64) : firstUser?.content.slice(0, 54) || 'Nouvelle mission',
        updatedAt: typeof session.updatedAt === 'number' && Number.isFinite(session.updatedAt) ? session.updatedAt : 0,
        messages,
      })
    }
    return sessions.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_SAVED_SESSIONS)
  } catch {
    return []
  }
}

export function parseStoredMessages(serialized: string | null): StoredChatMessage[] {
  if (!serialized) return []
  try {
    const value: unknown = JSON.parse(serialized)
    return Array.isArray(value) ? sanitizeMessages(value) : []
  } catch {
    return []
  }
}

export function createSavedSession(id: string, messages: StoredChatMessage[], updatedAt = Date.now()): SavedSession {
  const boundedMessages = sanitizeMessages(messages)
  const firstUser = boundedMessages.find((message) => message.role === 'user')
  return {
    id: id.slice(0, 120),
    title: firstUser?.content.slice(0, 54) || 'Nouvelle mission',
    updatedAt,
    messages: boundedMessages,
  }
}
