import { fileURLToPath } from 'node:url'
import path from 'node:path'

export function isTrustedRendererUrl(value: string, rendererFilePath: string, devUrl: string | undefined, packaged: boolean): boolean {
  if (devUrl) {
    try {
      return new URL(value).origin === new URL(devUrl).origin
    } catch {
      return false
    }
  }
  if (!packaged) return false
  try {
    return path.resolve(fileURLToPath(value)) === path.resolve(rendererFilePath)
  } catch {
    return false
  }
}
