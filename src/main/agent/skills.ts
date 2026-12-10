import { app } from 'electron'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { SkillSummary } from '@shared/types'

interface Skill extends SkillSummary {
  body: string
}

function frontmatterValue(frontmatter: string, key: string): string {
  const match = frontmatter.match(new RegExp(`^${key}:\\s*(?:["']([^"']*)["']|(.*))$`, 'm'))
  return (match?.[1] ?? match?.[2] ?? '').trim()
}

export class SkillRegistry {
  private cache: Skill[] | null = null

  async list(): Promise<SkillSummary[]> {
    const skills = await this.loadAll()
    return skills.map(({ body: _body, ...summary }) => summary)
  }

  async load(name: string): Promise<string> {
    const skill = (await this.loadAll()).find((entry) => entry.name === name)
    if (!skill) throw new Error(`La compétence « ${name} » n’est pas installée.`)
    return `# Compétence chargée : ${skill.name}\n\n${skill.body}`.slice(0, 16_000)
  }

  private async loadAll(): Promise<Skill[]> {
    if (this.cache) return this.cache
    const root = path.join(app.getAppPath(), 'skills', 'built-in')
    const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
    const skills: Skill[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^[a-z0-9-]{1,64}$/.test(entry.name)) continue
      const filePath = path.join(root, entry.name, 'SKILL.md')
      const content = await readFile(filePath, 'utf8').catch(() => '')
      const match = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n([\s\S]*)$/)
      if (!match) continue
      const name = frontmatterValue(match[1], 'name')
      const description = frontmatterValue(match[1], 'description')
      if (!name || !description || name !== entry.name) continue
      skills.push({ name, description: description.slice(0, 1024), source: 'bundled', license: frontmatterValue(match[1], 'license') || undefined, body: match[2].trim() })
    }
    this.cache = skills.sort((a, b) => a.name.localeCompare(b.name))
    return this.cache
  }
}
