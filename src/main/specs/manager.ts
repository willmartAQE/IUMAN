import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { join, resolve } from 'path'
import type {
  SpecData,
  SpecDocumentType,
  SpecPhase,
  SpecRecoveryState,
  SpecSummary,
  SpecTask,
  SpecTaskStatus,
  SpecValidCheckpoint
} from '@shared/specs'

interface StoredSpec {
  version: 1
  id: string
  name: string
  description: string
  workspace: string
  createdAt: number
  updatedAt: number
  approvals: {
    requirements: boolean
    design: boolean
    tasks: boolean
  }
  tasks: SpecTask[]
  activeTaskId?: string
  last_valid_checkpoint?: SpecValidCheckpoint
  recoveryRequired?: SpecRecoveryState
  journalSequence?: number
  journalHash?: string
}

interface JournalEvent {
  version: 1
  sequence: number
  timestamp: number
  reason: string
  previousHash: string | null
  state: Omit<StoredSpec, 'journalHash'>
  hash: string
}

const SPEC_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'spec'
}

function derivePhase(spec: StoredSpec): SpecPhase {
  if (!spec.approvals.requirements) return 'requirements'
  if (!spec.approvals.design) return 'design'
  if (!spec.approvals.tasks) return 'tasks'
  if (spec.tasks.length > 0 && spec.tasks.every(task => task.status === 'completed')) return 'completed'
  return 'execution'
}

function eventHash(event: Omit<JournalEvent, 'hash'>): string {
  return createHash('sha256').update(JSON.stringify(event)).digest('hex')
}

function isStoredSpec(value: unknown, workspace: string, id: string): value is StoredSpec {
  if (!value || typeof value !== 'object') return false
  const spec = value as Partial<StoredSpec>
  return spec.version === 1
    && spec.id === id
    && spec.workspace === resolve(workspace)
    && typeof spec.name === 'string'
    && typeof spec.description === 'string'
    && typeof spec.createdAt === 'number'
    && typeof spec.updatedAt === 'number'
    && Boolean(spec.approvals)
    && Array.isArray(spec.tasks)
}

export function parseTasksDocument(document: string, existing: SpecTask[] = []): SpecTask[] {
  const previous = new Map(existing.map(task => [task.id, task]))
  const lines = document.replace(/\r\n/g, '\n').split('\n')
  const tasks: SpecTask[] = []
  let current: { id: string; title: string; checked: boolean; description: string[] } | null = null

  const flush = (): void => {
    if (!current) return
    const old = previous.get(current.id)
    tasks.push({
      id: current.id,
      title: current.title,
      description: current.description.join('\n').trim(),
      status: current.checked ? 'completed' : old?.status || 'pending',
      checkpointId: old?.checkpointId,
      checkpointIds: old?.checkpointIds,
      resumeContext: old?.resumeContext,
      validation: old?.validation,
      error: current.checked ? undefined : old?.error,
      updatedAt: old?.updatedAt || Date.now()
    })
    current = null
  }

  for (const line of lines) {
    const match = line.match(/^\s*-\s*\[([ xX])\]\s+([A-Za-z]*\d+(?:\.\d+)*):\s*(.+?)\s*$/)
    if (match) {
      flush()
      current = {
        id: match[2].toUpperCase(),
        title: match[3].trim(),
        checked: match[1].toLowerCase() === 'x',
        description: []
      }
    } else if (current && line.trim()) {
      current.description.push(line.replace(/^\s{2,}/, ''))
    }
  }
  flush()
  return tasks
}

function renderTasksDocument(tasks: SpecTask[]): string {
  return tasks.map(task => {
    const checked = task.status === 'completed' ? 'x' : ' '
    const description = task.description
      ? `\n${task.description.split('\n').map(line => `  ${line}`).join('\n')}`
      : ''
    return `- [${checked}] ${task.id}: ${task.title}${description}`
  }).join('\n\n') + (tasks.length ? '\n' : '')
}

export class SpecManager {
  private reconciledWorkspaces = new Set<string>()

