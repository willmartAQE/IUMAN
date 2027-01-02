export interface McpStdioServerConfig {
  type?: 'stdio'
  command: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  enabled?: boolean
}

export interface McpHttpServerConfig {
  type: 'http'
  url: string
  headers?: Record<string, string>
  enabled?: boolean
  allowRemote?: boolean
}

export type McpServerConfig = McpStdioServerConfig | McpHttpServerConfig

export interface McpConfigFile {
  mcpServers: Record<string, McpServerConfig>
}

export type McpConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface McpServerStatus {
  name: string
  source: 'user' | 'workspace'
  transport: 'stdio' | 'http'
  state: McpConnectionState
  trusted: boolean
  toolCount: number
  tools: Array<{ name: string; description?: string; readOnly?: boolean; destructive?: boolean }>
  resourceCount: number
  promptCount: number
  error?: string
  logs?: string
  summary: string
}

export interface McpConfigurationResult {
  workspaceConfig: McpConfigFile
  effectiveServers: McpServerStatus[]
  workspaceConfigPath: string | null
  userConfigPath: string
}
