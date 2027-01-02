import { createHash } from 'crypto'
import { spawn } from 'child_process'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { dirname, join, resolve } from 'path'
import { matchesGlob } from '../steering/manager'
import type {
  HookConfig,
  HookEvent,
  HookStatus,
  HooksConfigFile,
  HooksConfigurationResult
} from '@shared/hooks'

interface EffectiveHook {
  hook: HookConfig
  source: 'user' | 'workspace'
  hash: string
}

interface HookRunRecord {
  timestamp: number
  hookId: string
  event: HookEvent
  success: boolean
  blocked: boolean
  durationMs: number
  message?: string
  outputPreview?: string
}

export interface HookEventResult {
  allowed: boolean
  context: string[]
  blockedBy?: string
  reason?: string
}

const EMPTY_CONFIG: HooksConfigFile = { hooks: [] }
const HOOK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const HOOK_EVENTS = new Set<HookEvent>([
  'workspaceOpen',
  'beforeAgentTask',
  'afterAgentTask',
  'beforeTool',
  'afterTool',
  'beforeFileWrite',
  'afterFileWrite',
  'specTaskStart',
  'specTaskComplete'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeConfig(value: unknown): HooksConfigFile {
  if (!isRecord(value) || !Array.isArray(value.hooks)) throw new Error('Hooks config must contain a hooks array')
  if (value.hooks.length > 100) throw new Error('Hooks config cannot contain more than 100 hooks')
  const ids = new Set<string>()
  const hooks: HookConfig[] = value.hooks.map((raw, index) => {
    if (!isRecord(raw)) throw new Error(`Invalid hook at index ${index}`)
    const id = typeof raw.id === 'string' ? raw.id : ''
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    const event = raw.event as HookEvent
    const type = raw.type
    if (!HOOK_ID_PATTERN.test(id) || ids.has(id)) throw new Error(`Invalid or duplicate hook id: ${id}`)
    if (!name || !HOOK_EVENTS.has(event)) throw new Error(`Invalid hook metadata: ${id}`)
    ids.add(id)
    const common = {
      id,
      name: name.slice(0, 120),
      event,
      enabled: raw.enabled !== false,
      filePattern: typeof raw.filePattern === 'string' ? raw.filePattern.slice(0, 500) : undefined
    }
    if (type === 'prompt') {
      if (typeof raw.prompt !== 'string' || !raw.prompt.trim()) throw new Error(`Prompt hook ${id} requires prompt text`)
      return { ...common, type: 'prompt', prompt: raw.prompt.slice(0, 20000) }
    }
    if (type !== 'command' || typeof raw.command !== 'string' || !raw.command.trim()) {
      throw new Error(`Command hook ${id} requires a command`)
    }
    return {
      ...common,
      type: 'command',
      command: raw.command.slice(0, 4000),
      timeoutMs: Math.min(60000, Math.max(1000, Number(raw.timeoutMs) || 15000)),
      injectOutput: raw.injectOutput === true
    }
  })
  return { hooks }
}

export class HookManager {
  private workspace: string | null = null
  private readonly userRoot: string
  private effectiveHooks = new Map<string, EffectiveHook>()
  private lastRuns = new Map<string, HookRunRecord>()
  private activeProcesses = new Set<ReturnType<typeof spawn>>()

  constructor(userRoot: string = join(homedir(), '.iuman')) {
    this.userRoot = userRoot
  }

  async setWorkspace(workspace: string | null): Promise<void> {
    this.workspace = workspace ? resolve(workspace) : null
    await this.reloadConfiguration()
    await this.loadLastRuns()
  }

  async getConfiguration(): Promise<HooksConfigurationResult> {
    await this.ensureLoaded()
    return {
      workspaceConfig: this.workspace ? await this.readConfig(this.workspaceConfigPath()) : EMPTY_CONFIG,
      effectiveHooks: await this.listHooks(),
      workspaceConfigPath: this.workspace ? this.workspaceConfigPath() : null,
      userConfigPath: this.userConfigPath()
    }
  }

  async saveWorkspaceConfig(config: unknown): Promise<HooksConfigurationResult> {
    if (!this.workspace) throw new Error('Open a workspace before saving Hooks configuration')
    const normalized = normalizeConfig(config)
    const path = this.workspaceConfigPath()
    await fs.mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, JSON.stringify(normalized, null, 2), 'utf-8')
    await fs.rename(temporary, path)
    await this.reloadConfiguration()
    return this.getConfiguration()
  }

  async listHooks(): Promise<HookStatus[]> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    return [...this.effectiveHooks.values()].map(effective => {
      const hook = effective.hook
      const run = this.lastRuns.get(hook.id)
      return {
        id: hook.id,
        name: hook.name,
        event: hook.event,
        type: hook.type,
        source: effective.source,
        enabled: hook.enabled !== false,
        trusted: trust[this.trustKey(effective)] === effective.hash,
        summary: hook.type === 'command' ? hook.command : hook.prompt.slice(0, 200),
        lastRun: run ? {
          timestamp: run.timestamp,
          success: run.success,
          blocked: run.blocked,
          durationMs: run.durationMs,
          message: run.message
        } : undefined
      }
    })
  }

  async revokeWorkspaceTrust(): Promise<void> {
    if (!this.workspace) return
    const trust = await this.readTrust()
    const prefix = `workspace:${this.workspace}:`
    for (const key of Object.keys(trust)) if (key.startsWith(prefix)) delete trust[key]
    await this.writeTrust(trust)
  }

  async trustHook(id: string): Promise<HookStatus[]> {
    await this.ensureLoaded()
    const effective = this.requireHook(id)
    const trust = await this.readTrust()
    trust[this.trustKey(effective)] = effective.hash
    await this.writeTrust(trust)
    return this.listHooks()
  }

  async closeAll(): Promise<void> {
    for (const child of this.activeProcesses) child.kill('SIGTERM')
    this.activeProcesses.clear()
  }

  async hasTrustedCommandHooks(event: HookEvent, payload: Record<string, unknown> = {}): Promise<boolean> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    return [...this.effectiveHooks.values()].some(effective => {
      const hook = effective.hook
      if (hook.type !== 'command' || hook.enabled === false || hook.event !== event) return false
      if (trust[this.trustKey(effective)] !== effective.hash) return false
      if (!hook.filePattern) return true
      return typeof payload.path === 'string' && matchesGlob(payload.path, hook.filePattern)
    })
  }

  async runEvent(event: HookEvent, payload: Record<string, unknown> = {}): Promise<HookEventResult> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    const context: string[] = []
    for (const effective of this.effectiveHooks.values()) {
      const hook = effective.hook
      if (hook.enabled === false || hook.event !== event) continue
      if (trust[this.trustKey(effective)] !== effective.hash) continue
      if (hook.filePattern) {
        const path = typeof payload.path === 'string' ? payload.path : ''
        if (!path || !matchesGlob(path, hook.filePattern)) continue
      }

      if (hook.type === 'prompt') {
        context.push(this.renderPrompt(hook.prompt, event, payload))
        const record: HookRunRecord = {
          timestamp: Date.now(),
          hookId: hook.id,
          event,
          success: true,
          blocked: false,
          durationMs: 0,
          message: 'Prompt context injected'
        }
        await this.recordRun(record)
        continue
      }

      const run = await this.runCommand(hook, event, payload)
      await this.recordRun(run)
      if (hook.injectOutput && run.outputPreview) context.push(run.outputPreview)
      if (run.blocked) {
        return {
          allowed: false,
          context,
          blockedBy: hook.id,
          reason: run.message || `Hook ${hook.name} blocked the event`
        }
      }
    }
    return { allowed: true, context }
  }

  private async runCommand(hook: Extract<HookConfig, { type: 'command' }>, event: HookEvent, payload: Record<string, unknown>): Promise<HookRunRecord> {
    const startedAt = Date.now()
    const workspace = this.workspace || process.cwd()
    const environment: NodeJS.ProcessEnv = {}
    for (const name of ['PATH', 'HOME', 'USER', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL']) {
      if (process.env[name]) environment[name] = process.env[name]
    }
    environment.IUMAN_HOOK_EVENT = event
    environment.IUMAN_WORKSPACE = this.workspace || ''
    environment.IUMAN_HOOK_ID = hook.id

    return new Promise(resolveRun => {
      const child = spawn('/bin/sh', ['-c', hook.command], {
        cwd: workspace,
        env: environment,
        stdio: ['pipe', 'pipe', 'pipe']
      })
      this.activeProcesses.add(child)
      let stdout = ''
      let stderr = ''
      let timedOut = false
      child.stdout.on('data', chunk => { stdout = `${stdout}${String(chunk)}`.slice(-20000) })
      child.stderr.on('data', chunk => { stderr = `${stderr}${String(chunk)}`.slice(-10000) })
      child.stdin.end(JSON.stringify({ event, workspace: this.workspace, payload }).slice(0, 100000))
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
        setTimeout(() => child.kill('SIGKILL'), 1000).unref()
      }, hook.timeoutMs || 15000)
      child.on('error', error => {
        this.activeProcesses.delete(child)
        clearTimeout(timer)
        resolveRun({
          timestamp: Date.now(), hookId: hook.id, event, success: false, blocked: true,
          durationMs: Date.now() - startedAt, message: error.message
        })
      })
      child.on('close', code => {
        this.activeProcesses.delete(child)
        clearTimeout(timer)
        let decision: { decision?: string; reason?: string; context?: string } | null = null
        try { decision = JSON.parse(stdout.trim()) } catch {}
        const denied = decision?.decision === 'deny'
        const blocked = timedOut || code !== 0 || denied
        const output = decision?.context || stdout.trim()
        resolveRun({
          timestamp: Date.now(),
          hookId: hook.id,
          event,
          success: !blocked,
          blocked,
          durationMs: Date.now() - startedAt,
          message: timedOut
            ? `Hook timed out after ${hook.timeoutMs || 15000} ms`
            : denied ? decision?.reason || 'Hook denied the event'
              : code !== 0 ? stderr.trim() || `Hook exited with code ${code}`
                : undefined,
          outputPreview: output ? output.slice(0, 12000) : undefined
        })
      })
    })
  }

  private renderPrompt(prompt: string, event: HookEvent, payload: Record<string, unknown>): string {
    return prompt
      .replaceAll('${workspaceFolder}', this.workspace || '')
      .replaceAll('${event}', event)
      .replaceAll('${path}', typeof payload.path === 'string' ? payload.path : '')
      .slice(0, 20000)
  }

  private async recordRun(record: HookRunRecord): Promise<void> {
    this.lastRuns.set(record.hookId, record)
    await fs.mkdir(this.userRoot, { recursive: true })
    const path = this.logPath()
    const stats = await fs.stat(path).catch(() => null)
    if (stats && stats.size > 2 * 1024 * 1024) {
      await fs.rename(path, `${path}.1`).catch(() => {})
    }
    await fs.appendFile(path, `${JSON.stringify(record)}\n`, { encoding: 'utf-8', mode: 0o600 })
  }

  private async loadLastRuns(): Promise<void> {
    const content = await fs.readFile(this.logPath(), 'utf-8').catch(() => '')
    this.lastRuns.clear()
    for (const line of content.split('\n').slice(-1000)) {
      if (!line.trim()) continue
      try {
        const record = JSON.parse(line) as HookRunRecord
        if (record.hookId && HOOK_EVENTS.has(record.event)) this.lastRuns.set(record.hookId, record)
      } catch {}
    }
  }

  private async reloadConfiguration(): Promise<void> {
    const user = await this.readConfig(this.userConfigPath())
    const workspace = this.workspace ? await this.readConfig(this.workspaceConfigPath()) : EMPTY_CONFIG
    this.effectiveHooks.clear()
    for (const hook of user.hooks) this.effectiveHooks.set(hook.id, this.makeEffective(hook, 'user'))
    for (const hook of workspace.hooks) this.effectiveHooks.set(hook.id, this.makeEffective(hook, 'workspace'))
  }

  private makeEffective(hook: HookConfig, source: 'user' | 'workspace'): EffectiveHook {
    return {
      hook,
      source,
      hash: createHash('sha256').update(JSON.stringify({ hook, source })).digest('hex')
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (this.effectiveHooks.size === 0) await this.reloadConfiguration()
  }

  private requireHook(id: string): EffectiveHook {
    const hook = this.effectiveHooks.get(id)
    if (!hook) throw new Error(`Hook not found: ${id}`)
    return hook
  }

  private trustKey(effective: EffectiveHook): string {
    return effective.source === 'workspace' && this.workspace
      ? `workspace:${this.workspace}:${effective.hook.id}`
      : `user:${effective.hook.id}`
  }

  private async readConfig(path: string): Promise<HooksConfigFile> {
    try {
      return normalizeConfig(JSON.parse(await fs.readFile(path, 'utf-8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_CONFIG
      throw new Error(`Invalid Hooks config ${path}: ${(error as Error).message}`)
    }
  }

  private async readTrust(): Promise<Record<string, string>> {
    try {
      const value = JSON.parse(await fs.readFile(this.trustPath(), 'utf-8')) as unknown
      return isRecord(value)
        ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
        : {}
    } catch {
      return {}
    }
  }

  private async writeTrust(trust: Record<string, string>): Promise<void> {
    await fs.mkdir(this.userRoot, { recursive: true })
    const path = this.trustPath()
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, JSON.stringify(trust, null, 2), { encoding: 'utf-8', mode: 0o600 })
    await fs.rename(temporary, path)
  }

  private userConfigPath(): string {
    return join(this.userRoot, 'hooks.json')
  }

  private workspaceConfigPath(): string {
    if (!this.workspace) throw new Error('No workspace is open')
    return join(this.workspace, '.iuman', 'hooks.json')
  }

  private trustPath(): string {
    return join(this.userRoot, 'hooks-trust.json')
  }

  private logPath(): string {
    return join(this.userRoot, 'hook-runs.jsonl')
  }
}

export const hookManager = new HookManager()
