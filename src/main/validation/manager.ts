import { createHash } from 'crypto'
import { spawn, type ChildProcess } from 'child_process'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { dirname, join, relative, resolve } from 'path'
import { checkpointManager, type CheckpointManager } from '../checkpoints/manager'
import type { SpecData, SpecTask } from '@shared/specs'
import type {
  TaskValidationResult,
  ValidationCommand,
  ValidationCommandResult,
  ValidationConfig,
  ValidationConfigurationResult
} from '@shared/validation'

const DEFAULT_CONFIG: ValidationConfig = {
  enabled: false,
  runReview: true,
  testCommands: [],
  failTaskOnReviewFindings: true,
  failTaskOnTestFailure: true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeConfig(value: unknown): ValidationConfig {
  if (!isRecord(value)) throw new Error('Validation config must be an object')
  const commands = Array.isArray(value.testCommands) ? value.testCommands : []
  if (commands.length > 20) throw new Error('Validation config cannot contain more than 20 commands')
  return {
    enabled: value.enabled === true,
    runReview: value.runReview !== false,
    failTaskOnReviewFindings: value.failTaskOnReviewFindings !== false,
    failTaskOnTestFailure: value.failTaskOnTestFailure !== false,
    testCommands: commands.map((raw, index) => {
      if (!isRecord(raw) || typeof raw.name !== 'string' || typeof raw.command !== 'string' || !Array.isArray(raw.args)) {
        throw new Error(`Invalid validation command at index ${index}`)
      }
      return {
        name: raw.name.trim().slice(0, 120),
        command: raw.command.trim().slice(0, 1000),
        args: raw.args.filter((arg): arg is string => typeof arg === 'string').slice(0, 50),
        timeoutMs: Math.min(10 * 60 * 1000, Math.max(1000, Number(raw.timeoutMs) || 120000))
      }
    })
  }
}

export function parseReviewVerdict(output: string): 'pass' | 'fail' | null {
  if (/VERDICT:\s*FAIL/i.test(output)) return 'fail'
  if (/VERDICT:\s*PASS/i.test(output)) return 'pass'
  return null
}

export class ValidationManager {
  private workspace: string | null = null
  private readonly userRoot: string
  private readonly checkpoints: CheckpointManager
  private config: ValidationConfig = DEFAULT_CONFIG
  private activeProcess: ChildProcess | null = null
  private activeRunner: { cancel: () => void } | null = null
  private cancelled = false

  constructor(userRoot: string = join(homedir(), '.iuman'), checkpoints: CheckpointManager = checkpointManager) {
    this.userRoot = userRoot
    this.checkpoints = checkpoints
  }

  async setWorkspace(workspace: string | null): Promise<void> {
    this.workspace = workspace ? resolve(workspace) : null
    this.config = this.workspace ? await this.readConfig() : DEFAULT_CONFIG
  }

  async getConfiguration(): Promise<ValidationConfigurationResult> {
    if (this.workspace) this.config = await this.readConfig()
    const trust = await this.readTrust()
    return {
      config: this.config,
      trusted: !this.config.enabled || trust[this.trustKey()] === this.configHash(),
      configPath: this.workspace ? this.configPath() : null,
      trustPath: this.trustPath()
    }
  }

  async saveConfiguration(value: unknown): Promise<ValidationConfigurationResult> {
    if (!this.workspace) throw new Error('Open a workspace before saving automatic validation')
    this.config = normalizeConfig(value)
    const path = this.configPath()
    await fs.mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, JSON.stringify(this.config, null, 2), 'utf-8')
    await fs.rename(temporary, path)
    return this.getConfiguration()
  }

  async trust(): Promise<ValidationConfigurationResult> {
    if (!this.workspace) throw new Error('Open a workspace before trusting automatic validation')
    const trust = await this.readTrust()
    trust[this.trustKey()] = this.configHash()
    await this.writeTrust(trust)
    return this.getConfiguration()
  }

  async discoverCommands(): Promise<ValidationCommand[]> {
    if (!this.workspace) return []
    try {
      const packageJson = JSON.parse(await fs.readFile(join(this.workspace, 'package.json'), 'utf-8')) as { scripts?: Record<string, string> }
      const preferred = ['typecheck', 'test', 'lint']
      return preferred
        .filter(name => typeof packageJson.scripts?.[name] === 'string')
        .map(name => ({ name: `npm run ${name}`, command: 'npm', args: ['run', name], timeoutMs: name === 'test' ? 300000 : 120000 }))
    } catch {
      return []
    }
  }

  async validateTask(spec: SpecData, task: SpecTask): Promise<TaskValidationResult> {
    const startedAt = Date.now()
    this.cancelled = false
    if (!this.config.enabled) return { status: 'skipped', startedAt, completedAt: Date.now(), tests: [], message: 'Automatic validation is disabled' }
    const trust = await this.readTrust()
    if (trust[this.trustKey()] !== this.configHash()) {
      return { status: 'error', startedAt, completedAt: Date.now(), tests: [], message: 'Automatic validation requires approval' }
    }

    const tests: ValidationCommandResult[] = []
    let validationCheckpointId: string | undefined
    let checkpointId: string | null = null
    try {
      if (this.config.testCommands.length > 0 && this.workspace) {
        checkpointId = await this.checkpoints.begin(this.workspace, `Automatic validation: ${task.id} ${task.title}`)
        const before = await this.createWorkspaceSnapshot()
        await this.checkpoints.captureFiles(checkpointId, before.map(file => file.path))
        const beforePaths = new Set(before.map(file => file.path))
        for (const command of this.config.testCommands) {
          if (this.cancelled) break
          tests.push(await this.runCommand(command))
          if (!tests[tests.length - 1].success && this.config.failTaskOnTestFailure) break
        }
        const after = await this.createWorkspaceSnapshot()
        await this.checkpoints.captureAbsentFiles(checkpointId, after.map(file => file.path).filter(path => !beforePaths.has(path)))
        if (await this.checkpoints.finalize(checkpointId)) validationCheckpointId = checkpointId
        checkpointId = null
      }
    } catch (error) {
      if (checkpointId) await this.checkpoints.finalize(checkpointId).catch(() => false)
      return { status: 'error', startedAt, completedAt: Date.now(), tests, checkpointId: validationCheckpointId, message: (error as Error).message }
    }

    if (this.cancelled) return { status: 'error', startedAt, completedAt: Date.now(), tests, checkpointId: validationCheckpointId, message: 'Validation cancelled' }

    let review: TaskValidationResult['review']
    const testsFailed = tests.some(test => !test.success)
    if (this.config.runReview && (!testsFailed || !this.config.failTaskOnTestFailure) && !this.cancelled) {
      review = await this.runReview(spec, task, tests)
    }

    const reviewFailed = review?.verdict === 'fail' && this.config.failTaskOnReviewFindings
    const reviewErrored = review?.verdict === 'error'
    const failed = (testsFailed && this.config.failTaskOnTestFailure) || reviewFailed
    return {
      status: this.cancelled || reviewErrored ? 'error' : failed ? 'failed' : 'passed',
      startedAt,
      completedAt: Date.now(),
      tests,
      checkpointId: validationCheckpointId,
      review,
      message: this.cancelled
        ? 'Validation cancelled'
        : failed ? reviewFailed ? 'Review agent found blocking issues' : 'One or more validation commands failed'
          : reviewErrored ? review?.error || 'Review agent failed'
            : 'Automatic validation passed'
    }
  }

  cancel(): void {
    this.cancelled = true
    this.activeProcess?.kill('SIGTERM')
    this.activeRunner?.cancel()
  }

  private async runCommand(command: ValidationCommand): Promise<ValidationCommandResult> {
    const startedAt = Date.now()
    const workspace = this.workspace!
    return new Promise(resolveResult => {
      const environment: NodeJS.ProcessEnv = {}
      for (const name of ['PATH', 'HOME', 'USER', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL']) {
        if (process.env[name]) environment[name] = process.env[name]
      }
      const child = spawn(command.command, command.args, { cwd: workspace, env: environment, stdio: ['ignore', 'pipe', 'pipe'] })
      this.activeProcess = child
      let output = ''
      child.stdout.on('data', chunk => { output = `${output}${String(chunk)}`.slice(-20000) })
      child.stderr.on('data', chunk => { output = `${output}${String(chunk)}`.slice(-20000) })
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
        setTimeout(() => child.kill('SIGKILL'), 1000).unref()
      }, command.timeoutMs || 120000)
      child.on('error', error => {
        clearTimeout(timer)
        this.activeProcess = null
        resolveResult({ name: command.name, command: [command.command, ...command.args].join(' '), success: false, exitCode: null, durationMs: Date.now() - startedAt, output, error: error.message })
      })
      child.on('close', code => {
        clearTimeout(timer)
        this.activeProcess = null
        resolveResult({
          name: command.name,
          command: [command.command, ...command.args].join(' '),
          success: code === 0 && !timedOut,
          exitCode: code,
          durationMs: Date.now() - startedAt,
          output,
          error: timedOut ? `Timed out after ${command.timeoutMs || 120000} ms` : code === 0 ? undefined : `Exited with code ${code}`
        })
      })
    })
  }

  private async runReview(spec: SpecData, task: SpecTask, tests: ValidationCommandResult[]): Promise<NonNullable<TaskValidationResult['review']>> {
    try {
      const { modelRouter } = await import('../routing/modelRouter')
      const { AgentOrchestrator } = await import('../agent/orchestrator')
      await modelRouter.route(`quality code review for ${task.title}`, 'coding')
      const runner = new AgentOrchestrator({
        rolePrompt: [
          'You are an independent code review and validation agent.',
          'Inspect the implemented task against its requirements and design using read-only tools.',
          'Report only concrete correctness, security, regression, and missing-test issues.',
          'End with exactly VERDICT: PASS or VERDICT: FAIL.'
        ].join('\n'),
        allowedTools: ['read_file', 'list_directory', 'search_code'],
        includeDelegates: false,
        enableHooks: false,
        maxIterations: 8
      })
      runner.setConfig({ requireConfirmation: false })
      this.activeRunner = runner
      let output = ''
      let errorMessage: string | undefined
      const testSummary = tests.map(test => `${test.command}: ${test.success ? 'PASS' : 'FAIL'}\n${test.output.slice(-2000)}`).join('\n\n')
      const result = await runner.execute(
        [{ role: 'user', content: [
          `Review task ${task.id}: ${task.title}`,
          task.description,
          `Requirements:\n${spec.requirements.slice(0, 3000)}`,
          `Design:\n${spec.design.slice(0, 3000)}`,
          `Validation command results:\n${testSummary || 'No commands configured.'}`
        ].join('\n\n') }],
        {},
        token => { output = `${output}${token}`.slice(-50000) },
        () => {},
        error => { errorMessage = error },
        () => {},
        () => {},
        undefined,
        undefined
      )
      this.activeRunner = null
      if (!result.success || errorMessage) return { verdict: 'error', output, error: result.error || errorMessage }
      const verdict = parseReviewVerdict(output)
      if (verdict) return { verdict, output }
      return { verdict: 'error', output, error: 'Review agent did not return a verdict' }
    } catch (error) {
      this.activeRunner = null
      return { verdict: 'error', output: '', error: (error as Error).message }
    }
  }

  private async createWorkspaceSnapshot(): Promise<Array<{ path: string; size: number }>> {
    if (!this.workspace) return []
    const excluded = new Set(['.git', '.iuman', 'node_modules', 'dist', 'out', 'target', 'coverage', '.next'])
    const files: Array<{ path: string; size: number }> = []
    const pending = [this.workspace]
    let totalBytes = 0
    while (pending.length > 0) {
      const directory = pending.pop()!
      const entries = await fs.readdir(directory, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const fullPath = join(directory, entry.name)
        if (entry.isDirectory()) {
          if (!excluded.has(entry.name)) pending.push(fullPath)
          continue
        }
        if (!entry.isFile()) continue
        const stats = await fs.stat(fullPath)
        files.push({ path: relative(this.workspace, fullPath), size: stats.size })
        totalBytes += stats.size
        if (files.length > 5000 || totalBytes > 100 * 1024 * 1024) {
          throw new Error('The workspace is too large to checkpoint before automatic validation')
        }
      }
    }
    return files
  }

  private async readConfig(): Promise<ValidationConfig> {
    try { return normalizeConfig(JSON.parse(await fs.readFile(this.configPath(), 'utf-8'))) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return DEFAULT_CONFIG
      throw new Error(`Invalid validation config: ${(error as Error).message}`)
    }
  }
  private configHash(): string { return createHash('sha256').update(JSON.stringify(this.config)).digest('hex') }
  private trustKey(): string { return `workspace:${this.workspace || ''}:validation` }
  private async readTrust(): Promise<Record<string, string>> {
    try { return JSON.parse(await fs.readFile(this.trustPath(), 'utf-8')) as Record<string, string> } catch { return {} }
  }
  private async writeTrust(trust: Record<string, string>): Promise<void> {
    await fs.mkdir(this.userRoot, { recursive: true })
    const temporary = `${this.trustPath()}.tmp`
    await fs.writeFile(temporary, JSON.stringify(trust, null, 2), { encoding: 'utf-8', mode: 0o600 })
    await fs.rename(temporary, this.trustPath())
  }
  private configPath(): string {
    if (!this.workspace) throw new Error('No workspace is open')
    return join(this.workspace, '.iuman', 'validation.json')
  }
  private trustPath(): string { return join(this.userRoot, 'validation-trust.json') }
}

export const validationManager = new ValidationManager()
