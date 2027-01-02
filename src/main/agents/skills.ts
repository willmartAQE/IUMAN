import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { join, resolve } from 'path'
import { matchesGlob } from '../steering/manager'
import type { AgentSkill, ExtensionStatus, SkillsConfigFile } from '@shared/agents'

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

function parseSkill(id: string, raw: string): AgentSkill | null {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!match) return null
  const metadata = new Map<string, unknown>()
  for (const line of match[1].split('\n')) {
    const separator = line.indexOf(':')
    if (separator < 1) continue
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    try { metadata.set(key, JSON.parse(value)) } catch { metadata.set(key, value) }
  }
  const name = metadata.get('name')
  const description = metadata.get('description')
  const activation = metadata.get('activation')
  return {
    id,
    name: typeof name === 'string' ? name : id,
    description: typeof description === 'string' ? description : '',
    activation: activation === 'auto' ? 'auto' : 'manual',
    triggers: Array.isArray(metadata.get('triggers')) ? (metadata.get('triggers') as unknown[]).filter((item): item is string => typeof item === 'string') : [],
    fileMatch: Array.isArray(metadata.get('fileMatch')) ? (metadata.get('fileMatch') as unknown[]).filter((item): item is string => typeof item === 'string') : [],
    instructions: match[2].trim()
  }
}

function renderSkill(skill: AgentSkill): string {
  return [
    '---',
    `name: ${JSON.stringify(skill.name)}`,
    `description: ${JSON.stringify(skill.description)}`,
    `activation: ${skill.activation}`,
    `triggers: ${JSON.stringify(skill.triggers)}`,
    `fileMatch: ${JSON.stringify(skill.fileMatch)}`,
    '---',
    '',
    skill.instructions.trim(),
    ''
  ].join('\n')
}

function validateSkill(skill: AgentSkill): AgentSkill {
  if (!ID_PATTERN.test(skill.id)) throw new Error(`Invalid skill id: ${skill.id}`)
  if (!skill.name.trim() || !skill.description.trim() || !skill.instructions.trim()) throw new Error(`Skill ${skill.id} is incomplete`)
  if (skill.instructions.length > 50000) throw new Error(`Skill ${skill.id} is too large`)
  return {
    id: skill.id,
    name: skill.name.trim().slice(0, 120),
    description: skill.description.trim().slice(0, 500),
    activation: skill.activation === 'auto' ? 'auto' : 'manual',
    triggers: skill.triggers.map(item => item.trim().toLowerCase()).filter(Boolean).slice(0, 30),
    fileMatch: skill.fileMatch.map(item => item.trim()).filter(Boolean).slice(0, 30),
    instructions: skill.instructions.trim()
  }
}

interface EffectiveSkill {
  skill: AgentSkill
  source: 'user' | 'workspace'
  hash: string
}

export class SkillManager {
  private workspace: string | null = null
  private readonly userRoot: string
  private effective = new Map<string, EffectiveSkill>()

  constructor(userRoot: string = join(homedir(), '.iuman')) {
    this.userRoot = userRoot
  }

  async setWorkspace(workspace: string | null): Promise<void> {
    this.workspace = workspace ? resolve(workspace) : null
    await this.reload()
  }

  async getWorkspaceConfig(): Promise<SkillsConfigFile> {
    return { skills: this.workspace ? await this.readRoot(this.workspaceRoot()) : [] }
  }

  async saveWorkspaceConfig(config: SkillsConfigFile): Promise<SkillsConfigFile> {
    if (!this.workspace) throw new Error('Open a workspace before saving Skills')
    if (!config || !Array.isArray(config.skills) || config.skills.length > 100) throw new Error('Skills config must contain at most 100 skills')
    const normalized = config.skills.map(validateSkill)
    if (new Set(normalized.map(skill => skill.id)).size !== normalized.length) throw new Error('Skill ids must be unique')
    const root = this.workspaceRoot()
    await fs.mkdir(root, { recursive: true })
    const keep = new Set(normalized.map(skill => skill.id))
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
    await Promise.all(entries.filter(entry => entry.isDirectory() && ID_PATTERN.test(entry.name) && !keep.has(entry.name)).map(entry => fs.rm(join(root, entry.name), { recursive: true, force: true })))
    for (const skill of normalized) {
      const directory = join(root, skill.id)
      await fs.mkdir(directory, { recursive: true })
      const path = join(directory, 'SKILL.md')
      const temporary = `${path}.tmp`
      await fs.writeFile(temporary, renderSkill(skill), 'utf-8')
      await fs.rename(temporary, path)
    }
    await this.reload()
    return this.getWorkspaceConfig()
  }

