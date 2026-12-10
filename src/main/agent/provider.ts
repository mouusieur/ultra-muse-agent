import type { ProviderCheck } from '@shared/types'
import type { ProviderId } from '@shared/types'
import { validateLocalEndpoint } from '../provider-endpoint'

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_call_id?: string
  tool_calls?: LlmToolCall[]
}

export interface LlmToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface LlmResponse {
  content: string
  toolCalls: LlmToolCall[]
}

interface ProviderOptions {
  baseUrl: string
  model: string
  provider: ProviderId
}

function endpoint(baseUrl: string, suffix: string): string {
  const base = validateLocalEndpoint(baseUrl).toString().replace(/\/+$/, '')
  return `${base}${suffix}`
}

function parseToolCalls(raw: unknown): LlmToolCall[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item, index) => {
    if (!item || typeof item !== 'object') return []
    const value = item as Record<string, unknown>
    const fn = value.function && typeof value.function === 'object' ? value.function as Record<string, unknown> : {}
    if (typeof fn.name !== 'string') return []
    const rawArgs = fn.arguments
    const args = typeof rawArgs === 'string' ? rawArgs : JSON.stringify(rawArgs ?? {})
    return [{ id: typeof value.id === 'string' ? value.id : `tool-${index}`, type: 'function' as const, function: { name: fn.name, arguments: args } }]
  })
}

function parseSseChunk(value: string, calls: Map<number, LlmToolCall>): { text: string; done: boolean } {
  if (value === '[DONE]') return { text: '', done: true }
  const payload = JSON.parse(value) as { choices?: Array<{ delta?: { content?: unknown; tool_calls?: Array<Record<string, unknown>> } }> }
  const delta = payload.choices?.[0]?.delta
  const text = typeof delta?.content === 'string' ? delta.content : ''
  for (const item of delta?.tool_calls ?? []) {
    const index = typeof item.index === 'number' ? item.index : 0
    const current = calls.get(index) ?? {
      id: typeof item.id === 'string' ? item.id : `tool-${index}`,
      type: 'function' as const,
      function: { name: '', arguments: '' },
    }
    if (typeof item.id === 'string') current.id = item.id
    const fn = item.function && typeof item.function === 'object' ? item.function as Record<string, unknown> : {}
    if (typeof fn.name === 'string') current.function.name += fn.name
    if (typeof fn.arguments === 'string') current.function.arguments += fn.arguments
    calls.set(index, current)
  }
  return { text, done: false }
}

export async function checkProvider(baseUrl: string): Promise<ProviderCheck> {
  const url = endpoint(baseUrl, '/models')
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4500), headers: { Accept: 'application/json' }, redirect: 'error', cache: 'no-store' })
    if (!response.ok) throw new Error(`Endpoint HTTP ${response.status}`)
    const json = await response.json() as { data?: Array<{ id?: unknown }> }
    const models = Array.isArray(json.data)
      ? json.data.map((model) => typeof model.id === 'string' ? model.id : '').filter(Boolean).slice(0, 100)
      : []
    return { connected: true, models }
  } catch (error) {
    return {
      connected: false,
      models: [],
      error: error instanceof Error ? error.message : 'Impossible de joindre le moteur local.',
    }
  }
}

export class LocalOpenAIProvider {
  async complete(options: ProviderOptions, messages: LlmMessage[], signal?: AbortSignal): Promise<LlmResponse> {
    return this.request(options, messages, [], signal, undefined)
  }

  async stream(options: ProviderOptions, messages: LlmMessage[], tools: ToolDefinition[], signal: AbortSignal, onDelta: (text: string) => void): Promise<LlmResponse> {
    return this.request(options, messages, tools, signal, onDelta)
  }

  private async request(
    options: ProviderOptions,
    messages: LlmMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
    onDelta?: (text: string) => void,
  ): Promise<LlmResponse> {
    if (!options.model.trim()) throw new Error('Choisissez un modèle local dans les réglages avant de lancer une mission.')
    const url = endpoint(options.baseUrl, '/chat/completions')
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: onDelta ? 'text/event-stream' : 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify({
        model: options.model,
        messages,
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
        stream: Boolean(onDelta),
        temperature: 0.2,
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000),
    })
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new Error(`Le moteur local répond ${response.status}: ${body.slice(0, 400) || response.statusText}`)
    }
    if (!onDelta) {
      const json = await response.json() as { choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown } }> }
      const message = json.choices?.[0]?.message
      return {
        content: typeof message?.content === 'string' ? message.content : '',
        toolCalls: parseToolCalls(message?.tool_calls),
      }
    }

    if (!response.body) throw new Error('Le moteur a renvoyé un flux vide.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let content = ''
    const calls = new Map<number, LlmToolCall>()
    let finished = false

    while (!finished) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '')
        buffer = buffer.slice(newline + 1)
        if (line.startsWith('data:')) {
          const data = line.slice(5).trim()
          if (data) {
            try {
              const parsed = parseSseChunk(data, calls)
              if (parsed.text) {
                content += parsed.text
                onDelta(parsed.text)
              }
              if (parsed.done) finished = true
            } catch {
              // Ignore comment/event lines and malformed keep-alive frames; protocol failures surface as an empty answer.
            }
          }
        }
        newline = buffer.indexOf('\n')
      }
    }
    if (buffer.startsWith('data:')) {
      const data = buffer.slice(5).trim()
      if (data && data !== '[DONE]') {
        try {
          const parsed = parseSseChunk(data, calls)
          if (parsed.text) {
            content += parsed.text
            onDelta(parsed.text)
          }
        } catch {
          // The provider may end with an incomplete heartbeat frame.
        }
      }
    }
    return { content, toolCalls: [...calls.values()].filter((call) => call.function.name) }
  }
}
