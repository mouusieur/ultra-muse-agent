import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

const BLOCKED_DIRS = new Set(['.git'])
const SENSITIVE_NAME = /^(\.env$|\.env\.(?!example(?:$|\.))[^/]+|\.npmrc$|\.pypirc$|\.netrc$|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$|credentials(\.json)?$|secrets?\.json$|.+\.(?:pem|p12|pfx|key)$)/i

function withinRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function assertAllowedPath(root: string, target: string): void {
  if (!withinRoot(root, target)) throw new Error('Chemin refusé : l’agent reste dans le workspace sélectionné.')
  const relative = path.relative(root, target)
  const segments = relative.split(path.sep).filter(Boolean)
  if (segments.some((segment) => BLOCKED_DIRS.has(process.platform === 'win32' ? segment.toLowerCase() : segment))) throw new Error('L’accès au dossier .git est bloqué pour protéger l’historique du projet.')
}

function assertNotSensitive(target: string): void {
  if (SENSITIVE_NAME.test(path.basename(target))) {
    throw new Error('Accès bloqué à un fichier qui peut contenir des secrets. Utilisez un fichier exemple comme .env.example.')
  }
}

export async function resolveWorkspacePath(workspacePath: string, requestedPath: string, options: { write?: boolean; allowRoot?: boolean } = {}): Promise<string> {
  if (typeof requestedPath !== 'string' || requestedPath.includes('\0')) throw new Error('Chemin invalide.')
  const root = await realpath(workspacePath)
  const candidate = path.resolve(root, requestedPath || '.')
  assertAllowedPath(root, candidate)
  if (!options.allowRoot && candidate === root) throw new Error('Indiquez un fichier ou un sous-dossier du workspace.')
  assertNotSensitive(candidate)

  if (!options.write) {
    const actual = await realpath(candidate)
    assertAllowedPath(root, actual)
    return actual
  }

  let existing = candidate
  while (true) {
    try {
      const stats = await lstat(existing)
      if (stats.isSymbolicLink()) {
        const actual = await realpath(existing)
        assertAllowedPath(root, actual)
        throw new Error('Les écritures via un lien symbolique sont refusées; choisissez un chemin régulier du workspace.')
      }
      const actualPath = await realpath(existing)
      assertAllowedPath(root, actualPath)
      return candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const parent = path.dirname(existing)
      if (parent === existing) throw new Error('Impossible de valider le chemin cible.')
      existing = parent
    }
  }
}

export function isSensitiveFileName(name: string): boolean {
  return SENSITIVE_NAME.test(name)
}