  async list(workspace: string): Promise<SpecSummary[]> {
    await this.reconcileWorkspace(workspace)
    const entries = await this.readSpecDirectories(workspace)
    const specs = await Promise.all(entries.map(id => this.loadStored(workspace, id)))
    return specs
      .filter((spec): spec is StoredSpec => Boolean(spec))
      .map(spec => this.toSummary(spec))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async create(workspace: string, name: string, description: string): Promise<SpecData> {
    await this.reconcileWorkspace(workspace)
    const trimmedName = name.trim()
    const trimmedDescription = description.trim()
    if (!trimmedName) throw new Error('Spec name is required')
    if (!trimmedDescription) throw new Error('Describe what this spec should build')

    let id = slugify(trimmedName)
    if (await this.exists(workspace, id)) id = `${id.slice(0, 50)}-${Date.now().toString(36)}`
    const now = Date.now()
    const stored: StoredSpec = {
      version: 1,
      id,
      name: trimmedName.slice(0, 120),
      description: trimmedDescription.slice(0, 12000),
      workspace: resolve(workspace),
      createdAt: now,
      updatedAt: now,
      approvals: { requirements: false, design: false, tasks: false },
      tasks: [],
      journalSequence: 0
    }

    await fs.mkdir(this.specRoot(workspace, id), { recursive: true })
    await Promise.all([
      this.writeDocument(workspace, id, 'requirements', ''),
      this.writeDocument(workspace, id, 'design', ''),
      this.writeDocument(workspace, id, 'tasks', '')
    ])
    await this.commitStored(workspace, stored, 'spec_created')
    return this.get(workspace, id)
  }

  async get(workspace: string, id: string): Promise<SpecData> {
    await this.reconcileWorkspace(workspace)
    this.validateId(id)
    const stored = await this.loadStored(workspace, id)
    if (!stored) throw new Error(`Spec not found: ${id}`)
    const [requirements, design, tasksDocument] = await Promise.all([
      this.readDocument(workspace, id, 'requirements'),
      this.readDocument(workspace, id, 'design'),
      this.readDocument(workspace, id, 'tasks')
    ])
    return {
      ...this.toSummary(stored),
      workspace: stored.workspace,
      requirements,
      design,
      tasksDocument,
      tasks: stored.tasks,
      approvals: stored.approvals,
      activeTaskId: stored.activeTaskId,
      last_valid_checkpoint: stored.last_valid_checkpoint,
      recoveryRequired: stored.recoveryRequired
    }
  }

  async saveDocument(workspace: string, id: string, type: SpecDocumentType, content: string): Promise<SpecData> {
    const stored = await this.requireStored(workspace, id)
    await this.writeDocument(workspace, id, type, content)
    if (type === 'requirements') {
      stored.approvals.requirements = false
      stored.approvals.design = false
      stored.approvals.tasks = false
    } else if (type === 'design') {
      stored.approvals.design = false
      stored.approvals.tasks = false
    } else {
      stored.approvals.tasks = false
      stored.tasks = parseTasksDocument(content, stored.tasks)
    }
    stored.updatedAt = Date.now()
    await this.commitStored(workspace, stored, `document_saved:${type}`)
    return this.get(workspace, id)
  }

  async approve(workspace: string, id: string, type: SpecDocumentType): Promise<SpecData> {
    const stored = await this.requireStored(workspace, id)
    if (type === 'design' && !stored.approvals.requirements) throw new Error('Approve requirements first')
    if (type === 'tasks' && !stored.approvals.design) throw new Error('Approve the design first')
    const content = await this.readDocument(workspace, id, type)
    if (!content.trim()) throw new Error(`Generate or write ${type} before approving it`)
    if (type === 'tasks') {
      stored.tasks = parseTasksDocument(content, stored.tasks)
      if (stored.tasks.length === 0) throw new Error('The tasks document contains no recognized tasks')
      if (new Set(stored.tasks.map(task => task.id)).size !== stored.tasks.length) {
        throw new Error('Every task identifier must be unique')
      }
    }
    stored.approvals[type] = true
    stored.updatedAt = Date.now()
    await this.commitStored(workspace, stored, `document_approved:${type}`)
    return this.get(workspace, id)
  }

  async setGeneratedDocument(workspace: string, id: string, type: SpecDocumentType, content: string): Promise<SpecData> {
    return this.saveDocument(workspace, id, type, content.trim() + '\n')
  }

  async updateTask(
    workspace: string,
    specId: string,
    taskId: string,
    status: SpecTaskStatus,
    details: { checkpointId?: string; checkpointIds?: string[]; error?: string; resumeContext?: string; validation?: SpecTask['validation'] } = {}
  ): Promise<SpecData> {
    const stored = await this.requireStored(workspace, specId)
    const task = stored.tasks.find(item => item.id === taskId)
    if (!task) throw new Error(`Task not found: ${taskId}`)

    const previousStatus = task.status
    task.status = status
    const newCheckpointIds = [...(details.checkpointIds || []), ...(details.checkpointId ? [details.checkpointId] : [])]
    if (newCheckpointIds.length > 0) {
      task.checkpointIds = [...new Set([...(task.checkpointIds || []), ...newCheckpointIds])]
      task.checkpointId = newCheckpointIds[newCheckpointIds.length - 1]
    }
    if (status === 'pending') {
      task.checkpointId = undefined
      task.checkpointIds = undefined
      task.resumeContext = undefined
      task.validation = undefined
      task.error = undefined
    } else {
      task.resumeContext = details.resumeContext
      if (status === 'in_progress') task.validation = undefined
      else if (details.validation) task.validation = details.validation
      task.error = details.error
    }
    task.updatedAt = Date.now()
    stored.activeTaskId = status === 'in_progress' ? taskId : undefined
    stored.updatedAt = Date.now()

    if (status === 'completed' && task.checkpointId) {
      stored.last_valid_checkpoint = {
        taskId,
        checkpointId: task.checkpointId,
        completedAt: task.updatedAt
      }
      stored.recoveryRequired = undefined
    }

    await this.writeDocument(workspace, specId, 'tasks', renderTasksDocument(stored.tasks))
    await this.commitStored(workspace, stored, `task_transition:${taskId}:${previousStatus}->${status}`)
    return this.get(workspace, specId)
  }

  async resetTaskAfterRollback(workspace: string, specId: string, taskId: string): Promise<SpecData> {
    const stored = await this.requireStored(workspace, specId)
    const task = stored.tasks.find(item => item.id === taskId)
    if (!task) throw new Error(`Task not found: ${taskId}`)
    const previousStatus = task.status
    task.status = 'pending'
    task.checkpointId = undefined
    task.checkpointIds = undefined
    task.resumeContext = undefined
    task.validation = undefined
    task.error = undefined
    task.updatedAt = Date.now()
    stored.activeTaskId = undefined
    stored.last_valid_checkpoint = this.findLastValidCheckpoint(stored.tasks)
    stored.updatedAt = Date.now()
    await this.writeDocument(workspace, specId, 'tasks', renderTasksDocument(stored.tasks))
    await this.commitStored(workspace, stored, `task_transition:${taskId}:${previousStatus}->pending:rollback`)
    return this.get(workspace, specId)
  }

  async appendTaskContext(workspace: string, specId: string, taskId: string, context: string): Promise<SpecData> {
    const stored = await this.requireStored(workspace, specId)
    const task = stored.tasks.find(item => item.id === taskId)
    if (!task) throw new Error(`Task not found: ${taskId}`)
    const addition = context.trim().slice(0, 10000)
    if (!addition) throw new Error('Task context is empty')
    task.description = `${task.description.trim()}\n\n${addition}`.trim()
    task.updatedAt = Date.now()
    stored.updatedAt = Date.now()
    await this.writeDocument(workspace, specId, 'tasks', renderTasksDocument(stored.tasks))
    await this.commitStored(workspace, stored, `task_context_appended:${taskId}`)
    return this.get(workspace, specId)
  }

  async getRecoveryPlan(workspace: string, specId: string): Promise<{ checkpointIds: string[]; taskIds: string[] }> {
    const stored = await this.requireStored(workspace, specId)
    const validIndex = stored.last_valid_checkpoint
      ? stored.tasks.findIndex(task => task.id === stored.last_valid_checkpoint?.taskId)
      : -1
    const affected = stored.tasks.slice(validIndex + 1).filter(task =>
      task.status !== 'completed' || Boolean(task.checkpointIds?.length || task.checkpointId)
    )
    return {
      taskIds: affected.map(task => task.id),
      checkpointIds: affected
        .slice()
        .reverse()
        .flatMap(task => (task.checkpointIds || (task.checkpointId ? [task.checkpointId] : [])).slice().reverse())
    }
  }

  async completeRecovery(workspace: string, specId: string, taskIds: string[], keepCurrent: boolean): Promise<SpecData> {
    const stored = await this.requireStored(workspace, specId)
    if (!keepCurrent) {
      for (const task of stored.tasks) {
        if (!taskIds.includes(task.id)) continue
        task.status = 'pending'
        task.checkpointId = undefined
        task.checkpointIds = undefined
        task.resumeContext = undefined
        task.validation = undefined
        task.error = undefined
        task.updatedAt = Date.now()
      }
      stored.last_valid_checkpoint = this.findLastValidCheckpoint(stored.tasks)
      await this.writeDocument(workspace, specId, 'tasks', renderTasksDocument(stored.tasks))
    }
    stored.activeTaskId = undefined
    stored.recoveryRequired = undefined
    stored.updatedAt = Date.now()
    await this.commitStored(workspace, stored, keepCurrent ? 'recovery_kept_current_state' : 'recovery_restored_checkpoint')
    return this.get(workspace, specId)
  }

  async delete(workspace: string, id: string): Promise<void> {
    this.validateId(id)
    await fs.rm(this.specRoot(workspace, id), { recursive: true, force: true })
  }

  private async reconcileWorkspace(workspace: string): Promise<void> {
    const normalized = resolve(workspace)
    if (this.reconciledWorkspaces.has(normalized)) return
    this.reconciledWorkspaces.add(normalized)
    const ids = await this.readSpecDirectories(normalized)
    for (const id of ids) {
      const loaded = await this.loadStoredWithRecovery(normalized, id)
      if (!loaded) continue
      const { spec, recovered } = loaded
      const interrupted = spec.tasks.find(task => task.status === 'in_progress')
      if (interrupted) {
        interrupted.status = 'paused'
        interrupted.error = 'Execution was interrupted. Resume the task or restore the last valid checkpoint.'
        interrupted.updatedAt = Date.now()
        spec.activeTaskId = undefined
        spec.recoveryRequired = {
          reason: 'interrupted_task',
          detectedAt: Date.now(),
          taskId: interrupted.id,
          message: 'IUMAN detected an interrupted task execution.'
        }
        spec.updatedAt = Date.now()
        await this.writeDocument(normalized, id, 'tasks', renderTasksDocument(spec.tasks))
        await this.commitStored(normalized, spec, `startup_reconcile:${interrupted.id}:in_progress->paused`)
      } else if (recovered) {
        spec.recoveryRequired = {
          reason: 'state_rebuilt',
          detectedAt: Date.now(),
          message: 'state.json was rebuilt from the immutable journal.'
        }
        spec.updatedAt = Date.now()
        await this.commitStored(normalized, spec, 'state_rebuilt_from_journal')
      }
    }
  }

  private toSummary(spec: StoredSpec): SpecSummary {
    return {
      id: spec.id,
      name: spec.name,
      description: spec.description,
      phase: derivePhase(spec),
      createdAt: spec.createdAt,
      updatedAt: spec.updatedAt,
      taskCount: spec.tasks.length,
      completedTaskCount: spec.tasks.filter(task => task.status === 'completed').length
    }
  }

  private findLastValidCheckpoint(tasks: SpecTask[]): SpecValidCheckpoint | undefined {
    const task = tasks
      .filter(item => item.status === 'completed' && item.checkpointId)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]
    return task?.checkpointId
      ? { taskId: task.id, checkpointId: task.checkpointId, completedAt: task.updatedAt }
      : undefined
  }

