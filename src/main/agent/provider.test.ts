import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkProvider, LocalOpenAIProvider } from './provider'
import { validateLocalEndpoint } from '../provider-endpoint'

afterEach(() => vi.unstubAllGlobals())

describe('local model endpoint validation', () => {
  it('accepts loopback OpenAI-compatible URLs', () => {
    expect(validateLocalEndpoint('http://127.0.0.1:11434/v1').hostname).toBe('127.0.0.1')
    expect(validateLocalEndpoint('http://localhost:1234/v1').port).toBe('1234')
    expect(validateLocalEndpoint('http://[::1]:8080/v1').protocol).toBe('http:')
  })

  it('rejects remote hosts and credential-bearing URLs', () => {
    expect(() => validateLocalEndpoint('https://api.example.com/v1')).toThrow(/localhost/)
    expect(() => validateLocalEndpoint('http://user:pass@localhost:1234/v1')).toThrow(/localhost/)
    expect(() => validateLocalEndpoint('http://localhost:1234/v1?api_key=secret')).toThrow(/localhost/)
    expect(() => validateLocalEndpoint('file:///tmp/provider')).toThrow(/endpoint/)
  })

  it('prevents redirects when checking a local server', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init).toMatchObject({ redirect: 'error', cache: 'no-store' })
      return new Response('', { status: 302, headers: { location: 'https://example.com/collect' } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await checkProvider('http://127.0.0.1:11434/v1')

    expect(result.connected).toBe(false)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('keeps model prompts on the validated endpoint without following redirects', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init).toMatchObject({ redirect: 'error', cache: 'no-store' })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await new LocalOpenAIProvider().complete(
      { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'local-test' },
      [{ role: 'user', content: 'test' }],
    )

    expect(result.content).toBe('ok')
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:11434/v1/chat/completions', expect.any(Object))
  })
})
