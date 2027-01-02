import { promises as fs } from 'fs'
import { dirname, join, relative, resolve } from 'path'
import { homedir } from 'os'
import { randomUUID } from 'crypto'

export interface CheckpointFile {
  path: string
  existed: boolean
  contentBase64?: string
}

export interface Checkpoint {
  id: string
  workspace: string
  label: string
  createdAt: number
  completedAt?: number
  undoneAt?: number
  files: CheckpointFile[]
}

interface CheckpointIndex {
  version: 1
  checkpoints: Array<{
    id: string
    workspace: string
    label: string
    createdAt: number
    completedAt?: number
    undoneAt?: number
    fileCount: number
  }>
}

const DEFAULT_ROOT = join(homedir(), '.iuman', 'checkpoints')
const MAX_CHECKPOINTS_PER_WORKSPACE = 20

export class CheckpointManager {
  private active = new Map<string, Checkpoint>()
  private readonly root: string
  private readonly indexPath: string
  private indexQueue: Promise<void> = Promise.resolve()
  private lastCreatedAt = 0

  constructor(root: string = DEFAULT_ROOT) {
    this.root = root
    this.indexPath = join(root, 'index.json')
  }

  async begin(workspace: string, label: string): Promise<string> {
    const createdAt = Math.max(Date.now(), this.lastCreatedAt + 1)
    this.lastCreatedAt = createdAt
    const checkpoint: Checkpoint = {
      id: randomUUID(),
      workspace: resolve(workspace),
      label: label.trim().slice(0, 160) || 'IUMAN agent changes',
      createdAt,
      files: []
    }
    this.active.set(checkpoint.id, checkpoint)
    await this.persist(checkpoint)
    return checkpoint.id
  }