  private async exists(workspace: string, id: string): Promise<boolean> {
    return Boolean(await this.loadStored(workspace, id))
  }

  private async requireStored(workspace: string, id: string): Promise<StoredSpec> {
    await this.reconcileWorkspace(workspace)
    const stored = await this.loadStored(workspace, id)
    if (!stored) throw new Error(`Spec not found: ${id}`)
    return stored
  }

  private async loadStored(workspace: string, id: string): Promise<StoredSpec | null> {
    return (await this.loadStoredWithRecovery(workspace, id))?.spec || null
  }

  private async loadStoredWithRecovery(workspace: string, id: string): Promise<{ spec: StoredSpec; recovered: boolean } | null> {
    this.validateId(id)
    const statePath = join(this.specRoot(workspace, id), 'state.json')
    let state: StoredSpec | null = null
    try {
      const parsed = JSON.parse(await fs.readFile(statePath, 'utf-8')) as unknown
      if (isStoredSpec(parsed, workspace, id)) state = parsed
    } catch {}

    const journalState = await this.replayJournal(workspace, id)
    if (!state && !journalState) return null
    if (!journalState) return state ? { spec: state, recovered: false } : null
    const stateMatchesJournal = state
      && state.journalSequence === journalState.journalSequence
      && state.journalHash === journalState.journalHash
    if (state && stateMatchesJournal) return { spec: state, recovered: false }

    await this.writeState(workspace, journalState)
    return { spec: journalState, recovered: true }
  }

