import { promises as fs } from 'fs'
import { basename, join, relative, resolve } from 'path'
import type {
  SteeringContextResult,
  SteeringDocument,
  SteeringInclusion,
  SteeringSummary
} from '@shared/steering'

const STEERING_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/
const MAX_CONTEXT_CHARS = 12000

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'steering'
}

function parseMetadataValue(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value.trim()
  }
}

function parseDocument(id: string, raw: string, updatedAt: number): SteeringDocument {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  const metadata = new Map<string, unknown>()
  let content = raw
  if (match) {
    for (const line of match[1].split('\n')) {
      const separator = line.indexOf(':')
      if (separator <= 0) continue
      metadata.set(line.slice(0, separator).trim(), parseMetadataValue(line.slice(separator + 1).trim()))
    }
    content = match[2]
  }
  const inclusionValue = metadata.get('inclusion')
  const inclusion: SteeringInclusion = inclusionValue === 'fileMatch' || inclusionValue === 'manual'
    ? inclusionValue
    : 'always'
  const patterns = metadata.get('fileMatch')
  return {
    id,
    title: typeof metadata.get('title') === 'string' ? String(metadata.get('title')) : id,
    inclusion,
    fileMatch: Array.isArray(patterns) ? patterns.filter((item): item is string => typeof item === 'string') : [],
    content: content.trim(),
    updatedAt
  }
}

function renderDocument(document: Omit<SteeringDocument, 'updatedAt'>): string {
  return [
    '---',
    `title: ${JSON.stringify(document.title)}`,
    `inclusion: ${document.inclusion}`,
    `fileMatch: ${JSON.stringify(document.fileMatch)}`,
    '---',
    '',
    document.content.trim(),
    ''
  ].join('\n')
}

