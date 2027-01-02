import { createHash } from 'crypto'
import { promises as fs, watch, type FSWatcher } from 'fs'
import { dirname, extname, join, relative, resolve } from 'path'
import type { IndexStatus, SemanticSearchResponse, SemanticSearchResult } from '@shared/indexing'

interface IndexedChunk {
  id: string
  path: string
  startLine: number
  endLine: number
  content: string
  terms: Record<string, number>
  length: number
}

interface IndexedFile {
  path: string
  mtimeMs: number
  size: number
  chunks: IndexedChunk[]
}

interface PersistedIndex {
  version: 1
  workspace: string
  updatedAt: number
  files: IndexedFile[]
}

const INDEXED_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonc', '.md', '.markdown', '.txt',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php',
  '.html', '.htm', '.css', '.scss', '.sass', '.less', '.sql', '.sh', '.bash', '.zsh', '.ps1', '.yaml',
  '.yml', '.toml', '.ini', '.xml', '.graphql', '.gql', '.vue', '.svelte'
])
const INDEXED_BASENAMES = new Set(['Dockerfile', 'Makefile', 'README', 'LICENSE'])
const EXCLUDED_DIRECTORIES = new Set(['.git', '.iuman', 'node_modules', 'dist', 'out', 'build', 'target', 'coverage', '.next', '.nuxt', '.cache', 'vendor', '__pycache__'])
const EXCLUDED_FILES = new Set(['.env', '.env.local', '.env.production', '.npmrc', '.pypirc'])
const MAX_FILE_BYTES = 1024 * 1024
const MAX_FILES = 10000
const MAX_TOTAL_BYTES = 100 * 1024 * 1024
const CHUNK_LINES = 70
const CHUNK_OVERLAP = 12

const SYNONYMS: Record<string, string[]> = {
  auth: ['authentication', 'authorization', 'login', 'session', 'token'],
  error: ['failure', 'exception', 'invalid', 'problem'],
  config: ['configuration', 'settings', 'preferences'],
  database: ['db', 'storage', 'repository', 'persistence'],
  api: ['endpoint', 'request', 'response', 'route'],
  ui: ['interface', 'component', 'view', 'screen'],
  test: ['spec', 'assert', 'expect', 'fixture'],
  file: ['filesystem', 'path', 'directory'],
  update: ['upgrade', 'version', 'release'],
  model: ['inference', 'llm', 'engine', 'backend']
}

export function tokenizeForIndex(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_./\\-]+/g, ' ')
    .toLowerCase()
    .match(/[a-z0-9]{2,}/g)
    ?.filter(term => term.length <= 64) || []
}

function termFrequencies(terms: string[]): Record<string, number> {
  const frequencies: Record<string, number> = {}
  for (const term of terms) frequencies[term] = (frequencies[term] || 0) + 1
  return frequencies
}

function expandQuery(query: string): string[] {
  const terms = tokenizeForIndex(query)
  const expanded = new Set(terms)
  for (const term of terms) {
    for (const [key, values] of Object.entries(SYNONYMS)) {
      if (term === key || values.includes(term)) {
        expanded.add(key)
        values.forEach(value => expanded.add(value))
      }
    }
  }
  return [...expanded]
}

export class SemanticIndexManager {
  private workspace: string | null = null
  private files = new Map<string, IndexedFile>()
  private watcher: FSWatcher | null = null
  private refreshTimer: NodeJS.Timeout | null = null
  private activeRefresh: Promise<IndexStatus> | null = null
  private listeners = new Set<(status: IndexStatus) => void>()
  private status: IndexStatus = { state: 'idle', workspace: null, files: 0, chunks: 0, indexedCharacters: 0 }

  async setWorkspace(workspace: string | null): Promise<void> {
    this.stopWatcher()
    this.workspace = workspace ? resolve(workspace) : null
    this.files.clear()
    this.status = { state: this.workspace ? 'idle' : 'disabled', workspace: this.workspace, files: 0, chunks: 0, indexedCharacters: 0 }
    if (!this.workspace) return
    await this.load()
    void this.refresh()
    this.startWatcher()
  }