  private async replayJournal(workspace: string, id: string): Promise<StoredSpec | null> {
    const path = join(this.specRoot(workspace, id), 'state.log')
    const content = await fs.readFile(path, 'utf-8').catch(() => '')
    if (!content.trim()) return null
    let previousHash: string | null = null
    let expectedSequence = 1
    let latest: StoredSpec | null = null

    for (const line of content.split('\n')) {
      if (!line.trim()) continue
      try {
        const event = JSON.parse(line) as JournalEvent
        const body: Omit<JournalEvent, 'hash'> = {
          version: event.version,
          sequence: event.sequence,
          timestamp: event.timestamp,
          reason: event.reason,
          previousHash: event.previousHash,
          state: event.state
        }
        if (event.version !== 1
          || event.sequence !== expectedSequence
          || event.previousHash !== previousHash
          || event.hash !== eventHash(body)
          || !isStoredSpec(event.state, workspace, id)) break
        latest = {
          ...event.state,
          journalSequence: event.sequence,
          journalHash: event.hash
        }
        previousHash = event.hash
        expectedSequence++
      } catch {
        break
      }
    }
    return latest
  }

  private async commitStored(workspace: string, spec: StoredSpec, reason: string): Promise<void> {
    const sequence = (spec.journalSequence || 0) + 1
    const { journalHash: _journalHash, ...state } = {
      ...spec,
      workspace: resolve(workspace),
      journalSequence: sequence
    }
    const body: Omit<JournalEvent, 'hash'> = {
      version: 1,
      sequence,
      timestamp: Date.now(),
      reason,
      previousHash: spec.journalHash || null,
      state
    }
    const hash = eventHash(body)
    const event: JournalEvent = { ...body, hash }
    const root = this.specRoot(workspace, spec.id)
    await fs.mkdir(root, { recursive: true })
    await fs.appendFile(join(root, 'state.log'), `${JSON.stringify(event)}\n`, { encoding: 'utf-8', mode: 0o600 })
    spec.journalSequence = sequence
    spec.journalHash = hash
    await this.writeState(workspace, spec)
  }

