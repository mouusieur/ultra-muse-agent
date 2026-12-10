import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { resolveWorkspacePath } from './path-guard'

let tempRoot = ''
afterEach(async () => {
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true })
  tempRoot = ''
})

async function setup(): Promise<{ root: string; outside: string }> {
  tempRoot = await mkdtemp(path.join(tmpdir(), 'ultra-muse-path-'))
  const root = path.join(tempRoot, 'workspace')
  const outside = path.join(tempRoot, 'outside')
  await mkdir(root)
  await mkdir(outside)
  await writeFile(path.join(root, 'readme.md'), 'safe')
  await writeFile(path.join(root, '.env.example'), 'safe example')
  await writeFile(path.join(root, '.env.local'), 'secret')
  await writeFile(path.join(outside, 'private.txt'), 'outside')
  return { root: await realpath(root), outside: await realpath(outside) }
}

describe('workspace path boundary', () => {
  it('allows ordinary files and example env files', async () => {
    const { root } = await setup()
    expect(await resolveWorkspacePath(root, 'readme.md')).toBe(path.join(root, 'readme.md'))
    expect(await resolveWorkspacePath(root, '.env.example')).toBe(path.join(root, '.env.example'))
  })

  it('rejects path traversal, .git, and likely secret files', async () => {
    const { root } = await setup()
    await expect(resolveWorkspacePath(root, '../outside/private.txt')).rejects.toThrow(/workspace/)
    await expect(resolveWorkspacePath(root, '.git/config')).rejects.toThrow(/\.git/)
    await expect(resolveWorkspacePath(root, '.env.local')).rejects.toThrow(/secrets/)
  })

  it('rejects symlinks outside the workspace and all symlink writes', async () => {
    const { root, outside } = await setup()
    await mkdir(path.join(root, 'inside'))
    await writeFile(path.join(root, 'inside', 'safe.txt'), 'safe')
    const linkType = process.platform === 'win32' ? 'junction' : undefined
    await symlink(outside, path.join(root, 'escape'), linkType)
    await symlink(path.join(root, 'inside'), path.join(root, 'internal-link'), linkType)
    await expect(resolveWorkspacePath(root, 'escape/private.txt')).rejects.toThrow(/workspace/)
    await expect(resolveWorkspacePath(root, 'internal-link/safe.txt')).resolves.toBe(path.join(root, 'inside', 'safe.txt'))
    await expect(resolveWorkspacePath(root, 'internal-link/new.txt', { write: true })).rejects.toThrow(/lien symbolique/)
    await expect(resolveWorkspacePath(root, 'new-folder', { write: true })).resolves.toBe(path.join(root, 'new-folder'))
  })
})