  getStatus(): IndexStatus {
    return { ...this.status }
  }

  onStatus(listener: (status: IndexStatus) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async refresh(force = false): Promise<IndexStatus> {
    if (!this.workspace) return this.status
    if (this.activeRefresh) return this.activeRefresh
    this.activeRefresh = this.performRefresh(force).finally(() => { this.activeRefresh = null })
    return this.activeRefresh
  }

  async search(query: string, limit = 10): Promise<SemanticSearchResponse> {
    if (!this.workspace) return { query, results: [], status: this.getStatus() }
    if (this.status.state === 'idle') await this.refresh()
    const queryTerms = expandQuery(query)
    if (queryTerms.length === 0) return { query, results: [], status: this.getStatus() }
    const chunks = [...this.files.values()].flatMap(file => file.chunks)
    const documentFrequency = new Map<string, number>()
    for (const chunk of chunks) {
      for (const term of new Set(Object.keys(chunk.terms))) documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1)
    }
    const averageLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0) / Math.max(1, chunks.length)
    const normalizedQuery = query.toLowerCase()
    const scored: SemanticSearchResult[] = []
    for (const chunk of chunks) {
      let score = 0
      const matched: string[] = []
      for (const term of queryTerms) {
        const frequency = chunk.terms[term] || 0
        if (!frequency) continue
        const df = documentFrequency.get(term) || 0
        const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5))
        const denominator = frequency + 1.2 * (1 - 0.75 + 0.75 * chunk.length / Math.max(1, averageLength))
        score += idf * (frequency * 2.2 / denominator)
        matched.push(term)
      }
      const pathTerms = tokenizeForIndex(chunk.path)
      score += queryTerms.filter(term => pathTerms.includes(term)).length * 1.5
      if (chunk.content.toLowerCase().includes(normalizedQuery)) score += 4
      if (score <= 0) continue
      scored.push({ path: chunk.path, startLine: chunk.startLine, endLine: chunk.endLine, score, excerpt: chunk.content.slice(0, 4000), matchedTerms: [...new Set(matched)] })
    }
    scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    return { query, results: scored.slice(0, Math.min(30, Math.max(1, limit))), status: this.getStatus() }
  }

  close(): void {
    this.stopWatcher()
  }

  private async performRefresh(force: boolean): Promise<IndexStatus> {
    const startedAt = Date.now()
    this.setStatus({ ...this.status, state: 'indexing', error: undefined })
    try {
      const discovered = await this.scanFiles()
      const discoveredPaths = new Set(discovered.map(file => file.path))
      for (const path of this.files.keys()) if (!discoveredPaths.has(path)) this.files.delete(path)
      for (const item of discovered) {
        const existing = this.files.get(item.path)
        if (!force && existing && existing.mtimeMs === item.mtimeMs && existing.size === item.size) continue
        const content = await fs.readFile(join(this.workspace!, item.path), 'utf-8')
        if (content.includes('\0')) continue
        this.files.set(item.path, { ...item, chunks: this.chunkFile(item.path, content) })
      }
      await this.persist()
      const status = this.calculateStatus('ready', startedAt)
      this.setStatus(status)
      return status
    } catch (error) {
      const status = { ...this.calculateStatus('error', startedAt), error: (error as Error).message }
      this.setStatus(status)
      return status
    }
  }

  private async scanFiles(): Promise<Array<{ path: string; mtimeMs: number; size: number }>> {
    const found: Array<{ path: string; mtimeMs: number; size: number }> = []
    const pending = [this.workspace!]
    let totalBytes = 0
    while (pending.length > 0) {
      const directory = pending.pop()!
      const entries = await fs.readdir(directory, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const fullPath = join(directory, entry.name)
        if (entry.isDirectory()) {
          if (!EXCLUDED_DIRECTORIES.has(entry.name) && !entry.name.startsWith('.')) pending.push(fullPath)
          continue
        }
        if (!entry.isFile() || EXCLUDED_FILES.has(entry.name) || /\.(?:pem|key|p12|pfx|crt|cer)$/i.test(entry.name)) continue
        const extension = extname(entry.name).toLowerCase()
        if (!INDEXED_EXTENSIONS.has(extension) && !INDEXED_BASENAMES.has(entry.name)) continue
        const stats = await fs.stat(fullPath)
        if (stats.size > MAX_FILE_BYTES) continue
        totalBytes += stats.size
        if (found.length >= MAX_FILES || totalBytes > MAX_TOTAL_BYTES) throw new Error('Workspace exceeds the local index safety limit')
        found.push({ path: relative(this.workspace!, fullPath), mtimeMs: stats.mtimeMs, size: stats.size })
      }
    }
    return found
  }

  private chunkFile(path: string, content: string): IndexedChunk[] {
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    const chunks: IndexedChunk[] = []
    for (let start = 0; start < lines.length; start += CHUNK_LINES - CHUNK_OVERLAP) {
      const selected = lines.slice(start, start + CHUNK_LINES)
      if (selected.every(line => !line.trim())) continue
      const chunkContent = selected.join('\n').trim()
      const terms = tokenizeForIndex(`${path}\n${chunkContent}`)
      chunks.push({
        id: createHash('sha1').update(`${path}:${start}:${chunkContent}`).digest('hex'),
        path,
        startLine: start + 1,
        endLine: Math.min(lines.length, start + selected.length),
        content: chunkContent,
        terms: termFrequencies(terms),
        length: terms.length
      })
      if (start + CHUNK_LINES >= lines.length) break
    }
    return chunks
  }

  private async load(): Promise<void> {
    try {
      const parsed = JSON.parse(await fs.readFile(this.indexPath(), 'utf-8')) as PersistedIndex
      if (parsed.version !== 1 || parsed.workspace !== this.workspace || !Array.isArray(parsed.files)) return
      this.files = new Map(parsed.files.map(file => [file.path, file]))
      this.setStatus(this.calculateStatus('ready'))
    } catch {}
  }

  private async persist(): Promise<void> {
    const path = this.indexPath()
    await fs.mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.tmp`
    const data: PersistedIndex = { version: 1, workspace: this.workspace!, updatedAt: Date.now(), files: [...this.files.values()] }
    await fs.writeFile(temporary, JSON.stringify(data), 'utf-8')
    await fs.rename(temporary, path)
  }

  private startWatcher(): void {
    if (!this.workspace || process.platform !== 'darwin') return
    try {
      this.watcher = watch(this.workspace, { recursive: true }, (_event, filename) => {
        if (!filename || filename.includes('.git/') || filename.includes('.iuman/') || filename.includes('node_modules/')) return
        if (this.refreshTimer) clearTimeout(this.refreshTimer)
        this.refreshTimer = setTimeout(() => void this.refresh(), 750)
      })
    } catch {}
  }

  private stopWatcher(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    this.refreshTimer = null
  }

  private calculateStatus(state: IndexStatus['state'], startedAt?: number): IndexStatus {
    const chunks = [...this.files.values()].flatMap(file => file.chunks)
    return {
      state,
      workspace: this.workspace,
      files: this.files.size,
      chunks: chunks.length,
      indexedCharacters: chunks.reduce((sum, chunk) => sum + chunk.content.length, 0),
      updatedAt: Date.now(),
      durationMs: startedAt ? Date.now() - startedAt : this.status.durationMs
    }
  }

  private setStatus(status: IndexStatus): void {
    this.status = status
    this.listeners.forEach(listener => listener(this.getStatus()))
  }

  private indexPath(): string {
    return join(this.workspace!, '.iuman', 'index', 'workspace-index.json')
  }
}

export const semanticIndexManager = new SemanticIndexManager()