  private async writeState(workspace: string, spec: StoredSpec): Promise<void> {
    const path = join(this.specRoot(workspace, spec.id), 'state.json')
    await fs.mkdir(this.specRoot(workspace, spec.id), { recursive: true })
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, JSON.stringify(spec, null, 2), 'utf-8')
    await fs.rename(temporary, path)
  }

  private async readSpecDirectories(workspace: string): Promise<string[]> {
    const entries = await fs.readdir(this.specsRoot(workspace), { withFileTypes: true }).catch(() => [])
    return entries
      .filter(entry => entry.isDirectory() && SPEC_ID_PATTERN.test(entry.name))
      .map(entry => entry.name)
  }

  private async readDocument(workspace: string, id: string, type: SpecDocumentType): Promise<string> {
    return fs.readFile(join(this.specRoot(workspace, id), `${type}.md`), 'utf-8').catch(() => '')
  }

  private async writeDocument(workspace: string, id: string, type: SpecDocumentType, content: string): Promise<void> {
    await fs.mkdir(this.specRoot(workspace, id), { recursive: true })
    const path = join(this.specRoot(workspace, id), `${type}.md`)
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, content, 'utf-8')
    await fs.rename(temporary, path)
  }

  private specsRoot(workspace: string): string {
    return join(resolve(workspace), '.iuman', 'specs')
  }

  private specRoot(workspace: string, id: string): string {
    this.validateId(id)
    return join(this.specsRoot(workspace), id)
  }

  private validateId(id: string): void {
    if (!SPEC_ID_PATTERN.test(id)) throw new Error('Invalid spec identifier')
  }
}

export const specManager = new SpecManager()
