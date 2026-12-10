import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTrustedRendererUrl } from './renderer-url'

describe('trusted renderer URL validation', () => {
  it('accepts only the packaged application document', () => {
    const renderer = path.resolve('/app/out/renderer/index.html')
    const trusted = pathToFileURL(renderer).toString()
    const otherLocalFile = pathToFileURL(path.resolve('/tmp/attacker.html')).toString()

    expect(isTrustedRendererUrl(trusted, renderer, undefined, true)).toBe(true)
    expect(isTrustedRendererUrl(otherLocalFile, renderer, undefined, true)).toBe(false)
    expect(isTrustedRendererUrl('https://example.com/', renderer, undefined, true)).toBe(false)
  })

  it('restricts development IPC to the configured dev server origin', () => {
    const renderer = path.resolve('/app/out/renderer/index.html')

    expect(isTrustedRendererUrl('http://localhost:5173/', renderer, 'http://localhost:5173/', false)).toBe(true)
    expect(isTrustedRendererUrl('http://localhost:4173/', renderer, 'http://localhost:5173/', false)).toBe(false)
    expect(isTrustedRendererUrl('file:///tmp/attacker.html', renderer, 'http://localhost:5173/', false)).toBe(false)
  })
})
