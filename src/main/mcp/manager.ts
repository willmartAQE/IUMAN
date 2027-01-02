import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { dirname, join, relative, resolve } from 'path'
import { Client, StreamableHTTPClientTransport, type Tool } from '@modelcontextprotocol/client'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio'
import type {
  McpConfigFile,
  McpConfigurationResult,
  McpHttpServerConfig,
  McpServerConfig,
  McpServerStatus,
  McpStdioServerConfig
} from '@shared/mcp'

interface EffectiveServer {
  name: string
  source: 'user' | 'workspace'
  config: McpServerConfig
  hash: string
}

interface ConnectedServer {
  effective: EffectiveServer
  client: Client
  transport: StdioClientTransport | StreamableHTTPClientTransport
  state: 'connecting' | 'connected' | 'error'
  tools: Tool[]
  resources: number
  prompts: number
  error?: string
  logs: string
}

interface ToolBinding {
  serverName: string
  originalName: string
  definition: Tool
}

const EMPTY_CONFIG: McpConfigFile = { mcpServers: {} }
const SERVER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const MAX_TOOL_RESULT_CHARS = 50000

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeConfig(value: unknown): McpConfigFile {
  if (!isRecord(value) || !isRecord(value.mcpServers)) throw new Error('MCP config must contain an mcpServers object')
  const servers: Record<string, McpServerConfig> = {}
  for (const [name, raw] of Object.entries(value.mcpServers)) {
    if (!SERVER_NAME_PATTERN.test(name) || !isRecord(raw)) throw new Error(`Invalid MCP server entry: ${name}`)
    if (raw.type === 'http' || typeof raw.url === 'string') {
      if (typeof raw.url !== 'string' || !raw.url.trim()) throw new Error(`MCP server ${name} requires a URL`)
      servers[name] = {
        type: 'http',
        url: raw.url,
        headers: isRecord(raw.headers)
          ? Object.fromEntries(Object.entries(raw.headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
          : undefined,
        enabled: raw.enabled !== false,
        allowRemote: raw.allowRemote === true
      }
    } else {
      if (typeof raw.command !== 'string' || !raw.command.trim()) throw new Error(`MCP server ${name} requires a command`)
      servers[name] = {
        type: 'stdio',
        command: raw.command,
        args: Array.isArray(raw.args) ? raw.args.filter((item): item is string => typeof item === 'string') : [],
        env: isRecord(raw.env)
          ? Object.fromEntries(Object.entries(raw.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
          : undefined,
        cwd: typeof raw.cwd === 'string' ? raw.cwd : undefined,
        enabled: raw.enabled !== false
      }
    }
  }
  return { mcpServers: servers }
}

function sanitizeToolPart(value: string, maxLength: number): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_').replace(/^_+/, '').slice(0, maxLength) || 'tool'
}

function truncateToolResult(result: unknown): unknown {
  let normalized = result
  if (isRecord(result) && Array.isArray(result.content)) {
    normalized = {
      ...result,
      content: result.content.slice(0, 30).map(item => {
        if (!isRecord(item)) return item
        if (item.type === 'text' && typeof item.text === 'string') return { ...item, text: item.text.slice(0, 20000) }
        if (item.type === 'image' || item.type === 'audio') return { type: item.type, omitted: true, mimeType: item.mimeType }
        if (item.type === 'resource' && isRecord(item.resource)) {
          return typeof item.resource.text === 'string'
            ? { type: 'resource', resource: { uri: item.resource.uri, mimeType: item.resource.mimeType, text: item.resource.text.slice(0, 20000) } }
            : { type: 'resource', resource: { uri: item.resource.uri, mimeType: item.resource.mimeType }, omitted: true }
        }
        return item
      })
    }
  }
  const serialized = JSON.stringify(normalized)
  if (serialized.length <= MAX_TOOL_RESULT_CHARS) return normalized
  return { truncated: true, preview: serialized.slice(0, MAX_TOOL_RESULT_CHARS) }
}

export class McpManager {
  private workspace: string | null = null
  private readonly userRoot: string
  private effectiveServers = new Map<string, EffectiveServer>()
  private connections = new Map<string, ConnectedServer>()
  private toolBindings = new Map<string, ToolBinding>()

  constructor(userRoot: string = join(homedir(), '.iuman')) {
    this.userRoot = userRoot
  }

  async setWorkspace(workspace: string | null): Promise<void> {
    const normalized = workspace ? resolve(workspace) : null
    if (normalized === this.workspace && this.effectiveServers.size > 0) return
    await this.closeAll()
    this.workspace = normalized
    await this.reloadConfiguration()
    await this.connectTrustedServers()
  }

  async getConfiguration(): Promise<McpConfigurationResult> {
    await this.ensureLoaded()
    return {
      workspaceConfig: this.workspace ? await this.readConfig(this.workspaceConfigPath()) : EMPTY_CONFIG,
      effectiveServers: await this.listServers(),
      workspaceConfigPath: this.workspace ? this.workspaceConfigPath() : null,
      userConfigPath: this.userConfigPath()
    }
  }

  async saveWorkspaceConfig(config: unknown): Promise<McpConfigurationResult> {
    if (!this.workspace) throw new Error('Open a workspace before saving MCP configuration')
    const normalized = normalizeConfig(config)
    const path = this.workspaceConfigPath()
    await fs.mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.tmp`
    await fs.writeFile(temporary, JSON.stringify(normalized, null, 2), 'utf-8')
    await fs.rename(temporary, path)
    await this.closeAll()
    await this.reloadConfiguration()
    await this.connectTrustedServers()
    return this.getConfiguration()
  }

  async createStarterPack(): Promise<McpConfigurationResult> {
    if (!this.workspace) throw new Error('Open a workspace before creating the MCP starter pack')
    const serverDirectory = join(this.workspace, '.iuman', 'mcp-servers')
    const serverPath = join(serverDirectory, 'workspace-tools.mjs')
    await fs.mkdir(serverDirectory, { recursive: true })
    const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string; defaultApp?: boolean }).resourcesPath
    const templatePath = resourcesPath && !process.defaultApp
      ? join(resourcesPath, 'mcp', 'workspace-tools.mjs')
      : resolve(process.cwd(), 'resources', 'mcp', 'workspace-tools.mjs')
    const serverSource = await fs.readFile(templatePath, 'utf-8')
    const temporary = `${serverPath}.tmp`
    await fs.writeFile(temporary, serverSource, 'utf-8')
    await fs.rename(temporary, serverPath)
    const config = await this.readConfig(this.workspaceConfigPath())
    config.mcpServers['iuman-workspace-tools'] = {
      type: 'stdio',
      command: '${iumanExecutable}',
      args: ['${workspaceFolder}/.iuman/mcp-servers/workspace-tools.mjs'],
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        IUMAN_WORKSPACE: '${workspaceFolder}'
      },
      enabled: true
    }
    return this.saveWorkspaceConfig(config)
  }

  async listServers(): Promise<McpServerStatus[]> {
    await this.ensureLoaded()
    const trust = await this.readTrust()
    return [...this.effectiveServers.values()].map(effective => {
      const connection = this.connections.get(effective.name)
      const config = effective.config
      return {
        name: effective.name,
        source: effective.source,
        transport: config.type === 'http' ? 'http' : 'stdio',
        state: connection?.state || 'disconnected',
        trusted: trust[this.trustKey(effective)] === effective.hash,
        toolCount: connection?.tools.length || 0,
        tools: (connection?.tools || []).map(tool => ({
          name: tool.name,
          description: tool.description,
          readOnly: tool.annotations?.readOnlyHint,
          destructive: tool.annotations?.destructiveHint
        })),
        resourceCount: connection?.resources || 0,
        promptCount: connection?.prompts || 0,
        error: connection?.error,
        logs: connection?.logs,
        summary: config.type === 'http'
          ? config.url
          : `${[config.command, ...(config.args || [])].join(' ')}${config.cwd ? ` · cwd=${config.cwd}` : ''}${config.env && Object.keys(config.env).length ? ` · env=${Object.keys(config.env).join(',')}` : ''}`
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

  async trustAndConnect(name: string): Promise<McpServerStatus[]> {
    await this.ensureLoaded()
    const effective = this.requireServer(name)
    const trust = await this.readTrust()
    trust[this.trustKey(effective)] = effective.hash
    await this.writeTrust(trust)
    await this.connect(name)
    return this.listServers()
  }

  async connect(name: string): Promise<void> {
    await this.ensureLoaded()
    const effective = this.requireServer(name)
    if (effective.config.enabled === false) throw new Error(`MCP server ${name} is disabled`)
    const trust = await this.readTrust()
    if (trust[this.trustKey(effective)] !== effective.hash) throw new Error(`MCP server ${name} requires approval`)
    if (this.connections.get(name)?.state === 'connected') return
    await this.disconnect(name)

    const client = new Client({ name: 'IUMAN', version: '0.1.5' })
    let transport: StdioClientTransport | StreamableHTTPClientTransport
    let connection: ConnectedServer
    try {
      if (effective.config.type === 'http') {
        transport = this.createHttpTransport(effective.config)
      } else {
        transport = this.createStdioTransport(effective, effective.config)
      }
      connection = {
        effective,
        client,
        transport,
        state: 'connecting',
        tools: [],
        resources: 0,
        prompts: 0,
        logs: ''
      }
      this.connections.set(name, connection)
      if (transport instanceof StdioClientTransport && transport.stderr) {
        transport.stderr.on('data', chunk => {
          connection.logs = `${connection.logs}${String(chunk)}`.slice(-6000)
        })
      }
      transport.onerror = error => {
        connection.state = 'error'
        connection.error = error.message
      }
      transport.onclose = () => {
        if (connection.state !== 'error') connection.state = 'error'
        connection.error ||= 'MCP server disconnected'
        this.rebuildToolBindings()
      }
      await client.connect(transport, { timeout: 15000 })
      const tools = await client.listTools(undefined, { timeout: 15000, cacheMode: 'refresh' })
      connection.tools = tools.tools
      const capabilities = client.getServerCapabilities()
      connection.resources = capabilities?.resources
        ? await client.listResources(undefined, { timeout: 10000 }).then(result => result.resources.length).catch(() => 0)
        : 0
      connection.prompts = capabilities?.prompts
        ? await client.listPrompts(undefined, { timeout: 10000 }).then(result => result.prompts.length).catch(() => 0)
        : 0
      connection.state = 'connected'
      connection.error = undefined
      this.rebuildToolBindings()
    } catch (error) {
      const message = (error as Error).message
      const failed = this.connections.get(name)
      if (failed) {
        failed.state = 'error'
        failed.error = message
      }
      await client.close().catch(() => {})
      this.rebuildToolBindings()
      throw new Error(`Unable to connect MCP server ${name}: ${message}`)
    }
  }

  async disconnect(name: string): Promise<void> {
    const connection = this.connections.get(name)
    if (!connection) return
    this.connections.delete(name)
    await connection.client.close().catch(() => {})
    this.rebuildToolBindings()
  }

  async closeAll(): Promise<void> {
    const connections = [...this.connections.values()]
    this.connections.clear()
    this.toolBindings.clear()
    await Promise.all(connections.map(connection => connection.client.close().catch(() => {})))
  }

  getToolDefinitions(): Array<{
    type: 'function'
    function: { name: string; description: string; parameters: Record<string, unknown> }
  }> {
    return [...this.toolBindings.entries()].map(([name, binding]) => ({
      type: 'function' as const,
      function: {
        name,
        description: `[MCP:${binding.serverName}] ${binding.definition.description || binding.originalName}`,
        parameters: binding.definition.inputSchema as Record<string, unknown>
      }
    }))
  }

  isMcpTool(name: string): boolean {
    return this.toolBindings.has(name)
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<{ success: boolean; data?: unknown; error?: string }> {
    const binding = this.toolBindings.get(name)
    if (!binding) return { success: false, error: `MCP tool is unavailable: ${name}` }
    const connection = this.connections.get(binding.serverName)
    if (!connection || connection.state !== 'connected') return { success: false, error: `MCP server is not connected: ${binding.serverName}` }
    try {
      const result = await connection.client.callTool({ name: binding.originalName, arguments: args }, { timeout: 60000 })
      const sanitized = truncateToolResult(result)
      if (isRecord(result) && result.isError === true) {
        return { success: false, data: sanitized, error: 'The MCP tool reported an error' }
      }
      return { success: true, data: sanitized }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  }

  private createStdioTransport(effective: EffectiveServer, config: McpStdioServerConfig): StdioClientTransport {
    const workspace = this.workspace
    const substitute = (value: string): string => value
      .replaceAll('${workspaceFolder}', workspace || '')
      .replaceAll('${iumanExecutable}', process.execPath)
      .replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => process.env[name] || '')
    let cwd = workspace || process.cwd()
    if (config.cwd) {
      cwd = resolve(workspace || process.cwd(), substitute(config.cwd))
      if (effective.source === 'workspace' && workspace) {
        const rel = relative(workspace, cwd)
        if (rel.startsWith('..') || rel.startsWith('/')) throw new Error('Workspace MCP server cwd must stay inside the workspace')
      }
    }
    const env = {
      ...getDefaultEnvironment(),
      ...Object.fromEntries(Object.entries(config.env || {}).map(([key, value]) => [key, substitute(value)]))
    }
    return new StdioClientTransport({
      command: substitute(config.command),
      args: (config.args || []).map(substitute),
      env,
      cwd,
      stderr: 'pipe',
      maxBufferSize: 10 * 1024 * 1024
    })
  }

  private createHttpTransport(config: McpHttpServerConfig): StreamableHTTPClientTransport {
    const url = new URL(config.url)
    const localHosts = new Set(['localhost', '127.0.0.1', '::1'])
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHosts.has(url.hostname))) {
      throw new Error('MCP HTTP servers must use HTTPS, except localhost')
    }
    if (!localHosts.has(url.hostname) && !config.allowRemote) {
      throw new Error('Remote MCP servers require allowRemote: true')
    }
    const headers = Object.fromEntries(Object.entries(config.headers || {}).map(([key, value]) => [
      key,
      value.replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => process.env[name] || '')
    ]))
    return new StreamableHTTPClientTransport(url, {
      requestInit: { headers },
      redirectPolicy: 'same-origin'
    })
  }

  private rebuildToolBindings(): void {
    this.toolBindings.clear()
    for (const [serverName, connection] of this.connections) {
      if (connection.state !== 'connected') continue
      for (const tool of connection.tools) {
        const base = `mcp__${sanitizeToolPart(serverName, 20)}__${sanitizeToolPart(tool.name, 32)}`
        let alias = base.slice(0, 64)
        if (this.toolBindings.has(alias)) {
          const suffix = createHash('sha256').update(`${serverName}:${tool.name}`).digest('hex').slice(0, 6)
          alias = `${base.slice(0, 57)}_${suffix}`
        }
        this.toolBindings.set(alias, { serverName, originalName: tool.name, definition: tool })
      }
    }
  }

  private async connectTrustedServers(): Promise<void> {
    const trust = await this.readTrust()
    await Promise.all([...this.effectiveServers.values()].map(async server => {
      if (server.config.enabled === false || trust[this.trustKey(server)] !== server.hash) return
      await this.connect(server.name).catch(() => {})
    }))
  }

  private async reloadConfiguration(): Promise<void> {
    const userConfig = await this.readConfig(this.userConfigPath())
    const workspaceConfig = this.workspace ? await this.readConfig(this.workspaceConfigPath()) : EMPTY_CONFIG
    this.effectiveServers.clear()
    for (const [name, config] of Object.entries(userConfig.mcpServers)) {
      this.effectiveServers.set(name, this.makeEffective(name, 'user', config))
    }
    for (const [name, config] of Object.entries(workspaceConfig.mcpServers)) {
      this.effectiveServers.set(name, this.makeEffective(name, 'workspace', config))
    }
  }

  private makeEffective(name: string, source: 'user' | 'workspace', config: McpServerConfig): EffectiveServer {
    return {
      name,
      source,
      config,
      hash: createHash('sha256').update(JSON.stringify({ name, source, config })).digest('hex')
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (this.effectiveServers.size === 0) await this.reloadConfiguration()
  }

  private requireServer(name: string): EffectiveServer {
    const server = this.effectiveServers.get(name)
    if (!server) throw new Error(`MCP server not found: ${name}`)
    return server
  }

  private trustKey(server: EffectiveServer): string {
    return server.source === 'workspace' && this.workspace
      ? `workspace:${this.workspace}:${server.name}`
      : `user:${server.name}`
  }

  private async readConfig(path: string): Promise<McpConfigFile> {
    try {
      return normalizeConfig(JSON.parse(await fs.readFile(path, 'utf-8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_CONFIG
      throw new Error(`Invalid MCP config ${path}: ${(error as Error).message}`)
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
    return join(this.userRoot, 'mcp.json')
  }

  private workspaceConfigPath(): string {
    if (!this.workspace) throw new Error('No workspace is open')
    return join(this.workspace, '.iuman', 'mcp.json')
  }

  private trustPath(): string {
    return join(this.userRoot, 'mcp-trust.json')
  }
}

export const mcpManager = new McpManager()
