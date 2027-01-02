import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { dirname, join, resolve } from 'path'
import type { ExtensionStatus, SubagentConfig, SubagentsConfigFile } from '@shared/agents'

interface EffectiveAgent {
  agent: SubagentConfig
  source: 'user' | 'workspace'
  hash: string
}

interface AgentBinding {
  alias: string
  effective: EffectiveAgent
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
const READ_ONLY_TOOLS = ['read_file', 'list_directory', 'search_code', 'web_fetch', 'github_fetch'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeConfig(value: unknown): SubagentsConfigFile {
  if (!isRecord(value) || !Array.isArray(value.agents) || value.agents.length > 50) throw new Error('Agents config must contain at most 50 agents')
  const ids = new Set<string>()
  const agents: SubagentConfig[] = value.agents.map((raw, index) => {
    if (!isRecord(raw)) throw new Error(`Invalid agent at index ${index}`)
    const id = typeof raw.id === 'string' ? raw.id : ''
    if (!ID_PATTERN.test(id) || ids.has(id)) throw new Error(`Invalid or duplicate agent id: ${id}`)
    ids.add(id)
    if (typeof raw.name !== 'string' || typeof raw.description !== 'string' || typeof raw.systemPrompt !== 'string') throw new Error(`Agent ${id} is incomplete`)
    const tools = Array.isArray(raw.allowedTools)
      ? raw.allowedTools.filter((tool): tool is typeof READ_ONLY_TOOLS[number] => READ_ONLY_TOOLS.includes(tool as typeof READ_ONLY_TOOLS[number]))
      : [...READ_ONLY_TOOLS]
    return {
      id,
      name: raw.name.trim().slice(0, 120),
      description: raw.description.trim().slice(0, 500),
      systemPrompt: raw.systemPrompt.trim().slice(0, 20000),
      modelProfile: raw.modelProfile === 'speed' || raw.modelProfile === 'quality' ? raw.modelProfile : 'auto',
      allowedTools: tools,
      maxIterations: Math.min(10, Math.max(1, Number(raw.maxIterations) || 6)),
      enabled: raw.enabled !== false
    }
  })
  return { agents }
}

function aliasFor(id: string): string {
  return `delegate__${id.replace(/-/g, '_')}`.slice(0, 64)
}

export class SubagentManager {
  private workspace: string | null = null
  private readonly userRoot: string
  private effective = new Map<string, EffectiveAgent>()
  private bindings = new Map<string, AgentBinding>()
  private activeAgent: string | null = null

  constructor(userRoot: string = join(homedir(), '.iuman')) {
    this.userRoot = userRoot
  }

  async setWorkspace(workspace: string | null): Promise<void> {
    this.workspace = workspace ? resolve(workspace) : null
    await this.reload()
  }

  async getWorkspaceConfig(): Promise<SubagentsConfigFile> {
    return this.workspace ? this.readConfig(this.workspacePath()) : { agents: [] }
  }

  async saveWorkspaceConfig(config: unknown): Promise<SubagentsConfigFile> {
    if (!this.workspace) throw new Error('Open a workspace before saving Agents')
    const normalized = normalizeConfig(config)
    const path = this.workspacePath()
    await fs.mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, JSON.stringify(normalized, null, 2), 'utf-8')
    await fs.rename(temporary, path)
    await this.reload()
    return this.getWorkspaceConfig()
  }

  async listStatuses(): Promise<ExtensionStatus[]> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    return [...this.effective.values()].map(item => ({
      id: item.agent.id,
      name: item.agent.name,
      description: item.agent.description,
      source: item.source,
      trusted: trust[this.trustKey(item)] === item.hash,
      enabled: item.agent.enabled !== false,
      kind: 'subagent' as const,
      summary: `${item.agent.modelProfile || 'auto'} · ${(item.agent.allowedTools || []).join(', ') || 'no tools'}`
    }))
  }

  async trust(id: string): Promise<void> {
    await this.ensureLoaded()
    const item = this.effective.get(id)
    if (!item) throw new Error(`Sub-agent not found: ${id}`)
    const trust = await this.readTrust()
    trust[this.trustKey(item)] = item.hash
    await this.writeTrust(trust)
    await this.rebuildBindings()
  }

  getToolDefinitions(): Array<{
    type: 'function'
    function: { name: string; description: string; parameters: Record<string, unknown> }
  }> {
    return [...this.bindings.values()].map(binding => ({
      type: 'function' as const,
      function: {
        name: binding.alias,
        description: `Delegate focused read-only work to ${binding.effective.agent.name}: ${binding.effective.agent.description}`,
        parameters: {
          type: 'object',
          properties: {
            task: { type: 'string', description: 'A focused task for the specialized agent' },
            context: { type: 'string', description: 'Optional concise context from the parent task' }
          },
          required: ['task']
        }
      }
    }))
  }

