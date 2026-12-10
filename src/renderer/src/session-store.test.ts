import { describe, expect, it } from 'vitest'
import { createSavedSession, MAX_SAVED_MESSAGE_CHARS, MAX_SAVED_SESSIONS, MAX_SESSION_MESSAGES, parseSavedSessions, parseStoredMessages } from './session-store'

describe('local session storage', () => {
  it('normalizes and bounds restored sessions, messages, and content', () => {
    const raw = JSON.stringify(Array.from({ length: 12 }, (_, index) => ({
      id: `session-${index}`,
      title: 'T'.repeat(100),
      updatedAt: index,
      messages: Array.from({ length: 20 }, (_, messageIndex) => ({
        id: `message-${messageIndex}`,
        role: messageIndex % 2 ? 'assistant' : 'user',
        content: 'x'.repeat(MAX_SAVED_MESSAGE_CHARS + 10),
        pending: true,
      })),
    })))

    const sessions = parseSavedSessions(raw)

    expect(sessions).toHaveLength(MAX_SAVED_SESSIONS)
    expect(sessions[0].id).toBe('session-11')
    expect(sessions[0].title).toHaveLength(64)
    expect(sessions[0].messages).toHaveLength(MAX_SESSION_MESSAGES)
    expect(sessions[0].messages[0].content).toHaveLength(MAX_SAVED_MESSAGE_CHARS)
    expect(sessions[0].messages.every((message) => !message.pending)).toBe(true)
  })

  it('ignores malformed persisted JSON and unsupported message roles', () => {
    expect(parseSavedSessions('{broken')).toEqual([])
    expect(parseSavedSessions(JSON.stringify({ id: 'not-an-array' }))).toEqual([])
    expect(parseStoredMessages(JSON.stringify([{ role: 'system', content: 'drop' }, null]))).toEqual([])
  })

  it('creates a stable title and clears pending flags before saving', () => {
    const session = createSavedSession('session-test', [
      { id: 'user-1', role: 'user', content: 'Construis une fonctionnalité', pending: false },
      { id: 'assistant-1', role: 'assistant', content: 'En cours…', pending: true },
    ], 1234)

    expect(session).toMatchObject({ id: 'session-test', title: 'Construis une fonctionnalité', updatedAt: 1234 })
    expect(session.messages[1].pending).toBe(false)
  })
})