export function matchesGlob(path: string, pattern: string): boolean {
  const normalizedPath = path.replace(/\\/g, '/').replace(/^\.\//, '')
  const normalizedPattern = pattern.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (!normalizedPattern) return false
  let expression = '^'
  for (let index = 0; index < normalizedPattern.length; index++) {
    const character = normalizedPattern[index]
    if (character === '*') {
      if (normalizedPattern[index + 1] === '*') {
        index++
        if (normalizedPattern[index + 1] === '/') {
          index++
          expression += '(?:.*/)?'
        } else {
          expression += '.*'
        }
      } else {
        expression += '[^/]*'
      }
    } else if (character === '?') {
      expression += '[^/]'
    } else {
      expression += character.replace(/[|\\{}()[\]^$+?.]/g, '\\$&')
    }
  }
  expression += '$'
  const regex = new RegExp(expression)
  return regex.test(normalizedPath) || (!normalizedPattern.includes('/') && regex.test(basename(normalizedPath)))
}

export class SteeringManager {
  async list(workspace: string): Promise<SteeringSummary[]> {
    const documents = await this.loadAll(workspace)
    return documents.map(document => ({
      id: document.id,
      title: document.title,
      inclusion: document.inclusion,
      fileMatch: document.fileMatch,
      updatedAt: document.updatedAt,
      contentPreview: document.content.replace(/\s+/g, ' ').slice(0, 140)
    }))
  }

  async get(workspace: string, id: string): Promise<SteeringDocument> {
    this.validateId(id)
    const path = this.documentPath(workspace, id)
    const [raw, stats] = await Promise.all([fs.readFile(path, 'utf-8'), fs.stat(path)])
    return parseDocument(id, raw, stats.mtimeMs)
  }

  async create(workspace: string, title: string): Promise<SteeringDocument> {
    const trimmed = title.trim()
    if (!trimmed) throw new Error('Steering title is required')
    let id = slugify(trimmed)
    try {
      await fs.access(this.documentPath(workspace, id))
      id = `${id.slice(0, 50)}-${Date.now().toString(36)}`
    } catch {}
    return this.save(workspace, {
      id,
      title: trimmed.slice(0, 120),
      inclusion: 'always',
      fileMatch: [],
      content: `# ${trimmed}\n\nAdd workspace guidance here.`,
      updatedAt: Date.now()
    })
  }

  async save(workspace: string, document: SteeringDocument): Promise<SteeringDocument> {
    this.validateId(document.id)
    if (!document.title.trim()) throw new Error('Steering title is required')
    if (!['always', 'fileMatch', 'manual'].includes(document.inclusion)) throw new Error('Invalid steering inclusion mode')
    if (document.content.length > 100000) throw new Error('Steering content is too large')
    const normalized: Omit<SteeringDocument, 'updatedAt'> = {
      id: document.id,
      title: document.title.trim().slice(0, 120),
      inclusion: document.inclusion,
      fileMatch: document.fileMatch.map(pattern => pattern.trim()).filter(Boolean).slice(0, 30),
      content: document.content.trim()
    }
    await fs.mkdir(this.root(workspace), { recursive: true })
    const path = this.documentPath(workspace, document.id)
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, renderDocument(normalized), 'utf-8')
    await fs.rename(temporary, path)
    return this.get(workspace, document.id)
  }

  async delete(workspace: string, id: string): Promise<void> {
    this.validateId(id)
    await fs.rm(this.documentPath(workspace, id), { force: true })
  }

  async generateDefaults(workspace: string): Promise<SteeringDocument[]> {
    const existing = new Set((await this.list(workspace)).map(document => document.id))
    const generated: SteeringDocument[] = []
    const [readme, packageJson, structure] = await Promise.all([
      fs.readFile(join(resolve(workspace), 'README.md'), 'utf-8').catch(() => ''),
      fs.readFile(join(resolve(workspace), 'package.json'), 'utf-8').catch(() => ''),
      this.describeStructure(workspace)
    ])
    let packageData: { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } = {}
    try { packageData = JSON.parse(packageJson) } catch {}
    const readmeTitle = readme.split('\n').find(line => /^#\s+/.test(line))?.replace(/^#\s+/, '').trim() || 'Describe the product name'
    const readmeSummary = readme
      .split(/\n\s*\n/)
      .map(paragraph => paragraph.replace(/^#+\s.*$/gm, '').replace(/\s+/g, ' ').trim())
      .find(Boolean)
      ?.slice(0, 600) || 'Describe the product, users, and core outcomes.'

    const defaults: Array<Omit<SteeringDocument, 'updatedAt'>> = [
      {
        id: 'product',
        title: 'Product',
        inclusion: 'always',
        fileMatch: [],
        content: [
          '# Product Direction',
          '',
          'Use this document as the source of truth for product intent, users, and UX priorities.',
          '',
          '## Existing product overview',
          '',
          `- README title: ${readmeTitle}`,
          `- README summary: ${readmeSummary}`,
          '',
          '## Working principles',
          '',
          '- Preserve existing user data and workflows.',
          '- Prefer clear, reversible behavior over hidden automation.',
          '- Do not add features outside the requested scope.'
        ].join('\n')
      },
      {
        id: 'tech',
        title: 'Technology',
        inclusion: 'always',
        fileMatch: [],
        content: [
          '# Technology and Commands',
          '',
          `## Runtime dependencies\n\n${Object.keys(packageData.dependencies || {}).map(name => `- ${name}`).join('\n') || '- Document the runtime stack.'}`,
          '',
          `## Development dependencies\n\n${Object.keys(packageData.devDependencies || {}).map(name => `- ${name}`).join('\n') || '- Document development tools.'}`,
          '',
          `## Project commands\n\n${Object.entries(packageData.scripts || {}).map(([name, command]) => `- \`npm run ${name}\`: \`${command}\``).join('\n') || '- Document build and test commands.'}`,
          '',
          '## Constraints',
          '',
          '- Follow the versions and conventions already present in the workspace.',
          '- Validate changes with the narrowest relevant tests before broad builds.'
        ].join('\n')
      },
      {
        id: 'structure',
        title: 'Project Structure',
        inclusion: 'always',
        fileMatch: [],
        content: [
          '# Project Structure',
          '',
          'Place new files according to the existing module boundaries.',
          '',
          '```text',
          structure || '(empty workspace)',
          '```',
          '',
          '## Conventions',
          '',
          '- Keep feature logic close to the owning module.',
          '- Avoid unrelated moves, renames, and refactors.',
          '- Add tests beside the project’s existing test suite.'
        ].join('\n')
      }
    ]

    for (const document of defaults) {
      if (existing.has(document.id)) continue
      generated.push(await this.save(workspace, { ...document, updatedAt: Date.now() }))
    }
    return generated
  }

  async buildContext(workspace: string, filePaths: string[] = [], prompt: string = ''): Promise<SteeringContextResult> {
    const documents = await this.loadAll(workspace)
    const normalizedWorkspace = resolve(workspace)
    const relativePaths = filePaths.map(path => {
      const absolute = resolve(normalizedWorkspace, path)
      const rel = relative(normalizedWorkspace, absolute)
      return rel.startsWith('..') ? path : rel
    })
    const included: Array<{ document: SteeringDocument; reason: string }> = []

    for (const document of documents) {
      if (document.inclusion === 'always') {
        included.push({ document, reason: 'always' })
      } else if (document.inclusion === 'fileMatch') {
        const matchedPath = relativePaths.find(path => document.fileMatch.some(pattern => matchesGlob(path, pattern)))
        if (matchedPath) included.push({ document, reason: `matched ${matchedPath}` })
      } else {
        const reference = new RegExp(`@steering:${document.id}(?:\\b|$)`, 'i')
        if (reference.test(prompt)) included.push({ document, reason: `manual reference @steering:${document.id}` })
      }
    }

    let usedCharacters = 0
    const sections: string[] = []
    const metadata: Array<{ id: string; reason: string }> = []
    for (const item of included) {
      const remaining = MAX_CONTEXT_CHARS - usedCharacters
      if (remaining <= 0) break
      const content = item.document.content.slice(0, Math.min(6000, remaining))
      sections.push(`### ${item.document.title} (@steering:${item.document.id})\n${content}`)
      metadata.push({ id: item.document.id, reason: item.reason })
      usedCharacters += content.length
    }

    return {
      content: sections.length ? `WORKSPACE STEERING:\n${sections.join('\n\n')}` : '',
      included: metadata
    }
  }

  private async loadAll(workspace: string): Promise<SteeringDocument[]> {
    const entries = await fs.readdir(this.root(workspace), { withFileTypes: true }).catch(() => [])
    const documents = await Promise.all(entries
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(async entry => {
        const id = entry.name.slice(0, -3)
        if (!STEERING_ID_PATTERN.test(id)) return null
        return this.get(workspace, id).catch(() => null)
      }))
    return documents
      .filter((document): document is SteeringDocument => Boolean(document))
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  private async describeStructure(workspace: string): Promise<string> {
    const excluded = new Set(['.git', '.iuman', 'node_modules', 'dist', 'out', 'target'])
    const root = resolve(workspace)
    const lines: string[] = []
    const visit = async (directory: string, depth: number): Promise<void> => {
      if (depth > 2 || lines.length >= 120) return
      const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => [])
      entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (lines.length >= 120 || excluded.has(entry.name) || entry.isSymbolicLink()) continue
        const fullPath = join(directory, entry.name)
        const rel = relative(root, fullPath)
        lines.push(`${'  '.repeat(depth)}${entry.isDirectory() ? '├── ' : '├── '}${rel}`)
        if (entry.isDirectory()) await visit(fullPath, depth + 1)
      }
    }
    await visit(root, 0)
    return lines.join('\n')
  }

  private root(workspace: string): string {
    return join(resolve(workspace), '.iuman', 'steering')
  }

  private documentPath(workspace: string, id: string): string {
    this.validateId(id)
    return join(this.root(workspace), `${id}.md`)
  }

  private validateId(id: string): void {
    if (!STEERING_ID_PATTERN.test(id)) throw new Error('Invalid steering identifier')
  }
}

export const steeringManager = new SteeringManager()