  isDelegateTool(name: string): boolean {
    return this.bindings.has(name)
  }

  async execute(name: string, args: Record<string, unknown>): Promise<{ success: boolean; data?: unknown; error?: string }> {
    const binding = this.bindings.get(name)
    if (!binding) return { success: false, error: `Sub-agent is unavailable: ${name}` }
    if (this.activeAgent) return { success: false, error: `Sub-agent ${this.activeAgent} is already running` }
    const task = typeof args.task === 'string' ? args.task.trim() : ''
    if (!task) return { success: false, error: 'Sub-agent task is required' }
    const context = typeof args.context === 'string' ? args.context.slice(0, 6000) : ''
    const agent = binding.effective.agent
    this.activeAgent = agent.id
    const startedAt = Date.now()
    let output = ''
    let executionError: string | undefined
    try {
      const { modelRouter } = await import('../routing/modelRouter')
      await modelRouter.route(`${agent.modelProfile || 'auto'} specialized task: ${task}`, 'coding')
      const { AgentOrchestrator } = await import('../agent/orchestrator')
      const runner = new AgentOrchestrator({
        rolePrompt: [
          agent.systemPrompt,
          'You are a delegated read-only specialist. Investigate and return precise findings to the parent agent.',
          'Do not claim to edit files or execute commands. Cite workspace file paths when relevant.'
        ].join('\n'),
        allowedTools: agent.allowedTools || [...READ_ONLY_TOOLS],
        includeDelegates: false,
        enableHooks: false,
        maxIterations: agent.maxIterations || 6
      })
      runner.setConfig({ requireConfirmation: false })
      const result = await runner.execute(
        [{ role: 'user', content: `${task}${context ? `\n\nParent context:\n${context}` : ''}` }],
        {},
        token => { output = `${output}${token}`.slice(-50000) },
        () => {},
        error => { executionError = error },
        () => {},
        () => {},
        undefined,
        undefined
      )
      const success = result.success && !executionError
      await this.recordRun({ agentId: agent.id, task, success, durationMs: Date.now() - startedAt, error: result.error || executionError })
      return success
        ? { success: true, data: { agent: agent.name, response: output.trim() } }
        : { success: false, data: { agent: agent.name, response: output.trim() }, error: result.error || executionError || 'Sub-agent failed' }
    } catch (error) {
      const message = (error as Error).message
      await this.recordRun({ agentId: agent.id, task, success: false, durationMs: Date.now() - startedAt, error: message })
      return { success: false, error: message }
    } finally {
      this.activeAgent = null
    }
  }

  private async reload(): Promise<void> {
    const user = await this.readConfig(this.userPath())
    const workspace = this.workspace ? await this.readConfig(this.workspacePath()) : { agents: [] }
    this.effective.clear()
    for (const agent of user.agents) this.effective.set(agent.id, this.makeEffective(agent, 'user'))
    for (const agent of workspace.agents) this.effective.set(agent.id, this.makeEffective(agent, 'workspace'))
    await this.rebuildBindings()
  }

  private async rebuildBindings(): Promise<void> {
    const trust = await this.readTrust()
    this.bindings.clear()
    for (const item of this.effective.values()) {
      if (item.agent.enabled === false || trust[this.trustKey(item)] !== item.hash) continue
      const alias = aliasFor(item.agent.id)
      this.bindings.set(alias, { alias, effective: item })
    }
  }

  private makeEffective(agent: SubagentConfig, source: 'user' | 'workspace'): EffectiveAgent {
    return { agent, source, hash: createHash('sha256').update(JSON.stringify({ agent, source })).digest('hex') }
  }

  private async ensureLoaded(): Promise<void> { if (this.effective.size === 0) await this.reload() }
  private async readConfig(path: string): Promise<SubagentsConfigFile> {
    try { return normalizeConfig(JSON.parse(await fs.readFile(path, 'utf-8'))) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { agents: [] }
      throw new Error(`Invalid Agents config ${path}: ${(error as Error).message}`)
    }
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
  private trustKey(item: EffectiveAgent): string {
    return item.source === 'workspace' && this.workspace ? `workspace:${this.workspace}:${item.agent.id}` : `user:${item.agent.id}`
  }
  private async recordRun(run: Record<string, unknown>): Promise<void> {
    await fs.mkdir(this.userRoot, { recursive: true })
    await fs.appendFile(join(this.userRoot, 'subagent-runs.jsonl'), `${JSON.stringify({ timestamp: Date.now(), ...run })}\n`, { encoding: 'utf-8', mode: 0o600 })
  }
  private workspacePath(): string {
    if (!this.workspace) throw new Error('No workspace is open')
    return join(this.workspace, '.iuman', 'agents.json')
  }
  private userPath(): string { return join(this.userRoot, 'agents.json') }
  private trustPath(): string { return join(this.userRoot, 'agents-trust.json') }
}

export const subagentManager = new SubagentManager()