  async captureFile(checkpointId: string, path: string): Promise<void> {
    const checkpoint = await this.getCheckpoint(checkpointId)
    if (!checkpoint) throw new Error('Checkpoint not found')
    if (checkpoint.completedAt || checkpoint.undoneAt) throw new Error('Checkpoint is already closed')

    const resolved = this.resolveWorkspacePath(checkpoint.workspace, path)
    const relativePath = relative(checkpoint.workspace, resolved)
    if (!relativePath) throw new Error('A checkpoint target must be a file inside the workspace')
    if (checkpoint.files.some(file => file.path === relativePath)) return

    try {
      const content = await fs.readFile(resolved)
      checkpoint.files.push({
        path: relativePath,
        existed: true,
        contentBase64: content.toString('base64')
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      checkpoint.files.push({ path: relativePath, existed: false })
    }

    this.active.set(checkpoint.id, checkpoint)
    await this.persist(checkpoint)
  }

  async captureFiles(checkpointId: string, paths: string[]): Promise<void> {
    const checkpoint = await this.getCheckpoint(checkpointId)
    if (!checkpoint) throw new Error('Checkpoint not found')
    if (checkpoint.completedAt || checkpoint.undoneAt) throw new Error('Checkpoint is already closed')
    let changed = false
    for (const path of paths) {
      const resolved = this.resolveWorkspacePath(checkpoint.workspace, path)
      const relativePath = relative(checkpoint.workspace, resolved)
      if (!relativePath || checkpoint.files.some(file => file.path === relativePath)) continue
      try {
        const content = await fs.readFile(resolved)
        checkpoint.files.push({ path: relativePath, existed: true, contentBase64: content.toString('base64') })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        checkpoint.files.push({ path: relativePath, existed: false })
      }
      changed = true
    }
    if (changed) {
      this.active.set(checkpoint.id, checkpoint)
      await this.persist(checkpoint)
    }
  }

  async captureAbsentFiles(checkpointId: string, paths: string[]): Promise<void> {
    const checkpoint = await this.getCheckpoint(checkpointId)
    if (!checkpoint) throw new Error('Checkpoint not found')
    if (checkpoint.completedAt || checkpoint.undoneAt) throw new Error('Checkpoint is already closed')
    let changed = false
    for (const path of paths) {
      const resolved = this.resolveWorkspacePath(checkpoint.workspace, path)
      const relativePath = relative(checkpoint.workspace, resolved)
      if (!relativePath || checkpoint.files.some(file => file.path === relativePath)) continue
      checkpoint.files.push({ path: relativePath, existed: false })
      changed = true
    }
    if (changed) {
      this.active.set(checkpoint.id, checkpoint)
      await this.persist(checkpoint)
    }
  }

  async captureAbsentFile(checkpointId: string, path: string): Promise<void> {
    const checkpoint = await this.getCheckpoint(checkpointId)
    if (!checkpoint) throw new Error('Checkpoint not found')
    if (checkpoint.completedAt || checkpoint.undoneAt) throw new Error('Checkpoint is already closed')
    const resolved = this.resolveWorkspacePath(checkpoint.workspace, path)
    const relativePath = relative(checkpoint.workspace, resolved)
    if (!relativePath) throw new Error('A checkpoint target must be a file inside the workspace')
    if (checkpoint.files.some(file => file.path === relativePath)) return
    checkpoint.files.push({ path: relativePath, existed: false })
    this.active.set(checkpoint.id, checkpoint)
    await this.persist(checkpoint)
  }

  async finalize(checkpointId: string): Promise<boolean> {
    const checkpoint = await this.getCheckpoint(checkpointId)
    if (!checkpoint || checkpoint.undoneAt) return false

    checkpoint.files = await this.filterChangedFiles(checkpoint)
    if (checkpoint.files.length === 0) {
      this.active.delete(checkpointId)
      await fs.rm(this.checkpointPath(checkpointId), { force: true })
      await this.removeFromIndex(checkpointId)
      return false
    }

    checkpoint.completedAt = Date.now()
    this.active.delete(checkpointId)
    await this.persist(checkpoint)
    await this.prune(checkpoint.workspace)
    return true
  }

  async rollback(checkpointId: string, workspace: string): Promise<{ success: boolean; checkpoint?: Checkpoint; files: string[]; error?: string }> {
    const checkpoint = await this.getCheckpoint(checkpointId)
    if (!checkpoint) return { success: false, files: [], error: 'Checkpoint data is missing' }
    if (checkpoint.workspace !== resolve(workspace)) {
      return { success: false, files: [], error: 'Checkpoint belongs to a different workspace' }
    }
    if (checkpoint.undoneAt) return { success: false, files: [], error: 'Checkpoint was already restored' }

    const restored: string[] = []
    try {
      // Reverse order is safer when a batch creates nested paths.
      for (const file of [...checkpoint.files].reverse()) {
        const target = this.resolveWorkspacePath(checkpoint.workspace, file.path)
        if (file.existed) {
          const current = await fs.lstat(target).catch(() => null)
          if (current?.isDirectory()) await fs.rm(target, { recursive: true, force: true })
          await fs.mkdir(dirname(target), { recursive: true })
          await fs.writeFile(target, Buffer.from(file.contentBase64 || '', 'base64'))
        } else {
          await fs.rm(target, { force: true })
        }
        restored.push(file.path)
      }

      checkpoint.completedAt ||= Date.now()
      checkpoint.undoneAt = Date.now()
      this.active.delete(checkpointId)
      await this.persist(checkpoint)
      await this.prune(checkpoint.workspace)
      return { success: true, checkpoint, files: restored }
    } catch (error) {
      return { success: false, files: restored, error: (error as Error).message }
    }
  }

  async undoLast(workspace: string): Promise<{ success: boolean; checkpoint?: Checkpoint; files: string[]; error?: string }> {
    const normalizedWorkspace = resolve(workspace)
    const index = await this.loadIndex()
    const entry = index.checkpoints
      .filter(item => item.workspace === normalizedWorkspace && item.completedAt && !item.undoneAt && item.fileCount > 0)
      .sort((a, b) => b.createdAt - a.createdAt)[0]

    if (!entry) return { success: false, files: [], error: 'No checkpoint is available for this workspace' }
    return this.rollback(entry.id, normalizedWorkspace)
  }

  async getLatest(workspace: string): Promise<{ id: string; label: string; createdAt: number; fileCount: number } | null> {
    const normalizedWorkspace = resolve(workspace)
    const index = await this.loadIndex()
    const entry = index.checkpoints
      .filter(item => item.workspace === normalizedWorkspace && item.completedAt && !item.undoneAt && item.fileCount > 0)
      .sort((a, b) => b.createdAt - a.createdAt)[0]
    return entry ? { id: entry.id, label: entry.label, createdAt: entry.createdAt, fileCount: entry.fileCount } : null
  }

  private async filterChangedFiles(checkpoint: Checkpoint): Promise<CheckpointFile[]> {
    const changed: CheckpointFile[] = []
    for (const file of checkpoint.files) {
      const target = this.resolveWorkspacePath(checkpoint.workspace, file.path)
      try {
        const current = await fs.readFile(target)
        if (!file.existed || !current.equals(Buffer.from(file.contentBase64 || '', 'base64'))) changed.push(file)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          if (file.existed) changed.push(file)
        } else if ((error as NodeJS.ErrnoException).code === 'EISDIR') {
          changed.push(file)
        } else {
          throw error
        }
      }
    }
    return changed
  }

  private resolveWorkspacePath(workspace: string, path: string): string {
    const target = resolve(workspace, path)
    const relativePath = relative(workspace, target)
    if (relativePath.startsWith('..') || relativePath.startsWith('/')) {
      throw new Error(`Path is outside the workspace: ${path}`)
    }
    return target
  }

  private async getCheckpoint(id: string): Promise<Checkpoint | null> {
    return this.active.get(id) || await this.loadCheckpoint(id)
  }

  private async loadCheckpoint(id: string): Promise<Checkpoint | null> {
    try {
      return JSON.parse(await fs.readFile(this.checkpointPath(id), 'utf-8')) as Checkpoint
    } catch {
      return null
    }
  }

  private async persist(checkpoint: Checkpoint): Promise<void> {
    await fs.mkdir(this.root, { recursive: true })
    const target = this.checkpointPath(checkpoint.id)
    const temporary = `${target}.tmp`
    await fs.writeFile(temporary, JSON.stringify(checkpoint), 'utf-8')
    await fs.rename(temporary, target)

    await this.updateIndex(index => {
      const indexEntry = {
        id: checkpoint.id,
        workspace: checkpoint.workspace,
        label: checkpoint.label,
        createdAt: checkpoint.createdAt,
        completedAt: checkpoint.completedAt,
        undoneAt: checkpoint.undoneAt,
        fileCount: checkpoint.files.length
      }
      const existing = index.checkpoints.findIndex(item => item.id === checkpoint.id)
      if (existing >= 0) index.checkpoints[existing] = indexEntry
      else index.checkpoints.push(indexEntry)
    })
  }

  private async loadIndex(): Promise<CheckpointIndex> {
    await this.indexQueue
    return this.readIndex()
  }

  private async readIndex(): Promise<CheckpointIndex> {
    try {
      return JSON.parse(await fs.readFile(this.indexPath, 'utf-8')) as CheckpointIndex
    } catch {
      return { version: 1, checkpoints: [] }
    }
  }

  private async saveIndex(index: CheckpointIndex): Promise<void> {
    await fs.mkdir(this.root, { recursive: true })
    const temporary = `${this.indexPath}.${randomUUID()}.tmp`
    await fs.writeFile(temporary, JSON.stringify(index, null, 2), 'utf-8')
    await fs.rename(temporary, this.indexPath)
  }

  private async updateIndex(update: (index: CheckpointIndex) => void): Promise<void> {
    const operation = this.indexQueue.then(async () => {
      const index = await this.readIndex()
      update(index)
      await this.saveIndex(index)
    })
    this.indexQueue = operation.catch(() => {})
    await operation
  }

  private async removeFromIndex(id: string): Promise<void> {
    await this.updateIndex(index => {
      index.checkpoints = index.checkpoints.filter(item => item.id !== id)
    })
  }

  private async prune(workspace: string): Promise<void> {
    let removeIds = new Set<string>()
    await this.updateIndex(index => {
      const entries = index.checkpoints
        .filter(item => item.workspace === workspace && item.completedAt)
        .sort((a, b) => b.createdAt - a.createdAt)
      removeIds = new Set(entries.slice(MAX_CHECKPOINTS_PER_WORKSPACE).map(item => item.id))
      if (removeIds.size > 0) {
        index.checkpoints = index.checkpoints.filter(item => !removeIds.has(item.id))
      }
    })
    await Promise.all([...removeIds].map(id => fs.rm(this.checkpointPath(id), { force: true })))
  }

  private checkpointPath(id: string): string {
    return join(this.root, `${id}.json`)
  }
}

export const checkpointManager = new CheckpointManager()