  async listStatuses(): Promise<ExtensionStatus[]> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    return [...this.effective.values()].map(item => ({
      id: item.skill.id,
      name: item.skill.name,
      description: item.skill.description,
      source: item.source,
      trusted: trust[this.trustKey(item)] === item.hash,
      enabled: true,
      kind: 'skill' as const,
      summary: `${item.skill.activation}${item.skill.triggers.length ? ` · ${item.skill.triggers.join(', ')}` : ''}`
    }))
  }

  async revokeWorkspaceTrust(): Promise<void> {
    if (!this.workspace) return
    const trust = await this.readTrust()
    const prefix = `workspace:${this.workspace}:`
    for (const key of Object.keys(trust)) if (key.startsWith(prefix)) delete trust[key]
    await this.writeTrust(trust)
  }

  async trust(id: string): Promise<void> {
    await this.ensureLoaded()
    const skill = this.effective.get(id)
    if (!skill) throw new Error(`Skill not found: ${id}`)
    const trust = await this.readTrust()
    trust[this.trustKey(skill)] = skill.hash
    await this.writeTrust(trust)
  }

  async buildContext(prompt: string, filePaths: string[]): Promise<{ content: string; activated: string[] }> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    const normalizedPrompt = prompt.toLowerCase()
    const activated: EffectiveSkill[] = []
    for (const item of this.effective.values()) {
      if (trust[this.trustKey(item)] !== item.hash) continue
      const skill = item.skill
      const manual = new RegExp(`@skill:${skill.id}(?:\\b|$)`, 'i').test(prompt)
      const trigger = skill.activation === 'auto' && skill.triggers.some(value => normalizedPrompt.includes(value))
      const fileMatch = skill.activation === 'auto' && filePaths.some(path => skill.fileMatch.some(pattern => matchesGlob(path, pattern)))
      if (manual || trigger || fileMatch) activated.push(item)
    }
    let remaining = 12000
    const sections: string[] = []
    const ids: string[] = []
    for (const item of activated) {
      if (remaining <= 0) break
      const instructions = item.skill.instructions.slice(0, Math.min(6000, remaining))
      sections.push(`### ${item.skill.name} (@skill:${item.skill.id})\n${instructions}`)
      ids.push(item.skill.id)
      remaining -= instructions.length
    }
    return {
      content: sections.length ? `ACTIVE SKILLS:\n${sections.join('\n\n')}` : '',
      activated: ids
    }
  }

  private async reload(): Promise<void> {
    const user = await this.readRoot(this.userRootPath())
    const workspace = this.workspace ? await this.readRoot(this.workspaceRoot()) : []
    this.effective.clear()
    for (const skill of user) this.effective.set(skill.id, this.makeEffective(skill, 'user'))
    for (const skill of workspace) this.effective.set(skill.id, this.makeEffective(skill, 'workspace'))
  }

  private makeEffective(skill: AgentSkill, source: 'user' | 'workspace'): EffectiveSkill {
    return { skill, source, hash: createHash('sha256').update(JSON.stringify({ skill, source })).digest('hex') }
  }

  private async readRoot(root: string): Promise<AgentSkill[]> {
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
    const skills = await Promise.all(entries.filter(entry => entry.isDirectory() && ID_PATTERN.test(entry.name)).map(async entry => {
      const raw = await fs.readFile(join(root, entry.name, 'SKILL.md'), 'utf-8').catch(() => '')
      return parseSkill(entry.name, raw)
    }))
    return skills.filter((skill): skill is AgentSkill => Boolean(skill)).sort((a, b) => a.id.localeCompare(b.id))
  }

  private async ensureLoaded(): Promise<void> {
    if (this.effective.size === 0) await this.reload()
  }

  private async readTrust(): Promise<Record<string, string>> {
    try { return JSON.parse(await fs.readFile(this.trustPath(), 'utf-8')) as Record<string, string> } catch { return {} }
  }

  private async writeTrust(trust: Record<string, string>): Promise<void> {
    await fs.mkdir(this.userRoot, { recursive: true })
    const temporary = `${this.trustPath()}.tmp`
    await fs.writeFile(temporary, JSON.stringify(trust, null, 2), { encoding: 'utf-8', mode: 0o600 })
    await fs.rename(temporary, this.trustPath())
  }

  private trustKey(item: EffectiveSkill): string {
    return item.source === 'workspace' && this.workspace ? `workspace:${this.workspace}:${item.skill.id}` : `user:${item.skill.id}`
  }

  private workspaceRoot(): string {
    if (!this.workspace) throw new Error('No workspace is open')
    return join(this.workspace, '.iuman', 'skills')
  }

  private userRootPath(): string { return join(this.userRoot, 'skills') }
  private trustPath(): string { return join(this.userRoot, 'skills-trust.json') }
}

export const skillManager = new SkillManager()
